//! Only compact version stamps are exchanged on routine LAN checks.
//! Actual lyrics are transferred per track and never included in player snapshots.
use super::{
    fold,
    lrc::{self, Line},
    shared_audio_id, Library, Track,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, Read, Write},
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};

const NO_MATCH: &str =
    "No hay una letra que coincida con esta grabación. Puedes importar un archivo LRC.";
const CACHE_ERROR: &str = "No se pudo guardar la letra en este dispositivo.";
const CACHE_LIMIT: u64 = 2 * 1024 * 1024;
const MAX_VERSION: u64 = (1 << 53) - 1;

fn millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .clamp(1, MAX_VERSION as u128) as u64
}
fn shareable(id: &str) -> bool {
    shared_audio_id(id) || matches!(id, "demo1" | "demo2" | "demo3")
}

#[derive(Serialize, Deserialize)]
struct Lyrics {
    source: String,
    lines: Vec<Line>,
    offset: i64,
    revision: u32,
    #[serde(default)]
    version: u64,
    instrumental: bool,
}

impl Lyrics {
    fn new(source: &str, lines: Vec<Line>, instrumental: bool) -> Self {
        Self {
            source: source.into(),
            lines,
            offset: 0,
            revision: 0,
            version: 0,
            instrumental,
        }
    }
    fn synced(&self) -> bool {
        self.lines.first().is_some_and(|line| line.ms >= 0)
    }
    fn kind(&self) -> &'static str {
        if self.synced() {
            "synced"
        } else if !self.lines.is_empty() {
            "plain"
        } else if self.instrumental {
            "instrumental"
        } else {
            "empty"
        }
    }
    fn stamp(&self) -> (u64, u32) {
        (self.version, self.revision)
    }
    fn valid(&self) -> bool {
        self.lines.len() <= 1500
            && self.version <= MAX_VERSION
            && (-30000..=30000).contains(&self.offset)
            && matches!(self.source.as_str(), "Opus" | "Archivo" | "LRCLIB")
            && self.instrumental == self.lines.is_empty()
            && self.lines.iter().map(|l| l.text.len()).sum::<usize>() <= 256 * 1024
            && self.lines.iter().all(|line| {
                !line.text.trim().is_empty()
                    && !line
                        .text
                        .chars()
                        .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
                    && if self.synced() {
                        (0..=86_400_000).contains(&line.ms)
                    } else {
                        line.ms == -1
                    }
            })
            && self.lines.windows(2).all(|w| w[0].ms <= w[1].ms)
    }
    fn cached(path: &Path) -> Option<Self> {
        if !path.symlink_metadata().ok()?.is_file() {
            return None;
        }
        let file = fs::File::open(path).ok()?;
        let meta = file.metadata().ok()?;
        if meta.len() > CACHE_LIMIT {
            return None;
        }
        let mut data = Vec::new();
        file.take(CACHE_LIMIT + 1).read_to_end(&mut data).ok()?;
        let mut doc: Self = serde_json::from_slice(&data).ok()?;
        if doc.version == 0 {
            // Surco 1.2 recorded revision but not the edit timestamp.
            doc.version = meta.modified().map(millis).unwrap_or(1);
        }
        doc.valid().then_some(doc)
    }
    fn save(&self, target: &Path) -> io::Result<()> {
        let data = serde_json::to_vec(self)?;
        if data.len() as u64 > CACHE_LIMIT {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let temp = target.with_extension(format!("{:016x}.part", fastrand::u64(..)));
        let mut file = fs::File::create_new(&temp)?;
        let write = file.write_all(&data).and_then(|_| file.sync_all());
        drop(file);
        let result = write.and_then(|_| fs::rename(&temp, target));
        if result.is_err() {
            let _ = fs::remove_file(&temp);
        }
        result
    }
}

impl Library {
    pub(super) fn lyrics(&mut self, cmd: &Value) -> Value {
        let id = cmd["id"].as_str().unwrap_or_default();
        let mut reply = self.lyric_request(id, cmd).unwrap_or_else(|message|
            json!({"type":"lyrics","kind":"error","message":message,"source":"","offset":0,"lines":[]})
        );
        reply["id"] = json!(id);
        if cmd["req"].is_u64() {
            reply["req"] = cmd["req"].clone();
        }
        reply
    }

    fn lyric_request(&mut self, id: &str, cmd: &Value) -> Result<Value, &'static str> {
        // Only use existing library IDs, never a filename supplied by a view.
        let track = self
            .db
            .tracks
            .iter()
            .find(|t| t.id == id)
            .ok_or("Esta canción ya no está en la biblioteca.")?;
        let path = self.root.join(format!("{id}.lyrics.json"));
        let demo = matches!(id, "demo1" | "demo2" | "demo3");
        let mut doc = Lyrics::cached(&path).unwrap_or_else(|| {
            if let Some(lines) = lrc::embedded(&self.root.join(format!("{id}.opus"))) {
                Lyrics::new("Opus", lines, false)
            } else {
                Lyrics::new("", vec![], demo)
            }
        });
        let previous_version = doc.version;
        match cmd["op"].as_str() {
            Some("lyrics") => (),
            Some("lyrics_query") if demo => {
                return Err("Esta pista es una muestra instrumental. Puedes importar un LRC.")
            }
            Some("lyrics_query") => {
                let (title, artist) = names(track);
                if title.is_empty() {
                    return Err("Falta el título de la canción. Puedes importar un LRC.");
                }
                let mut url = format!(
                    "https://lrclib.net/api/search?track_name={}",
                    encode(&title)
                );
                if !artist.is_empty() {
                    url.push_str("&artist_name=");
                    url.push_str(&encode(&artist));
                }
                return Ok(json!({"type":"lyrics_query","url":url,"revision":doc.revision}));
            }
            Some("lyrics_import") => {
                let text = cmd["text"]
                    .as_str()
                    .ok_or("Elige un archivo de letra en formato UTF-8.")?;
                doc = Lyrics::new("Archivo", lrc::parse(text)?, false);
            }
            Some("lyrics_offset") => {
                if !doc.synced() {
                    return Err("Para ajustar el tiempo se necesita una letra sincronizada.");
                }
                doc.offset = cmd["offset"]
                    .as_i64()
                    .ok_or("Ajuste de tiempo inválido.")?
                    .clamp(-30000, 30000);
            }
            Some("lyrics_result") => {
                if cmd["revision"].as_u64() != Some(doc.revision.into()) {
                    return Err(
                        "La letra cambió durante la búsqueda. Se conservó la edición más reciente.",
                    );
                }
                let results = cmd["results"]
                    .as_array()
                    .ok_or("Respuesta inesperada de LRCLIB.")?;
                let best = choose(track, results).ok_or(NO_MATCH)?;
                if (doc.synced() && !best.synced()) || (!doc.lines.is_empty() && best.instrumental)
                {
                    return Err("No se encontró una versión mejor. Se conservó la letra actual.");
                }
                let offset = if doc.lines == best.lines {
                    doc.offset
                } else {
                    0
                };
                doc = best;
                doc.offset = offset;
            }
            _ => return Err("Acción de letra desconocida."),
        }
        let changed = cmd["op"] != "lyrics";
        if changed {
            doc.version = millis(SystemTime::now())
                .max(previous_version.saturating_add(1))
                .min(MAX_VERSION);
            doc.revision = fastrand::u32(1..);
            doc.save(&path).map_err(|_| CACHE_ERROR)?;
            self.lyric_stamps.insert(id.to_owned(), doc.stamp());
        }
        Ok(
            json!({"type":"lyrics","kind":doc.kind(),"source":doc.source,"offset":doc.offset,"lines":doc.lines}),
        )
    }

    pub(super) fn scan_lyrics(&mut self) {
        // Read the old sidecars once. No repeated reads of text or Opus headers
        // on the recurring 12/15 second check.
        let local: std::collections::HashSet<&str> =
            self.db.tracks.iter().map(|t| t.id.as_str()).collect();
        for file in fs::read_dir(&self.root).into_iter().flatten().flatten() {
            let name = file.file_name();
            let Some(id) = name.to_str().and_then(|s| s.strip_suffix(".lyrics.json")) else {
                continue;
            };
            if local.contains(id) && shareable(id) {
                if let Some(doc) = Lyrics::cached(&file.path()) {
                    self.lyric_stamps.insert(id.to_owned(), doc.stamp());
                }
            }
        }
    }
    pub(super) fn lyric_plan(&self, remote: &Value) -> Value {
        let Some(catalog) = remote.as_object() else {
            return super::error("Catálogo de letras inválido.");
        };
        let mut upload = Vec::new();
        let mut download = Vec::new();
        for id in self
            .db
            .tracks
            .iter()
            .map(|t| t.id.as_str())
            .filter(|id| shareable(id))
        {
            let local = self.lyric_stamps.get(id).copied().unwrap_or_default();
            let other = match catalog.get(id) {
                None => (0, 0),
                Some(v) => match (v["version"].as_u64(), v["revision"].as_u64()) {
                    (Some(a), Some(b))
                        if (1..=MAX_VERSION).contains(&a) && b <= u32::MAX.into() =>
                    {
                        (a, b as u32)
                    }
                    _ => return super::error("Versión de letra inválida."),
                },
            };
            if local > other {
                upload.push(id);
            }
            if local < other {
                download.push(id);
            }
        }
        json!({"upload":upload,"download":download})
    }
    pub(super) fn lyric_get(&self, id: &str) -> Value {
        if !shareable(id) || !self.db.tracks.iter().any(|t| t.id == id) {
            return json!({"type":"unchanged"});
        }
        match Lyrics::cached(&self.root.join(format!("{id}.lyrics.json"))) {
            Some(doc) => json!({"type":"lyric_upload","document":doc}),
            None => super::error("No se pudo leer la letra guardada."),
        }
    }
    pub(super) fn lyric_apply(&mut self, id: &str, value: &Value) -> Value {
        if !shareable(id) || !self.db.tracks.iter().any(|t| t.id == id) {
            return json!({"type":"unchanged"});
        }
        let Some(doc) = serde_json::from_value::<Lyrics>(value.clone())
            .ok()
            .filter(|d| d.version > 0 && d.valid())
        else {
            return super::error("La letra recibida no es válida.");
        };
        if self.lyric_stamps.get(id).is_some_and(|s| *s >= doc.stamp()) {
            return json!({"type":"unchanged"});
        }
        if doc
            .save(&self.root.join(format!("{id}.lyrics.json")))
            .is_err()
        {
            return super::error(CACHE_ERROR);
        }
        self.lyric_stamps.insert(id.to_owned(), doc.stamp());
        json!({"type":"lyrics_changed","id":id})
    }
}

fn encode(value: &str) -> String {
    const HEX: &[u8] = b"0123456789ABCDEF";
    let mut out = String::new();
    for b in value.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(HEX[(b / 16) as usize] as char);
            out.push(HEX[(b % 16) as usize] as char);
        }
    }
    out
}

fn normalized(text: &str) -> String {
    fold(text)
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn clean_title(mut title: &str) -> &str {
    title = title.trim();
    // Strip video labels, but keep qualifiers that identify a different take (live, remix…).
    while title.ends_with([')', ']']) {
        let Some(start) = title.rfind(['(', '[']) else {
            break;
        };
        let note = normalized(&title[start..]);
        let labels = [
            "video",
            "official",
            "oficial",
            "music",
            "musical",
            "audio",
            "hd",
            "4k",
            "letra",
            "letras",
            "lyrics",
            "lyric",
            "visualizer",
            "visualiser",
            "oficiales",
            "explicit",
            "en",
            "espanol",
            "sub",
            "mv",
        ];
        if !note.split_whitespace().all(|w| labels.contains(&w)) {
            break;
        }
        title = title[..start].trim_end();
    }
    title
}

fn names(track: &Track) -> (String, String) {
    let mut title = clean_title(&track.title);
    let mut artist = track
        .artist
        .trim()
        .trim_end_matches(" - Topic")
        .trim_end_matches("VEVO")
        .trim();
    if matches!(
        normalized(artist).as_str(),
        "artista desconocido" | "unknown artist" | "unknown"
    ) {
        artist = "";
    }
    // Video and filename metadata often uses Artist - Song instead of separate tags.
    for sep in [" - ", " – ", " — "] {
        if let Some((lead, song)) = title.split_once(sep) {
            let a = normalized(artist);
            let first = normalized(lead);
            let second = normalized(song);
            if !a.is_empty() && a == second {
                title = clean_title(lead);
            } else if !first.is_empty()
                && !second.is_empty()
                && (a.is_empty()
                    || first == a
                    || first.replace(' ', "") == a.replace(' ', "")
                    || first.starts_with(&format!("{a} "))
                    || track.id.starts_with("yt"))
            {
                title = clean_title(song);
                artist = lead.trim();
            }
            break;
        }
    }
    let title = title.trim_matches([' ', '"', '\'']);
    (title.to_owned(), artist.to_owned())
}

fn choose(track: &Track, results: &[Value]) -> Option<Lyrics> {
    let (title, artist) = names(track);
    let title = normalized(&title);
    let artist = normalized(&artist);
    let album = normalized(&track.album);
    let mut best = None;
    let mut highest = None;
    for item in results.iter().take(50) {
        let name = |k: &str| item[k].as_str().unwrap_or("").trim();
        let other = normalized(clean_title(name("trackName")));
        if title.is_empty() || title != other {
            continue;
        }
        let by = normalized(name("artistName"));
        let same_artist = !artist.is_empty() && by == artist;
        if !artist.is_empty()
            && !same_artist
            && (by.is_empty()
                || !(by.starts_with(&format!("{artist} "))
                    || artist.starts_with(&format!("{by} "))))
        {
            continue;
        }
        let Some(seconds) = item["duration"]
            .as_f64()
            .filter(|n| n.is_finite() && *n > 0.)
        else {
            continue;
        };
        let delta = track.duration.abs_diff((seconds * 1000.).round() as u64);
        // Unknown artists require a much tighter duration match.
        if delta > if artist.is_empty() { 2000 } else { 12000 } {
            continue;
        }
        let lines = ["syncedLyrics", "plainLyrics"]
            .iter()
            .map(|k| name(k))
            .filter(|text| !text.is_empty() && *text != "null")
            .filter_map(|s| lrc::parse(s).ok())
            .max_by_key(|v| v.first().is_some_and(|line| line.ms >= 0));
        let instrumental = item["instrumental"] == true && lines.is_none();
        if lines.is_none() && !instrumental {
            continue;
        }
        let doc = Lyrics::new("LRCLIB", lines.unwrap_or_default(), instrumental);
        let score = (
            doc.synced(),
            same_artist,
            delta <= 2000,
            !instrumental,
            !album.is_empty() && normalized(name("albumName")) == album,
            std::cmp::Reverse(delta),
        );
        if highest.is_none_or(|n| score > n) {
            highest = Some(score);
            best = Some(doc);
        }
    }
    best
}
