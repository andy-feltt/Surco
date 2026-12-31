//! Datos compartidos entre bibliotecas. No se intercambian ni la cola, ni
//! la posición de escucha, ni los filtros, ni las eliminaciones locales.
use super::{Library, Track};
use serde_json::{json, Map, Value};
use std::{
    collections::HashSet,
    time::{SystemTime, UNIX_EPOCH},
};

const MAX_VERSION: u64 = (1 << 53) - 1;

pub fn shared_audio_id(id: &str) -> bool {
    let digits = |s: &str, len: usize| s.len() == len && s.bytes().all(|b| b.is_ascii_hexdigit());
    id.strip_prefix("yt").is_some_and(|s| digits(s, 22))
        || id.strip_prefix("sp").is_some_and(|s| digits(s, 44))
        || id.strip_prefix("pc").is_some_and(|s| digits(s, 16))
        || (id.len() == 36
            && id.bytes().enumerate().all(|(i, b)| {
                if matches!(i, 8 | 13 | 18 | 23) {
                    b == b'-'
                } else {
                    b.is_ascii_hexdigit()
                }
            }))
}

impl Track {
    fn version(&self) -> u64 {
        // En bibliotecas de la versión 1.0 una favorita previa gana frente a
        // la ausencia de selección del otro dispositivo en la primera unión.
        self.favorite_version.max(u64::from(self.favorite))
    }
    pub(super) fn toggle_favorite(&mut self) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        self.favorite_version = self.version().saturating_add(1).max(now).min(MAX_VERSION);
        self.favorite = !self.favorite;
    }
}
impl Library {
    pub(super) fn export(&self) -> Value {
        let tracks: Map<String, Value> = self
            .db
            .tracks
            .iter()
            .filter(|t| {
                shared_audio_id(&t.id) || matches!(t.id.as_str(), "demo1" | "demo2" | "demo3")
            })
            .map(|t| {
                (
                    t.id.clone(),
                    json!({"name":t.title,"artist":t.artist,"genre":t.genre,"favorite":t.favorite,"version":t.version()}),
                )
            })
            .collect();
        json!({"tracks":tracks})
    }
    pub(super) fn missing(&self, remote: &Value) -> Value {
        let local: HashSet<&str> = self.db.tracks.iter().map(|t| t.id.as_str()).collect();
        let ids: Vec<&String> = remote
            .as_object()
            .into_iter()
            .flat_map(|tracks| tracks.keys())
            .filter(|id| {
                shared_audio_id(id)
                    && !local.contains(id.as_str())
                    && !self.db.excluded.contains(*id)
            })
            .collect();
        json!({"download":ids})
    }
    pub(super) fn merge_favorites(&mut self, remote: &Value) -> bool {
        let mut changed = false;
        for t in &mut self.db.tracks {
            let Some(other) = remote.get(&t.id) else {
                continue;
            };
            let (Some(new), Some(version)) =
                (other["favorite"].as_bool(), other["version"].as_u64())
            else {
                continue;
            };
            // Se compara en el momento de aplicar la respuesta. Una edición
            // local hecha mientras se bajaba una pista no se debe sobrescribir.
            if version <= MAX_VERSION && (version, new) > (t.version(), t.favorite) {
                t.favorite_version = version;
                t.favorite = new;
                changed = true;
            }
        }
        changed
    }
}
