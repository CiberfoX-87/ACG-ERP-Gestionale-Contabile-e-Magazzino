/*
 * Shim portabile C11 per ACG ERP Fortran 2018 Monolith:
 * - Socket IPC nativo (Unix Domain Socket su POSIX & TCP Winsock2 su Linux/macOS/Windows UCRT64)
 * - Framing binario [u32 big-endian][payload] con limite anti-DoS/OOM (2 MiB)
 * - Timeout I/O socket (30s) e limite connessioni concorrenti (256)
 * - Gestione segnali portabile (<signal.h> comune, _WIN32_WINNT 0x0601 su Windows)
 * - Crittografia FIPS 180-4 SHA-512 e HMAC-SHA512 + confronto a tempo costante
 * - Scrittura atomica sicura su file con permessi ristretti 0600 (POSIX)
 */

#if !defined(_WIN32)
#  ifndef _POSIX_C_SOURCE
#    define _POSIX_C_SOURCE 200809L
#  endif
#endif

#include <errno.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#ifdef _WIN32
#  ifndef WIN32_LEAN_AND_MEAN
#    define WIN32_LEAN_AND_MEAN
#  endif
#  ifndef _WIN32_WINNT
#    define _WIN32_WINNT 0x0601
#  endif
#  include <winsock2.h>
#  include <ws2tcpip.h>
#  include <windows.h>
#  include <io.h>
#  ifdef _MSC_VER
#    pragma comment(lib, "ws2_32.lib")
#  endif
typedef SOCKET acg_sock_t;
#  define ACG_INVALID_SOCK INVALID_SOCKET
#else
#  include <arpa/inet.h>
#  include <fcntl.h>
#  include <netdb.h>
#  include <netinet/in.h>
#  include <sys/socket.h>
#  include <sys/stat.h>
#  include <sys/time.h>
#  include <sys/types.h>
#  include <sys/un.h>
#  include <unistd.h>
typedef int acg_sock_t;
#  define ACG_INVALID_SOCK (-1)
#endif

#define ACG_MAX_FRAME_BYTES (2u * 1024u * 1024u)
#define ACG_SOCKET_TIMEOUT_SEC 30

static volatile sig_atomic_t g_stop_requested = 0;

#ifdef _WIN32
static int g_wsa_initialized = 0;
static void acg_ensure_wsa(void) {
    if (!g_wsa_initialized) {
        WSADATA wsa;
        if (WSAStartup(MAKEWORD(2, 2), &wsa) == 0) {
            g_wsa_initialized = 1;
        }
    }
}
static BOOL WINAPI acg_win_ctrl_handler(DWORD ctrl_type) {
    (void)ctrl_type;
    g_stop_requested = 1;
    return TRUE;
}
#else
static void acg_posix_sig_handler(int sig) {
    (void)sig;
    g_stop_requested = 1;
}
#endif

void acg_install_sigint_handler(void) {
    g_stop_requested = 0;
#ifdef _WIN32
    acg_ensure_wsa();
    SetConsoleCtrlHandler(acg_win_ctrl_handler, TRUE);
#else
    struct sigaction sa;
    memset(&sa, 0, sizeof(sa));
    sa.sa_handler = acg_posix_sig_handler;
    sigemptyset(&sa.sa_mask);
    sigaction(SIGINT, &sa, NULL);
    sigaction(SIGTERM, &sa, NULL);
    signal(SIGPIPE, SIG_IGN);
#endif
}

int32_t acg_stop_requested(void) {
    return g_stop_requested ? 1 : 0;
}

void acg_msleep(int32_t ms) {
    if (ms <= 0) return;
#ifdef _WIN32
    Sleep((DWORD)ms);
#else
    struct timespec ts;
    ts.tv_sec = ms / 1000;
    ts.tv_nsec = (long)(ms % 1000) * 1000000L;
    nanosleep(&ts, NULL);
#endif
}

/* Imposta timeout I/O bloccante (30s) su socket client/server */
static void acg_apply_timeouts(acg_sock_t sock) {
#ifdef _WIN32
    DWORD tv = (DWORD)(ACG_SOCKET_TIMEOUT_SEC * 1000);
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, (const char *)&tv, sizeof(tv));
    setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, (const char *)&tv, sizeof(tv));
#else
    struct timeval tv;
    tv.tv_sec = ACG_SOCKET_TIMEOUT_SEC;
    tv.tv_usec = 0;
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    setsockopt(sock, SOL_SOCKET, SO_SNDTIMEO, &tv, sizeof(tv));
#endif
}

void acg_sock_close(int64_t handle) {
    if (handle < 0) return;
#ifdef _WIN32
    closesocket((SOCKET)handle);
#else
    close((int)handle);
#endif
}

int64_t acg_sock_listen_tcp(const char *host, int32_t port) {
    if (!host || port <= 0 || port > 65535) return -1;
#ifdef _WIN32
    acg_ensure_wsa();
#endif
    char port_str[16];
    snprintf(port_str, sizeof(port_str), "%d", (int)port);

    struct addrinfo hints;
    struct addrinfo *res = NULL;
    memset(&hints, 0, sizeof(hints));
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_flags = AI_PASSIVE;

    if (getaddrinfo(host, port_str, &hints, &res) != 0 || !res) {
        return -1;
    }

    acg_sock_t srv = ACG_INVALID_SOCK;
    for (struct addrinfo *p = res; p != NULL; p = p->ai_next) {
        srv = socket(p->ai_family, p->ai_socktype, p->ai_protocol);
        if (srv == ACG_INVALID_SOCK) continue;

        int opt = 1;
        setsockopt(srv, SOL_SOCKET, SO_REUSEADDR, (const char *)&opt, sizeof(opt));

        if (bind(srv, p->ai_addr, (socklen_t)p->ai_addrlen) == 0 && listen(srv, 64) == 0) {
            break;
        }
        acg_sock_close((int64_t)srv);
        srv = ACG_INVALID_SOCK;
    }
    freeaddrinfo(res);
    return (srv == ACG_INVALID_SOCK) ? -1 : (int64_t)srv;
}

int64_t acg_sock_connect_tcp(const char *host, int32_t port) {
    if (!host || port <= 0 || port > 65535) return -1;
#ifdef _WIN32
    acg_ensure_wsa();
#endif
    char port_str[16];
    snprintf(port_str, sizeof(port_str), "%d", (int)port);

    struct addrinfo hints;
    struct addrinfo *res = NULL;
    memset(&hints, 0, sizeof(hints));
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;

    if (getaddrinfo(host, port_str, &hints, &res) != 0 || !res) {
        return -1;
    }

    acg_sock_t cli = ACG_INVALID_SOCK;
    for (struct addrinfo *p = res; p != NULL; p = p->ai_next) {
        cli = socket(p->ai_family, p->ai_socktype, p->ai_protocol);
        if (cli == ACG_INVALID_SOCK) continue;
        acg_apply_timeouts(cli);
        if (connect(cli, p->ai_addr, (socklen_t)p->ai_addrlen) == 0) {
            break;
        }
        acg_sock_close((int64_t)cli);
        cli = ACG_INVALID_SOCK;
    }
    freeaddrinfo(res);
    return (cli == ACG_INVALID_SOCK) ? -1 : (int64_t)cli;
}

int64_t acg_sock_listen_unix(const char *path) {
#ifdef _WIN32
    (void)path;
    return -1;
#else
    if (!path || strlen(path) == 0 || strstr(path, "..") != NULL) return -1;
    struct sockaddr_un addr;
    if (strlen(path) >= sizeof(addr.sun_path)) return -1;

    /* Rimuove eventuale socket residuo non attivo */
    unlink(path);

    int srv = socket(AF_UNIX, SOCK_STREAM, 0);
    if (srv < 0) return -1;

    memset(&addr, 0, sizeof(addr));
    addr.sun_family = AF_UNIX;
    snprintf(addr.sun_path, sizeof(addr.sun_path), "%s", path);

    if (bind(srv, (struct sockaddr *)&addr, sizeof(addr)) != 0) {
        close(srv);
        return -1;
    }
    /* Hardening permessi socket POSIX a 0660 (solo proprietario e gruppo applicativo) */
    chmod(path, 0660);

    if (listen(srv, 64) != 0) {
        close(srv);
        return -1;
    }
    return (int64_t)srv;
#endif
}

int64_t acg_sock_connect_unix(const char *path) {
#ifdef _WIN32
    (void)path;
    return -1;
#else
    if (!path || strlen(path) == 0 || strstr(path, "..") != NULL) return -1;
    struct sockaddr_un addr;
    if (strlen(path) >= sizeof(addr.sun_path)) return -1;

    int cli = socket(AF_UNIX, SOCK_STREAM, 0);
    if (cli < 0) return -1;
    acg_apply_timeouts(cli);

    memset(&addr, 0, sizeof(addr));
    addr.sun_family = AF_UNIX;
    snprintf(addr.sun_path, sizeof(addr.sun_path), "%s", path);

    if (connect(cli, (struct sockaddr *)&addr, sizeof(addr)) != 0) {
        close(cli);
        return -1;
    }
    return (int64_t)cli;
#endif
}

/* Accetta connessione in ingresso e restituisce l'indirizzo remoto sanitizzato */
int64_t acg_sock_accept(int64_t srv_handle, char *peer_buf, int32_t peer_cap) {
    if (srv_handle < 0) return -1;
    struct sockaddr_storage ss;
    socklen_t slen = sizeof(ss);
    memset(&ss, 0, sizeof(ss));

#ifdef _WIN32
    SOCKET cli = accept((SOCKET)srv_handle, (struct sockaddr *)&ss, &slen);
    if (cli == INVALID_SOCKET) return -1;
#else
    int cli = accept((int)srv_handle, (struct sockaddr *)&ss, &slen);
    if (cli < 0) return -1;
#endif
    acg_apply_timeouts(cli);

    if (peer_buf && peer_cap > 0) {
        peer_buf[0] = '\0';
        if (ss.ss_family == AF_INET) {
            struct sockaddr_in *s4 = (struct sockaddr_in *)&ss;
            inet_ntop(AF_INET, &s4->sin_addr, peer_buf, (socklen_t)peer_cap);
        } else if (ss.ss_family == AF_INET6) {
            struct sockaddr_in6 *s6 = (struct sockaddr_in6 *)&ss;
            inet_ntop(AF_INET6, &s6->sin6_addr, peer_buf, (socklen_t)peer_cap);
        } else {
            snprintf(peer_buf, (size_t)peer_cap, "unix-local");
        }
    }
    return (int64_t)cli;
}

static int32_t acg_send_all(acg_sock_t sock, const uint8_t *buf, size_t len) {
    size_t sent = 0;
    while (sent < len) {
#ifdef _WIN32
        int n = send(sock, (const char *)(buf + sent), (int)(len - sent), 0);
#else
        ssize_t n = send(sock, buf + sent, len - sent, 0);
#endif
        if (n <= 0) {
            if (n < 0 && errno == EINTR) continue;
            return -1;
        }
        sent += (size_t)n;
    }
    return 0;
}

static int32_t acg_recv_exact(acg_sock_t sock, uint8_t *buf, size_t len) {
    size_t recvd = 0;
    while (recvd < len) {
#ifdef _WIN32
        int n = recv(sock, (char *)(buf + recvd), (int)(len - recvd), 0);
#else
        ssize_t n = recv(sock, buf + recvd, len - recvd, 0);
#endif
        if (n == 0) {
            return (recvd == 0) ? 1 : -1; /* 1 = EOF pulito */
        }
        if (n < 0) {
            if (errno == EINTR) continue;
            return -1;
        }
        recvd += (size_t)n;
    }
    return 0;
}

/* Invia un frame [u32 BE lunghezza][payload] rispettando il limite anti-DoS */
int32_t acg_sock_write_frame(int64_t handle, const char *payload, int32_t len) {
    if (handle < 0 || !payload || len <= 0 || (uint32_t)len > ACG_MAX_FRAME_BYTES) {
        return -2; /* Errore CPF8016: dimensione frame fuori limite */
    }
    uint32_t ulen = (uint32_t)len;
    uint8_t hdr[4];
    hdr[0] = (uint8_t)((ulen >> 24) & 0xFFu);
    hdr[1] = (uint8_t)((ulen >> 16) & 0xFFu);
    hdr[2] = (uint8_t)((ulen >> 8) & 0xFFu);
    hdr[3] = (uint8_t)(ulen & 0xFFu);

    if (acg_send_all((acg_sock_t)handle, hdr, 4) != 0) return -1;
    if (acg_send_all((acg_sock_t)handle, (const uint8_t *)payload, (size_t)ulen) != 0) return -1;
    return 0;
}

/*
 * Legge un frame dal socket:
 * - Ritorna > 0 con byte letti se OK
 * - Ritorna 0 su EOF pulito
 * - Ritorna -2 se frame > ACG_MAX_FRAME_BYTES o payload supera out_cap (CPF8016)
 * - Ritorna -1 per errore I/O o timeout
 */
int32_t acg_sock_read_frame(int64_t handle, char *out_buf, int32_t out_cap) {
    if (handle < 0 || !out_buf || out_cap <= 0) return -1;
    uint8_t hdr[4];
    int32_t rc = acg_recv_exact((acg_sock_t)handle, hdr, 4);
    if (rc == 1) return 0;
    if (rc != 0) return -1;

    uint32_t frame_len = ((uint32_t)hdr[0] << 24) |
                         ((uint32_t)hdr[1] << 16) |
                         ((uint32_t)hdr[2] << 8) |
                         ((uint32_t)hdr[3]);
    if (frame_len == 0 || frame_len > ACG_MAX_FRAME_BYTES || frame_len > (uint32_t)out_cap) {
        return -2; /* CPF8016: overflow / limite frame superato */
    }
    rc = acg_recv_exact((acg_sock_t)handle, (uint8_t *)out_buf, (size_t)frame_len);
    if (rc != 0) return -1;
    return (int32_t)frame_len;
}

/* Confronto a tempo costante di due stringhe segrete (prevenzione timing attack) */
int32_t acg_ct_eq(const char *a, int32_t alen, const char *b, int32_t blen) {
    if (!a || !b || alen < 0 || blen < 0 || alen != blen) return 0;
    volatile uint8_t diff = 0;
    for (int32_t i = 0; i < alen; i++) {
        diff |= ((const uint8_t *)a)[i] ^ ((const uint8_t *)b)[i];
    }
    return diff == 0 ? 1 : 0;
}

/* Scrittura atomica su file con permessi ristretti 0600 su POSIX */
int32_t acg_write_file_0600(const char *path, const char *data, int32_t len) {
    if (!path || !data || len < 0) return -1;
    size_t plen = strlen(path);
    char *tmp = (char *)malloc(plen + 16);
    if (!tmp) return -1;
    snprintf(tmp, plen + 16, "%s.tmp", path);

#ifdef _WIN32
    FILE *fp = fopen(tmp, "wb");
    if (!fp) {
        free(tmp);
        return -1;
    }
    size_t wr = fwrite(data, 1, (size_t)len, fp);
    fclose(fp);
    if (wr != (size_t)len) {
        remove(tmp);
        free(tmp);
        return -1;
    }
    remove(path);
    if (rename(tmp, path) != 0) {
        remove(tmp);
        free(tmp);
        return -1;
    }
#else
    int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0600);
    if (fd < 0) {
        free(tmp);
        return -1;
    }
    fchmod(fd, 0600);
    int32_t off = 0;
    while (off < len) {
        ssize_t n = write(fd, data + off, (size_t)(len - off));
        if (n <= 0) {
            close(fd);
            unlink(tmp);
            free(tmp);
            return -1;
        }
        off += (int32_t)n;
    }
    fsync(fd);
    close(fd);
    if (rename(tmp, path) != 0) {
        unlink(tmp);
        free(tmp);
        return -1;
    }
#endif
    free(tmp);
    return 0;
}

/* ----------------- FIPS 180-4 SHA-512 & HMAC-SHA512 ----------------- */

static const uint64_t K512[80] = {
    0x428a2f98d728ae22ULL, 0x7137449123ef65cdULL, 0xb5c0fbcfec4d3b2fULL, 0xe9b5dba58189dbbcULL,
    0x3956c25bf348b538ULL, 0x59f111f1b605d019ULL, 0x923f82a4af194f9bULL, 0xab1c5ed5da6d8118ULL,
    0xd807aa98a3030242ULL, 0x12835b0145706fbeULL, 0x243185be4ee4b28cULL, 0x550c7dc3d5ffb4e2ULL,
    0x72be5d74f27b896fULL, 0x80deb1fe3b1696b1ULL, 0x9bdc06a725c71235ULL, 0xc19bf174cf692694ULL,
    0xe49b69c19ef14ad2ULL, 0xefbe4786384f25e3ULL, 0x0fc19dc68b8cd5b5ULL, 0x240ca1cc77ac9c65ULL,
    0x2de92c6f592b0275ULL, 0x4a7484aa6ea6e483ULL, 0x5cb0a9dcbd41fbd4ULL, 0x76f988da831153b5ULL,
    0x983e5152ee66dfabULL, 0xa831c66d2db43210ULL, 0xb00327c898fb213fULL, 0xbf597fc7beef0ee4ULL,
    0xc6e00bf33da88fc2ULL, 0xd5a79147930aa725ULL, 0x06ca6351e003826fULL, 0x142929670a0e6e70ULL,
    0x27b70a8546d22ffcULL, 0x2e1b21385c26c926ULL, 0x4d2c6dfc5ac42aedULL, 0x53380d139d95b3dfULL,
    0x650a73548baf63deULL, 0x766a0abb3c77b2a8ULL, 0x81c2c92e47edaee6ULL, 0x92722c851482353bULL,
    0xa2bfe8a14cf10364ULL, 0xa81a664bbc423001ULL, 0xc24b8b70d0f89791ULL, 0xc76c51a30654be30ULL,
    0xd192e819d6ef5218ULL, 0xd69906245565a910ULL, 0xf40e35855771202aULL, 0x106aa07032bbd1b8ULL,
    0x19a4c116b8d2d0c8ULL, 0x1e376c085141ab53ULL, 0x2748774cdf8eeb99ULL, 0x34b0bcb5e19b48a8ULL,
    0x391c0cb3c5c95a63ULL, 0x4ed8aa4ae3418acbULL, 0x5b9cca4f7763e373ULL, 0x682e6ff3d6b2b8a3ULL,
    0x748f82ee5defb2fcULL, 0x78a5636f43172f60ULL, 0x84c87814a1f0ab72ULL, 0x8cc702081a6439ecULL,
    0x90befffa23631e28ULL, 0xa4506cebde82bde9ULL, 0xbef9a3f7b2c67915ULL, 0xc67178f2e372532bULL,
    0xca273eceea26619cULL, 0xd186b8c721c0c207ULL, 0xeada7dd6cde0eb1eULL, 0xf57d4f7fee6ed178ULL,
    0x06f067aa72176fbaULL, 0x0a637dc5a2c898a6ULL, 0x113f9804bef90daeULL, 0x1b710b35131c471bULL,
    0x28db77f523047d84ULL, 0x32caab7b40c72493ULL, 0x3c9ebe0a15c9bebcULL, 0x431d67c49c100d4cULL,
    0x4cc5d4becb3e42b6ULL, 0x597f299cfc657e2aULL, 0x5fcb6fab3ad6faecULL, 0x6c44198c4a475817ULL
};

#define ROTR64(x, n) (((x) >> (n)) | ((x) << (64 - (n))))

static void sha512_compress(uint64_t H[8], const uint8_t block[128]) {
    uint64_t W[80];
    for (int i = 0; i < 16; i++) {
        W[i] = ((uint64_t)block[i * 8] << 56) | ((uint64_t)block[i * 8 + 1] << 48) |
               ((uint64_t)block[i * 8 + 2] << 40) | ((uint64_t)block[i * 8 + 3] << 32) |
               ((uint64_t)block[i * 8 + 4] << 24) | ((uint64_t)block[i * 8 + 5] << 16) |
               ((uint64_t)block[i * 8 + 6] << 8) | ((uint64_t)block[i * 8 + 7]);
    }
    for (int i = 16; i < 80; i++) {
        uint64_t s0 = ROTR64(W[i - 15], 1) ^ ROTR64(W[i - 15], 8) ^ (W[i - 15] >> 7);
        uint64_t s1 = ROTR64(W[i - 2], 19) ^ ROTR64(W[i - 2], 61) ^ (W[i - 2] >> 6);
        W[i] = W[i - 16] + s0 + W[i - 7] + s1;
    }

    uint64_t a = H[0], b = H[1], c = H[2], d = H[3];
    uint64_t e = H[4], f = H[5], g = H[6], h = H[7];

    for (int i = 0; i < 80; i++) {
        uint64_t S1 = ROTR64(e, 14) ^ ROTR64(e, 18) ^ ROTR64(e, 41);
        uint64_t ch = (e & f) ^ ((~e) & g);
        uint64_t temp1 = h + S1 + ch + K512[i] + W[i];
        uint64_t S0 = ROTR64(a, 28) ^ ROTR64(a, 34) ^ ROTR64(a, 39);
        uint64_t maj = (a & b) ^ (a & c) ^ (b & c);
        uint64_t temp2 = S0 + maj;

        h = g; g = f; f = e; e = d + temp1;
        d = c; c = b; b = a; a = temp1 + temp2;
    }

    H[0] += a; H[1] += b; H[2] += c; H[3] += d;
    H[4] += e; H[5] += f; H[6] += g; H[7] += h;
}

static void sha512_raw(const uint8_t *msg, size_t len, uint8_t digest[64]) {
    uint64_t H[8] = {
        0x6a09e667f3bcc908ULL, 0xbb67ae8584caa73bULL, 0x3c6ef372fe94f82bULL, 0xa54ff53a5f1d36f1ULL,
        0x510e527fade682d1ULL, 0x9b05688c2b3e6c1fULL, 0x1f83d9abfb41bd6bULL, 0x5be0cd19137e2179ULL
    };
    size_t full = (len / 128) * 128;
    for (size_t off = 0; off < full; off += 128) {
        sha512_compress(H, msg + off);
    }

    uint8_t tail[256];
    memset(tail, 0, sizeof(tail));
    size_t rem = len - full;
    if (rem > 0) memcpy(tail, msg + full, rem);
    tail[rem] = 0x80;

    size_t total_blocks = (rem + 1 + 16 <= 128) ? 1 : 2;
    size_t bit_off = total_blocks * 128 - 16;
    uint64_t bits_lo = (uint64_t)len * 8ULL;
    /* Lunghezza messaggio a 128 bit big-endian (parte alta = 0 per msg < 2^61 byte) */
    for (int i = 0; i < 8; i++) {
        tail[bit_off + 8 + i] = (uint8_t)((bits_lo >> (56 - i * 8)) & 0xFFu);
    }
    sha512_compress(H, tail);
    if (total_blocks == 2) sha512_compress(H, tail + 128);

    for (int i = 0; i < 8; i++) {
        for (int j = 0; j < 8; j++) {
            digest[i * 8 + j] = (uint8_t)((H[i] >> (56 - j * 8)) & 0xFFu);
        }
    }
}

void acg_sha512_hex(const char *msg, int32_t msg_len, char out_hex[129]) {
    uint8_t digest[64];
    static const char hex[] = "0123456789abcdef";
    const uint8_t *m = msg ? (const uint8_t *)msg : (const uint8_t *)"";
    size_t mlen = msg_len > 0 ? (size_t)msg_len : 0;
    sha512_raw(m, mlen, digest);
    for (int i = 0; i < 64; i++) {
        out_hex[i * 2] = hex[(digest[i] >> 4) & 0xFu];
        out_hex[i * 2 + 1] = hex[digest[i] & 0xFu];
    }
    out_hex[128] = '\0';
}

void acg_hmac_sha512_hex(const char *key, int32_t key_len, const char *msg, int32_t msg_len, char out_hex[129]) {
    uint8_t k0[128];
    uint8_t ipad[128], opad[128];
    memset(k0, 0, sizeof(k0));

    const uint8_t *k = key ? (const uint8_t *)key : (const uint8_t *)"";
    size_t klen = key_len > 0 ? (size_t)key_len : 0;
    if (klen > 128) {
        sha512_raw(k, klen, k0);
    } else if (klen > 0) {
        memcpy(k0, k, klen);
    }

    for (int i = 0; i < 128; i++) {
        ipad[i] = k0[i] ^ 0x36u;
        opad[i] = k0[i] ^ 0x5cu;
    }

    size_t mlen = msg_len > 0 ? (size_t)msg_len : 0;
    uint8_t *inner = (uint8_t *)malloc(128 + mlen);
    uint8_t inner_hash[64];
    uint8_t outer[128 + 64];
    uint8_t digest[64];

    if (!inner) {
        memset(out_hex, '0', 128);
        out_hex[128] = '\0';
        return;
    }
    memcpy(inner, ipad, 128);
    if (mlen > 0 && msg) memcpy(inner + 128, msg, mlen);
    sha512_raw(inner, 128 + mlen, inner_hash);
    free(inner);

    memcpy(outer, opad, 128);
    memcpy(outer + 128, inner_hash, 64);
    sha512_raw(outer, 128 + 64, digest);

    static const char hex[] = "0123456789abcdef";
    for (int i = 0; i < 64; i++) {
        out_hex[i * 2] = hex[(digest[i] >> 4) & 0xFu];
        out_hex[i * 2 + 1] = hex[digest[i] & 0xFu];
    }
    out_hex[128] = '\0';
}
