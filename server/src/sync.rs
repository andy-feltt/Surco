//! Catálogo LAN. El nombre es exclusivamente informativo. La única parte del
//! nombre de archivo aportada por el cliente es un identificador validado.
pub(super) mod lyrics;
pub(super) mod stats;
use super::{error, random_hex, valid_audio, Shared};
use axum::{
    body::Body,
    extract::{rejection::JsonRejection, Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use http_body_util::BodyExt;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File, OpenOptions},
    io::{self, BufReader, Read, Seek, Write},
    path::{Path as FsPath, PathBuf},
    time::Duration,
};
use tokio::{io::AsyncWriteExt, sync::Semaphore, task::spawn_blocking, time::timeout};
use tokio_util::io::ReaderStream;

pub(super) const MAX_JSON: usize = 8 * 1024 * 1024;
const MAX_AUDIO: u64 = 512 * 1024 * 1024;
const MAX_VERSION: u64 = 9_007_199_254_740_991;
const DEMOS: [&str; 3] = ["demo1", "demo2", "demo3"];
const INVALID_ID: &str = "Identificador de pista inválido.";
const TOO_LARGE: &str = "Cada canción puede ocupar hasta 512 MiB.";
const INVALID_AUDIO: &str = "Se necesita un archivo Ogg Opus mono o estéreo completo.";
const IO_ERROR: &str = "No pude guardar los cambios en la PC. Revisa el espacio y los permisos.";
const CATALOG_ERROR: &str = "No pude leer o guardar el catálogo de la PC.";
static TRANSFERS: Semaphore = Semaphore::const_new(4);

pub(super) fn audio_id(id: &str) -> bool {
    let hex = |s: &str| s.bytes().all(|c| c.is_ascii_hexdigit());
    if valid_audio(id)
        || id
            .strip_prefix("pc")
            .is_some_and(|s| s.len() == 16 && hex(s))
    {
        return true;
    }
    id.len() == 36
        && id.bytes().enumerate().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                c == b'-'
            } else {
                c.is_ascii_hexdigit()
            }
        })
}

fn link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT;
        meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    }
    #[cfg(not(windows))]
    {
        meta.is_symlink()
    }
}

pub(super) fn real_dir(path: &FsPath) -> io::Result<()> {
    let meta = path.symlink_metadata()?;
    if !meta.is_dir() || link(&meta) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    Ok(())
}

fn open_regular(path: &FsPath, lock_file: bool) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).write(lock_file).create(lock_file);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT;
        options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path)?;
    let meta = file.metadata()?;
    if !meta.is_file() || link(&meta) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    Ok(file)
}

pub(super) fn read_regular(path: &FsPath, limit: u64) -> io::Result<Vec<u8>> {
    let file = open_regular(path, false)?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > limit {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(bytes)
}

// También elimina el archivo de preparación si se corta la conexión durante el PUT.
struct Temp(PathBuf);
impl Temp {
    fn new(root: &FsPath) -> io::Result<(Self, File)> {
        let path = root.join(format!("surco-{}.part", random_hex::<16>()));
        let file = File::create_new(&path)?;
        Ok((Self(path), file))
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

// MoveFileW no sustituye el destino. En Unix link tiene la misma exclusión
// atómica y el guard de Temp elimina el nombre provisional.
pub(super) fn publish(src: &FsPath, dst: &FsPath) -> io::Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::MoveFileW;
        let wide = |p: &FsPath| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
        let (src, dst) = (wide(src), wide(dst));
        // SAFETY: dos rutas internas UTF-16 terminadas en cero y válidas durante la llamada.
        if unsafe { MoveFileW(src.as_ptr(), dst.as_ptr()) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        fs::hard_link(src, dst)
    }
}

// Una onda incompleta o de otro formato no debe impedir compartir la pista.
fn read_wave<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Vec<u8>, D::Error> {
    let data = serde_json::Value::deserialize(input)?;
    let Some(samples) = data.as_array().filter(|values| values.len() == 34) else {
        return Ok(Vec::new());
    };
    let mut heights = Vec::with_capacity(samples.len());
    for sample in samples {
        let Some(level @ 10..=100) = sample.as_u64() else {
            return Ok(Vec::new());
        };
        heights.push(level as u8);
    }
    Ok(heights)
}

#[derive(Clone, Default, Serialize, Deserialize)]
struct Entry {
    favorite: bool,
    version: u64,
    #[serde(default)]
    name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    artist: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    genre: String,
    #[serde(
        default,
        deserialize_with = "read_wave",
        skip_serializing_if = "Vec::is_empty"
    )]
    wave: Vec<u8>,
}

#[derive(Default, Serialize, Deserialize)]
pub(super) struct Catalog {
    tracks: BTreeMap<String, Entry>,
    #[serde(default, skip_serializing)]
    waves: bool,
}

#[derive(Serialize)]
struct Reply {
    tracks: BTreeMap<String, Entry>,
    upload: Vec<String>,
    lyrics: BTreeMap<String, lyrics::Stamp>,
}

// Tanto el catálogo en disco como la respuesta admiten 8 MiB. Si no caben
// las ondas se conservan las canciones, las favoritas y los datos de letras.
fn catalog_json<T: Serialize>(
    data: &mut T,
    tracks: impl FnOnce(&mut T) -> &mut BTreeMap<String, Entry>,
) -> io::Result<Vec<u8>> {
    let mut bytes = serde_json::to_vec(data)?;
    if bytes.len() > MAX_JSON {
        for track in tracks(data).values_mut() {
            track.wave.clear();
        }
        bytes = serde_json::to_vec(data)?;
        if bytes.len() > MAX_JSON {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
    }
    Ok(bytes)
}

impl Catalog {
    fn apply(&mut self, id: String, mut update: Entry) {
        for field in [&mut update.name, &mut update.artist, &mut update.genre] {
            *field = field
                .trim()
                .chars()
                .filter(|c| !c.is_control())
                .take(280)
                .collect();
        }
        if update.version > MAX_VERSION {
            update.version = 0;
            update.favorite = false;
        } else if update.version == 0 && update.favorite {
            update.version = 1;
        }
        let saved = self.tracks.entry(id).or_default();
        // La onda pertenece al audio y no depende de la versión de favorita.
        if !update.wave.is_empty() {
            saved.wave = update.wave;
        }
        let wins = (update.version, update.favorite) > (saved.version, saved.favorite);
        if wins {
            saved.version = update.version;
            saved.favorite = update.favorite;
        }
        if !update.name.is_empty() && (wins || saved.name.is_empty()) {
            saved.name = update.name;
        }
        if !update.genre.is_empty() && (wins || saved.genre.is_empty()) {
            saved.genre = update.genre;
        }
        // Clientes anteriores a 1.6 pueden enviar solo título y favorita.
        if !update.artist.is_empty() && (wins || saved.artist.is_empty()) {
            saved.artist = update.artist;
        }
    }
}

fn lock_catalog(cache: &FsPath) -> io::Result<(&FsPath, File)> {
    let root = cache.parent().ok_or(io::ErrorKind::InvalidInput)?;
    real_dir(root)?;
    real_dir(cache)?;
    // El archivo de bloqueo permanece separado del JSON sustituido atómicamente.
    // El bloqueo cubre leer, combinar y publicar, también entre procesos.
    let lock = open_regular(&root.join("catalogo.lock"), true)?;
    lock.lock()?;
    Ok((root, lock))
}

fn exchange(cache: &FsPath, changes: Catalog) -> io::Result<Reply> {
    let (root, _lock) = lock_catalog(cache)?;
    let path = root.join("catalogo.json");
    let previous = match read_regular(&path, MAX_JSON as u64) {
        Ok(data) => data,
        Err(e) if e.kind() == io::ErrorKind::NotFound => br#"{"tracks":{}}"#.to_vec(),
        Err(e) => return Err(e),
    };
    let mut catalog: Catalog = serde_json::from_slice(&previous)?;
    let mut available = BTreeSet::new();
    let mut sizes: BTreeMap<u64, Vec<String>> = BTreeMap::new();
    for item in fs::read_dir(cache)? {
        let item = item?;
        let name = item.file_name();
        let Some(id) = name
            .to_str()
            .and_then(|s| s.strip_suffix(".opus"))
            .filter(|id| audio_id(id))
        else {
            continue;
        };
        let Ok(meta) = item.path().symlink_metadata() else {
            continue;
        };
        if meta.is_file() && !link(&meta) && (128..=MAX_AUDIO).contains(&meta.len()) {
            available.insert(id.to_ascii_lowercase());
            sizes
                .entry(meta.len())
                .or_default()
                .push(id.to_ascii_lowercase());
            // Una canción en caché solo se anuncia cuando una biblioteca la comparte.
        }
    }
    for id in DEMOS {
        catalog.tracks.entry(id.to_owned()).or_default();
        available.insert(id.to_owned());
    }
    let mut upload = Vec::new();
    for (id, entry) in changes.tracks {
        let id = id.to_ascii_lowercase();
        if !available.contains(&id) {
            upload.push(id.clone());
        }
        catalog.apply(id, entry);
    }
    let bytes = catalog_json(&mut catalog, |c| &mut c.tracks)?;
    if bytes != previous {
        let (temp, mut file) = Temp::new(root)?;
        file.write_all(&bytes)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp.0, path)?;
    }
    catalog.tracks.retain(|id, _| available.contains(id));
    if !changes.waves {
        for entry in catalog.tracks.values_mut() {
            entry.wave.clear();
        }
    }
    let mut stamps = lyrics::manifest(root)?;
    for ids in sizes.values_mut().filter(|ids| ids.len() > 1) {
        ids.retain(|id| catalog.tracks.contains_key(id));
        lyrics::reconcile_copies(cache, root, ids, &mut stamps)?;
    }
    Ok(Reply {
        tracks: catalog.tracks,
        upload,
        lyrics: stamps,
    })
}

pub(super) async fn merge(
    State(server): State<Shared>,
    body: Result<Json<Catalog>, JsonRejection>,
) -> Response {
    let changes = match body {
        Ok(Json(c)) => c,
        Err(e) if e.status() == StatusCode::PAYLOAD_TOO_LARGE => {
            return error(StatusCode::PAYLOAD_TOO_LARGE, "El catálogo supera 8 MiB.")
        }
        Err(_) => {
            return error(
                StatusCode::BAD_REQUEST,
                "Se necesita un catálogo de canciones válido.",
            )
        }
    };
    if changes
        .tracks
        .keys()
        .any(|id| !audio_id(id) && !DEMOS.contains(&id.as_str()))
    {
        return error(StatusCode::BAD_REQUEST, INVALID_ID);
    }
    match spawn_blocking(move || {
        let mut reply = exchange(&server.cache, changes)?;
        catalog_json(&mut reply, |r| &mut r.tracks)
    })
    .await
    {
        Ok(Ok(bytes)) => ([(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
        Ok(Err(e)) if e.kind() == io::ErrorKind::FileTooLarge => {
            error(StatusCode::PAYLOAD_TOO_LARGE, "El catálogo supera 8 MiB.")
        }
        _ => error(StatusCode::INTERNAL_SERVER_ERROR, CATALOG_ERROR),
    }
}

pub(super) fn open_audio(cache: &FsPath, id: &str) -> io::Result<(File, u64)> {
    real_dir(cache)?;
    let mut file = open_regular(&cache.join(format!("{id}.opus")), false)?;
    let size = file.metadata()?.len();
    let mut head = [0; 47];
    file.read_exact(&mut head)?;
    if !(128..=MAX_AUDIO).contains(&size)
        || !head.starts_with(b"OggS")
        || &head[28..36] != b"OpusHead"
        || !matches!(head[37], 1 | 2)
    {
        return Err(io::ErrorKind::InvalidData.into());
    }
    file.rewind()?;
    Ok((file, size))
}

pub(super) async fn stream(server: Shared, id: String) -> Response {
    let id = id.to_ascii_lowercase();
    let src = id.clone();
    let Ok(Ok((file, size))) = spawn_blocking(move || open_audio(&server.cache, &src)).await else {
        return error(
            StatusCode::NOT_FOUND,
            "El archivo aún no se encuentra en la PC.",
        );
    };
    (
        [
            (header::CONTENT_TYPE, "audio/ogg; codecs=opus".to_string()),
            (header::CONTENT_LENGTH, size.to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{id}.opus\""),
            ),
        ],
        Body::from_stream(ReaderStream::new(tokio::fs::File::from_std(file))),
    )
        .into_response()
}

pub(super) async fn get(State(server): State<Shared>, Path(id): Path<String>) -> Response {
    if !audio_id(&id) {
        return error(StatusCode::BAD_REQUEST, INVALID_ID);
    }
    stream(server, id).await
}

// Valida una página Ogg cada vez (hasta 65 025 bytes). El servidor no necesita
// decodificar el audio ni cargar toda una portada para comprobar el contenedor.
fn opus(path: &FsPath) -> Option<()> {
    let mut input = BufReader::new(open_regular(path, false).ok()?);
    let mut serial = [0; 4];
    let mut skip = 0;
    let mut pending = 0;
    let mut packets = 0;
    for index in 0..u32::MAX {
        let mut head = [0; 27];
        input.read_exact(&mut head).ok()?;
        if !head.starts_with(b"OggS")
            || head[5] & !7 != 0
            || head[18..22] != index.to_le_bytes()
            || head[26] == 0
        {
            return None;
        }
        let (mut page, count) = ogg::reading::PageParser::new(head).ok()?;
        let mut segments = vec![0; count];
        input.read_exact(&mut segments).ok()?;
        if index == 0 {
            if head[5] != 2 || count != 1 || segments[0] < 19 {
                return None;
            }
            serial.copy_from_slice(&head[14..18]);
        } else if head[14..18] != serial || head[5] & 2 != 0 || (head[5] & 1 != 0) != (pending != 0)
        {
            return None;
        }
        for &segment in &segments {
            pending += u32::from(segment);
            // Limitar etiquetas e impedir paquetes de audio enormes en los clientes.
            if pending
                > if packets == 1 {
                    16 * 1024 * 1024
                } else {
                    65535
                }
            {
                return None;
            }
            if segment != 255 {
                if pending == 0 {
                    return None;
                }
                packets += 1;
                pending = 0;
            }
        }
        let mut data = vec![0; page.parse_segments(segments)];
        input.read_exact(&mut data).ok()?;
        if index == 0 {
            if !data.starts_with(b"OpusHead")
                || !(1..=15).contains(&data[8])
                || !matches!(data[9], 1 | 2)
            {
                return None;
            }
            skip = u16::from_le_bytes([data[10], data[11]]) as u64;
        } else if index == 1 && !data.starts_with(b"OpusTags") {
            return None;
        }
        page.parse_packet_data(data).ok()?; // Incluye la suma CRC de la página.
        if head[5] & 4 != 0 {
            let end = u64::from_le_bytes(head[6..14].try_into().ok()?);
            return (packets >= 3
                && pending == 0
                && end > skip
                && end <= 48_000 * 86_400
                && input.read(&mut [0]).ok()? == 0)
                .then_some(());
        }
    }
    None
}

pub(super) async fn put(
    State(server): State<Shared>,
    Path(id): Path<String>,
    headers: HeaderMap,
    mut body: Body,
) -> Response {
    if !audio_id(&id) {
        return error(StatusCode::BAD_REQUEST, INVALID_ID);
    }
    if headers
        .get(header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .is_some_and(|len| len > MAX_AUDIO)
    {
        return error(StatusCode::PAYLOAD_TOO_LARGE, TOO_LARGE);
    }
    let Ok(_permit) = TRANSFERS.acquire().await else {
        return error(StatusCode::SERVICE_UNAVAILABLE, IO_ERROR);
    };
    let cache = &server.cache;
    let id = id.to_ascii_lowercase();
    let dst = cache.join(format!("{id}.opus"));
    let Ok((temp, file)) = real_dir(cache).and_then(|_| Temp::new(cache)) else {
        return error(StatusCode::INTERNAL_SERVER_ERROR, IO_ERROR);
    };
    let mut out = tokio::io::BufWriter::with_capacity(128 * 1024, tokio::fs::File::from_std(file));
    let mut size = 0;
    loop {
        let frame = match timeout(Duration::from_secs(60), body.frame()).await {
            Ok(None) => break,
            Ok(Some(Ok(frame))) => frame,
            Ok(Some(Err(_))) => return error(StatusCode::BAD_REQUEST, INVALID_AUDIO),
            Err(_) => {
                return error(
                    StatusCode::REQUEST_TIMEOUT,
                    "Se interrumpió la transferencia.",
                )
            }
        };
        let Ok(chunk) = frame.into_data() else {
            continue;
        };
        size += chunk.len() as u64;
        if size > MAX_AUDIO {
            return error(StatusCode::PAYLOAD_TOO_LARGE, TOO_LARGE);
        }
        if out.write_all(&chunk).await.is_err() {
            return error(StatusCode::INTERNAL_SERVER_ERROR, IO_ERROR);
        }
    }
    if size < 128 {
        return error(StatusCode::BAD_REQUEST, INVALID_AUDIO);
    }
    if out.flush().await.is_err() || out.get_ref().sync_all().await.is_err() {
        return error(StatusCode::INTERNAL_SERVER_ERROR, IO_ERROR);
    }
    drop(out);
    let result = spawn_blocking(move || {
        opus(&temp.0)?;
        Some(match publish(&temp.0, &dst) {
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                open_audio(&server.cache, &id).map(|_| false)
            }
            result => result.map(|_| true),
        })
    })
    .await;
    match result {
        Ok(Some(Ok(stored))) => Json(json!({"ok":true, "stored":stored})).into_response(),
        Ok(None) => error(StatusCode::BAD_REQUEST, INVALID_AUDIO),
        _ => error(StatusCode::INTERNAL_SERVER_ERROR, IO_ERROR),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    #[test]
    fn known_audio_ids_only() {
        for id in [
            "pc00abcdef12345678",
            "yt0000000000000000000000",
            "sp00112233445566778899001122334455667788990011",
            "2aa0c9f5-d7c2-4412-9d80-6cb429c45df7",
        ] {
            assert!(audio_id(id), "{id}");
        }
        for id in [
            "demo1",
            "demo4",
            "pc000000000000000",
            "pc../clave.txt",
            "yt..%2F",
            "2aa0c9f5-d7c2-4412-9d80-6cb429c45dfg",
            "2aa0c9f5_d7c2-4412-9d80-6cb429c45df7",
        ] {
            assert!(!audio_id(id), "{id}");
        }
    }

    #[test]
    fn newest_version_and_favorite_tie_break() {
        let mut c = Catalog::default();
        for (version, favorite) in [
            (4, false),
            (4, true),
            (4, false),
            (3, false),
            (MAX_VERSION + 1, false),
        ] {
            c.apply(
                "demo1".into(),
                Entry {
                    version,
                    favorite,
                    name: "á".repeat(400),
                    artist: " Mar\nAbierto ".into(),
                    ..Entry::default()
                },
            );
        }
        let winner = &c.tracks["demo1"];
        assert_eq!(winner.version, 4);
        assert!(winner.favorite);
        assert_eq!(winner.name.chars().count(), 280);
        c.apply(
            "demo1".into(),
            Entry {
                version: 5,
                favorite: false,
                ..Entry::default()
            },
        );
        assert!(!c.tracks["demo1"].favorite);
        assert_eq!(c.tracks["demo1"].artist, "MarAbierto");
        c.apply(
            "demo2".into(),
            Entry {
                version: 0,
                favorite: true,
                ..Entry::default()
            },
        );
        assert_eq!(c.tracks["demo2"].version, 1);
    }

    #[test]
    fn malformed_wave_does_not_reject_metadata() {
        for invalid in [
            json!(null),
            json!({"source":"unknown"}),
            json!(vec![10; 33]),
            json!(vec![10; 35]),
            json!(vec![9; 34]),
            json!(vec![101; 34]),
            json!(vec![35.5; 34]),
            json!(vec!["35"; 34]),
        ] {
            let track: Entry = serde_json::from_value(json!({
                "favorite": true, "version": 3, "wave": invalid
            }))
            .unwrap();
            assert!(track.wave.is_empty());
            assert!(track.favorite);
        }
    }

    #[test]
    fn oversized_catalog_omits_only_optional_waves() {
        let mut catalog = Catalog::default();
        catalog.tracks.insert(
            "demo1".into(),
            Entry {
                name: "x".repeat(MAX_JSON - 100),
                wave: vec![100; 34],
                favorite: true,
                ..Entry::default()
            },
        );
        let bytes = catalog_json(&mut catalog, |c| &mut c.tracks).unwrap();
        assert!(bytes.len() <= MAX_JSON);
        let track = &catalog.tracks["demo1"];
        assert!(track.wave.is_empty());
        assert!(track.favorite);
        assert_eq!(track.name.len(), MAX_JSON - 100);
    }

    #[test]
    fn concurrent_writers_preserve_unsent_entries() {
        let dir = std::env::temp_dir().join(random_hex::<15>());
        let cache = dir.join("Audio");
        fs::create_dir_all(&cache).unwrap();
        thread::scope(|pool| {
            for n in 0..8 {
                let cache = &cache;
                pool.spawn(move || {
                    let mut c = Catalog::default();
                    c.apply(format!("pc{n:016x}"), Entry::default());
                    c.apply(
                        "demo2".into(),
                        Entry {
                            version: n,
                            favorite: n % 2 == 1,
                            ..Entry::default()
                        },
                    );
                    let r = exchange(cache, c).unwrap();
                    assert_eq!(r.upload, vec![format!("pc{n:016x}")]);
                    assert_eq!(r.tracks.len(), 3);
                });
            }
        });
        let reply = exchange(&cache, Catalog::default()).unwrap();
        assert_eq!(reply.tracks["demo2"].version, 7);
        let saved: Catalog =
            serde_json::from_slice(&fs::read(dir.join("catalogo.json")).unwrap()).unwrap();
        assert_eq!(saved.tracks.len(), 11);
        fs::remove_dir_all(dir).unwrap();
    }
}
