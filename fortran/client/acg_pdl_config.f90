!> Gestione configurazione locale sicura del client terminale monolitico PDL Fortran (acg-pdl).
!> Salva il profilo di connessione con permessi ristretti 0600 su POSIX.
module acg_pdl_config
  use acg_kinds
  use acg_crypto
  use acg_protocol
  implicit none
  public

  type :: pdl_config_t
    character(len=STR_LG) :: socket_addr = DEFAULT_SOCKET_ADDR
    character(len=STR_XS) :: workstation_id = 'PDL-FORT01'
    character(len=STR_XS) :: user_id = 'CONTAB01'
    character(len=STR_MD) :: auth_token = ''
    character(len=STR_LG) :: config_path = 'fortran/client/pdl-config.conf'
  end type pdl_config_t

contains

  subroutine load_pdl_config(cfg)
    type(pdl_config_t), intent(out) :: cfg
    integer :: unit_no, ios, eq_pos
    character(len=512) :: line, k, v, env_val
    integer :: val_len

    cfg%socket_addr    = DEFAULT_SOCKET_ADDR
    cfg%workstation_id = 'PDL-FORT01'
    cfg%user_id        = 'CONTAB01'
    cfg%auth_token     = ''

    open(newunit=unit_no, file=trim(cfg%config_path), status='old', action='read', iostat=ios)
    if (ios == 0) then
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
        case ('SOCKET_ADDR')
          cfg%socket_addr = trim(v)
        case ('WORKSTATION_ID')
          cfg%workstation_id = sanitize_pdl_id(v, 'PDL-FORT01')
        case ('USER_ID')
          cfg%user_id = sanitize_pdl_id(v, 'CONTAB01')
        case ('AUTH_TOKEN')
          cfg%auth_token = trim(strip_control_chars(v))
        end select
      end do
      close(unit_no)
    end if

    call get_environment_variable('ACG_SOCKET_ADDR', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%socket_addr = trim(env_val)
    call get_environment_variable('ACG_PDL_TOKEN', env_val, val_len, ios)
    if (ios == 0 .and. val_len > 0) cfg%auth_token = trim(env_val)
  end subroutine load_pdl_config

  logical function save_pdl_config(cfg)
    type(pdl_config_t), intent(in) :: cfg
    character(len=1024) :: body
    character(len=1)    :: lf
    lf = new_line('a')
    body = '# Profilo Client Terminale Monolitico PDL Fortran (permessi 0600)' // lf // &
           'SOCKET_ADDR=' // trim(cfg%socket_addr) // lf // &
           'WORKSTATION_ID=' // trim(sanitize_pdl_id(cfg%workstation_id, 'PDL-FORT01')) // lf // &
           'USER_ID=' // trim(sanitize_pdl_id(cfg%user_id, 'CONTAB01')) // lf // &
           'AUTH_TOKEN=' // trim(strip_control_chars(cfg%auth_token)) // lf
    save_pdl_config = write_file_secure(trim(cfg%config_path), trim(body))
  end function save_pdl_config

end module acg_pdl_config
