!> Registro Audit dual-stream (APP e SYS_ADMIN) tamper-evident conforme NIS2 Art. 21
!> con catena crittografica SHA-512 e oscuramento automatico di password/token.
module acg_audit
  use acg_kinds
  use acg_models
  use acg_crypto
  implicit none
  public

  type :: audit_logger_t
    integer(i32)         :: count = 0_i32
    type(audit_record_t) :: records(MAX_AUDIT_LOGS)
    character(len=STR_HASH) :: tip_hash = ''
    character(len=STR_LG)   :: log_file = 'data/acg-fortran-audit.log'
  end type audit_logger_t

contains

  subroutine init_audit_logger(logger, log_path)
    type(audit_logger_t), intent(out) :: logger
    character(len=*),     intent(in)  :: log_path
    logger%count    = 0_i32
    logger%log_file = trim(log_path)
    logger%tip_hash = sha512_hex('ACG-ERP-FORTRAN-GENESIS-AUDIT-CHAIN')
  end subroutine init_audit_logger

  !> Oscura eventuali segreti prima di salvare o mostrare il dettaglio nei log.
  function redact_secrets(raw) result(clean)
    character(len=*), intent(in) :: raw
    character(len=STR_LG) :: clean
    character(len=STR_LG) :: lower
    clean = trim(strip_control_chars(raw))
    lower = to_lower_ascii(clean)
    if (index(lower, 'password=') > 0 .or. index(lower, 'token=') > 0 .or. &
        index(lower, 'apikey=') > 0 .or. index(lower, 'secret=') > 0) then
      clean = '[CONTENUTO OSCURATO PER SICUREZZA NIS2/GDPR]'
    end if
  end function redact_secrets

  !> Aggiunge un evento al registro concatenato SHA-512 (stream APP o SYS_ADMIN).
  subroutine append_audit_event(logger, stream, severity, actor, actor_ip, action, details)
    type(audit_logger_t), intent(inout) :: logger
    character(len=*),     intent(in)    :: stream, severity, actor, actor_ip, action, details
    type(audit_record_t) :: rec
    character(len=1024)  :: payload
    integer(i32) :: i

    rec%seq       = logger%count + 1_i32
    rec%stream    = trim(to_upper_ascii(stream))
    rec%severity  = trim(to_upper_ascii(severity))
    rec%actor     = sanitize_pdl_id(actor, 'SYSTEM')
    rec%actor_ip  = trim(strip_control_chars(actor_ip))
    rec%action    = trim(strip_control_chars(action))
    rec%details   = redact_secrets(details)
    rec%prev_hash = logger%tip_hash

    write(payload, '(I0,"|",A,"|",A,"|",A,"|",A,"|",A,"|",A,"|",A)') &
      rec%seq, trim(rec%stream), trim(rec%severity), trim(rec%actor), &
      trim(rec%actor_ip), trim(rec%action), trim(rec%details), trim(rec%prev_hash)
    rec%chain_hash = sha512_hex(payload)
    logger%tip_hash = rec%chain_hash

    if (logger%count < MAX_AUDIT_LOGS) then
      logger%count = logger%count + 1_i32
      logger%records(logger%count) = rec
    else
      do i = 1_i32, MAX_AUDIT_LOGS - 1_i32
        logger%records(i) = logger%records(i + 1_i32)
      end do
      logger%records(MAX_AUDIT_LOGS) = rec
    end if
  end subroutine append_audit_event

  !> Verifica l'integrita crittografica completa della catena audit in memoria.
  logical function verify_audit_chain(logger)
    type(audit_logger_t), intent(in) :: logger
    character(len=STR_HASH) :: expected_prev, recomputed
    character(len=1024)     :: payload
    integer(i32) :: i

    verify_audit_chain = .true.
    if (logger%count == 0_i32) return

    expected_prev = sha512_hex('ACG-ERP-FORTRAN-GENESIS-AUDIT-CHAIN')
    do i = 1_i32, logger%count
      if (logger%records(i)%prev_hash /= expected_prev) then
        verify_audit_chain = .false.
        return
      end if
      write(payload, '(I0,"|",A,"|",A,"|",A,"|",A,"|",A,"|",A,"|",A)') &
        logger%records(i)%seq, trim(logger%records(i)%stream), trim(logger%records(i)%severity), &
        trim(logger%records(i)%actor), trim(logger%records(i)%actor_ip), &
        trim(logger%records(i)%action), trim(logger%records(i)%details), &
        trim(logger%records(i)%prev_hash)
      recomputed = sha512_hex(payload)
      if (recomputed /= logger%records(i)%chain_hash) then
        verify_audit_chain = .false.
        return
      end if
      expected_prev = recomputed
    end do
  end function verify_audit_chain

end module acg_audit
