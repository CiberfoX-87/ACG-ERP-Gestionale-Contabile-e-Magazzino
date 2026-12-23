!> Dati iniziali deterministici (seed) per Officine Meccaniche Rossi S.r.l.
!> Popola Piano dei Conti CEE, 6 anagrafiche partner, 6 articoli, 11 scritture e 7 scadenze.
module acg_seed
  use acg_kinds
  use acg_models
  implicit none
  public

contains

  subroutine add_account(st, code, name, sec, cee)
    type(erp_state_t), intent(inout) :: st
    character(len=*),  intent(in)    :: code, name, cee
    integer(i32),      intent(in)    :: sec
    integer(i32) :: n
    st%num_accounts = st%num_accounts + 1_i32
    n = st%num_accounts
    st%accounts(n)%code     = code
    st%accounts(n)%name     = name
    st%accounts(n)%section  = sec
    st%accounts(n)%cee_code = cee
  end subroutine add_account

  subroutine init_seed_state(st)
    type(erp_state_t), intent(out) :: st

    st%system_name = 'ACG ERP SERVER (Fortran 2018)'
    st%autoparts_loaded = .false.

    st%company%ragione_sociale = 'Officine Meccaniche Rossi S.r.l.'
    st%company%partita_iva     = '04582910156'
    st%company%codice_fiscale  = '04582910156'
    st%company%codice_ateco    = '25.62.00 - Lavorazioni di meccanica generale'
    st%company%regime_contabile = 'Ordinario (Art. 2424-2425 C.C.)'
    st%company%indirizzo       = "Via dell'Industria 42, 20099 Sesto San Giovanni (MI)"

    ! Banche d'appoggio multiple
    st%num_banks = 2_i32
    st%banks(1) = bank_account_t('bnk-1', 'Intesa Sanpaolo S.p.A.', &
      'IT60X0306909500100000012345', '03069', '09500', 'BCITITMM', .true.)
    st%banks(2) = bank_account_t('bnk-2', 'UniCredit S.p.A. (Anticipi Ri.Ba.)', &
      'IT44Y0200801600000101239911', '02008', '01600', 'UNCRITM1', .false.)

    ! Piano dei Conti CEE (20 conti)
    st%num_accounts = 0_i32
    call add_account(st, '1010', 'Cassa Contanti', SEC_ATTIVO, 'SP C.IV.3')
    call add_account(st, '1020', 'Banca c/c Ordinario', SEC_ATTIVO, 'SP C.IV.1')
    call add_account(st, '1100', 'Crediti v/Clienti', SEC_ATTIVO, 'SP C.II.1')
    call add_account(st, '1150', 'Erario c/IVA a Credito', SEC_ATTIVO, 'SP C.II.5-bis')
    call add_account(st, '1200', 'Rimanenze Materie Prime e Merci', SEC_ATTIVO, 'SP C.I.1')
    call add_account(st, '1310', 'Impianti e Macchinari', SEC_ATTIVO, 'SP B.II.2')
    call add_account(st, '2010', 'Debiti v/Fornitori', SEC_PASSIVO, 'SP D.7')
    call add_account(st, '2150', 'Erario c/IVA a Debito', SEC_PASSIVO, 'SP D.12')
    call add_account(st, '2160', 'Erario c/Ritenute da Versare (1040)', SEC_PASSIVO, 'SP D.12')
    call add_account(st, '2210', 'Debiti v/Istituti Previdenziali', SEC_PASSIVO, 'SP D.13')
    call add_account(st, '3010', 'Capitale Sociale', SEC_PATRIMONIO_NETTO, 'SP A.I')
    call add_account(st, '3020', 'Riserva Legale', SEC_PATRIMONIO_NETTO, 'SP A.IV')
    call add_account(st, '3030', 'Utili Portati a Nuovo', SEC_PATRIMONIO_NETTO, 'SP A.VIII')
    call add_account(st, '4010', 'Ricavi delle Vendite e Prestazioni', SEC_RICAVI, 'CE A.1')
    call add_account(st, '4050', 'Altri Ricavi e Proventi', SEC_RICAVI, 'CE A.5')
    call add_account(st, '5010', 'Acquisto Materie Prime e Merci', SEC_COSTI, 'CE B.6')
    call add_account(st, '5020', 'Costi per Servizi e Consulenze', SEC_COSTI, 'CE B.7')
    call add_account(st, '5030', 'Godimento Beni di Terzi (Locazioni)', SEC_COSTI, 'CE B.8')
    call add_account(st, '5040', 'Salari, Stipendi e Oneri Sociali', SEC_COSTI, 'CE B.9')
    call add_account(st, '5090', 'Oneri Diversi di Gestione', SEC_COSTI, 'CE B.14')

    ! Anagrafiche Fornitori e Clienti (6 soggetti)
    st%num_partners = 6_i32
    st%partners(1) = partner_t('p-for-1', 'FORNITORE', 'Acciaierie Padane S.p.A.', &
      '08291430968', '08291430968', 'M5UXCR1', 'amm@pec.acciaieriepadane.it', &
      'IT60X0542811101000000123456', 'Via Brescia 118', 'Brescia', 'BS', 'BB_30GG_DFFM', &
      'ordini@acciaieriepadane.it', '030 4829100', .false.)
    st%partners(2) = partner_t('p-for-2', 'FORNITORE', 'Utensileria Bresciana S.r.l.', &
      '10948270011', '10948270011', 'USAL8PV', 'utensileria.bs@legalmail.it', &
      'IT12A0306911200100000009812', 'Viale Europa 19', 'Concesio', 'BS', 'RIBA_30GG', &
      'vendite@utensileriabresciana.it', '030 2751944', .false.)
    st%partners(3) = partner_t('p-for-3', 'FORNITORE', 'Studio Commerciale Conti & Associati', &
      '03175420375', '03175420375', 'SUBM70N', 'studioconti@odcec.pec.it', &
      'IT44Y0200801600000101239911', 'Corso Porta Nuova 14', 'Milano', 'MI', 'BB_30GG', &
      'segreteria@studioconti.mi.it', '02 58301290', .false.)
    st%partners(4) = partner_t('p-cli-1', 'CLIENTE', 'Meccanica Emiliana S.r.l.', &
      '06728190486', '06728190486', 'KRRH6B9', 'fatture@pec.meccanicaemiliana.it', &
      '', 'Via Emilia Est 840', 'Modena', 'MO', 'BB_30GG_DFFM', &
      'acquisti@meccanicaemiliana.it', '059 338120', .false.)
    st%partners(5) = partner_t('p-cli-2', 'CLIENTE', 'Gruppo Industriale Veneto S.p.A.', &
      '02468130154', '02468130154', 'T04ZHR3', 'contabilita@pec.gruppoveneto.it', &
      '', 'Zona Industriale Nord 7', 'Padova', 'PD', 'BB_60GG_DFFM', &
      'fornitori@gruppoveneto.it', '049 8024111', .false.)
    st%partners(6) = partner_t('p-cli-3', 'CLIENTE', 'Officine Torinesi S.r.l.', &
      '01234567897', '01234567897', '0000000', 'amm.officinetorinesi@pec.it', &
      '', 'Corso Marche 28', 'Torino', 'TO', 'RIBA_30GG', &
      'amministrazione@officinetorinesi.it', '011 7749200', .false.)

    ! Articoli di Magazzino OIC 13 (6 articoli)
    st%num_items = 6_i32
    st%items(1) = warehouse_item_t('wh-1', 'ACC-C45-40', 'Barra Tonda Acciaio C45 D40mm', &
      'Materie Prime', 'PZ', 140.0_wp, 40.0_wp, 34.50_wp, 22_i32, 'Corsia A - Scaffale 02', &
      '8012345000012', 'OEM-C45-40')
    st%items(2) = warehouse_item_t('wh-2', 'LAM-INOX-304', 'Lamiera Inox AISI 304 Sp. 3mm', &
      'Materie Prime', 'PZ', 18.0_wp, 25.0_wp, 112.00_wp, 22_i32, 'Corsia A - Rastrelliera 01', &
      '8012345000029', 'OEM-304-03')
    st%items(3) = warehouse_item_t('wh-3', 'UT-FRESA-12', 'Fresa Integrale Metallo Duro D12', &
      'Utensileria CNC', 'PZ', 32.0_wp, 15.0_wp, 48.00_wp, 22_i32, 'Armadio Utensili B2', &
      '8012345000036', 'OEM-FR12')
    st%items(4) = warehouse_item_t('wh-4', 'LUB-EMUL-20', 'Olio Lubrorefrigerante Sintetico 20L', &
      'Consumabili', 'CF', 4.0_wp, 6.0_wp, 94.00_wp, 22_i32, 'Deposito Chimici C1', &
      '8012345000043', 'OEM-LUB20')
    st%items(5) = warehouse_item_t('wh-5', 'FLG-DN80-B', 'Flangia Tornita DN80 Serie B', &
      'Semilavorati e Finiti', 'PZ', 65.0_wp, 20.0_wp, 41.20_wp, 22_i32, 'Corsia D - Pallet 04', &
      '8012345000050', 'OEM-DN80B')
    st%items(6) = warehouse_item_t('wh-6', 'RIC-IMP-10', 'Kit Guarnizioni Tenuta Alta Pressione', &
      'Ricambi', 'CF', 0.0_wp, 8.0_wp, 26.50_wp, 10_i32, 'Corsia B - Cassetto 14', &
      '8012345000067', 'OEM-GUARN10')

    ! Movimenti Magazzino (4 movimenti iniziali)
    st%num_movements = 4_i32
    st%movements(1) = stock_movement_t('sm-4', '2026-11-16', 'wh-6', MOV_SCARICO, &
      12.0_wp, 26.50_wp, 'FV-2026-234', 'p-cli-1', 'Evasione ordine manutenzione cliente')
    st%movements(2) = stock_movement_t('sm-3', '2026-11-02', 'wh-3', MOV_CARICO, &
      20.0_wp, 48.00_wp, 'FA-2026-118', 'p-for-2', 'Carico frese metallo duro')
    st%movements(3) = stock_movement_t('sm-2', '2026-10-28', 'wh-5', MOV_SCARICO, &
      45.0_wp, 41.20_wp, 'FV-2026-215', 'p-cli-2', 'Spedizione DDT 410 a Padova')
    st%movements(4) = stock_movement_t('sm-1', '2026-10-15', 'wh-1', MOV_CARICO, &
      100.0_wp, 34.50_wp, 'FA-2026-101', 'p-for-1', 'Fornitura acciaio C45 certificato 3.1')

    ! Prima Nota in Partita Doppia (11 scritture bilanciate)
    st%num_entries = 11_i32
    call set_entry(st%entries(1), 'je-11', 11, '2026-11-16', CAUS_FATTURA_VENDITA, 'FV-2026-234', &
      'Fornitura ricambi manutenzione impianti (IVA 10%)', 'p-cli-1', 420.0_wp, 'DEBITO', 10, &
      [journal_line_t('1100', 'Meccanica Emiliana S.r.l.', 4620.0_wp, 0.0_wp), &
       journal_line_t('4010', 'Ricambi impianti industriali', 0.0_wp, 4200.0_wp), &
       journal_line_t('2150', 'IVA a Debito 10%', 0.0_wp, 420.0_wp)])

    call set_entry(st%entries(2), 'je-10', 10, '2026-11-15', CAUS_PRIMA_NOTA, 'CED-2026-11', &
      'Liquidazione salari e stipendi mensilita novembre 2026', '', 0.0_wp, '', 0, &
      [journal_line_t('5040', 'Retribuzioni lorde e contributi', 6800.0_wp, 0.0_wp), &
       journal_line_t('1020', 'Addebito bonifici netti dipendenti', 0.0_wp, 5400.0_wp), &
       journal_line_t('2210', 'Debiti INPS / INAIL da versare', 0.0_wp, 1400.0_wp)])

    call set_entry(st%entries(3), 'je-9', 9, '2026-11-11', CAUS_FATTURA_VENDITA, 'FV-2026-229', &
      'Lavorazioni di tornitura CNC lotto 44', 'p-cli-3', 1408.0_wp, 'DEBITO', 22, &
      [journal_line_t('1100', 'Officine Torinesi S.r.l.', 7808.0_wp, 0.0_wp), &
       journal_line_t('4010', 'Lavorazioni conto terzi CNC', 0.0_wp, 6400.0_wp), &
       journal_line_t('2150', 'IVA a Debito 22%', 0.0_wp, 1408.0_wp)])

    call set_entry(st%entries(4), 'je-8', 8, '2026-11-10', CAUS_INCASSO_CLIENTE, 'FV-2026-201', &
      'Incasso bonifico SEPA fattura FV-2026-201', 'p-cli-1', 0.0_wp, '', 0, &
      [journal_line_t('1020', 'Accredito Banca Intesa SEPA', 22570.0_wp, 0.0_wp), &
       journal_line_t('1100', 'Chiusura credito Meccanica Emiliana', 0.0_wp, 22570.0_wp)])

    call set_entry(st%entries(5), 'je-7', 7, '2026-11-05', CAUS_FATTURA_ACQUISTO, 'FA-2026-124', &
      'Consulenza fiscale trimestrale con ritenuta 20%', 'p-for-3', 396.0_wp, 'CREDITO', 22, &
      [journal_line_t('5020', 'Compenso consulenza professionale', 1800.0_wp, 0.0_wp), &
       journal_line_t('1150', 'IVA a Credito 22%', 396.0_wp, 0.0_wp), &
       journal_line_t('2010', 'Netto a pagare Studio Conti', 0.0_wp, 1836.0_wp), &
       journal_line_t('2160', 'Ritenuta 20% cod. 1040', 0.0_wp, 360.0_wp)])

    call set_entry(st%entries(6), 'je-6', 6, '2026-11-02', CAUS_FATTURA_ACQUISTO, 'FA-2026-118', &
      'Acquisto frese metallo duro e lubrorefrigerante', 'p-for-2', 990.0_wp, 'CREDITO', 22, &
      [journal_line_t('5010', 'Acquisto utensili e consumabili', 4500.0_wp, 0.0_wp), &
       journal_line_t('1150', 'IVA a Credito 22%', 990.0_wp, 0.0_wp), &
       journal_line_t('2010', 'Utensileria Bresciana S.r.l.', 0.0_wp, 5490.0_wp)])

    call set_entry(st%entries(7), 'je-5', 5, '2026-11-01', CAUS_FATTURA_ACQUISTO, 'FA-LOC-11', &
      'Canone locazione capannone industriale novembre 2026', '', 528.0_wp, 'CREDITO', 22, &
      [journal_line_t('5030', 'Canone affitto capannone', 2400.0_wp, 0.0_wp), &
       journal_line_t('1150', 'IVA a Credito 22%', 528.0_wp, 0.0_wp), &
       journal_line_t('1020', 'Addebito RID locazione', 0.0_wp, 2928.0_wp)])

    call set_entry(st%entries(8), 'je-4', 4, '2026-10-28', CAUS_FATTURA_VENDITA, 'FV-2026-215', &
      'Fornitura flange tornite serie B', 'p-cli-2', 2156.0_wp, 'DEBITO', 22, &
      [journal_line_t('1100', 'Gruppo Industriale Veneto S.p.A.', 11956.0_wp, 0.0_wp), &
       journal_line_t('4010', 'Vendita flange DN80', 0.0_wp, 9800.0_wp), &
       journal_line_t('2150', 'IVA a Debito 22%', 0.0_wp, 2156.0_wp)])

    call set_entry(st%entries(9), 'je-3', 3, '2026-10-15', CAUS_FATTURA_ACQUISTO, 'FA-2026-101', &
      'Acquisto barre acciaio C45 e lamiere AISI 304', 'p-for-1', 2640.0_wp, 'CREDITO', 22, &
      [journal_line_t('5010', 'Acquisto materie prime', 12000.0_wp, 0.0_wp), &
       journal_line_t('1150', 'IVA a Credito 22%', 2640.0_wp, 0.0_wp), &
       journal_line_t('2010', 'Acciaierie Padane S.p.A.', 0.0_wp, 14640.0_wp)])

    call set_entry(st%entries(10), 'je-2', 2, '2026-10-12', CAUS_FATTURA_VENDITA, 'FV-2026-201', &
      'Vendita lotti componenti fresati', 'p-cli-1', 4070.0_wp, 'DEBITO', 22, &
      [journal_line_t('1100', 'Meccanica Emiliana S.r.l.', 22570.0_wp, 0.0_wp), &
       journal_line_t('4010', 'Ricavi vendita componenti', 0.0_wp, 18500.0_wp), &
       journal_line_t('2150', 'IVA a Debito 22%', 0.0_wp, 4070.0_wp)])

    call set_entry(st%entries(11), 'je-1', 1, '2026-10-01', CAUS_PRIMA_NOTA, 'APERTURA-2026', &
      'Saldi di apertura esercizio - Capitale, Cassa, Banca e Impianti', '', 0.0_wp, '', 0, &
      [journal_line_t('1020', 'Saldo iniziale Banca Intesa', 50000.0_wp, 0.0_wp), &
       journal_line_t('1010', 'Fondo cassa', 1850.0_wp, 0.0_wp), &
       journal_line_t('1310', 'Centri di lavoro CNC', 30000.0_wp, 0.0_wp), &
       journal_line_t('3010', 'Capitale sociale versato', 0.0_wp, 60000.0_wp), &
       journal_line_t('3020', 'Riserva legale', 0.0_wp, 12000.0_wp), &
       journal_line_t('3030', 'Utili esercizi precedenti', 0.0_wp, 9850.0_wp)])

    ! Scadenzario Clienti e Fornitori (7 partite)
    st%num_schedules = 7_i32
    st%schedules(1) = schedule_item_t('sc-1', 'ATTIVA', 'p-cli-1', 'FV-2026-201', &
      '2026-10-12', '2026-11-12', 22570.0_wp, 'BONIFICO_SEPA', '2026-11-10', 'je-8', &
      'Saldata con bonifico SEPA')
    st%schedules(2) = schedule_item_t('sc-2', 'ATTIVA', 'p-cli-2', 'FV-2026-215', &
      '2026-10-28', '2026-11-12', 11956.0_wp, 'BONIFICO_SEPA', '', '', &
      'Inviato sollecito cortese il 15/11')
    st%schedules(3) = schedule_item_t('sc-3', 'PASSIVA', 'p-for-1', 'FA-2026-101', &
      '2026-10-15', '2026-11-15', 14640.0_wp, 'BONIFICO_SEPA', '', '', &
      'Fornitura acciaio C45 e lamiere')
    st%schedules(4) = schedule_item_t('sc-4', 'PASSIVA', 'p-for-2', 'FA-2026-118', &
      '2026-11-02', '2026-11-24', 5490.0_wp, 'RIBA', '', '', &
      'Ri.Ba. in scadenza presso Intesa Sanpaolo')
    st%schedules(5) = schedule_item_t('sc-5', 'ATTIVA', 'p-cli-3', 'FV-2026-229', &
      '2026-11-11', '2026-11-25', 7808.0_wp, 'RIBA', '', '', &
      'Effetto presentato salvo buon fine')
    st%schedules(6) = schedule_item_t('sc-6', 'PASSIVA', 'p-for-3', 'FA-2026-124', &
      '2026-11-05', '2026-12-05', 1836.0_wp, 'BONIFICO_SEPA', '', '', &
      'Netto al netto ritenuta 20%')
    st%schedules(7) = schedule_item_t('sc-7', 'ATTIVA', 'p-cli-1', 'FV-2026-234', &
      '2026-11-16', '2026-12-16', 4620.0_wp, 'BONIFICO_SEPA', '', '', &
      'Fattura ricambi IVA 10%')

    ! Connettori REST API esterni preconfigurati (validati Anti-SSRF)
    st%num_connectors = 1_i32
    st%connectors(1) = rest_connector_t('conn-1', 'Listino Ricambi TecDoc Europa', &
      'https://api.ricambi-europe.example/v1/prices', .false., .true.)

    st%compliance = nis2_gdpr_status_t(100_i32, 100_i32, .true., .true., 0_i32)
  end subroutine init_seed_state

  subroutine set_entry(ent, id, num, dt, caus, doc_ref, descr, pid, vat_amt, vat_tp, vat_rt, lines_in)
    type(journal_entry_t), intent(out) :: ent
    character(len=*),      intent(in)  :: id, dt, doc_ref, descr, pid, vat_tp
    integer,               intent(in)  :: num, caus, vat_rt
    real(wp),              intent(in)  :: vat_amt
    type(journal_line_t),  intent(in)  :: lines_in(:)
    integer :: i
    ent%id           = id
    ent%entry_number = int(num, kind=i32)
    ent%date         = dt
    ent%causal       = int(caus, kind=i32)
    ent%document_ref = doc_ref
    ent%description  = descr
    ent%partner_id   = pid
    ent%vat_amount   = vat_amt
    ent%vat_type     = vat_tp
    ent%vat_rate     = int(vat_rt, kind=i32)
    ent%num_lines    = int(min(size(lines_in), MAX_JOURNAL_LNS), kind=i32)
    do i = 1, ent%num_lines
      ent%lines(i) = lines_in(i)
    end do
  end subroutine set_entry

end module acg_seed
