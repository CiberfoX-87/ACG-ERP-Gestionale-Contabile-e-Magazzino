!> Client Terminale Monolitico PDL Fortran 2018 (acg-pdl).
!> Comunica direttamente via Socket IPC binario con acg-server senza HTTP/browser,
!> con navigazione gerarchica a massimo 4 voci per schermata e supporto F1-F12.
program acg_client_main
  use, intrinsic :: iso_c_binding
  use acg_kinds
  use acg_models
  use acg_seed
  use acg_protocol
  use acg_menu_tree
  use acg_pdl_config
  use acg_tui
  implicit none

  type(pdl_config_t)      :: cfg
  type(socket_endpoint_t) :: endpoint
  type(erp_state_t), allocatable :: local_state
  type(menu_node_t)       :: cur_node
  integer(c_int64_t)      :: sock_handle
  logical                 :: ok, eof, is_err, running, smoke_mode
  character(len=STR_LG)   :: err_msg, status_msg, arg_buf, cmd_line
  character(len=STR_XS)   :: active_view
  integer(i32)            :: active_menu, nbytes, sel_num, next_menu, ios
  character(len=:), allocatable :: req_env, resp_env
  integer :: i, argc

  call load_pdl_config(cfg)
  smoke_mode = .false.

  argc = command_argument_count()
  do i = 1, argc
    call get_command_argument(i, arg_buf)
    if (index(arg_buf, '--socket=') == 1) then
      cfg%socket_addr = trim(arg_buf(10:))
    else if (index(arg_buf, '--ws=') == 1) then
      cfg%workstation_id = sanitize_pdl_id(arg_buf(6:), 'PDL-FORT01')
    else if (index(arg_buf, '--user=') == 1) then
      cfg%user_id = sanitize_pdl_id(arg_buf(8:), 'CONTAB01')
    else if (index(arg_buf, '--token=') == 1) then
      cfg%auth_token = trim(arg_buf(9:))
    else if (trim(arg_buf) == '--smoke-test') then
      smoke_mode = .true.
    end if
  end do

  call validate_socket_addr(cfg%socket_addr, endpoint, ok, err_msg)
  if (.not. ok) then
    write(*, '(A)') trim(err_msg)
    stop 1
  end if

  allocate(local_state)
  call init_seed_state(local_state)
  sock_handle = connect_endpoint(endpoint)
  if (sock_handle < 0_c_int64_t) then
    write(*, '(A)') 'CPF8002: Server Socket non raggiungibile su ' // trim(cfg%socket_addr) // &
      '. Avviare prima acg-server oppure usare --smoke-test in modalita locale.'
    if (.not. smoke_mode) stop 1
    status_msg = 'Modalita offline dimostrativa attiva (server socket non connesso).'
    is_err = .false.
  else
    req_env = build_rpc_envelope('PING', cfg%workstation_id, cfg%user_id, cfg%auth_token, '')
    call send_socket_frame(sock_handle, req_env, ok, err_msg)
    if (ok) call recv_socket_frame(sock_handle, resp_env, nbytes, eof, ok, err_msg)
    if (.not. ok) then
      write(*, '(A)') trim(err_msg)
      call c_acg_sock_close(sock_handle)
      stop 1
    end if
    status_msg = 'CPC0001: Connesso a ' // trim(extract_rpc_field(resp_env, 'SYSTEM')) // &
                 ' (' // trim(cfg%socket_addr) // ')'
    is_err = .false.
  end if

  if (smoke_mode) then
    call render_menu_screen(MENU_MAIN, local_state, cfg%workstation_id, cfg%user_id, status_msg, is_err)
    write(*, *)
    if (sock_handle >= 0_c_int64_t) call c_acg_sock_close(sock_handle)
    stop 0
  end if

  active_menu = MENU_MAIN
  active_view = 'MENU'
  running = .true.

  do while (running)
    select case (trim(active_view))
    case ('MENU')
      call render_menu_screen(active_menu, local_state, cfg%workstation_id, cfg%user_id, status_msg, is_err)
    case ('PRIMA_NOTA')
      call render_prima_nota(local_state, cfg%workstation_id, cfg%user_id, status_msg, is_err)
    case ('BILANCIO')
      call render_bilancio_iva(local_state, cfg%workstation_id, cfg%user_id, status_msg, is_err)
    case ('MAGAZZINO')
      call render_magazzino(local_state, cfg%workstation_id, cfg%user_id, status_msg, is_err)
    case ('SCADENZARIO')
      call render_scadenzario(local_state, cfg%workstation_id, cfg%user_id, status_msg, is_err)
    end select

    read(*, '(A)', iostat=ios) cmd_line
    if (ios /= 0) exit
    cmd_line = to_upper_ascii(cmd_line)
    is_err = .false.

    if (len_trim(cmd_line) == 0) cycle
    if (trim(cmd_line) == 'EXIT' .or. trim(cmd_line) == 'QUIT' .or. trim(cmd_line) == 'SIGNOFF') then
      running = .false.
      cycle
    end if

    ! Tasti funzione F1-F12 testuali
    select case (trim(cmd_line))
    case ('F1', 'HELP')
      call render_help_screen()
      status_msg = 'Guida tasti funzione F1-F12 visualizzata.'
      cycle
    case ('F3')
      active_view = 'MENU'
      active_menu = MENU_MAIN
      status_msg = 'CPC0001: Ritorno al Menu Principale (ACG000M).'
      cycle
    case ('F12', 'BACK')
      if (trim(active_view) /= 'MENU') then
        active_view = 'MENU'
      else
        cur_node = get_menu_node(active_menu)
        if (cur_node%parent_id > 0_i32) active_menu = cur_node%parent_id
      end if
      status_msg = 'CPC0002: Ritorno alla schermata precedente.'
      cycle
    case ('F2')
      cmd_line = 'WRKLOG'
    case ('F5')
      cmd_line = 'REFRESH'
    case ('F6')
      cmd_line = 'WRKPNT'
    case ('F8')
      cmd_line = 'WRKMAG'
    case ('F9')
      cmd_line = 'SIMAUTO'
    case ('F10')
      cmd_line = 'NIS2'
    case ('F11')
      cmd_line = 'DSPBIL'
    end select

    ! Risoluzione numerica contestuale 1..4 dentro il menu attivo
    if (trim(active_view) == 'MENU' .and. len_trim(cmd_line) == 1 .and. &
        cmd_line(1:1) >= '1' .and. cmd_line(1:1) <= '4') then
      read(cmd_line(1:1), *) sel_num
      cur_node = get_menu_node(active_menu)
      if (sel_num > cur_node%option_count) then
        status_msg = 'CPF0006: Opzione non presente nel sottomenu corrente (max 1-' // &
                     achar(iachar('0') + cur_node%option_count) // ').'
        is_err = .true.
        cycle
      end if
      if (cur_node%options(sel_num)%target_menu > 0_i32) then
        active_menu = cur_node%options(sel_num)%target_menu
        status_msg = 'Aperto sottomenu: ' // trim(cur_node%options(sel_num)%label)
        cycle
      else
        cmd_line = cur_node%options(sel_num)%action_cmd
      end if
    end if

    ! Risoluzione scorciatoie GO *
    next_menu = resolve_submenu_command(cmd_line)
    if (next_menu > 0_i32) then
      active_view = 'MENU'
      active_menu = next_menu
      status_msg = 'Spostamento in ' // trim(get_menu_breadcrumb(active_menu))
      cycle
    end if

    ! Esecuzione comandi operativi locali/RPC socket
    select case (trim(cmd_line))
    case ('WRKPNT', 'ADDJRN')
      active_view = 'PRIMA_NOTA'
      status_msg = 'Visualizzazione Prima Nota Partita Doppia.'
    case ('DSPBIL', 'DSPPDC')
      active_view = 'BILANCIO'
      status_msg = 'Bilancio CEE Art. 2424/2425 e Liquidazione IVA.'
    case ('WRKMAG', 'WRKBAR')
      active_view = 'MAGAZZINO'
      status_msg = 'Elenco articoli di magazzino OIC 13 e codici EAN-13.'
    case ('WRKSCA')
      active_view = 'SCADENZARIO'
      status_msg = 'Scadenzario partite attive e passive.'
    case ('SIMAUTO')
      call sync_rpc('LOAD_AUTOPARTS', '')
    case ('NIS2')
      call sync_rpc('CHECK_NIS2_GDPR', '')
    case ('WRKLOG')
      call sync_rpc('LIST_AUDIT', '')
    case ('REFRESH')
      call sync_rpc('GET_STATE', '')
    case ('RSTLIB')
      call sync_rpc('RESET_SYSTEM', '')
    case ('SIGNON')
      running = .false.
    case default
      status_msg = 'CPF0007: Comando non riconosciuto (' // trim(cmd_line) // '). Digitare F1.'
      is_err = .true.
    end select
  end do

  if (sock_handle >= 0_c_int64_t) call c_acg_sock_close(sock_handle)

contains

  subroutine sync_rpc(op_name, arg_str)
    character(len=*), intent(in) :: op_name, arg_str
    if (sock_handle < 0_c_int64_t) then
      status_msg = 'CPF8002: Nessuna connessione socket attiva.'
      is_err = .true.
      return
    end if
    req_env = build_rpc_envelope(op_name, cfg%workstation_id, cfg%user_id, cfg%auth_token, arg_str)
    call send_socket_frame(sock_handle, req_env, ok, err_msg)
    if (ok) call recv_socket_frame(sock_handle, resp_env, nbytes, eof, ok, err_msg)
    if (.not. ok) then
      status_msg = err_msg
      is_err = .true.
      return
    end if
    if (trim(extract_rpc_field(resp_env, 'STATUS')) == 'ERROR') then
      status_msg = extract_rpc_field(resp_env, 'MSG')
      is_err = .true.
    else
      status_msg = extract_rpc_field(resp_env, 'MSG')
      is_err = .false.
      if (trim(op_name) == 'LOAD_AUTOPARTS') call load_autoparts_scenario(local_state)
      if (trim(op_name) == 'RESET_SYSTEM') call init_seed_state(local_state)
    end if
  end subroutine sync_rpc

end program acg_client_main
