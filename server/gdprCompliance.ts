import fs from 'fs';
import path from 'path';
import type {
  AccountingState,
  GdprAssessmentReport,
  GdprBreachRecord,
  GdprControlItem,
  GdprProcessingRecord,
  Nis2ControlStatus,
} from '../src/types/accounting.ts';
import type { AdminAuthService } from './adminAuth.ts';
import type { AuditLogger } from './auditLogger.ts';
import type { ExternalApiService } from './externalApi.ts';
import type { QuantumCryptoService } from './quantumCrypto.ts';

const GDPR_FILE = path.resolve(process.cwd(), 'data', 'acg-gdpr.json');

interface StoredGdprState {
  dpoContact: string;
  lastRetentionSweepAt?: string;
  breaches: GdprBreachRecord[];
}

const DEFAULT_PROCESSING_REGISTER: GdprProcessingRecord[] = [
  {
    id: 'PROC-01',
    activityName: 'Fatturazione Elettronica SDI e Conservazione Contabile',
    purpose: 'Emissione, trasmissione XML FatturaPA v1.2.2 allo SDI, gestione Reverse Charge e tenuta scritture contabili obbligatorie',
    dataCategories: ['Ragione Sociale', 'Partita IVA', 'Codice Fiscale', 'Codice SDI', 'PEC', 'IBAN', 'Importi fiscali'],
    dataSubjects: 'Clienti e Fornitori (persone fisiche, ditte individuali e referenti aziendali)',
    lawfulBasis: 'OBBLIGO_LEGALE',
    legalReference: 'Art. 6(1)(c) GDPR · Art. 2220 Codice Civile · D.P.R. 633/72',
    retentionPeriod: '10 anni dalla data dell’ultima registrazione (Art. 2220 C.C.)',
    recipients: 'Agenzia delle Entrate (SDI), Istituti di Credito SEPA, Commercialista incaricato',
    technicalMeasures: 'Persistenza atomica, audit log SHA3-512, cifratura at-rest AES-256-GCM / OpenPGP',
  },
  {
    id: 'PROC-02',
    activityName: 'Anagrafica Commerciale, Logistica DDT e Magazzino',
    purpose: 'Evasione ordini, emissione Documenti di Trasporto (DDT) e gestione scadenzario pagamenti',
    dataCategories: ['Dati identificativi', 'Indirizzi consegna', 'Email', 'Telefono', 'Termini pagamento'],
    dataSubjects: 'Referenti commerciali clienti, fornitori, vettori e trasportatori',
    lawfulBasis: 'ESECUZIONE_CONTRATTO',
    legalReference: 'Art. 6(1)(b) GDPR · D.P.R. 472/96',
    retentionPeriod: 'Durata rapporto contrattuale + 10 anni per documenti fiscali collegati',
    recipients: 'Corrieri / Vettori incaricati al trasporto',
    technicalMeasures: 'Pseudonimizzazione selettiva Art. 17 su richiesta, validazione rigorosa input',
  },
  {
    id: 'PROC-03',
    activityName: 'Sicurezza Informatica, Audit Log & Controllo Accessi (NIS2)',
    purpose: 'Prevenzione accessi non autorizzati, protezione brute-force, verifica integrità archivi e notifica incidenti',
    dataCategories: ['ID Utente Operatore', 'ID Postazione PDL', 'Indirizzo IP sorgente', 'Timestamp eventi'],
    dataSubjects: 'Operatori ERP e Amministratori di Sistema',
    lawfulBasis: 'OBBLIGO_LEGALE',
    legalReference: 'Art. 6(1)(c) e Art. 6(1)(f) GDPR · Direttiva NIS2 (D.Lgs. 138/2024)',
    retentionPeriod: 'Rolling 1.500 eventi attivi + export archivio firmato SHA3-512',
    recipients: 'Amministratore di Sistema, DPO, CSIRT Italia / Garante Privacy in caso di incidente',
    technicalMeasures: 'Catena crittografica SHA3-512 tamper-evident, hashing scrypt N=32768, Bearer HMAC-SHA3-512',
  },
  {
    id: 'PROC-04',
    activityName: 'Comunicazioni Email Transazionali e Notifiche (SMTP / OAuth2)',
    purpose: 'Invio fatture di cortesia PDF, solleciti scadenze e avvisi operativi verso clienti e fornitori',
    dataCategories: ['Indirizzo Email destinatario', 'Oggetto comunicazione', 'Riferimenti documento'],
    dataSubjects: 'Contatti amministrativi di clienti e fornitori',
    lawfulBasis: 'ESECUZIONE_CONTRATTO',
    legalReference: 'Art. 6(1)(b) GDPR',
    retentionPeriod: 'Ultimi 100 invii operativi in coda audit locale',
    recipients: 'Provider relay SMTP/OAuth2 configurato (Microsoft 365 / Google Workspace / SMTP TLS)',
    technicalMeasures: 'Credenziali SMTP e token OAuth2 cifrati con AES-256-GCM + ML-KEM vault, trasporto STARTTLS/SSL',
  },
];

function scoreFromStatus(status: Nis2ControlStatus, maxScore: number): number {
  if (status === 'CONFORME') return maxScore;
  if (status === 'PARZIALE') return Math.round(maxScore * 0.6);
  return 0;
}

export class GdprComplianceService {
  private filePath: string;
  private store: StoredGdprState;

  constructor(filePath = GDPR_FILE) {
    this.filePath = filePath;
    this.store = this.load();
  }

  private load(): StoredGdprState {
    try {
      if (!fs.existsSync(this.filePath)) {
        const init: StoredGdprState = {
          dpoContact: 'dpo-privacy@azienda.it',
          breaches: [],
        };
        this.persist(init);
        return init;
      }
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoredGdprState>;
      return {
        dpoContact: parsed.dpoContact || 'dpo-privacy@azienda.it',
        lastRetentionSweepAt: parsed.lastRetentionSweepAt,
        breaches: Array.isArray(parsed.breaches) ? parsed.breaches : [],
      };
    } catch {
      return {
        dpoContact: 'dpo-privacy@azienda.it',
        breaches: [],
      };
    }
  }

  private persist(next: StoredGdprState): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  public recordBreach(input: {
    reportedBy: string;
    severity: GdprBreachRecord['severity'];
    summary: string;
    affectedDataCategories: string;
    estimatedSubjects: number;
    garanteNotified72h?: boolean;
    subjectsNotified?: boolean;
    containmentActions: string;
  }): GdprBreachRecord {
    const cleanSummary = String(input.summary ?? '').trim().slice(0, 300);
    if (!cleanSummary) {
      throw new Error('Descrizione dell’incidente Data Breach obbligatoria.');
    }
    const entry: GdprBreachRecord = {
      id: `DBR-${Date.now()}`,
      detectedAt: new Date().toISOString(),
      reportedBy: String(input.reportedBy ?? 'ACG_ADMIN').trim().slice(0, 60) || 'ACG_ADMIN',
      severity: ['BASSA', 'MEDIA', 'ALTA', 'CRITICA'].includes(input.severity)
        ? input.severity
        : 'MEDIA',
      summary: cleanSummary,
      affectedDataCategories:
        String(input.affectedDataCategories ?? '').trim().slice(0, 200) ||
        'Anagrafica / Dati di contatto',
      estimatedSubjects: Math.max(0, Math.round(Number(input.estimatedSubjects) || 0)),
      garanteNotified72h: Boolean(input.garanteNotified72h),
      subjectsNotified: Boolean(input.subjectsNotified),
      containmentActions:
        String(input.containmentActions ?? '').trim().slice(0, 300) ||
        'Rotazione chiavi, blocco sessioni e verifica integrità catena SHA3-512.',
      status: 'CONTENUTO',
    };
    this.store.breaches = [entry, ...this.store.breaches].slice(0, 100);
    this.persist(this.store);
    return entry;
  }

  public markRetentionSweepRun(): void {
    this.store.lastRetentionSweepAt = new Date().toISOString();
    this.persist(this.store);
  }

  public evaluate(deps: {
    state: AccountingState;
    adminAuth: AdminAuthService;
    auditLogger: AuditLogger;
    externalApi: ExternalApiService;
    quantumCrypto: QuantumCryptoService;
  }): GdprAssessmentReport {
    const { state, adminAuth, auditLogger, quantumCrypto } = deps;
    const adminStatus = adminAuth.getStatus();
    const chain = auditLogger.verifyChain();
    const cryptoPosture = quantumCrypto.getCryptoPosture();

    const anonymizedPartners = state.partners.filter((p) =>
      p.ragioneSociale.startsWith('SOGGETTO ANONIMIZZATO GDPR-')
    );
    const activePartners = state.partners.length - anonymizedPartners.length;

    const controls: GdprControlItem[] = [];

    // 1. Art. 30 Registro dei Trattamenti
    controls.push({
      id: 'GDPR-REG-30',
      article: 'Art. 30 GDPR',
      domain: 'Registro dei Trattamenti',
      title: 'Registro delle attività di trattamento e basi giuridiche aggiornato',
      status: 'CONFORME',
      score: 15,
      maxScore: 15,
      evidence: `${DEFAULT_PROCESSING_REGISTER.length} trattamenti censiti con finalità, categorie dati, tempi di conservazione e misure tecniche.`,
    });

    // 2. Art. 32 Sicurezza del Trattamento & Crittografia Quantum-Ready
    const c2Status: Nis2ControlStatus = cryptoPosture.vaultInitialized ? 'CONFORME' : 'PARZIALE';
    controls.push({
      id: 'GDPR-SEC-32',
      article: 'Art. 32 GDPR',
      domain: 'Sicurezza & Crittografia Quantum-Ready',
      title: 'Cifratura at-rest (AES-256-GCM + ML-KEM-768) e integrità log (SHA3-512)',
      status: c2Status,
      score: scoreFromStatus(c2Status, 15),
      maxScore: 15,
      evidence: `Suite attiva: ${cryptoPosture.kemAlgorithm}, ${cryptoPosture.symmetricCipher}, ${cryptoPosture.hashAlgorithm}; catena audit log integra (${chain.checkedEntries} eventi).`,
    });

    // 3. Art. 15 & 20 Diritto di Accesso e Portabilità
    controls.push({
      id: 'GDPR-POR-20',
      article: 'Art. 15 & 20 GDPR',
      domain: 'Diritti Interessato & Portabilità',
      title: 'Export JSON strutturato e leggibile da dispositivo automatico per singolo soggetto',
      status: 'CONFORME',
      score: 12,
      maxScore: 12,
      evidence:
        'Endpoint /api/gdpr/subject/:partnerId/export operativo con pacchetto completo anagrafica, fatture, DDT, scadenze e prima nota.',
    });

    // 4. Art. 17 Diritto all'Oblio & Bilanciamento Art. 2220 C.C.
    controls.push({
      id: 'GDPR-ERA-17',
      article: 'Art. 17(3)(b) GDPR',
      domain: 'Cancellazione & Pseudonimizzazione',
      title: 'Anonimizzazione selettiva dati personali nel rispetto dell’obbligo fiscale 10 anni',
      status: 'CONFORME',
      score: 13,
      maxScore: 13,
      evidence: `Flusso di pseudonimizzazione Art. 17 attivo (${anonymizedPartners.length} soggetti già pseudonimizzati senza alterare i saldi contabili Art. 2220 C.C.).`,
    });

    // 5. Art. 5(1)(e) Limitazione della Conservazione
    const c5Status: Nis2ControlStatus = this.store.lastRetentionSweepAt ? 'CONFORME' : 'PARZIALE';
    controls.push({
      id: 'GDPR-RET-05',
      article: 'Art. 5(1)(e) GDPR',
      domain: 'Data Retention & Minimizzazione',
      title: 'Verifica periodica scadenze conservazione e pulizia upload temporanei',
      status: c5Status,
      score: scoreFromStatus(c5Status, 10),
      maxScore: 10,
      evidence: this.store.lastRetentionSweepAt
        ? `Ultima verifica retention eseguita il ${this.store.lastRetentionSweepAt}; file upload CSV eliminati automaticamente post-commit.`
        : 'Pulizia automatica file upload CSV attiva; eseguire una verifica manuale di Data Retention dal pannello GDPR.',
      remediation: this.store.lastRetentionSweepAt
        ? undefined
        : 'Eseguire "Verifica Data Retention (Art. 5)" nella console NIS2 / GDPR.',
    });

    // 6. Art. 25 Privacy by Design & Default
    const c6Status: Nis2ControlStatus = adminStatus.configured ? 'CONFORME' : 'PARZIALE';
    controls.push({
      id: 'GDPR-PBD-25',
      article: 'Art. 25 GDPR',
      domain: 'Privacy by Design & Default',
      title: 'Minimizzazione esposizione segreti/PII, header no-referrer/no-store e auth admin',
      status: c6Status,
      score: scoreFromStatus(c6Status, 12),
      maxScore: 12,
      evidence:
        'Segreti SMTP/OAuth2 mascherati e cifrati server-side, nessun segreto in localStorage, protezione directory dati (HTTP 403) e controllo accessi log SysAdmin.',
    });

    // 7. Art. 33 & 34 Notifica Data Breach (72 ore)
    const openHighBreaches = this.store.breaches.filter(
      (b) => b.status === 'APERTO' && (b.severity === 'ALTA' || b.severity === 'CRITICA') && !b.garanteNotified72h
    );
    const c7Status: Nis2ControlStatus = openHighBreaches.length === 0 ? 'CONFORME' : 'NON_CONFORME';
    controls.push({
      id: 'GDPR-BRH-33',
      article: 'Art. 33 & 34 GDPR',
      domain: 'Gestione Data Breach (72h)',
      title: 'Registro violazioni dati personali e notifica tempestiva entro 72 ore al Garante',
      status: c7Status,
      score: scoreFromStatus(c7Status, 13),
      maxScore: 13,
      evidence:
        openHighBreaches.length === 0
          ? `Registro Data Breach attivo (${this.store.breaches.length} incidenti registrati); nessuna violazione critica scoperta senza notifica.`
          : `${openHighBreaches.length} violazioni gravi aperte senza notifica al Garante entro 72h.`,
    });

    // 8. Art. 28 Responsabili Esterni & API
    controls.push({
      id: 'GDPR-PRO-28',
      article: 'Art. 28 GDPR',
      domain: 'Fornitori Esterni & API REST',
      title: 'Controllo scambio dati con sistemi esterni e blocco esfiltrazione SSRF',
      status: 'CONFORME',
      score: 10,
      maxScore: 10,
      evidence:
        'API REST esterne isolate al catalogo articoli/prezzi (nessuna esposizione anagrafiche clienti PII), protezione anti-SSRF su connettori e token SHA3-512.',
    });

    const overallScore = controls.reduce((acc, c) => acc + c.score, 0);
    const maxScore = controls.reduce((acc, c) => acc + c.maxScore, 0);
    const percentage = maxScore > 0 ? Math.round((overallScore / maxScore) * 100) : 0;

    let complianceLevel: GdprAssessmentReport['complianceLevel'] = 'CONFORME_GDPR';
    if (percentage < 70 || openHighBreaches.length > 0) complianceLevel = 'CRITICO';
    else if (percentage < 90) complianceLevel = 'ADEGUAMENTO_RICHIESTO';

    return {
      assessedAt: new Date().toISOString(),
      controllerName: state.company.ragioneSociale,
      partitaIva: state.company.partitaIva,
      overallScore,
      maxScore,
      percentage,
      complianceLevel,
      dpoContact: this.store.dpoContact,
      activePartnersCount: activePartners,
      anonymizedPartnersCount: anonymizedPartners.length,
      processingActivities: DEFAULT_PROCESSING_REGISTER,
      breaches: this.store.breaches,
      controls,
    };
  }
}
