!> Modulo di validazione fiscale italiana, formattazione valuta/data,
!> protezione CSV formula injection, check-digit GS1 EAN-13 e controllo Anti-SSRF.
module acg_compliance
  use acg_kinds
  implicit none
  public

contains

  !> Arrotonda un importo al centesimo di euro (2 cifre decimali).
  pure function round_currency(val) result(res)
    real(wp), intent(in) :: val
    real(wp) :: res
    res = real(nint(val * 100.0_wp, kind=i64), kind=wp) / 100.0_wp
  end function round_currency

  !> Valida la Partita IVA italiana a 11 cifre (algoritmo di Luhn D.P.R. 605/1973).
  subroutine validate_partita_iva(raw, ok, err_msg)
    character(len=*), intent(in)  :: raw
    logical,          intent(out) :: ok
    character(len=*), intent(out) :: err_msg
    character(len=STR_XS) :: clean
    integer :: i, digit, total, doubled, expected, actual

    ok = .false.
    err_msg = ''
    clean = trim(adjustl(raw))

    if (len_trim(clean) /= 11) then
      err_msg = 'La Partita IVA deve essere composta da esattamente 11 cifre.'
      return
    end if
    do i = 1, 11
      if (clean(i:i) < '0' .or. clean(i:i) > '9') then
        err_msg = 'La Partita IVA deve contenere solo cifre numeriche.'
        return
      end if
    end do
    if (clean(1:11) == '00000000000') then
      err_msg = 'Partita IVA non valida (tutti zeri).'
      return
    end if

    total = 0
    do i = 1, 10
      digit = iachar(clean(i:i)) - iachar('0')
      if (mod(i - 1, 2) == 0) then
        total = total + digit
      else
        doubled = digit * 2
        if (doubled > 9) doubled = doubled - 9
        total = total + doubled
      end if
    end do

    expected = mod(10 - mod(total, 10), 10)
    actual   = iachar(clean(11:11)) - iachar('0')
    if (expected /= actual) then
      err_msg = 'Codice di controllo della Partita IVA non valido.'
      return
    end if

    ok = .true.
  end subroutine validate_partita_iva

  !> Valida il Codice Fiscale italiano (11 cifre societario o 16 caratteri persona fisica).
  subroutine validate_codice_fiscale(raw, ok, err_msg)
    character(len=*), intent(in)  :: raw
    logical,          intent(out) :: ok
    character(len=*), intent(out) :: err_msg
    character(len=STR_XS) :: clean
    integer :: i

    ok = .false.
    err_msg = ''
    clean = to_upper_ascii(raw)

    if (len_trim(clean) == 11) then
      call validate_partita_iva(clean(1:11), ok, err_msg)
      return
    end if
    if (len_trim(clean) /= 16) then
      err_msg = 'Il Codice Fiscale deve avere 16 caratteri alfanumerici o 11 cifre.'
      return
    end if

    do i = 1, 6
      if (.not. is_alpha(clean(i:i))) then
        err_msg = 'Formato Codice Fiscale italiano non conforme.'
        return
      end if
    end do
    if (.not. (is_digit(clean(7:7)) .and. is_digit(clean(8:8)) .and. &
               is_alpha(clean(9:9)) .and. is_digit(clean(10:10)) .and. &
               is_digit(clean(11:11)) .and. is_alpha(clean(12:12)) .and. &
               is_digit(clean(13:13)) .and. is_digit(clean(14:14)) .and. &
               is_digit(clean(15:15)) .and. is_alpha(clean(16:16)))) then
      err_msg = 'Formato Codice Fiscale italiano non conforme.'
      return
    end if

    ok = .true.
  contains
    pure logical function is_alpha(c)
      character(len=1), intent(in) :: c
      is_alpha = (c >= 'A' .and. c <= 'Z')
    end function is_alpha
    pure logical function is_digit(c)
      character(len=1), intent(in) :: c
      is_digit = (c >= '0' .and. c <= '9')
    end function is_digit
  end subroutine validate_codice_fiscale

  !> Valida il Codice Destinatario SDI a 7 caratteri alfanumerici.
  subroutine validate_codice_sdi(raw, ok, err_msg)
    character(len=*), intent(in)  :: raw
    logical,          intent(out) :: ok
    character(len=*), intent(out) :: err_msg
    character(len=STR_XS) :: clean
    integer :: i

    ok = .false.
    err_msg = ''
    clean = to_upper_ascii(raw)
    if (len_trim(clean) /= 7) then
      err_msg = 'Il Codice Destinatario SDI deve avere esattamente 7 caratteri alfanumerici.'
      return
    end if
    do i = 1, 7
      if (.not. ((clean(i:i) >= 'A' .and. clean(i:i) <= 'Z') .or. &
                 (clean(i:i) >= '0' .and. clean(i:i) <= '9'))) then
        err_msg = 'Il Codice Destinatario SDI ammette solo lettere e cifre.'
        return
      end if
    end do
    ok = .true.
  end subroutine validate_codice_sdi

  !> Calcola la cifra di controllo GS1 EAN-13 su prefisso di 12 cifre e valida EAN-13 completo.
  pure function compute_ean13_check_digit(prefix12) result(chk)
    character(len=12), intent(in) :: prefix12
    character(len=1) :: chk
    integer :: i, d, s
    s = 0
    do i = 1, 12
      d = iachar(prefix12(i:i)) - iachar('0')
      if (mod(i, 2) == 1) then
        s = s + d
      else
        s = s + d * 3
      end if
    end do
    chk = achar(iachar('0') + mod(10 - mod(s, 10), 10))
  end function compute_ean13_check_digit

  pure logical function validate_ean13(code)
    character(len=*), intent(in) :: code
    integer :: i
    validate_ean13 = .false.
    if (len_trim(code) /= 13) return
    do i = 1, 13
      if (code(i:i) < '0' .or. code(i:i) > '9') return
    end do
    validate_ean13 = (code(13:13) == compute_ean13_check_digit(code(1:12)))
  end function validate_ean13

  !> Formatta un importo in valuta italiana (es. 5.490,00 EUR).
  function format_euro_it(amount) result(res)
    real(wp), intent(in) :: amount
    character(len=32) :: res
    real(wp) :: rounded
    integer(i64) :: total_cents, int_part, frac_part
    character(len=24) :: digits, rev_grouped
    integer :: i, n, g, cnt

    rounded = round_currency(amount)
    total_cents = nint(abs(rounded) * 100.0_wp, kind=i64)
    int_part  = total_cents / 100_i64
    frac_part = mod(total_cents, 100_i64)

    write(digits, '(I0)') int_part
    digits = adjustl(digits)
    n = len_trim(digits)

    rev_grouped = ''
    g = 0
    cnt = 0
    do i = n, 1, -1
      if (cnt > 0 .and. mod(cnt, 3) == 0) then
        g = g + 1
        rev_grouped(g:g) = '.'
      end if
      g = g + 1
      rev_grouped(g:g) = digits(i:i)
      cnt = cnt + 1
    end do

    res = ''
    cnt = 0
    if (rounded < 0.0_wp) then
      cnt = 1
      res(1:1) = '-'
    end if
    do i = g, 1, -1
      cnt = cnt + 1
      res(cnt:cnt) = rev_grouped(i:i)
    end do
    write(res(cnt+1:cnt+10), '(",",I2.2," EUR")') frac_part
  end function format_euro_it

  !> Formatta una data ISO YYYY-MM-DD nel formato italiano DD/MM/YYYY.
  pure function format_date_it(iso_date) result(res)
    character(len=*), intent(in) :: iso_date
    character(len=16) :: res
    if (len_trim(iso_date) >= 10 .and. iso_date(5:5) == '-' .and. iso_date(8:8) == '-') then
      res = iso_date(9:10) // '/' // iso_date(6:7) // '/' // iso_date(1:4)
    else
      res = trim(adjustl(iso_date))
    end if
  end function format_date_it

  !> Neutralizza trigger di formule in celle CSV (=, +, -, @, TAB, CR) per evitare CSV Injection.
  pure function sanitize_csv_cell(raw) result(res)
    character(len=*), intent(in) :: raw
    character(len=len(raw)+2) :: res
    character(len=len(raw)) :: trimmed
    trimmed = adjustl(raw)
    if (len_trim(trimmed) == 0) then
      res = ''
      return
    end if
    if (trimmed(1:1) == '=' .or. trimmed(1:1) == '+' .or. trimmed(1:1) == '-' .or. &
        trimmed(1:1) == '@' .or. iachar(trimmed(1:1)) == 9 .or. iachar(trimmed(1:1)) == 13) then
      res = "'" // trim(trimmed)
    else
      res = trim(trimmed)
    end if
  end function sanitize_csv_cell

  !> Verifica che un URL outbound (connettore REST o OAuth2) non punti a reti locali/interne.
  subroutine validate_external_url(raw_url, ok, err_msg)
    character(len=*), intent(in)  :: raw_url
    logical,          intent(out) :: ok
    character(len=*), intent(out) :: err_msg
    character(len=STR_LG) :: lower, host
    integer :: p_scheme, p_slash, p_colon, a, b, ios

    ok = .false.
    err_msg = ''
    lower = to_lower_ascii(raw_url)
    if (len_trim(lower) < 9) then
      err_msg = 'CPF9201: URL esterno mancante o troppo corto.'
      return
    end if
    if (lower(1:8) /= 'https://') then
      err_msg = 'CPF9202: Ammesso esclusivamente il protocollo cifrato HTTPS.'
      return
    end if

    p_scheme = 9
    p_slash = index(lower(p_scheme:), '/')
    if (p_slash > 0) then
      host = lower(p_scheme : p_scheme + p_slash - 2)
    else
      host = trim(lower(p_scheme:))
    end if

    p_colon = index(host, ':')
    if (p_colon > 0) host = host(1:p_colon-1)

    if (len_trim(host) == 0 .or. trim(host) == 'localhost' .or. trim(host) == '::1' .or. &
        index(host, '.local') > 0 .or. index(host, '.internal') > 0 .or. &
        index(host, '127.') == 1 .or. index(host, '10.') == 1 .or. &
        index(host, '192.168.') == 1 .or. index(host, '169.254.') == 1 .or. &
        index(host, '0.') == 1 .or. index(host, 'fc') == 1 .or. index(host, 'fd') == 1) then
      err_msg = 'CPF9203: Host interno, loopback o metadata cloud non consentito.'
      return
    end if

    ! Controllo intervallo RFC1918 172.16.0.0/12
    b = 0
    if (index(host, '172.') == 1) then
      a = index(host(5:), '.')
      if (a > 1) then
        read(host(5:a + 3), *, iostat=ios) b
        if (ios == 0 .and. b >= 16 .and. b <= 31) then
          err_msg = 'CPF9203: Indirizzo privato 172.16-31.x.x non consentito.'
          return
        end if
      end if
    end if
    a = len_trim(host)
    if (a == 0) return

    ok = .true.
  end subroutine validate_external_url

end module acg_compliance
