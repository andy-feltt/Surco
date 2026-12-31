//! La app webOS solicita con su clave un permiso para una única pista.
//! El reproductor nativo abre una URL HTTP normal y puede hacer búsquedas.
use super::{error, random_hex, sync, Shared};
use axum::{
    body::Bytes,
    extract::{ConnectInfo, MatchedPath, Path, Request, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;
use std::{
    collections::VecDeque,
    fs::File,
    io,
    net::{IpAddr, SocketAddr},
    ops::Range,
    process::Stdio,
    time::{Duration, Instant},
};
use tokio::{
    io::AsyncReadExt,
    process::Command,
    sync::{Semaphore, SemaphorePermit},
    task::spawn_blocking,
    time::timeout,
};

pub(super) const STREAM: &str = "/tv/stream/{file}";

pub(super) fn stream_route(req: &Request) -> bool {
    req.extensions()
        .get::<MatchedPath>()
        .is_some_and(|path| path.as_str() == STREAM)
}

// La aplicación instalada en la TV se abre desde file://. Los motores que
// serializan esos orígenes como "null" también requieren la clave de Surco.
// Se comprueba la ruta que resolvió Axum, no un prefijo del URI solicitado.
pub(super) fn origin(req: &Request) -> Option<HeaderValue> {
    let origin = req.headers().get(header::ORIGIN)?;
    if !matches!(
        origin.as_bytes(),
        b"null" | b"file://" | b"file://app.surco.tv" | b"file://app.surco.tv-webos"
    ) {
        return None;
    }
    let method = if req.method() == Method::OPTIONS {
        req.headers()
            .get(header::ACCESS_CONTROL_REQUEST_METHOD)?
            .to_str()
            .ok()?
    } else {
        req.method().as_str()
    };
    match (req.extensions().get::<MatchedPath>()?.as_str(), method) {
        ("/discover" | "/health" | "/tv/audio/{id}" | "/tv/cover/{id}", "GET")
        | ("/sync/stats" | "/sync" | "/tv/play/{id}", "POST")
        | (STREAM, "GET" | "HEAD")
        | ("/sync/lyrics/{id}", "GET" | "PUT") => Some(origin.clone()),
        _ => None,
    }
}

pub(super) fn preflight(req: &Request, allowed: bool, stream: bool) -> Response {
    let mut key = false;
    let requested = req
        .headers()
        .get(header::ACCESS_CONTROL_REQUEST_HEADERS)
        .and_then(|v| v.to_str().ok());
    let valid = if req.uri().path() == "/discover" {
        requested.is_none_or(|v| v.is_empty() || v.eq_ignore_ascii_case("content-type"))
    } else if stream {
        // Los motores antiguos pueden consultar CORS antes de pedir bytes.
        requested.is_none_or(|v| v.trim().eq_ignore_ascii_case("range"))
    } else {
        requested.is_some_and(|list| {
            list.split(',').all(|s| {
                let name = s.trim();
                if name.eq_ignore_ascii_case("x-surco-key") {
                    key = true;
                    true
                } else {
                    name.eq_ignore_ascii_case("content-type")
                }
            })
        }) && key
    };
    if !allowed || !valid {
        return error(
            StatusCode::FORBIDDEN,
            "Origen, método o cabeceras no permitidos.",
        );
    }
    let mut res = StatusCode::NO_CONTENT.into_response();
    let headers = res.headers_mut();
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_METHODS,
        req.headers()[header::ACCESS_CONTROL_REQUEST_METHOD].clone(),
    );
    headers.insert(
        header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static(if stream {
            "Range"
        } else {
            "X-Surco-Key, Content-Type"
        }),
    );
    headers.insert(
        header::ACCESS_CONTROL_MAX_AGE,
        HeaderValue::from_static("600"),
    );
    if req
        .headers()
        .get("access-control-request-private-network")
        .is_some_and(|v| v == "true")
    {
        headers.insert(
            "access-control-allow-private-network",
            HeaderValue::from_static("true"),
        );
    }
    res
}

const MAX_MP3: u64 = 64 * 1024 * 1024;
static CONVERSIONS: Semaphore = Semaphore::const_new(2);
const MAX_TICKETS: usize = 4;
const LIFETIME: Duration = Duration::from_secs(2 * 60 * 60);
// Un cliente lento puede seguir leyendo después de que su entrada haya
// abandonado la caché. Mantiene el permiso hasta liberar el último tramo.
static BUFFERS: Semaphore = Semaphore::const_new(MAX_TICKETS + 2);

struct Recording {
    data: Box<[u8]>,
    _permit: SemaphorePermit<'static>,
}

impl AsRef<[u8]> for Recording {
    fn as_ref(&self) -> &[u8] {
        &self.data
    }
}

struct Ticket {
    file: String,
    peer: IpAddr,
    expires: Instant,
    data: Bytes,
}

#[derive(Default)]
pub(super) struct Streams(VecDeque<Ticket>);

impl Streams {
    fn issue(&mut self, peer: IpAddr, data: Bytes, now: Instant) -> String {
        self.0.retain(|entry| entry.expires > now);
        if self.0.len() == MAX_TICKETS {
            self.0.pop_front();
        }
        let file = format!("{}.mp3", random_hex::<16>());
        let path = format!("/tv/stream/{file}");
        self.0.push_back(Ticket {
            file,
            peer,
            expires: now + LIFETIME,
            data,
        });
        path
    }

    fn lookup(&mut self, file: &str, peer: IpAddr, now: Instant) -> Option<Bytes> {
        self.0.retain(|entry| entry.expires > now);
        self.0
            .iter()
            .find(|entry| entry.peer == peer && entry.file == file)
            .map(|entry| entry.data.clone())
    }
}

async fn mp3(file: File) -> io::Result<Vec<u8>> {
    let mut cmd = Command::new("ffmpeg");
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

    // El descriptor ya validado evita reabrir rutas desde FFmpeg. Solo se
    // permite entrada Ogg por la tubería y se descartan carátulas y etiquetas.
    let mut child = cmd
        .args([
            "-hide_banner",
            "-nostdin",
            "-loglevel",
            "error",
            "-protocol_whitelist",
            "pipe",
            "-f",
            "ogg",
            "-i",
            "pipe:0",
            "-map",
            "0:a:0",
            "-vn",
            "-map_metadata",
            "-1",
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-write_xing",
            "0",
            "-id3v2_version",
            "0",
            "-f",
            "mp3",
            "pipe:1",
        ])
        .stdin(Stdio::from(file))
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let mut audio = Vec::new();
    let size = child
        .stdout
        .take()
        .expect("salida MP3")
        .take(MAX_MP3 + 1)
        .read_to_end(&mut audio)
        .await?;
    if size as u64 > MAX_MP3 {
        return Err(io::ErrorKind::FileTooLarge.into());
    }
    if !child.wait().await?.success() || size < 128 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(audio)
}

async fn prepare(server: Shared, id: String) -> Result<Bytes, Response> {
    if !sync::audio_id(&id) {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Identificador de pista inválido.",
        ));
    }
    let busy = |_| {
        error(
            StatusCode::SERVICE_UNAVAILABLE,
            "La PC está preparando otras pistas. Reintenta en unos segundos.",
        )
    };
    let _conversion = CONVERSIONS.try_acquire().map_err(busy)?;
    let permit = BUFFERS.try_acquire().map_err(busy)?;
    let Ok(Ok((file, _))) =
        spawn_blocking(move || sync::open_audio(&server.cache, &id.to_ascii_lowercase())).await
    else {
        return Err(error(
            StatusCode::NOT_FOUND,
            "El archivo aún no se encuentra en la PC.",
        ));
    };
    Err(match timeout(Duration::from_secs(90), mp3(file)).await {
        Ok(Ok(bytes)) => {
            return Ok(Bytes::from_owner(Recording {
                data: bytes.into_boxed_slice(),
                _permit: permit,
            }))
        }
        Ok(Err(e)) if e.kind() == io::ErrorKind::FileTooLarge => error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "El audio para la TV supera 64 MiB.",
        ),
        Ok(Err(_)) => error(
            StatusCode::UNPROCESSABLE_ENTITY,
            "No se pudo preparar el MP3. Comprueba la pista y FFmpeg con libmp3lame en la PC.",
        ),
        Err(_) => error(
            StatusCode::GATEWAY_TIMEOUT,
            "La conversión para la TV tardó demasiado.",
        ),
    })
}

// Solo se leen las primeras páginas Ogg de la pista local ya validada.
// El límite de la cabecera incluye el bloque de imagen en Base64.
fn embedded_cover(file: File) -> Option<Vec<u8>> {
    use super::cover::{field, number, picture};
    use std::io::{Cursor, Read};
    let mut prefix = Vec::new();
    file.take(6_500_000).read_to_end(&mut prefix).ok()?;
    let mut packets = ogg::PacketReader::new(Cursor::new(prefix));
    let head = packets.read_packet().ok()??;
    let tags = packets.read_packet().ok()??;
    if head.stream_serial() != tags.stream_serial() {
        return None;
    }
    let mut buf = tags.data.strip_prefix(b"OpusTags")?;
    field(&mut buf, false)?;
    for _ in 0..number(&mut buf, false)?.min(4096) {
        let Ok(tag) = std::str::from_utf8(field(&mut buf, false)?) else {
            continue;
        };
        let Some((name, value)) = tag.split_once('=') else {
            continue;
        };
        if name.eq_ignore_ascii_case("METADATA_BLOCK_PICTURE") {
            if let Some(data) = picture(value.trim()) {
                return Some(data);
            }
        }
    }
    None
}

pub(super) async fn cover(State(server): State<Shared>, Path(id): Path<String>) -> Response {
    if !sync::audio_id(&id) {
        return error(StatusCode::BAD_REQUEST, "Identificador de pista inválido.");
    }
    static COVERS: Semaphore = Semaphore::const_new(2);
    let Ok(permit) = COVERS.try_acquire() else {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            "Reintenta la portada más tarde.",
        );
    };
    let art = spawn_blocking(move || {
        let _keep = permit;
        let (file, _) = sync::open_audio(&server.cache, &id.to_ascii_lowercase()).ok()?;
        embedded_cover(file)
    })
    .await;
    let Ok(Some(image)) = art else {
        return error(
            StatusCode::NOT_FOUND,
            "La pista no tiene una portada disponible.",
        );
    };
    let mime = if image.starts_with(b"\x89PNG") {
        "image/png"
    } else {
        "image/jpeg"
    };
    (
        [
            (header::CONTENT_TYPE, mime),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        image,
    )
        .into_response()
}

// Compatibilidad con la aplicación 1.6.0.
pub(super) async fn audio(State(server): State<Shared>, Path(id): Path<String>) -> Response {
    match prepare(server, id).await {
        Ok(data) => ([(header::CONTENT_TYPE, "audio/mpeg")], data).into_response(),
        Err(response) => response,
    }
}

pub(super) async fn play(
    State(server): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
) -> Response {
    let data = match prepare(server.clone(), id).await {
        Ok(data) => data,
        Err(response) => return response,
    };
    let path = server
        .streams
        .lock()
        .unwrap()
        .issue(peer.ip(), data, Instant::now());
    Json(json!({"path": path})).into_response()
}

// Un único intervalo por petición. El límite superior de HTTP es inclusivo.
fn byte_range(raw: &str, len: usize) -> Option<Range<usize>> {
    let (unit, interval) = raw.split_once('=')?;
    if !unit.eq_ignore_ascii_case("bytes") || len == 0 {
        return None;
    }
    let (start, end) = interval.trim().split_once('-')?;
    let number = |s: &str| {
        if !s.bytes().all(|c| c.is_ascii_digit()) {
            return None;
        }
        s.parse::<usize>().ok()
    };
    if start.is_empty() {
        let count = number(end)?;
        return (count != 0).then_some(len.saturating_sub(count)..len);
    }
    let start = number(start)?;
    let stop = if end.is_empty() {
        len
    } else {
        number(end)?.min(len - 1) + 1
    };
    (start < stop).then_some(start..stop)
}

pub(super) async fn stream(
    State(server): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(file): Path<String>,
    headers: HeaderMap,
) -> Response {
    let data = server
        .streams
        .lock()
        .unwrap()
        .lookup(&file, peer.ip(), Instant::now());
    let Some(data) = data else {
        return error(
            StatusCode::UNAUTHORIZED,
            "Reinicia la reproducción para renovar el acceso.",
        );
    };
    // Bytes comparte el mismo MP3 entre peticiones. No se copia la pista al
    // saltar de posición ni se vuelve a lanzar FFmpeg. Axum elimina el cuerpo
    // de HEAD y mantiene la longitud que habría devuelto GET.
    let len = data.len();
    let common = [
        (header::ACCEPT_RANGES, "bytes"),
        (header::CONTENT_TYPE, "audio/mpeg"),
    ];
    let mut ranges = headers.get_all(header::RANGE).iter();
    let Some(requested) = ranges.next() else {
        return (common, [(header::CONTENT_LENGTH, len.to_string())], data).into_response();
    };
    let range = requested.to_str().ok().and_then(|raw| byte_range(raw, len));
    let Some(range) = range.filter(|_| ranges.next().is_none()) else {
        return (
            StatusCode::RANGE_NOT_SATISFIABLE,
            common,
            [
                (header::CONTENT_RANGE, format!("bytes */{len}")),
                (header::CONTENT_LENGTH, "0".to_owned()),
            ],
        )
            .into_response();
    };
    (
        StatusCode::PARTIAL_CONTENT,
        common,
        [
            (
                header::CONTENT_RANGE,
                format!("bytes {}-{}/{len}", range.start, range.end - 1),
            ),
            (header::CONTENT_LENGTH, range.len().to_string()),
        ],
        data.slice(range),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_ranges() {
        for (raw, interval) in [
            ("bytes=0-0", 0..1),
            ("bytes=4-9", 4..10),
            ("bytes=2-300", 2..10),
            ("bytes=-12", 0..10),
            ("bytes=-2", 8..10),
            ("BYTES=9-", 9..10),
        ] {
            assert_eq!(byte_range(raw, 10), Some(interval));
        }
        for raw in [
            "bytes=-0",
            "bytes=10-",
            "bytes=1-0",
            "bytes=-",
            "bytes=+2-",
            "bytes=1-2,5-6",
            "bytes=1-18446744073709551616",
            "frames=0-1",
        ] {
            assert_eq!(byte_range(raw, 10), None);
        }
    }

    #[test]
    fn tickets_are_private_bounded_and_expire() {
        let mut cache = Streams::default();
        let now = Instant::now();
        let tv = IpAddr::from([192, 168, 1, 2]);
        let other = IpAddr::from([192, 168, 1, 3]);
        let audio = Bytes::from_static(b"mp3");
        let path = cache.issue(tv, audio.clone(), now);
        let file = path.strip_prefix("/tv/stream/").unwrap();
        assert_eq!(file.len(), 36);
        assert!(cache.lookup(file, other, now).is_none());
        assert_eq!(
            cache.lookup(file, tv, now + LIFETIME - Duration::from_secs(1)),
            Some(audio.clone())
        );
        assert!(cache.lookup(file, tv, now + LIFETIME).is_none());
        assert!(cache.0.is_empty());
        let first = cache.issue(tv, audio.clone(), now);
        for _ in 0..MAX_TICKETS {
            assert_ne!(first, cache.issue(tv, audio.clone(), now));
        }
        assert_eq!(cache.0.len(), MAX_TICKETS);
        assert!(cache
            .lookup(first.rsplit('/').next().unwrap(), tv, now)
            .is_none());
    }
}
