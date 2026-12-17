!> Dispatcher RPC e regole di business del Server Monolitico Fortran 2018 (acg-server).
module acg_server_handler
  use, intrinsic :: iso_c_binding
  use acg_kinds
  use acg_models
  use acg_compliance
  use acg_engine
  use acg_sdi_ddt_pdf
  use acg_seed
  use acg_protocol
  use acg_audit
  use acg_vault
  use acg_config
  implicit none
  public

contains

  !> Elabora una richiesta RPC ricevuta sul socket nativo e produce la risposta testuale incorniciata.
  subroutine dispatch_rpc_command(envelope, peer_ip, cfg, state, logger, resp_out, stop_server)
    character(len=*),              intent(in)    :: envelope, peer_ip
    type(server_config_t),         intent(inout) :: cfg
    type(erp_state_t),             intent(inout) :: state
    type(audit_logger_t),          intent(inout) :: logger
    character(len=:), allocatable, intent(out)   :: resp_out
    logical,                       intent(out)   :: stop_server

    character(len=:), allocatable :: op, ws, usr, tok, arg, doc_payload
    logical :: auth_ok, op_ok, chain_ok
    character(len=STR_XS) :: auth_code, clean_ws, clean_usr
    character(len=STR_LG) :: auth_msg, err_msg
    type(bilancio_cee_t) :: bil
    type(liquidazione_iva_t) :: iva
    type(ddt_record_t) :: new_ddt
    type(invoice_record_t) :: new_inv
    integer(i32) :: imp_cnt, rej_cnt, i, pdf_len
    real(wp) :: cash_liq, rec_open, pay_open
    character(len=4096) :: summary

    stop_server = .false.
    op  = to_upper_ascii(extract_rpc_field(envelope, 'OP'))
    ws  = extract_rpc_field(envelope, 'WS')
    usr = extract_rpc_field(envelope, 'USR')
    tok = extract_rpc_field(envelope, 'TOK')
    arg = extract_rpc_field(envelope, 'ARG')

    clean_ws  = sanitize_pdl_id(ws, 'PDL-0001')
    clean_usr = sanitize_pdl_id(usr, 'CONTAB01')

    if (op == 'PING') then
      resp_out = 'STATUS=PONG|ENGINE=fortran-2018-monolith|VERSION=' // ACG_VERSION // &
                 '|SYSTEM=' // trim(state%system_name) // &
                 '|TRANSPORT=' // trim(cfg%socket_addr)
      return
    end if

    ! Autenticazione obbligatoria prima di qualsiasi operazione contabile o amministrativa
    call verify_pdl_or_admin_auth(cfg, tok, &
      require_admin=(op == 'RESET_SYSTEM' .or. op == 'SET_SYSTEM_NAME' .or. op == 'SHUTDOWN'), &
      ok=auth_ok, err_code=auth_code, err_msg=auth_msg)
    if (.not. auth_ok) then
      call append_audit_event(logger, 'SYS_ADMIN', 'WARN', clean_usr, peer_ip, &
        'AUTH_DENIED_' // op, auth_msg)
      resp_out = 'STATUS=ERROR|CODE=' // trim(auth_code) // '|MSG=' // trim(auth_msg)
      return
    end if

    select case (op)
    case ('GET_STATE', 'GET_SUMMARY')
      bil = compute_bilancio_cee(state)
      iva = compute_liquidazione_iva(state, '2026-11')
      call compute_kpi_totals(state, cash_liq, rec_open, pay_open)
      write(summary, '("SYS=",A,"|DITTA=",A,"|PIVA=",A,"|ENTRIES=",I0,"|PARTNERS=",I0,' // &
        '"|ITEMS=",I0,"|SCHEDS=",I0,"|LIQ=",A,"|CRED=",A,"|DEB=",A,"|RIC=",A,"|COST=",A,' // &
        '"|UTILE=",A,"|IVA=",A,"|QUAD=",L1,"|NIS2=",I0,"|GDPR=",I0)') &
        trim(state%system_name), trim(state%company%ragione_sociale), trim(state%company%partita_iva), &
        state%num_entries, state%num_partners, state%num_items, state%num_schedules, &
        trim(format_euro_it(cash_liq)), trim(format_euro_it(rec_open)), trim(format_euro_it(pay_open)), &
        trim(format_euro_it(bil%valore_produzione)), trim(format_euro_it(bil%costi_produzione)), &
        trim(format_euro_it(bil%risultato_esercizio)), trim(format_euro_it(iva%saldo_iva)), &
        bil%quadratura, state%compliance%nis2_score, state%compliance%gdpr_score
      call append_audit_event(logger, 'APP', 'INFO', clean_usr, peer_ip, 'GET_STATE', &
        'Sincronizzazione sessione PDL ' // trim(clean_ws))
      resp_out = 'STATUS=OK|CODE=CPC0001|MSG=CPC0001: Sessione Fortran sincronizzata.|' // trim(summary)

    case ('SETTLE_SCHED')
      call settle_schedule_item(state, arg, REFERENCE_TODAY, op_ok, err_msg)
      if (op_ok) then
        call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
        call append_audit_event(logger, 'APP', 'INFO', clean_usr, peer_ip, 'SETTLE_SCHED', &
          'Saldo scadenza ' // trim(arg))
        resp_out = 'STATUS=OK|CODE=CPC0200|MSG=CPC0200: Scadenza saldata in Partita Doppia.'
      else
        resp_out = 'STATUS=ERROR|CODE=CPF4090|MSG=' // trim(err_msg)
      end if

    case ('LOAD_AUTOPARTS')
      call load_autoparts_scenario(state)
      call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
      call append_audit_event(logger, 'APP', 'INFO', clean_usr, peer_ip, 'LOAD_AUTOPARTS', &
        'Caricato catalogo simulazione Autoricambi Italia')
      resp_out = 'STATUS=OK|CODE=CPC0300|MSG=CPC0300: Catalogo Autoricambi Italia caricato (' // &
                 trim(state%company%ragione_sociale) // ').'

    case ('IMPORT_CSV')
      call csv_stream_import_items(state, arg, ';', 1, 2, 3, 4, imp_cnt, rej_cnt, op_ok, err_msg)
      if (op_ok) then
        call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
        write(summary, '("CPC0400: Importati ",I0," articoli da CSV streaming (scartati ",I0,").")') &
          imp_cnt, rej_cnt
        call append_audit_event(logger, 'APP', 'INFO', clean_usr, peer_ip, 'IMPORT_CSV', summary)
        resp_out = 'STATUS=OK|CODE=CPC0400|MSG=' // trim(summary)
      else
        resp_out = 'STATUS=ERROR|CODE=CPF9112|MSG=' // trim(err_msg)
      end if

    case ('SET_SYSTEM_NAME')
      if (len_trim(arg) < 2) then
        resp_out = 'STATUS=ERROR|CODE=CPF9103|MSG=CPF9103: Specificare nuovo nome sistema.'
      else
        state%system_name = trim(strip_control_chars(arg))
        call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
        call append_audit_event(logger, 'SYS_ADMIN', 'INFO', clean_usr, peer_ip, 'SET_SYSTEM_NAME', &
          'Sistema rinominato in ' // trim(state%system_name))
        resp_out = 'STATUS=OK|CODE=CPC0901|MSG=CPC0901: Nome sistema aggiornato a ' // &
                   trim(state%system_name)
      end if

    case ('CHECK_NIS2_GDPR')
      chain_ok = verify_audit_chain(logger)
      state%compliance%audit_chain_valid = chain_ok
      write(summary, '("NIS2=",I0,"/100|GDPR=",I0,"/100|CHAIN=",L1,"|PQC=HMAC-SHA512+GPG-AES256")') &
        state%compliance%nis2_score, state%compliance%gdpr_score, chain_ok
      resp_out = 'STATUS=OK|CODE=CPC0500|MSG=CPC0500: Verifica NIS2/GDPR completata.|' // trim(summary)

    case ('LIST_AUDIT')
      write(summary, '("AUDIT_COUNT=",I0,"|TIP=",A)') logger%count, logger%tip_hash(1:16)
      do i = max(1_i32, logger%count - 2_i32), logger%count
        summary = trim(summary) // ' ; [' // trim(logger%records(i)%stream) // '] ' // &
                  trim(logger%records(i)%action) // ' (' // trim(logger%records(i)%actor_ip) // ')'
      end do
      resp_out = 'STATUS=OK|CODE=CPC0600|MSG=' // trim(summary)

    case ('CREATE_DDT')
      call create_ddt_record(state, 'DDT-2026-001', REFERENCE_TODAY, 'p-cli-1', 'wh-1', &
        'Fornitura barre acciaio C45', 2.0_wp, 65.0_wp, new_ddt, op_ok, err_msg)
      if (op_ok) then
        call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
        call append_audit_event(logger, 'APP', 'INFO', clean_usr, peer_ip, 'CREATE_DDT', &
          'Creato DDT ' // trim(new_ddt%id))
        resp_out = 'STATUS=OK|CODE=CPC0610|MSG=CPC0610: DDT registrato.|DDT_ID=' // trim(new_ddt%id)
      else
        resp_out = 'STATUS=ERROR|CODE=CPF4107|MSG=' // trim(err_msg)
      end if

    case ('CONVERT_DDT')
      call convert_ddt_to_invoice(state, arg, 'FV-2026-TD24', REFERENCE_TODAY, new_inv, op_ok, err_msg)
      if (op_ok) then
        call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
        call append_audit_event(logger, 'APP', 'INFO', clean_usr, peer_ip, 'CONVERT_DDT', &
          'Convertito DDT ' // trim(arg) // ' in ' // trim(new_inv%id))
        resp_out = 'STATUS=OK|CODE=CPC0611|MSG=CPC0611: DDT convertito in fattura TD24.|INV_ID=' // trim(new_inv%id)
      else
        resp_out = 'STATUS=ERROR|CODE=CPF4042|MSG=' // trim(err_msg)
      end if

    case ('GEN_XML')
      if (state%num_invoices < 1_i32) then
        resp_out = 'STATUS=ERROR|CODE=CPF4043|MSG=CPF4043: Nessuna fattura disponibile per export XML.'
      else
        call generate_fatturapa_xml(state, state%invoices(state%num_invoices), doc_payload, op_ok, err_msg)
        if (op_ok) then
          resp_out = 'STATUS=OK|CODE=CPC0620|MSG=CPC0620: XML FatturaPA v1.2.2 generato.|XML=' // trim(doc_payload)
        else
          resp_out = 'STATUS=ERROR|CODE=CPF4041|MSG=' // trim(err_msg)
        end if
      end if

    case ('GEN_PDF')
      call generate_bilancio_pdf_bytes(state, doc_payload, pdf_len)
      call append_audit_event(logger, 'APP', 'INFO', clean_usr, peer_ip, 'GEN_PDF', &
        'Generato PDF 1.4 Bilancio CEE nativo')
      write(summary, '("CPC0630: Documento PDF-1.4 nativo generato (",I0," byte).")') pdf_len
      resp_out = 'STATUS=OK|CODE=CPC0630|MSG=' // trim(summary) // '|PDF_BYTES=' // trim(summary)

    case ('GDPR_EXPORT')
      call gdpr_export_partner_json(state, arg, doc_payload, op_ok, err_msg)
      if (op_ok) then
        call append_audit_event(logger, 'SYS_ADMIN', 'INFO', clean_usr, peer_ip, 'GDPR_EXPORT', &
          'Esportazione portabilita GDPR Art. 20 per ' // trim(arg))
        resp_out = 'STATUS=OK|CODE=CPC0715|MSG=CPC0715: Export GDPR completato.|DATA=' // trim(doc_payload)
      else
        resp_out = 'STATUS=ERROR|CODE=CPF4041|MSG=' // trim(err_msg)
      end if

    case ('GDPR_ANON')
      call gdpr_pseudonymize_partner(state, arg, op_ok, err_msg)
      if (op_ok) then
        call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
        call append_audit_event(logger, 'SYS_ADMIN', 'WARN', clean_usr, peer_ip, 'GDPR_ANON', &
          'Pseudonimizzazione GDPR Art. 17 per ' // trim(arg))
        resp_out = 'STATUS=OK|CODE=CPC0717|MSG=CPC0717: Soggetto pseudonimizzato ai sensi Art. 17 GDPR.'
      else
        resp_out = 'STATUS=ERROR|CODE=CPF4041|MSG=' // trim(err_msg)
      end if

    case ('RESET_SYSTEM')
      call init_seed_state(state)
      state%system_name = cfg%system_name
      call save_vault_snapshot(cfg%vault_path, cfg%hmac_key, state, op_ok, err_msg)
      call append_audit_event(logger, 'SYS_ADMIN', 'WARN', clean_usr, peer_ip, 'RESET_SYSTEM', &
        'Ripristino archivi iniziali eseguito da postazione ' // trim(clean_ws))
      resp_out = 'STATUS=OK|CODE=CPC0999|MSG=CPC0999: Archivi server Fortran ripristinati ai saldi iniziali.'

    case ('SHUTDOWN')
      call append_audit_event(logger, 'SYS_ADMIN', 'WARN', clean_usr, peer_ip, 'SHUTDOWN', &
        'Arresto controllato server richiesto da ' // trim(clean_ws))
      resp_out = 'STATUS=OK|CODE=CPC0990|MSG=CPC0990: Arresto server monolitico avviato.'
      stop_server = .true.

    case default
      resp_out = 'STATUS=ERROR|CODE=CPF8001|MSG=CPF8001: Comando socket RPC non riconosciuto (' // op // ').'
    end select
  end subroutine dispatch_rpc_command

  subroutine compute_kpi_totals(st, cash_liq, rec_open, pay_open)
    type(erp_state_t), intent(in)  :: st
    real(wp),          intent(out) :: cash_liq, rec_open, pay_open
    type(account_balance_t) :: bals(MAX_ACCOUNTS)
    integer(i32) :: i

    call compute_account_balances(st, bals)
    cash_liq = 0.0_wp
    do i = 1_i32, st%num_accounts
      if (trim(bals(i)%acc%code) == '1010' .or. trim(bals(i)%acc%code) == '1020') then
        cash_liq = cash_liq + bals(i)%balance
      end if
    end do

    rec_open = 0.0_wp
    pay_open = 0.0_wp
    do i = 1_i32, st%num_schedules
      if (len_trim(st%schedules(i)%paid_date) == 0) then
        if (trim(st%schedules(i)%direction) == 'ATTIVA') then
          rec_open = rec_open + st%schedules(i)%amount
        else
          pay_open = pay_open + st%schedules(i)%amount
        end if
      end if
    end do
  end subroutine compute_kpi_totals

end module acg_server_handler
