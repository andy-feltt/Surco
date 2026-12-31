//! Snapshot de un solo dispositivo. La sincronización reemplaza versiones,
//! nunca suma dos veces un reintento. No se guardan horas exactas de eventos.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const LIMIT: usize = 4 * 1024 * 1024;
pub const MAX_DEVICES: usize = 24;
#[derive(Clone, Default, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Count {
    pub ms: u64,
    pub plays: u64,
}
#[derive(Clone, Default, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Song {
    pub title: String,
    pub artist: String,
    pub genre: String,
    pub ms: u64,
    pub plays: u64,
    pub skips: u64,
}
#[derive(Clone, Default, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {
    pub id: String,
    pub label: String,
    pub version: u64,
    pub tracks: BTreeMap<String, Song>,
    pub hours: [u64; 24],
    pub months: BTreeMap<String, BTreeMap<String, Count>>,
}
#[derive(Default, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Peers {
    pub devices: Vec<Snapshot>,
}
pub fn valid_month(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 7
        && b[4] == b'-'
        && b[..4].iter().all(u8::is_ascii_digit)
        && b[5..].iter().all(u8::is_ascii_digit)
        && matches!(
            &s[5..],
            "01" | "02" | "03" | "04" | "05" | "06" | "07" | "08" | "09" | "10" | "11" | "12"
        )
}
impl Snapshot {
    pub fn valid(&self) -> bool {
        const MAX_MS: u64 = 3_200_000_000_000;
        let text = |s: &str| s.chars().count() <= 280 && !s.chars().any(char::is_control);
        self.id.len() == 32
            && self
                .id
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
            && matches!(self.label.as_str(), "Android" | "Windows" | "LG webOS")
            && self.version < (1u64 << 53)
            && self.tracks.len() <= 20000
            && self.months.len() <= 24
            && self.tracks.iter().all(|(id, t)| {
                !id.is_empty()
                    && id.len() <= 100
                    && id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
                    && text(&t.title)
                    && text(&t.artist)
                    && text(&t.genre)
                    && t.ms <= MAX_MS
                    && t.plays <= 1_000_000_000
                    && t.skips <= 1_000_000_000
            })
            && self.hours.iter().all(|n| *n <= MAX_MS)
            && self.hours.iter().sum::<u64>() <= MAX_MS
            && self.tracks.values().map(|t| t.ms).sum::<u64>() <= MAX_MS
            && self.months.iter().all(|(ym, rows)| {
                valid_month(ym)
                    && rows.iter().all(|(id, n)| {
                        self.tracks
                            .get(id)
                            .is_some_and(|t| n.ms <= t.ms && n.plays <= t.plays)
                    })
            })
    }
}
impl Peers {
    pub fn valid(&self) -> bool {
        let mut ids = std::collections::HashSet::new();
        self.devices.len() <= MAX_DEVICES
            && self.devices.iter().all(|d| d.valid() && ids.insert(&d.id))
    }
}
