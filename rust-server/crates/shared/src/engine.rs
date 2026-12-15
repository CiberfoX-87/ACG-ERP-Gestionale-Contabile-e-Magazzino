use std::collections::HashMap;

use crate::compliance::round_currency;
use crate::models::{
    Account, AccountSection, JournalCausal, JournalEntry, JournalLine, MovementType, ScheduleItem,
    WarehouseItem,
};

#[derive(Debug, Clone)]
pub struct AccountBalance {
    pub account: Account,
    pub total_debit: f64,
    pub total_credit: f64,
    pub balance: f64,
}

#[derive(Debug, Clone)]
pub struct BilancioCee {
    pub attivo: Vec<AccountBalance>,
    pub passivo: Vec<AccountBalance>,
    pub patrimonio_netto: Vec<AccountBalance>,
    pub ricavi: Vec<AccountBalance>,
    pub costi: Vec<AccountBalance>,
    pub totale_attivo: f64,
    pub totale_passivo_e_netto: f64,
    pub risultato_esercizio: f64,
    pub quadratura: bool,
    pub valore_produzione: f64,
    pub costi_produzione: f64,
}

#[derive(Debug, Clone)]
pub struct LiquidazioneIva {
    pub iva_debito: f64,
    pub iva_credito: f64,
    pub saldo_iva: f64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScheduleStatus {
    Saldata,
    Scaduta,
    InScadenza,
    Aperta,
}

pub fn validate_journal_lines(lines: &[JournalLine]) -> Result<(f64, f64), String> {
    if lines.len() < 2 {
        return Err("Una scrittura in Partita Doppia richiede almeno 2 righe.".into());
    }
    let mut total_debit = 0.0;
    let mut total_credit = 0.0;

    for line in lines {
        if line.account_code.trim().is_empty() {
            return Err("Ogni riga contabile deve indicare un codice conto.".into());
        }
        if line.debit < 0.0 || line.credit < 0.0 {
            return Err("Gli importi Dare e Avere non possono essere negativi.".into());
        }
        if line.debit == 0.0 && line.credit == 0.0 {
            return Err("Ogni riga deve avere un importo positivo in Dare o Avere.".into());
        }
        total_debit += line.debit;
        total_credit += line.credit;
    }

    let d = round_currency(total_debit);
    let c = round_currency(total_credit);
    if (d - c).abs() > 0.005 {
        return Err(format!(
            "Scrittura sbilanciata: Dare ({d:.2}) diverso da Avere ({c:.2})."
        ));
    }
    Ok((d, c))
}

pub fn compute_account_balances(
    accounts: &[Account],
    entries: &[JournalEntry],
) -> Vec<AccountBalance> {
    let mut totals: HashMap<&str, (f64, f64)> = HashMap::new();
    for entry in entries {
        for line in &entry.lines {
            let e = totals.entry(line.account_code.as_str()).or_insert((0.0, 0.0));
            e.0 += line.debit;
            e.1 += line.credit;
        }
    }

    accounts
        .iter()
        .map(|acc| {
            let (d, c) = totals.get(acc.code.as_str()).copied().unwrap_or((0.0, 0.0));
            let total_debit = round_currency(d);
            let total_credit = round_currency(c);
            let balance = match acc.section {
                AccountSection::Attivo | AccountSection::Costi => {
                    round_currency(total_debit - total_credit)
                }
                AccountSection::Passivo
                | AccountSection::PatrimonioNetto
                | AccountSection::Ricavi => round_currency(total_credit - total_debit),
            };
            AccountBalance {
                account: acc.clone(),
                total_debit,
                total_credit,
                balance,
            }
        })
        .collect()
}

pub fn compute_bilancio_cee(accounts: &[Account], entries: &[JournalEntry]) -> BilancioCee {
    let balances = compute_account_balances(accounts, entries);
    let mut attivo = Vec::new();
    let mut passivo = Vec::new();
    let mut patrimonio_netto = Vec::new();
    let mut ricavi = Vec::new();
    let mut costi = Vec::new();

    for b in balances {
        match b.account.section {
            AccountSection::Attivo => attivo.push(b),
            AccountSection::Passivo => passivo.push(b),
            AccountSection::PatrimonioNetto => patrimonio_netto.push(b),
            AccountSection::Ricavi => ricavi.push(b),
            AccountSection::Costi => costi.push(b),
        }
    }

    let valore_produzione = round_currency(ricavi.iter().map(|r| r.balance).sum());
    let costi_produzione = round_currency(costi.iter().map(|c| c.balance).sum());
    let risultato_esercizio = round_currency(valore_produzione - costi_produzione);

    let totale_attivo = round_currency(attivo.iter().map(|a| a.balance).sum());
    let pn_base: f64 = patrimonio_netto.iter().map(|p| p.balance).sum();
    let passivo_base: f64 = passivo.iter().map(|p| p.balance).sum();
    let totale_passivo_e_netto = round_currency(pn_base + passivo_base + risultato_esercizio);
    let quadratura = (totale_attivo - totale_passivo_e_netto).abs() < 0.02;

    BilancioCee {
        attivo,
        passivo,
        patrimonio_netto,
        ricavi,
        costi,
        totale_attivo,
        totale_passivo_e_netto,
        risultato_esercizio,
        quadratura,
        valore_produzione,
        costi_produzione,
    }
}

pub fn compute_liquidazione_iva(entries: &[JournalEntry], period_ym: Option<&str>) -> LiquidazioneIva {
    let mut iva_debito = 0.0;
    let mut iva_credito = 0.0;

    for entry in entries {
        if let Some(ym) = period_ym {
            if !entry.date.starts_with(ym) {
                continue;
            }
        }
        for line in &entry.lines {
            if line.account_code == "2150" {
                iva_debito += line.credit - line.debit;
            } else if line.account_code == "1150" {
                iva_credito += line.debit - line.credit;
            }
        }
    }

    let d = round_currency(iva_debito);
    let c = round_currency(iva_credito);
    LiquidazioneIva {
        iva_debito: d,
        iva_credito: c,
        saldo_iva: round_currency(d - c),
    }
}

pub fn apply_stock_movement_cmp(
    item: &WarehouseItem,
    movement_type: &MovementType,
    quantity: f64,
    unit_cost: f64,
) -> Result<WarehouseItem, String> {
    if quantity <= 0.0 && *movement_type != MovementType::Rettifica {
        return Err("La quantità del movimento deve essere maggiore di zero.".into());
    }
    let mut updated = item.clone();

    match movement_type {
        MovementType::Carico => {
            if unit_cost < 0.0 {
                return Err("Il costo unitario di carico non può essere negativo.".into());
            }
            let total_qty = item.quantity + quantity;
            let new_cmp = if total_qty > 0.0 {
                ((item.quantity * item.average_cost) + (quantity * unit_cost)) / total_qty
            } else {
                unit_cost
            };
            updated.quantity = round_currency(total_qty);
            updated.average_cost = round_currency(new_cmp);
        }
        MovementType::Scarico => {
            if item.quantity < quantity {
                return Err(format!(
                    "Giacenza insufficiente per {}: disponibili {} {}, richiesti {} {}.",
                    item.sku, item.quantity, item.unit, quantity, item.unit
                ));
            }
            updated.quantity = round_currency(item.quantity - quantity);
        }
        MovementType::Rettifica => {
            if quantity < 0.0 {
                return Err("La giacenza inventariale rettificata non può essere negativa.".into());
            }
            updated.quantity = round_currency(quantity);
            if unit_cost > 0.0 {
                updated.average_cost = round_currency(unit_cost);
            }
        }
    }
    Ok(updated)
}

pub fn get_schedule_status(item: &ScheduleItem, ref_date: &str) -> ScheduleStatus {
    if item.paid_date.is_some() {
        return ScheduleStatus::Saldata;
    }
    if item.due_date.as_str() < ref_date {
        return ScheduleStatus::Scaduta;
    }
    if let (Ok(due), Ok(today)) = (
        chrono::NaiveDate::parse_from_str(&item.due_date, "%Y-%m-%d"),
        chrono::NaiveDate::parse_from_str(ref_date, "%Y-%m-%d"),
    ) {
        let diff = (due - today).num_days();
        if diff <= 7 {
            return ScheduleStatus::InScadenza;
        }
    }
    ScheduleStatus::Aperta
}

pub fn build_settlement_journal_entry(
    id: String,
    entry_number: u32,
    paid_date: String,
    schedule_item: &ScheduleItem,
    partner_name: &str,
    created_at: String,
) -> JournalEntry {
    let bank_code = match schedule_item.payment_method {
        crate::models::PaymentMethod::Contanti => "1010",
        _ => "1020",
    };
    let is_attiva = schedule_item.direction == crate::models::ScheduleDirection::Attiva;
    let amount = round_currency(schedule_item.amount);

    let (causal, lines, description) = if is_attiva {
        (
            JournalCausal::IncassoCliente,
            vec![
                JournalLine {
                    account_code: bank_code.into(),
                    description: Some(format!("Incasso fatt. {}", schedule_item.document_number)),
                    debit: amount,
                    credit: 0.0,
                },
                JournalLine {
                    account_code: "1100".into(),
                    description: Some(format!("Chiusura credito {partner_name}")),
                    debit: 0.0,
                    credit: amount,
                },
            ],
            format!(
                "Incasso partita {} — {partner_name}",
                schedule_item.document_number
            ),
        )
    } else {
        (
            JournalCausal::PagamentoFornitore,
            vec![
                JournalLine {
                    account_code: "2010".into(),
                    description: Some(format!("Chiusura debito {partner_name}")),
                    debit: amount,
                    credit: 0.0,
                },
                JournalLine {
                    account_code: bank_code.into(),
                    description: Some(format!("Pagamento fatt. {}", schedule_item.document_number)),
                    debit: 0.0,
                    credit: amount,
                },
            ],
            format!(
                "Pagamento partita {} — {partner_name}",
                schedule_item.document_number
            ),
        )
    };

    JournalEntry {
        id,
        entry_number,
        date: paid_date,
        causal,
        document_ref: schedule_item.document_number.clone(),
        description,
        partner_id: Some(schedule_item.partner_id.clone()),
        vat_amount: None,
        vat_type: None,
        vat_rate: None,
        lines,
        created_at,
    }
}
