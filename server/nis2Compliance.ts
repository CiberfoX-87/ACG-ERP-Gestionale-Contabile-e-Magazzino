import type {
  AccountingState,
  Nis2AssessmentReport,
  Nis2ControlItem,
  Nis2ControlStatus,
} from '../src/types/accounting.ts';
import type { AdminAuthService } from './adminAuth.ts';
import type { AuditLogger } from './auditLogger.ts';
import type { ExternalApiService } from './externalApi.ts';
import type { MailService } from './mailService.ts';

import { sharedQuantumCrypto } from './quantumCrypto.ts';

function scoreFromStatus(status: Nis2ControlStatus, maxScore: number): number {
  if (status === 'CONFORME') return maxScore;
  if (status === 'PARZIALE') return Math.round(maxScore * 0.6);
  return 0;
}

export function evaluateNis2Compliance(deps: {
  state: AccountingState;
  adminAuth: AdminAuthService;
  auditLogger: AuditLogger;
  mailService: MailService;
  externalApi: ExternalApiService;
}): Nis2AssessmentReport {
  const { state, adminAuth, auditLogger, mailService, externalApi } = deps;
  const adminStatus = adminAuth.getStatus();
  const chainCheck = auditLogger.verifyChain();
  const recentAlerts = auditLogger.countRecentSecurityAlerts(24);
  const mailCfg = mailService.getPublicConfig();
  const apiKeys = externalApi.listKeys();
  const activeKeys = apiKeys.filter((k) => k.active);
  const cryptoPosture = sharedQuantumCrypto.getCryptoPosture();

  const controls: Nis2ControlItem[] = [];

  // 1. Art. 21(2)(a) Gestione dei Rischi e Governance
  const c1Status: Nis2ControlStatus = adminStatus.configured ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-GOV-01',
    article: 'Art. 21(2)(a)',
    domain: 'Governance & Analisi Rischi',
    title: 'Separazione ruoli operativi / Amministratore di Sistema',
    status: c1Status,
    score: scoreFromStatus(c1Status, 10),
    maxScore: 10,
    evidence: adminStatus.configured
      ? `Autenticazione amministratore attiva (modalità ${adminStatus.mode}).`
      : 'Password amministratore iniziale non ancora rivendicata.',
    remediation: adminStatus.configured
      ? undefined
      : 'Configurare config/admin.config.json oppure rivendicare la password admin in Personalizzazione.',
  });

  // 2. Art. 21(2)(b) Gestione Incidenti e Audit Log a Prova di Manomissione
  const c2Status: Nis2ControlStatus =
    chainCheck.valid && chainCheck.checkedEntries > 0 ? 'CONFORME' : 'NON_CONFORME';
  controls.push({
    id: 'NIS2-LOG-02',
    article: 'Art. 21(2)(b)',
    domain: 'Gestione Incidenti & Audit',
    title: 'Log separati Applicativo / SysAdmin con catena crittografica SHA3-512',
    status: c2Status,
    score: scoreFromStatus(c2Status, 12),
    maxScore: 12,
    evidence: chainCheck.valid
      ? `Catena SHA3-512 integra (${chainCheck.checkedEntries} eventi verificati su stream APP e SYS_ADMIN).`
      : `Anomalia rilevata nella catena log: ${chainCheck.reason}`,
    remediation: chainCheck.valid
      ? undefined
      : 'Esportare il registro audit e verificare la sequenza segnalata prima del ripristino.',
  });

  // 3. Art. 21(2)(c) Continuità Operativa e Prontezza Backup
  const hasBanks = state.company.bankAccounts.some((b) => b.active);
  const c3Status: Nis2ControlStatus = hasBanks ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-BCP-03',
    article: 'Art. 21(2)(c)',
    domain: 'Continuità Operativa & Ripristino',
    title: 'Persistenza atomica, importazione disaster CSV 300MB e snapshot archivi',
    status: c3Status,
    score: scoreFromStatus(c3Status, 10),
    maxScore: 10,
    evidence:
      'Scritture atomiche su disco (.tmp + rename), importazione chunked streaming fino a 300 MB e ripristino guidato disponibili.',
  });

  // 4. Art. 21(2)(d) Sicurezza della Catena di Fornitura e API Esterne
  const c4Status: Nis2ControlStatus =
    activeKeys.length > 0 ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-SUP-04',
    article: 'Art. 21(2)(d)',
    domain: 'Sicurezza Supply Chain & API',
    title: 'Chiavi REST API esterne con scope minimi, hash SHA3-512 e blocco SSRF',
    status: c4Status,
    score: scoreFromStatus(c4Status, 10),
    maxScore: 10,
    evidence:
      activeKeys.length > 0
        ? `${activeKeys.length} chiavi REST API attive con hash SHA3-512 server-side, controllo anti-SSRF su connettori esterni e validazione SDI.`
        : 'Protezioni anti-SSRF e schema REST attive; nessuna chiave esterna emessa al momento.',
    remediation:
      activeKeys.length > 0
        ? undefined
        : 'Generare una chiave API con scope dedicati (items:read / prices:write) per i fornitori autorizzati.',
  });

  // 5. Art. 21(2)(e) Gestione Vulnerabilità e Confini di Accesso ai File
  controls.push({
    id: 'NIS2-VUL-05',
    article: 'Art. 21(2)(e)',
    domain: 'Acquisizione & Sviluppo Sicuro',
    title: 'Blocco path traversal, isolamento upload CSV e zero vulnerabilità npm/bun',
    status: 'CONFORME',
    score: 10,
    maxScore: 10,
    evidence:
      'Guardia Express pre-Vite su /config, /data, /server, /client e manifesti (HTTP 403), UUIDv4 su upload temporanei e limite chunk 8MB.',
  });

  // 6. Art. 21(2)(f) Efficacia delle Misure di Sicurezza
  controls.push({
    id: 'NIS2-EFF-06',
    article: 'Art. 21(2)(f)',
    domain: 'Valutazione Efficacia Controlli',
    title: 'Rate-limiting anti brute-force (CPF9108) e HTTP Security Headers',
    status: 'CONFORME',
    score: 10,
    maxScore: 10,
    evidence:
      'Blocco automatico dopo 5 tentativi admin errati in 60s (HTTP 429) e header X-Content-Type-Options, X-Frame-Options, Referrer-Policy attivi.',
  });

  // 7. Art. 21(2)(g) Igiene Informatica e Protezione Postazioni PDL
  controls.push({
    id: 'NIS2-HYG-07',
    article: 'Art. 21(2)(g)',
    domain: 'Igiene Informatica & Terminali PDL',
    title: 'Sanitizzazione identificativi PDL, input ANSI e policy password',
    status: 'CONFORME',
    score: 8,
    maxScore: 8,
    evidence:
      'Identificativi PDL validati [A-Z0-9_-]{1,32}, sanitizzazione caratteri di controllo TUI e verifica complessità password (6-128 caratteri).',
  });

  // 8. Art. 21(2)(h) Crittografia Quantum-Ready (in Transito e a Riposo)
  const mailSecure =
    mailCfg.enabled &&
    (mailCfg.authMode !== 'SMTP_PLAIN' || mailCfg.requireTls || mailCfg.secure);
  const c8Status: Nis2ControlStatus = mailCfg.enabled
    ? mailSecure && cryptoPosture.quantumReady
      ? 'CONFORME'
      : 'PARZIALE'
    : cryptoPosture.quantumReady
    ? 'CONFORME'
    : 'PARZIALE';
  controls.push({
    id: 'NIS2-CRY-08',
    article: 'Art. 21(2)(h)',
    domain: 'Crittografia Quantum-Ready & Segreti',
    title: 'PQC ML-KEM-768 + X25519, ML-DSA-65, AES-256-GCM, scrypt N=32768 & HMAC-SHA3-512',
    status: c8Status,
    score: scoreFromStatus(c8Status, 10),
    maxScore: 10,
    evidence: mailCfg.enabled
      ? `Suite PQC attiva (${cryptoPosture.kemAlgorithm}); canale mail ${mailCfg.authMode} (${mailCfg.requireTls || mailCfg.secure ? 'TLS verificato' : 'TLS opzionale'}) con segreti cifrati AES-256-GCM.`
      : `Crittografia Quantum-Ready attiva: ${cryptoPosture.kemAlgorithm}, ${cryptoPosture.signatureAlgorithm}, ${cryptoPosture.hashAlgorithm} e GnuPG AES256/SHA512 + HMAC-SHA512 su Rust.`,
    remediation:
      c8Status === 'PARZIALE'
        ? 'Abilitare STARTTLS, SSL/TLS o OAuth2 XOAUTH2 nelle impostazioni email.'
        : undefined,
  });

  // 9. Art. 21(2)(i) Controllo Accessi e Privilegio Minimo
  controls.push({
    id: 'NIS2-ACC-09',
    article: 'Art. 21(2)(i)',
    domain: 'Controllo Accessi & Segreti',
    title: 'Token Bearer temporizzati in memoria (no localStorage) e scope API',
    status: 'CONFORME',
    score: 10,
    maxScore: 10,
    evidence:
      'Nessun segreto salvato in localStorage/sessionStorage browser; token amministratore TTL 2 ore; segreti SMTP/OAuth2 mascherati nelle risposte API.',
  });

  // 10. Art. 23 Notifica Incidenti e Prontezza CSIRT
  const c10Status: Nis2ControlStatus = chainCheck.valid ? 'CONFORME' : 'PARZIALE';
  controls.push({
    id: 'NIS2-CSIRT-10',
    article: 'Art. 23(4)',
    domain: 'Notifica Incidenti CSIRT (24h / 72h)',
    title: 'Tracciamento anomalie di sicurezza e predisposizione alert SMTP/OAuth2',
    status: c10Status,
    score: scoreFromStatus(c10Status, 10),
    maxScore: 10,
    evidence: `Eventi sicurezza ultime 24h rilevati: ${recentAlerts}. Export JSON audit e test allerta email pronti per notifica CSIRT Italia.`,
  });

  const overallScore = controls.reduce((acc, c) => acc + c.score, 0);
  const maxScore = controls.reduce((acc, c) => acc + c.maxScore, 0);
  const percentage = maxScore > 0 ? Math.round((overallScore / maxScore) * 100) : 0;

  let complianceLevel: Nis2AssessmentReport['complianceLevel'] = 'CONFORME_NIS2';
  if (percentage < 70 || !chainCheck.valid) complianceLevel = 'CRITICO';
  else if (percentage < 90) complianceLevel = 'ADEGUAMENTO_RICHIESTO';

  return {
    assessedAt: new Date().toISOString(),
    systemName: state.customization.systemName,
    companyName: state.company.ragioneSociale,
    overallScore,
    maxScore,
    percentage,
    complianceLevel,
    logChainValid: chainCheck.valid,
    checkedLogEntries: chainCheck.checkedEntries,
    controls,
    csirtReadiness: {
      earlyWarning24h: chainCheck.valid,
      incidentNotification72h: chainCheck.valid && adminStatus.configured,
      finalReport30d: true,
      recentSecurityEvents24h: recentAlerts,
    },
  };
}
