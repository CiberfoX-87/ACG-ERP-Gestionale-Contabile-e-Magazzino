//! Crate condiviso di modelli contabili, motore bilancio/IVA e protocollo Socket IPC.

pub mod compliance;
pub mod engine;
pub mod models;
pub mod protocol;
pub mod seed;

pub use compliance::*;
pub use engine::*;
pub use models::*;
pub use protocol::*;
pub use seed::*;
