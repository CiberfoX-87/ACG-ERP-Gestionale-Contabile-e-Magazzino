!> Configurazione del server monolitico Fortran (acg-server) da file .env / .conf
!> e variabili d'ambiente, con politica fail-closed su token PDL e blocco brute-force.
module acg_config
  use acg_kinds
  use acg_crypto
  implicit none
  public

  type :: server_config_t
    character(len=STR_LG) :: socket_addr = DEFAULT_SOCKET_ADDR
    character(len=STR_MD) :: pdl_token = ''
    character(len=STR_MD) :: admin_password = ''
    character(len=STR_MD) :: hmac_key = ''
    character(len=STR_LG) :: vault_path = 'data/acg-vault-fortran.dat'
    character(len=STR_SM) :: system_name = 'ACG ERP SERVER (Fortran 2018)'
    logical               :: allow_insecure_dev = .false.
    integer(i32)          :: failed_admin_attempts = 0_i32
  end type server_config_t

contains

  subroutine load_server_config(cfg, ok, err_msg)
    type(server_config_t), intent(out) :: cfg
    logical,               intent(out) :: ok
    character(len=*),      intent(out) :: err_msg

    character(len=STR_LG) :: env_val
    integer :: val_len, ios

    ok = .false.
    err_msg = ''
    cfg%socket_addr = DEFAULT_SOCKET_ADDR
    cfg%vault_path  = 'data/acg-vault-fortran.dat'
    cfg%system_name = 'ACG ERP SERVER (Fortran 2018)'

    ! Caricamento opzionale da file di configurazione locale dedicato
    call load_kv_file('fortran/server/acg-server.conf', cfg)
    call load_kv_file('.env', cfg)

    ! Override da variabili d'ambiente
    call get_environment_variable('ACG_SOCKET_ADDR', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%socket_addr = trim(env_val)

    call get_environment_variable('ACG_PDL_TOKEN', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%pdl_token = trim(env_val)

    call get_environment_variable('ACG_ADMIN_PASSWORD', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%admin_password = trim(env_val)

    call get_environment_variable('ACG_HMAC_KEY', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%hmac_key = trim(env_val)

    call get_environment_variable('ACG_VAULT_PATH', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%vault_path = trim(env_val)

    call get_environment_variable('ACG_SYSTEM_NAME', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%system_name = trim(strip_control_chars(env_val))

    call get_environment_variable('ACG_ALLOW_INSECURE_DEV', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) then
      cfg%allow_insecure_dev = (to_lower_ascii(env_val) == 'true' .or. trim(env_val) == '1')
    end if

    ! Politica Fail-Closed: richiede token PDL >= 16 caratteri salvo dev esplicito
    if (.not. cfg%allow_insecure_dev) then
      if (len_trim(cfg%pdl_token) < 16) then
        err_msg = 'CPF9100: ACG_PDL_TOKEN obbligatorio (>= 16 caratteri) o ACG_ALLOW_INSECURE_DEV=true.'
        return
      end if
      if (len_trim(cfg%hmac_key) < 32) then
        err_msg = 'CPF9101: ACG_HMAC_KEY obbligatoria (>= 32 byte) in produzione.'
        return
      end if
    else
      if (len_trim(cfg%hmac_key) == 0) then
        cfg%hmac_key = 'ACG-DEV-EPHEMERAL-HMAC-KEY-DO-NOT-USE-IN-PRODUCTION-2026'
      end if
      if (len_trim(cfg%admin_password) == 0) then
        cfg%admin_password = 'ACG-DEV-ADMIN-CHANGE-ME'
      end if
    end if

    ok = .true.
  end subroutine load_server_config

  subroutine load_kv_file(path, cfg)
    character(len=*),      intent(in)    :: path
    type(server_config_t), intent(inout) :: cfg
    integer :: unit_no, ios, eq_pos
    character(len=512) :: line, k, v

    open(newunit=unit_no, file=trim(path), status='old', action='read', iostat=ios)
    if (ios /= 0) return
    do
      read(unit_no, '(A)', iostat=ios) line
      if (ios /= 0) exit
      line = adjustl(line)
      if (len_trim(line) == 0 .or. line(1:1) == '#') cycle
      eq_pos = index(line, '=')
      if (eq_pos <= 1) cycle
      k = to_upper_ascii(line(1:eq_pos-1))
      v = trim(adjustl(line(eq_pos+1:)))
      select case (trim(k))
      case ('ACG_SOCKET_ADDR')
        cfg%socket_addr = trim(v)
      case ('ACG_PDL_TOKEN')
        cfg%pdl_token = trim(v)
      case ('ACG_ADMIN_PASSWORD')
        cfg%admin_password = trim(v)
      case ('ACG_HMAC_KEY')
        cfg%hmac_key = trim(v)
      case ('ACG_VAULT_PATH')
        cfg%vault_path = trim(v)
      case ('ACG_SYSTEM_NAME')
        cfg%system_name = trim(strip_control_chars(v))
      case ('ACG_ALLOW_INSECURE_DEV')
        cfg%allow_insecure_dev = (to_lower_ascii(v) == 'true' .or. trim(v) == '1')
      end select
    end do
    close(unit_no)
  end subroutine load_kv_file

  !> Verifica il token di sessione o password admin a tempo costante con blocco brute-force CPF9108.
  subroutine verify_pdl_or_admin_auth(cfg, provided_tok, require_admin, ok, err_code, err_msg)
    type(server_config_t), intent(inout) :: cfg
    character(len=*),      intent(in)    :: provided_tok
    logical,               intent(in)    :: require_admin
    logical,               intent(out)   :: ok
    character(len=*),      intent(out)   :: err_code, err_msg

    logical :: admin_match, pdl_match

    ok = .false.
    err_code = ''
    err_msg = ''

    if (cfg%failed_admin_attempts >= MAX_ADMIN_LOGIN_ATTEMPTS) then
      err_code = 'CPF9108'
      err_msg  = 'CPF9108: Troppi tentativi di autenticazione falliti; accesso temporaneamente bloccato.'
      return
    end if

    if (require_admin) then
      if (len_trim(provided_tok) == 0) then
        err_code = 'CPF9102'
        err_msg  = 'CPF9102: Autenticazione amministratore richiesta per questa operazione.'
        return
      end if
      admin_match = constant_time_equals(provided_tok, cfg%admin_password)
      pdl_match   = constant_time_equals(provided_tok, cfg%pdl_token)
      if (.not. ((len_trim(cfg%admin_password) > 0 .and. admin_match) .or. &
                 (len_trim(cfg%pdl_token) >= 16 .and. pdl_match))) then
        cfg%failed_admin_attempts = cfg%failed_admin_attempts + 1_i32
        err_code = 'CPF9102'
        err_msg  = 'CPF9102: Token o password amministratore non validi.'
        return
      end if
      cfg%failed_admin_attempts = 0_i32
      ok = .true.
      return
    end if

    if (.not. cfg%allow_insecure_dev .or. len_trim(cfg%pdl_token) > 0) then
      if (.not. constant_time_equals(provided_tok, cfg%pdl_token)) then
        cfg%failed_admin_attempts = cfg%failed_admin_attempts + 1_i32
        err_code = 'CPF9102'
        err_msg  = 'CPF9102: Token di sessione PDL non valido o mancante.'
        return
      end if
    end if

    ok = .true.
  end subroutine verify_pdl_or_admin_auth

end module acg_config
