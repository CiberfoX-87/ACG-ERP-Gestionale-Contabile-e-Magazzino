pub fn round_currency(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

/// Valida la Partita IVA italiana a 11 cifre secondo il controllo Luhn del D.P.R. 605/1973.
pub fn validate_partita_iva(raw: &str) -> Result<(), String> {
    let clean = raw.trim();
    if clean.len() != 11 || !clean.bytes().all(|b| b.is_ascii_digit()) {
        return Err("La Partita IVA deve essere composta da esattamente 11 cifre.".into());
    }
    if clean == "00000000000" {
        return Err("Partita IVA non valida (tutti zeri).".into());
    }

    let bytes = clean.as_bytes();
    let mut sum: u32 = 0;
    for (idx, &b) in bytes.iter().take(10).enumerate() {
        let digit = (b - b'0') as u32;
        if idx % 2 == 0 {
            sum += digit;
        } else {
            let doubled = digit * 2;
            sum += if doubled > 9 { doubled - 9 } else { doubled };
        }
    }

    let expected_check = (10 - (sum % 10)) % 10;
    let actual_check = (bytes[10] - b'0') as u32;
    if expected_check != actual_check {
        return Err("Codice di controllo della Partita IVA non valido.".into());
    }
    Ok(())
}

/// Valida il Codice Fiscale italiano (11 cifre per società o 16 caratteri per persone fisiche).
pub fn validate_codice_fiscale(raw: &str) -> Result<(), String> {
    let clean = raw.trim().to_uppercase();
    if clean.len() == 11 {
        return validate_partita_iva(&clean);
    }
    if clean.len() != 16 {
        return Err("Il Codice Fiscale deve avere 16 caratteri alfanumerici o 11 cifre.".into());
    }
    let bytes = clean.as_bytes();
    let is_valid = bytes[0..6].iter().all(|b| b.is_ascii_alphabetic())
        && bytes[6..8].iter().all(|b| b.is_ascii_digit())
        && bytes[8].is_ascii_alphabetic()
        && bytes[9..11].iter().all(|b| b.is_ascii_digit())
        && bytes[11].is_ascii_alphabetic()
        && bytes[12..15].iter().all(|b| b.is_ascii_digit())
        && bytes[15].is_ascii_alphabetic();

    if !is_valid {
        return Err("Formato Codice Fiscale italiano non conforme.".into());
    }
    Ok(())
}

/// Valida il codice destinatario SDI da 7 caratteri (Fatturazione Elettronica Agenzia delle Entrate).
pub fn validate_codice_sdi(raw: &str) -> Result<(), String> {
    let clean = raw.trim().to_uppercase();
    if clean.len() != 7 || !clean.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err("Il Codice Destinatario SDI deve avere esattamente 7 caratteri alfanumerici (es. M5UXCR1 o 0000000).".into());
    }
    Ok(())
}

/// Formattazione deterministica della valuta in italiano con separatore migliaia fisso (es. 5.490,00 €).
pub fn format_euro_it(amount: f64) -> String {
    let rounded = round_currency(amount);
    let sign = if rounded < 0.0 { "-" } else { "" };
    let abs = rounded.abs();
    let total_cents = (abs * 100.0).round() as u64;
    let int_part = total_cents / 100;
    let frac_part = total_cents % 100;

    let digits = int_part.to_string();
    let mut grouped = String::with_capacity(digits.len() + 4);
    for (i, ch) in digits.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            grouped.push('.');
        }
        grouped.push(ch);
    }
    let int_formatted: String = grouped.chars().rev().collect();
    format!("{sign}{int_formatted},{frac_part:02} €")
}

pub fn format_date_it(iso_date: &str) -> String {
    let parts: Vec<&str> = iso_date.split('-').collect();
    if parts.len() == 3 {
        format!("{}/{}/{}", parts[2], parts[1], parts[0])
    } else {
        iso_date.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_piva_validation() {
        assert!(validate_partita_iva("04582910156").is_ok());
        assert!(validate_partita_iva("01114601006").is_ok());
        assert!(validate_partita_iva("01234567890").is_err());
        assert!(validate_partita_iva("00000000000").is_err());
    }

    #[test]
    fn test_format_euro_it() {
        assert_eq!(format_euro_it(5490.0), "5.490,00 €");
        assert_eq!(format_euro_it(125030.5), "125.030,50 €");
        assert_eq!(format_euro_it(-14640.0), "-14.640,00 €");
    }
}
