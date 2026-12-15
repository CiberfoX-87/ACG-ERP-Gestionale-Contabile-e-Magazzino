-- ============================================================================
-- IBM i5/AS400 ACG - Schema MariaDB / MySQL con Crittografia GPG at-rest
-- Tutti i documenti contabili, anagrafiche e movimenti sono cifrati con OpenPGP
-- (campo payload_gpg LONGBLOB) e indicizzati tramite blind index HMAC-SHA256.
-- ============================================================================

CREATE TABLE IF NOT EXISTS company_vault (
  id TINYINT UNSIGNED PRIMARY KEY,
  company_code VARCHAR(32) NOT NULL UNIQUE,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS accounts (
  code VARCHAR(16) PRIMARY KEY,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS business_partners (
  id VARCHAR(64) PRIMARY KEY,
  role VARCHAR(32) NOT NULL,
  piva_blind_idx CHAR(64) NOT NULL,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_partners_piva_blind (piva_blind_idx)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS journal_entries (
  id VARCHAR(64) PRIMARY KEY,
  entry_number INT UNSIGNED NOT NULL UNIQUE,
  entry_date DATE NOT NULL,
  causal VARCHAR(32) NOT NULL,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_journal_entry_date (entry_date),
  INDEX idx_journal_entry_number (entry_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS warehouse_items (
  id VARCHAR(64) PRIMARY KEY,
  sku_blind_idx CHAR(64) NOT NULL UNIQUE,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stock_movements (
  id VARCHAR(64) PRIMARY KEY,
  movement_date DATE NOT NULL,
  item_id VARCHAR(64) NOT NULL,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_stock_mov_date (movement_date),
  CONSTRAINT fk_stock_mov_item FOREIGN KEY (item_id) REFERENCES warehouse_items(id)
    ON UPDATE CASCADE ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS schedule_items (
  id VARCHAR(64) PRIMARY KEY,
  direction VARCHAR(16) NOT NULL,
  due_date DATE NOT NULL,
  is_settled BOOLEAN NOT NULL DEFAULT FALSE,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_schedule_due (due_date, is_settled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_log (
  seq BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_code VARCHAR(16) NOT NULL,
  workstation VARCHAR(32) NOT NULL,
  actor VARCHAR(64) NOT NULL,
  gpg_key_id VARCHAR(64) NOT NULL,
  payload_gpg LONGBLOB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
