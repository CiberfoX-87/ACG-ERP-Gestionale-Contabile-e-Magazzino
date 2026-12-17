!> Persistenza monolitica autonoma su vault locale atomico (0600) con sigillo
!> HMAC-SHA512 quantum-ready e supporto pseudonimizzazione GDPR Art. 17.
module acg_vault
  use acg_kinds
  use acg_models
  use acg_crypto
  use acg_engine
  implicit none
  public

contains

  !> Calcola il blind index HMAC-SHA512 di una Partita IVA o Codice Fiscale.
  function compute_piva_blind_index(hmac_key, raw_piva) result(digest)
    character(len=*), intent(in) :: hmac_key, raw_piva
    character(len=STR_HASH) :: digest
    digest = hmac_sha512_hex(hmac_key, trim(to_upper_ascii(raw_piva)))
  end function compute_piva_blind_index

  !> Salva uno snapshot firmato HMAC-SHA512 del vault ERP su disco con permessi 0600.
  subroutine save_vault_snapshot(vault_path, hmac_key, st, ok, err_msg)
    character(len=*),  intent(in)  :: vault_path, hmac_key
    type(erp_state_t), intent(in)  :: st
    logical,           intent(out) :: ok
    character(len=*),  intent(out) :: err_msg

    type(bilancio_cee_t) :: bil
    type(liquidazione_iva_t) :: iva
    character(len=4096) :: body, full_doc
    character(len=STR_HASH) :: seal

    ok = .false.
    err_msg = ''
    bil = compute_bilancio_cee(st)
    iva = compute_liquidazione_iva(st)

    write(body, '(A,/,A,/,A,/,I0,/,I0,/,I0,/,I0,/,F16.2,/,F16.2,/,F16.2,/,F16.2)') &
      '# ACG-FORTRAN-VAULT-V3', &
      'SYSTEM=' // trim(st%system_name), &
      'COMPANY=' // trim(st%company%ragione_sociale) // '|' // trim(st%company%partita_iva), &
      st%num_entries, st%num_partners, st%num_items, st%num_schedules, &
      bil%totale_attivo, bil%totale_passivo_e_netto, bil%risultato_esercizio, iva%saldo_iva

    seal = hmac_sha512_hex(hmac_key, trim(body))
    full_doc = trim(body) // new_line('a') // 'HMAC_SHA512=' // seal // new_line('a')

    if (.not. write_file_secure(trim(vault_path), trim(full_doc))) then
      err_msg = 'CPF8901: Impossibile salvare il vault locale con permessi 0600.'
      return
    end if
    ok = .true.
  end subroutine save_vault_snapshot

  !> Pseudonimizza deterministically i dati anagrafici di un partner (GDPR Art. 17)
  !> preservando l'integrita contabile decennale ex Art. 2220 C.C.
  subroutine pseudonymize_partner_gdpr(st, partner_id, ok, err_msg)
    type(erp_state_t), intent(inout) :: st
    character(len=*),  intent(in)    :: partner_id
    logical,           intent(out)   :: ok
    character(len=*),  intent(out)   :: err_msg
    integer(i32) :: i
    character(len=STR_HASH) :: digest

    ok = .false.
    err_msg = ''
    do i = 1_i32, st%num_partners
      if (trim(st%partners(i)%id) == trim(partner_id)) then
        digest = sha512_hex('GDPR-ART17|' // trim(st%partners(i)%id) // '|' // &
          trim(st%partners(i)%partita_iva))
        st%partners(i)%ragione_sociale = 'INTERESSATO ANONIMIZZATO [' // digest(1:12) // ']'
        st%partners(i)%indirizzo       = 'DATO RIMOSSO EX ART. 17 GDPR'
        st%partners(i)%citta           = 'ANONIMIZZATO'
        st%partners(i)%pec             = ''
        st%partners(i)%email           = ''
        st%partners(i)%telefono        = ''
        st%partners(i)%iban            = ''
        st%partners(i)%anonymized_gdpr = .true.
        ok = .true.
        return
      end if
    end do
    err_msg = 'CPF4041: Soggetto interessato non trovato in anagrafica.'
  end subroutine pseudonymize_partner_gdpr

end module acg_vault
