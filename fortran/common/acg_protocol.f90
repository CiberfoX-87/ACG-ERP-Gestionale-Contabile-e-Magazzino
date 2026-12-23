!> Protocollo binario Socket IPC nativo condiviso tra server monolitico Fortran (acg-server)
!> e client terminale PDL (acg-pdl). Sostituisce qualsiasi HTTP/webserver.
module acg_protocol
  use, intrinsic :: iso_c_binding
  use acg_kinds
  use acg_models
  implicit none
  public

  integer(i32), parameter :: EP_KIND_UNIX = 1_i32
  integer(i32), parameter :: EP_KIND_TCP  = 2_i32

  type :: socket_endpoint_t
    integer(i32)          :: kind = EP_KIND_UNIX
    character(len=STR_LG) :: target = ''
    integer(i32)          :: port = 9443_i32
  end type socket_endpoint_t

  interface
    subroutine c_acg_install_sigint_handler() bind(C, name='acg_install_sigint_handler')
    end subroutine c_acg_install_sigint_handler

    function c_acg_stop_requested() result(flag) bind(C, name='acg_stop_requested')
      import :: c_int32_t
      integer(c_int32_t) :: flag
    end function c_acg_stop_requested

    subroutine c_acg_msleep(ms) bind(C, name='acg_msleep')
      import :: c_int32_t
      integer(c_int32_t), value :: ms
    end subroutine c_acg_msleep

    function c_acg_sock_listen_tcp(host, port) result(h) bind(C, name='acg_sock_listen_tcp')
      import :: c_char, c_int32_t, c_int64_t
      character(kind=c_char), intent(in) :: host(*)
      integer(c_int32_t),     value      :: port
      integer(c_int64_t)                 :: h
    end function c_acg_sock_listen_tcp

    function c_acg_sock_connect_tcp(host, port) result(h) bind(C, name='acg_sock_connect_tcp')
      import :: c_char, c_int32_t, c_int64_t
      character(kind=c_char), intent(in) :: host(*)
      integer(c_int32_t),     value      :: port
      integer(c_int64_t)                 :: h
    end function c_acg_sock_connect_tcp

    function c_acg_sock_listen_unix(path) result(h) bind(C, name='acg_sock_listen_unix')
      import :: c_char, c_int64_t
      character(kind=c_char), intent(in) :: path(*)
      integer(c_int64_t)                 :: h
    end function c_acg_sock_listen_unix

    function c_acg_sock_connect_unix(path) result(h) bind(C, name='acg_sock_connect_unix')
      import :: c_char, c_int64_t
      character(kind=c_char), intent(in) :: path(*)
      integer(c_int64_t)                 :: h
    end function c_acg_sock_connect_unix

    function c_acg_sock_accept(srv, peer_buf, peer_cap) result(h) bind(C, name='acg_sock_accept')
      import :: c_char, c_int32_t, c_int64_t
      integer(c_int64_t),     value       :: srv
      character(kind=c_char), intent(out) :: peer_buf(*)
      integer(c_int32_t),     value       :: peer_cap
      integer(c_int64_t)                  :: h
    end function c_acg_sock_accept

    subroutine c_acg_sock_close(handle) bind(C, name='acg_sock_close')
      import :: c_int64_t
      integer(c_int64_t), value :: handle
    end subroutine c_acg_sock_close

    function c_acg_sock_write_frame(handle, payload, plen) result(rc) &
        bind(C, name='acg_sock_write_frame')
      import :: c_char, c_int32_t, c_int64_t
      integer(c_int64_t),     value      :: handle
      character(kind=c_char), intent(in) :: payload(*)
      integer(c_int32_t),     value      :: plen
      integer(c_int32_t)                 :: rc
    end function c_acg_sock_write_frame

    function c_acg_sock_read_frame(handle, out_buf, out_cap) result(nread) &
        bind(C, name='acg_sock_read_frame')
      import :: c_char, c_int32_t, c_int64_t
      integer(c_int64_t),     value       :: handle
      character(kind=c_char), intent(out) :: out_buf(*)
      integer(c_int32_t),     value       :: out_cap
      integer(c_int32_t)                  :: nread
    end function c_acg_sock_read_frame
  end interface

contains

  !> Valida rigorosamente un indirizzo socket nativo (unix:// o tcp://).
  !> Rifiuta esplicitamente http://, https://, spazi/caratteri di controllo e traversal '..'.
  subroutine validate_socket_addr(raw, ep, ok, err_msg)
    character(len=*),        intent(in)  :: raw
    type(socket_endpoint_t), intent(out) :: ep
    logical,                 intent(out) :: ok
    character(len=*),        intent(out) :: err_msg

    character(len=STR_LG) :: trimmed, lower, addr_part, host_part, port_part
    integer :: i, code, colon_pos, port_val, ios

    ok = .false.
    err_msg = ''
    trimmed = trim(adjustl(raw))

    if (len_trim(trimmed) == 0) then
      err_msg = 'CPF8030: Inserire indirizzo socket (es. ' // DEFAULT_SOCKET_ADDR // ').'
      return
    end if

    do i = 1, len_trim(trimmed)
      code = iachar(trimmed(i:i))
      if (code <= 32 .or. code == 127) then
        err_msg = 'CPF8032: Indirizzo socket contiene spazi o caratteri di controllo non ammessi.'
        return
      end if
    end do

    lower = to_lower_ascii(trimmed)
    if (index(lower, 'http://') == 1 .or. index(lower, 'https://') == 1) then
      err_msg = 'CPF8033: Il server utilizza Socket IPC nativo (unix:// o tcp://), non HTTP.'
      return
    end if

    if (index(trimmed, 'unix://') == 1) then
      addr_part = trimmed(8:len_trim(trimmed))
      if (len_trim(addr_part) == 0 .or. trim(addr_part) == '/') then
        err_msg = 'CPF8034: Percorso Unix Domain Socket non valido.'
        return
      end if
      if (index(addr_part, '..') > 0) then
        err_msg = 'CPF8034: Il percorso Unix Domain Socket non puo contenere sequenze ..'
        return
      end if
      ep%kind   = EP_KIND_UNIX
      ep%target = trim(addr_part)
      ep%port   = 0_i32
      ok = .true.
      return
    end if

    if (index(trimmed, 'tcp://') == 1) then
      addr_part = trimmed(7:len_trim(trimmed))
      colon_pos = index(addr_part, ':', back=.true.)
      if (colon_pos <= 1 .or. colon_pos >= len_trim(addr_part)) then
        err_msg = 'CPF8034: Specificare host e porta nel formato tcp://host:porta.'
        return
      end if
      host_part = addr_part(1:colon_pos-1)
      port_part = addr_part(colon_pos+1:len_trim(addr_part))
      port_val = 0
      read(port_part, *, iostat=ios) port_val
      if (ios /= 0 .or. port_val < 1 .or. port_val > 65535) then
        err_msg = 'CPF8034: Porta TCP non valida (atteso 1..65535).'
        return
      end if
      ep%kind   = EP_KIND_TCP
      ep%target = trim(host_part)
      ep%port   = int(port_val, kind=i32)
      ok = .true.
      return
    end if

    err_msg = 'CPF8033: Usare unix:///percorso/acg-erp.sock oppure tcp://host:porta.'
  end subroutine validate_socket_addr

  !> Apre un socket listener nativo (Unix Domain o TCP).
  function listen_endpoint(ep) result(handle)
    type(socket_endpoint_t), intent(in) :: ep
    integer(c_int64_t) :: handle
    character(len=STR_LG+1) :: c_target

    c_target = trim(ep%target) // c_null_char
    if (ep%kind == EP_KIND_UNIX) then
      handle = c_acg_sock_listen_unix(c_target)
    else
      handle = c_acg_sock_listen_tcp(c_target, int(ep%port, kind=c_int32_t))
    end if
  end function listen_endpoint

  !> Connette un client PDL a un endpoint Unix Domain o TCP.
  function connect_endpoint(ep) result(handle)
    type(socket_endpoint_t), intent(in) :: ep
    integer(c_int64_t) :: handle
    character(len=STR_LG+1) :: c_target

    c_target = trim(ep%target) // c_null_char
    if (ep%kind == EP_KIND_UNIX) then
      handle = c_acg_sock_connect_unix(c_target)
    else
      handle = c_acg_sock_connect_tcp(c_target, int(ep%port, kind=c_int32_t))
    end if
  end function connect_endpoint

  !> Invia una stringa payload come frame binario [u32 BE][payload] sul socket.
  subroutine send_socket_frame(handle, payload, ok, err_msg)
    integer(c_int64_t), intent(in)  :: handle
    character(len=*),   intent(in)  :: payload
    logical,            intent(out) :: ok
    character(len=*),   intent(out) :: err_msg
    integer(c_int32_t) :: plen, rc

    ok = .false.
    err_msg = ''
    plen = int(len_trim(payload), kind=c_int32_t)
    if (plen <= 0_c_int32_t .or. plen > MAX_SOCKET_FRAME_BYTES) then
      err_msg = 'CPF8016: Dimensione frame socket fuori limite consentito.'
      return
    end if
    rc = c_acg_sock_write_frame(handle, payload(1:plen), plen)
    if (rc == 0_c_int32_t) then
      ok = .true.
    else if (rc == -2_c_int32_t) then
      err_msg = 'CPF8016: Dimensione frame superiore al limite massimo 2 MiB.'
    else
      err_msg = 'CPF8003: Errore invio frame su socket.'
    end if
  end subroutine send_socket_frame

  !> Riceve un frame binario [u32 BE][payload] dal socket.
  subroutine recv_socket_frame(handle, payload_out, nbytes, eof, ok, err_msg)
    integer(c_int64_t),         intent(in)  :: handle
    character(len=:), allocatable, intent(out) :: payload_out
    integer(i32),               intent(out) :: nbytes
    logical,                    intent(out) :: eof, ok
    character(len=*),           intent(out) :: err_msg

    integer(c_int32_t), parameter :: BUF_CAP = 65536_c_int32_t
    character(len=BUF_CAP) :: raw_buf
    integer(c_int32_t) :: rc

    ok = .false.
    eof = .false.
    nbytes = 0_i32
    err_msg = ''

    rc = c_acg_sock_read_frame(handle, raw_buf, BUF_CAP)
    if (rc > 0_c_int32_t) then
      nbytes = int(rc, kind=i32)
      payload_out = raw_buf(1:rc)
      ok = .true.
    else if (rc == 0_c_int32_t) then
      eof = .true.
      payload_out = ''
    else if (rc == -2_c_int32_t) then
      payload_out = ''
      err_msg = 'CPF8016: Frame socket ricevuto fuori limite (max 2 MiB).'
    else
      payload_out = ''
      err_msg = 'CPF8004: Errore lettura frame o timeout sul socket.'
    end if
  end subroutine recv_socket_frame

  !> Costruisce una busta RPC compatta e priva di caratteri di controllo:
  !> FORMATO: OP=<CMD>|WS=<PDL>|USR=<USER>|TOK=<TOKEN>|ARG=<PAYLOAD>
  function build_rpc_envelope(op, ws, usr, tok, arg) result(msg)
    character(len=*), intent(in) :: op, ws, usr, tok, arg
    character(len=:), allocatable :: msg
    character(len=STR_XS) :: clean_ws, clean_usr
    clean_ws  = sanitize_pdl_id(ws, 'PDL-0001')
    clean_usr = sanitize_pdl_id(usr, 'CONTAB01')
    msg = 'OP=' // trim(strip_control_chars(op)) // &
          '|WS=' // trim(clean_ws) // &
          '|USR=' // trim(clean_usr) // &
          '|TOK=' // trim(strip_control_chars(tok)) // &
          '|ARG=' // trim(strip_control_chars(arg))
  end function build_rpc_envelope

  !> Estrae un campo CHIAVE=VALORE separato da '|' in una busta RPC.
  function extract_rpc_field(msg, key) result(val)
    character(len=*), intent(in) :: msg, key
    character(len=:), allocatable :: val
    character(len=len_trim(key)+1) :: needle
    integer :: pos, start_idx, end_idx

    needle = trim(key) // '='
    if (index(msg, needle) == 1) then
      start_idx = len(needle) + 1
    else
      pos = index(msg, '|' // needle)
      if (pos == 0) then
        val = ''
        return
      end if
      start_idx = pos + 1 + len(needle)
    end if

    end_idx = index(msg(start_idx:), '|')
    if (end_idx == 0) then
      val = trim(msg(start_idx:))
    else
      val = trim(msg(start_idx:start_idx + end_idx - 2))
    end if
  end function extract_rpc_field

end module acg_protocol
