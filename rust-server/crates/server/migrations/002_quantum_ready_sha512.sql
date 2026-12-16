-- ============================================================================
-- Migrazione Quantum-Ready: estensione colonne Blind Index da SHA-256 (CHAR 64)
-- a HMAC-SHA512 (CHAR 128) per margine di sicurezza post-quantistico a 256 bit.
-- ============================================================================

ALTER TABLE business_partners
  MODIFY COLUMN piva_blind_idx CHAR(128) NOT NULL;

ALTER TABLE warehouse_items
  MODIFY COLUMN sku_blind_idx CHAR(128) NOT NULL;
