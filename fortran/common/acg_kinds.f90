!> Modulo dei tipi numerici standard e costanti di sistema per ACG ERP Fortran 2018.
!> Definisce precisione doppia IEEE-754 per gli importi contabili e limiti di sicurezza.
module acg_kinds
  use, intrinsic :: iso_fortran_env, only: wp => real64, i32 => int32, i64 => int64
  implicit none
  public

  integer, parameter :: STR_XS   = 32
  integer, parameter :: STR_SM   = 64
  integer, parameter :: STR_MD   = 128
  integer, parameter :: STR_LG   = 256
  integer, parameter :: STR_XL   = 512
  integer, parameter :: STR_HASH = 128

  !> Limite massimo per singolo frame RPC sul socket IPC (2 MiB anti-DoS/OOM)
  integer(i32), parameter :: MAX_SOCKET_FRAME_BYTES = 2097152_i32
  !> Numero massimo di connessioni client PDL simultanee gestite dal server monolitico
  integer(i32), parameter :: MAX_CONCURRENT_PDL_CONNECTIONS = 256_i32
  !> Numero massimo di voci selezionabili contemporaneamente a video nei menu
  integer(i32), parameter :: MAX_MENU_OPTIONS_PER_SCREEN = 4_i32
  !> Numero massimo di tentativi amministrativi errati prima del blocco CPF9108
  integer(i32), parameter :: MAX_ADMIN_LOGIN_ATTEMPTS = 5_i32

  character(len=*), parameter :: REFERENCE_TODAY = '2026-11-19'
  character(len=*), parameter :: ACG_VERSION     = '3.1.0-fortran'

#ifdef _WIN32
  character(len=*), parameter :: DEFAULT_SOCKET_ADDR = 'tcp://127.0.0.1:9443'
#else
  character(len=*), parameter :: DEFAULT_SOCKET_ADDR = 'unix:///tmp/acg-erp.sock'
#endif

contains

  !> Rimuove gli spazi iniziali/finali e converte i caratteri ASCII in maiuscolo.
  pure function to_upper_ascii(src) result(res)
    character(len=*), intent(in) :: src
    character(len=len_trim(adjustl(src))) :: res
    integer :: i, code
    res = trim(adjustl(src))
    do i = 1, len(res)
      code = iachar(res(i:i))
      if (code >= iachar('a') .and. code <= iachar('z')) then
        res(i:i) = achar(code - 32)
      end if
    end do
  end function to_upper_ascii

  !> Converte i caratteri ASCII in minuscolo.
  pure function to_lower_ascii(src) result(res)
    character(len=*), intent(in) :: src
    character(len=len_trim(adjustl(src))) :: res
    integer :: i, code
    res = trim(adjustl(src))
    do i = 1, len(res)
      code = iachar(res(i:i))
      if (code >= iachar('A') .and. code <= iachar('Z')) then
        res(i:i) = achar(code + 32)
      end if
    end do
  end function to_lower_ascii

  !> Sanitizza una stringa rimuovendo caratteri di controllo ASCII (< 32 o 127).
  pure function strip_control_chars(src) result(res)
    character(len=*), intent(in) :: src
    character(len=len(src)) :: res
    integer :: i, out_pos, code
    res = ' '
    out_pos = 0
    do i = 1, len_trim(src)
      code = iachar(src(i:i))
      if (code >= 32 .and. code /= 127) then
        out_pos = out_pos + 1
        res(out_pos:out_pos) = src(i:i)
      end if
    end do
  end function strip_control_chars

  !> Normalizza gli identificativi PDL e utente ammessi in [A-Z0-9_-]{1,32}.
  pure function sanitize_pdl_id(raw, default_val) result(res)
    character(len=*), intent(in) :: raw
    character(len=*), intent(in) :: default_val
    character(len=STR_XS) :: res
    integer :: i, out_pos, code
    character(len=len(raw)) :: up

    up = to_upper_ascii(raw)
    res = ' '
    out_pos = 0
    do i = 1, len_trim(up)
      if (out_pos >= STR_XS) exit
      code = iachar(up(i:i))
      if ((code >= iachar('A') .and. code <= iachar('Z')) .or. &
          (code >= iachar('0') .and. code <= iachar('9')) .or. &
          up(i:i) == '-' .or. up(i:i) == '_') then
        out_pos = out_pos + 1
        res(out_pos:out_pos) = up(i:i)
      end if
    end do
    if (out_pos == 0) then
      res = default_val
    end if
  end function sanitize_pdl_id

end module acg_kinds
