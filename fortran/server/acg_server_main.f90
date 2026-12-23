!> Entry point del Server Monolitico Fortran 2018 su Socket IPC nativo (acg-server).
!> Zero webserver HTTP: gestisce Unix Domain Socket e TCP Socket con framing binario anti-DoS.
program acg_server_main
  use, intrinsic :: iso_c_binding
  use acg_kinds
  use acg_models
  use acg_seed
  use acg_protocol
  use acg_audit
  use acg_vault
  use acg_config
  use acg_server_handler
  implicit none

  type(server_config_t)              :: cfg
  type(erp_state_t),    allocatable  :: state
  type(audit_logger_t), allocatable  :: logger
  type(socket_endpoint_t)            :: endpoint
  integer(c_int64_t)                 :: srv_handle, cli_handle
  logical                            :: ok, stop_srv, eof
  character(len=STR_LG)              :: err_msg
  character(len=128)                 :: peer_buf
  character(len=:), allocatable      :: req_payload, resp_payload
  integer(i32)                       :: nbytes, active_connections

  call load_server_config(cfg, ok, err_msg)
  if (.not. ok) then
    write(*, '(A)') trim(err_msg)
    stop 1
  end if

  call validate_socket_addr(cfg%socket_addr, endpoint, ok, err_msg)
  if (.not. ok) then
    write(*, '(A)') trim(err_msg)
    stop 1
  end if

  allocate(state, logger)
  call init_seed_state(state)
  state%system_name = cfg%system_name
  call init_audit_logger(logger, 'data/acg-fortran-audit.log')
  call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, ok, err_msg)
  call append_audit_event(logger, 'SYS_ADMIN', 'INFO', 'SYSTEM', 'localhost', 'SERVER_START', &
    'Avvio acg-server Fortran 2018 su ' // trim(cfg%socket_addr))

  srv_handle = listen_endpoint(endpoint)
  if (srv_handle < 0_c_int64_t) then
    write(*, '(A)') 'CPF8010: Impossibile aprire il socket di ascolto su ' // trim(cfg%socket_addr)
    stop 1
  end if

  call c_acg_install_sigint_handler()
  write(*, '(A)') '==> ACG ERP Server Monolitico (Fortran 2018) attivo su ' // trim(cfg%socket_addr)
  write(*, '(A,I0)') '==> Tetto connessioni simultanee: ', MAX_CONCURRENT_PDL_CONNECTIONS

  active_connections = 0_i32
  stop_srv = .false.
  do while (.not. stop_srv)
    if (c_acg_stop_requested() /= 0_c_int32_t) exit
    peer_buf = ''
    cli_handle = c_acg_sock_accept(srv_handle, peer_buf, 127_c_int32_t)
    if (cli_handle < 0_c_int64_t) then
      if (c_acg_stop_requested() /= 0_c_int32_t) exit
      cycle
    end if

    if (active_connections >= MAX_CONCURRENT_PDL_CONNECTIONS) then
      call send_socket_frame(cli_handle, &
        'STATUS=ERROR|CODE=CPF8016|MSG=CPF8016: Limite massimo connessioni socket raggiunto.', &
        ok, err_msg)
      call c_acg_sock_close(cli_handle)
      cycle
    end if

    active_connections = active_connections + 1_i32
    do
      call recv_socket_frame(cli_handle, req_payload, nbytes, eof, ok, err_msg)
      if (eof) exit
      if (.not. ok) then
        call send_socket_frame(cli_handle, 'STATUS=ERROR|CODE=CPF8015|MSG=' // trim(err_msg), ok, err_msg)
        exit
      end if
      call dispatch_rpc_command(req_payload, trim(peer_buf), cfg, state, logger, resp_payload, stop_srv)
      call send_socket_frame(cli_handle, resp_payload, ok, err_msg)
      if (stop_srv .or. .not. ok) exit
    end do
    call c_acg_sock_close(cli_handle)
    active_connections = active_connections - 1_i32
  end do

  call c_acg_sock_close(srv_handle)
  write(*, '(A)') '==> ACG ERP Server Fortran arrestato correttamente.'
end program acg_server_main
