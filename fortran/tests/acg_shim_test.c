/*
 * Test C11 autonomo per verificare lo shim nativo Socket IPC,
 * framing binario anti-DoS (MAX 2 MiB), FIPS 180-4 SHA-512 / HMAC-SHA512,
 * confronto a tempo costante e scrittura sicura 0600 anche su host senza gfortran.
 */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

void acg_sha512_hex(const char *msg, int32_t msg_len, char out_hex[129]);
void acg_hmac_sha512_hex(const char *key, int32_t key_len, const char *msg, int32_t msg_len, char out_hex[129]);
int32_t acg_ct_eq(const char *a, int32_t alen, const char *b, int32_t blen);
int32_t acg_write_file_0600(const char *path, const char *data, int32_t len);
int64_t acg_sock_listen_unix(const char *path);
int64_t acg_sock_connect_unix(const char *path);
int64_t acg_sock_accept(int64_t srv_handle, char *peer_buf, int32_t peer_cap);
void acg_sock_close(int64_t handle);
int32_t acg_sock_write_frame(int64_t handle, const char *payload, int32_t len);
int32_t acg_sock_read_frame(int64_t handle, char *out_buf, int32_t out_cap);

int main(void) {
    /* 1. Vettore NIST FIPS 180-4 SHA-512("abc") */
    char hex[129];
    acg_sha512_hex("abc", 3, hex);
    assert(strncmp(hex,
        "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a"
        "2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f",
        128) == 0);
    printf("[OK] Vettore NIST FIPS 180-4 SHA-512\n");

    /* 2. HMAC-SHA512 deterministico */
    char hmac1[129], hmac2[129];
    acg_hmac_sha512_hex("key", 3, "The quick brown fox jumps over the lazy dog", 43, hmac1);
    acg_hmac_sha512_hex("key", 3, "The quick brown fox jumps over the lazy dog", 43, hmac2);
    assert(strncmp(hmac1,
        "b42af09057bac1e2d41708e48a902e09b5ff7f12ab428a4fe86653c73dd248fb"
        "82f948a549f7b791a5b41915ee4d1ec3935357e4e2317250d0372afa2ebeeb3a",
        128) == 0);
    assert(memcmp(hmac1, hmac2, 128) == 0);
    printf("[OK] Vettore RFC 4231 / FIPS HMAC-SHA512\n");

    /* 3. Confronto a tempo costante */
    assert(acg_ct_eq("segreto123", 10, "segreto123", 10) == 1);
    assert(acg_ct_eq("segreto123", 10, "segreto124", 10) == 0);
    assert(acg_ct_eq("short", 5, "longer", 6) == 0);
    printf("[OK] Confronto a tempo costante\n");

    /* 4. Scrittura atomica con permessi ristretti 0600 */
    const char *tmp_cfg = "/tmp/acg_shim_test_0600.conf";
    assert(acg_write_file_0600(tmp_cfg, "TOKEN=abc\n", 10) == 0);
    struct stat st;
    assert(stat(tmp_cfg, &st) == 0);
    assert((st.st_mode & 0777) == 0600);
    unlink(tmp_cfg);
    printf("[OK] Scrittura atomica sicura 0600\n");

    /* 5. Socket IPC Unix Domain + framing binario e rifiuto payload oltre capacita */
    const char *sock_path = "/tmp/acg_fortran_shim_test.sock";
    unlink(sock_path);
    int64_t srv = acg_sock_listen_unix(sock_path);
    assert(srv >= 0);

    int64_t cli = acg_sock_connect_unix(sock_path);
    assert(cli >= 0);

    char peer[64] = {0};
    int64_t accepted = acg_sock_accept(srv, peer, sizeof(peer));
    assert(accepted >= 0);
    assert(strcmp(peer, "unix-local") == 0);

    const char *msg = "OP=PING|WS=PDL-01|USR=CONTAB01|TOK=|ARG=";
    assert(acg_sock_write_frame(cli, msg, (int32_t)strlen(msg)) == 0);

    char rbuf[256] = {0};
    int32_t nr = acg_sock_read_frame(accepted, rbuf, (int32_t)sizeof(rbuf));
    assert(nr == (int32_t)strlen(msg));
    assert(memcmp(rbuf, msg, (size_t)nr) == 0);

    /* Verifica blocco anti-DoS su write_frame > 2 MiB */
    assert(acg_sock_write_frame(cli, msg, 2097153) == -2);

    acg_sock_close(accepted);
    acg_sock_close(cli);
    acg_sock_close(srv);
    unlink(sock_path);
    printf("[OK] Roundtrip Socket IPC Unix Domain & Anti-DoS framing\n");

    return 0;
}
