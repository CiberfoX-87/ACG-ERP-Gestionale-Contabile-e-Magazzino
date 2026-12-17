!> Modulo crittografico Quantum-Ready per ACG ERP Fortran 2018.
!> Espone interfacce iso_c_binding verso SHA-512, HMAC-SHA512 (blind index e sigillo vault),
!> confronto a tempo costante e scrittura atomica sicura 0600.
module acg_crypto
  use, intrinsic :: iso_c_binding
  use acg_kinds
  implicit none
  public

  interface
    subroutine c_acg_sha512_hex(msg, msg_len, out_hex) bind(C, name='acg_sha512_hex')
      import :: c_char, c_int32_t
      character(kind=c_char), intent(in)  :: msg(*)
      integer(c_int32_t),     value       :: msg_len
      character(kind=c_char), intent(out) :: out_hex(129)
    end subroutine c_acg_sha512_hex

    subroutine c_acg_hmac_sha512_hex(key, key_len, msg, msg_len, out_hex) &
        bind(C, name='acg_hmac_sha512_hex')
      import :: c_char, c_int32_t
      character(kind=c_char), intent(in)  :: key(*)
      integer(c_int32_t),     value       :: key_len
      character(kind=c_char), intent(in)  :: msg(*)
      integer(c_int32_t),     value       :: msg_len
      character(kind=c_char), intent(out) :: out_hex(129)
    end subroutine c_acg_hmac_sha512_hex

    function c_acg_ct_eq(a, alen, b, blen) result(res) bind(C, name='acg_ct_eq')
      import :: c_char, c_int32_t
      character(kind=c_char), intent(in) :: a(*)
      integer(c_int32_t),     value      :: alen
      character(kind=c_char), intent(in) :: b(*)
      integer(c_int32_t),     value      :: blen
      integer(c_int32_t)                 :: res
    end function c_acg_ct_eq

    function c_acg_write_file_0600(path, data, len_bytes) result(rc) &
        bind(C, name='acg_write_file_0600')
      import :: c_char, c_int32_t
      character(kind=c_char), intent(in) :: path(*)
      character(kind=c_char), intent(in) :: data(*)
      integer(c_int32_t),     value      :: len_bytes
      integer(c_int32_t)                 :: rc
    end function c_acg_write_file_0600
  end interface

contains

  !> Calcola digest esadecimale SHA-512 a 128 caratteri (resistente a Grover 256-bit).
  function sha512_hex(input_str) result(hex_out)
    character(len=*), intent(in) :: input_str
    character(len=STR_HASH)      :: hex_out
    character(kind=c_char)       :: buf_out(129)
    integer(c_int32_t)           :: mlen
    integer :: i

    mlen = int(len_trim(input_str), kind=c_int32_t)
    if (mlen == 0_c_int32_t) then
      call c_acg_sha512_hex(c_null_char, 0_c_int32_t, buf_out)
    else
      call c_acg_sha512_hex(input_str(1:mlen), mlen, buf_out)
    end if
    hex_out = ''
    do i = 1, STR_HASH
      hex_out(i:i) = buf_out(i)
    end do
  end function sha512_hex

  !> Calcola HMAC-SHA512 esadecimale per blind index P.IVA e integrita vault/audit.
  function hmac_sha512_hex(key_str, input_str) result(hex_out)
    character(len=*), intent(in) :: key_str
    character(len=*), intent(in) :: input_str
    character(len=STR_HASH)      :: hex_out
    character(kind=c_char)       :: buf_out(129)
    integer(c_int32_t)           :: klen, mlen
    integer :: i

    klen = int(len_trim(key_str), kind=c_int32_t)
    mlen = int(len_trim(input_str), kind=c_int32_t)
    call c_acg_hmac_sha512_hex(key_str, klen, input_str, mlen, buf_out)
    hex_out = ''
    do i = 1, STR_HASH
      hex_out(i:i) = buf_out(i)
    end do
  end function hmac_sha512_hex

  !> Confronta due token/password a tempo costante contro attacchi timing.
  logical function constant_time_equals(a, b)
    character(len=*), intent(in) :: a, b
    integer(c_int32_t) :: alen, blen
    alen = int(len_trim(a), kind=c_int32_t)
    blen = int(len_trim(b), kind=c_int32_t)
    constant_time_equals = (c_acg_ct_eq(a, alen, b, blen) == 1_c_int32_t)
  end function constant_time_equals

  !> Scrive un file in modo atomico applicando permessi ristretti 0600 su POSIX.
  logical function write_file_secure(path, content)
    character(len=*), intent(in) :: path, content
    integer(c_int32_t) :: rc
    character(len=len_trim(path)+1) :: c_path
    c_path = trim(path) // c_null_char
    rc = c_acg_write_file_0600(c_path, content, int(len(content), kind=c_int32_t))
    write_file_secure = (rc == 0_c_int32_t)
  end function write_file_secure

end module acg_crypto
