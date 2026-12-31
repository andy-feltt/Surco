//! Sólo se intercambia el texto de las pistas que cambian. El nombre del
//! documento publicado contiene su versión, así que el catálogo se reconstruye
//! sin abrir letras ni mantener un segundo índice que pueda quedar desfasado.
use super::{
    audio_id, error, link, lock_catalog, publish, read_regular, real_dir, FsPath, Shared, Temp,
    DEMOS, INVALID_ID, IO_ERROR, MAX_VERSION,
};
use axum::{
    extract::{rejection::JsonRejection, Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::BTreeMap,
    fs,
    io::{self, Write},
    path::PathBuf,
};
use tokio::task::spawn_blocking;

pub(crate) const MAX_BODY: usize = 2 * 1024 * 1024;
const MAX_TEXT: usize = 256 * 1024;
const INVALID: &str = "La letra, los tiempos o la versión no son válidos.";
const MISSING: &str = "La letra no está disponible en la PC.";

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub(super) struct Stamp {
    version: u64,
    revision: u32,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Line {
    ms: i64,
    text: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Sheet {
    source: String,
    lines: Vec<Line>,
    offset: i64,
    version: u64,
    revision: u32,
    instrumental: bool,
}

impl Sheet {
    fn stamp(&self) -> Stamp {
        Stamp {
            version: self.version,
            revision: self.revision,
        }
    }

    fn valid(&self) -> bool {
        if !(1..=MAX_VERSION).contains(&self.version)
            || !matches!(self.source.as_str(), "Archivo" | "LRCLIB" | "Opus")
            || !(-30_000..=30_000).contains(&self.offset)
            || self.lines.len() > 1500
            || self.instrumental != self.lines.is_empty()
        {
            return false;
        }
        let mut size = 0;
        let mut previous = None;
        for line in &self.lines {
            size += line.text.len();
            if size > MAX_TEXT
                || line.text.trim().is_empty()
                || line
                    .text
                    .chars()
                    .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
                || !(-1..=86_400_000).contains(&line.ms)
                || previous.is_some_and(|ms| line.ms < ms || (ms == -1) != (line.ms == -1))
            {
                return false;
            }
            previous = Some(line.ms);
        }
        true
    }
}

fn allowed(id: &str) -> bool {
    audio_id(id) || DEMOS.contains(&id)
}

// Un lote de letras no debe recorrer toda la colección por cada canción.
// Los últimos dos caracteres de los ID distribuyen los archivos.
fn bucket(id: &str) -> &str {
    &id[id.len() - 2..]
}

fn filename(id: &str, stamp: Stamp) -> String {
    format!("{id}.{}.{}.json", stamp.version, stamp.revision)
}

fn parse_name(name: &str) -> Option<(&str, Stamp)> {
    let (id, tail) = name.strip_suffix(".json")?.split_once('.')?;
    let (version, revision) = tail.split_once('.')?;
    let stamp = Stamp {
        version: version.parse().ok()?,
        revision: revision.parse().ok()?,
    };
    (allowed(id) && (1..=MAX_VERSION).contains(&stamp.version) && filename(id, stamp) == name)
        .then_some((id, stamp))
}

// Si se interrumpe una sustitución justo después de publicar, las dos copias
// serán completas y siempre se elegirá la más reciente.
fn scan(dir: &FsPath, only: Option<&str>, index: &mut BTreeMap<String, Stamp>) -> io::Result<()> {
    real_dir(dir)?;
    for file in fs::read_dir(dir)? {
        let file = file?;
        let name = file.file_name();
        let Some((id, stamp)) = name.to_str().and_then(parse_name) else {
            continue;
        };
        if only.is_some_and(|key| key != id) || dir.file_name() != Some(bucket(id).as_ref()) {
            continue;
        }
        let meta = file.metadata()?;
        if meta.is_file() && !link(&meta) && (1..=MAX_BODY as u64).contains(&meta.len()) {
            index
                .entry(id.to_owned())
                .and_modify(|old| *old = (*old).max(stamp))
                .or_insert(stamp);
        }
    }
    Ok(())
}

pub(super) fn manifest(root: &FsPath) -> io::Result<BTreeMap<String, Stamp>> {
    let mut index = BTreeMap::new();
    let dir = root.join("Letras");
    match real_dir(&dir) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(index),
        status => status?,
    }
    for item in fs::read_dir(dir)? {
        let item = item?;
        if item
            .file_name()
            .to_str()
            .is_some_and(|s| s.len() == 2 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
        {
            scan(&item.path(), None, &mut index)?;
        }
    }
    Ok(index)
}

fn folder(root: &FsPath, id: &str, create: bool) -> io::Result<PathBuf> {
    let mut dir = root.to_path_buf();
    for part in ["Letras", bucket(id)] {
        dir.push(part);
        if create {
            match fs::create_dir(&dir) {
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
                status => status?,
            }
        }
        real_dir(&dir)?;
    }
    Ok(dir)
}

fn newest(dir: &FsPath, id: &str) -> io::Result<Option<Stamp>> {
    let mut entries = BTreeMap::new();
    scan(dir, Some(id), &mut entries)?;
    Ok(entries.remove(id))
}

fn store(cache: &FsPath, id: &str, sheet: &Sheet) -> io::Result<()> {
    let (root, _lock) = lock_catalog(cache)?;
    store_locked(root, id, sheet)
}
fn store_locked(root: &FsPath, id: &str, sheet: &Sheet) -> io::Result<()> {
    let dir = folder(root, id, true)?;
    let previous = newest(&dir, id)?;
    if previous.is_some_and(|old| old >= sheet.stamp()) {
        return Ok(());
    }
    let (temp, mut out) = Temp::new(&dir)?;
    out.write_all(&serde_json::to_vec(sheet)?)?;
    out.sync_all()?;
    drop(out);
    publish(&temp.0, &dir.join(filename(id, sheet.stamp())))?;
    if let Some(old) = previous {
        let _ = fs::remove_file(dir.join(filename(id, old)));
    }
    Ok(())
}

fn load(cache: &FsPath, id: &str) -> io::Result<Sheet> {
    let (root, _lock) = lock_catalog(cache)?;
    load_locked(root, id)
}
fn load_locked(root: &FsPath, id: &str) -> io::Result<Sheet> {
    let dir = folder(root, id, false)?;
    let stamp = newest(&dir, id)?.ok_or(io::ErrorKind::NotFound)?;
    let data = read_regular(&dir.join(filename(id, stamp)), MAX_BODY as u64)?;
    let sheet: Sheet = serde_json::from_slice(&data)?;
    if !sheet.valid() || sheet.stamp() != stamp {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(sheet)
}

// Al importar el mismo archivo en dos dispositivos, Android asigna un UUID
// y Windows un ID propio. Comparamos contenido, nunca títulos ni duración.
// El llamante ya mantiene el bloqueo del catálogo y agrupó por tamaño.
pub(super) fn reconcile_copies(
    cache: &FsPath,
    root: &FsPath,
    ids: &[String],
    index: &mut BTreeMap<String, Stamp>,
) -> io::Result<()> {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    if ids.len() < 2 || ids.iter().all(|id| index.get(id) == index.get(&ids[0])) {
        return Ok(());
    }
    let mut groups: BTreeMap<[u8; 32], Vec<&str>> = BTreeMap::new();
    for id in ids {
        let Ok((mut f, _)) = super::open_audio(cache, id) else {
            continue;
        };
        let mut hasher = Sha256::new();
        let mut buf = [0; 65536];
        loop {
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        groups.entry(hasher.finalize().into()).or_default().push(id);
    }
    for group in groups.values().filter(|g| g.len() > 1) {
        let Some((latest, source)) = group
            .iter()
            .filter_map(|&id| index.get(id).map(|stamp| (*stamp, id)))
            .max()
        else {
            continue;
        };
        let doc = load_locked(root, source)?;
        // Publicar la copia completa también permite usarla si se retira la original.
        for &id in group {
            if index.get(id).copied() != Some(latest) {
                store_locked(root, id, &doc)?;
                index.insert(id.to_string(), latest);
            }
        }
    }
    Ok(())
}

pub(crate) async fn get(State(server): State<Shared>, Path(id): Path<String>) -> Response {
    if !allowed(&id) {
        return error(StatusCode::BAD_REQUEST, INVALID_ID);
    }
    match spawn_blocking(move || load(&server.cache, &id.to_ascii_lowercase())).await {
        Ok(Ok(sheet)) => Json(sheet).into_response(),
        Ok(Err(e)) if e.kind() == io::ErrorKind::NotFound => error(StatusCode::NOT_FOUND, MISSING),
        _ => error(StatusCode::INTERNAL_SERVER_ERROR, MISSING),
    }
}

pub(crate) async fn put(
    State(server): State<Shared>,
    Path(id): Path<String>,
    body: Result<Json<Sheet>, JsonRejection>,
) -> Response {
    if !allowed(&id) {
        return error(StatusCode::BAD_REQUEST, INVALID_ID);
    }
    let sheet = match body {
        Ok(Json(sheet)) if sheet.valid() => sheet,
        Err(e) if e.status() == StatusCode::PAYLOAD_TOO_LARGE => {
            return error(
                StatusCode::PAYLOAD_TOO_LARGE,
                "La letra supera 2 MiB de JSON.",
            )
        }
        _ => return error(StatusCode::BAD_REQUEST, INVALID),
    };
    match spawn_blocking(move || store(&server.cache, &id.to_ascii_lowercase(), &sheet)).await {
        Ok(Ok(())) => Json(json!({"ok":true})).into_response(),
        _ => error(StatusCode::INTERNAL_SERVER_ERROR, IO_ERROR),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random_hex;

    fn example(version: u64, revision: u32) -> Sheet {
        Sheet {
            source: "Archivo".into(),
            lines: vec![
                Line {
                    ms: 0,
                    text: "♪".into(),
                },
                Line {
                    ms: 250,
                    text: "Una línea\ny otra".into(),
                },
            ],
            offset: revision as i64 * 500,
            version,
            revision,
            instrumental: false,
        }
    }

    #[test]
    fn validate_lyrics_and_time_models() {
        let mut sheet = example(MAX_VERSION, 1);
        assert!(sheet.valid());
        sheet.version += 1;
        assert!(!sheet.valid());
        sheet.version = 1;
        sheet.offset = 30_001;
        assert!(!sheet.valid());
        sheet.offset = -30_000;
        sheet.lines[1].ms = -1;
        assert!(!sheet.valid());
        sheet.lines[0].ms = -1;
        assert!(sheet.valid());
        sheet.lines[0].text = "\0".into();
        assert!(!sheet.valid());
        sheet.lines[0].text = "a".repeat(MAX_TEXT);
        assert!(!sheet.valid());
        sheet.lines.clear();
        assert!(!sheet.valid());
        sheet.instrumental = true;
        assert!(sheet.valid());
    }

    #[test]
    fn newest_document_survives_racing_writers_and_interrupted_cleanup() {
        let dir = std::env::temp_dir().join(random_hex::<15>());
        let cache = dir.join("Audio");
        fs::create_dir_all(&cache).unwrap();
        assert!(manifest(&dir).unwrap().is_empty());
        let id = "pc0123456789abcdef";
        std::thread::scope(|pool| {
            for (version, revision) in [(20, 3), (19, 9), (21, 1), (1, 2), (21, 6)] {
                let cache = &cache;
                pool.spawn(move || store(cache, id, &example(version, revision)).unwrap());
            }
        });
        let expected = example(21, 6);
        let folder = folder(&dir, id, false).unwrap();
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        let stale = example(19, 3);
        fs::write(
            folder.join(filename(id, stale.stamp())),
            serde_json::to_vec(&stale).unwrap(),
        )
        .unwrap();
        fs::write(folder.join("surco-incomplete.part"), b"{").unwrap();
        let mut replay = example(21, 6);
        replay.offset = -750;
        store(&cache, id, &replay).unwrap();
        let saved = load(&cache, id).unwrap();
        assert_eq!(saved.offset, expected.offset);
        assert_eq!(saved.stamp(), expected.stamp());
        let reply = super::super::exchange(&cache, Default::default()).unwrap();
        assert_eq!(
            reply.lyrics,
            BTreeMap::from([(id.to_owned(), expected.stamp())])
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
