//! Servidor local de Surco. El usuario lo inicia y detiene desde una consola de Windows.
#[path = "../../src/cover.rs"]
mod cover;
mod discovery;
#[path = "../../src/listening.rs"]
mod listening;
mod media;
mod sources;
mod sync;
mod tv;

use axum::{
    extract::{rejection::JsonRejection, ConnectInfo, DefaultBodyLimit, Path, Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sources::{Source, Track};
use std::{
    collections::VecDeque,
    env, fs, io,
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket},
    path::{Path as FsPath, PathBuf},
    sync::{Arc, Mutex},
};
use tokio::{net::TcpListener, sync::mpsc};

#[derive(Clone, Serialize)]
struct Job {
    id: String,
    #[serde(skip)]
    source: Source,
    status: &'static str,
    message: String,
    total: usize,
    items: Vec<Track>,
}
impl Job {
    fn active(&self) -> bool {
        matches!(self.status, "queued" | "running")
    }
}
struct Server {
    identity: discovery::Identity,
    key: String,
    cache: PathBuf,
    streams: Mutex<tv::Streams>,
    jobs: Mutex<VecDeque<Job>>,
    queue: mpsc::Sender<String>,
}
type Shared = Arc<Server>;

impl Server {
    fn update<T>(&self, id: &str, f: impl FnOnce(&mut Job) -> T) -> T {
        let mut jobs = self.jobs.lock().unwrap();
        f(jobs
            .iter_mut()
            .find(|j| j.id == id)
            .expect("Los trabajos activos no caducan"))
    }
}

fn random_hex<const N: usize>() -> String {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).expect("Sin aleatoriedad del sistema");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn local(ip: IpAddr) -> bool {
    matches!(ip,IpAddr::V4(v4) if v4.is_loopback() || v4.is_private())
}
fn error(code: StatusCode, message: &str) -> Response {
    (code, Json(json!({"error":message}))).into_response()
}
async fn authorize(
    State(server): State<Shared>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    req: Request,
    next: Next,
) -> Response {
    if !local(peer.ip()) {
        return error(StatusCode::FORBIDDEN, "Se requiere conexión por red local.");
    }
    // El reproductor nativo no puede adjuntar cabeceras privadas. Solo la
    // ruta de reproducción valida en su lugar un permiso temporal por IP.
    let origin = tv::origin(&req);
    let stream = tv::stream_route(&req);
    let discovery = req.method() == axum::http::Method::GET
        && req
            .extensions()
            .get::<axum::extract::MatchedPath>()
            .is_some_and(|path| path.as_str() == "/discover");
    let mut res = if req.method() == axum::http::Method::OPTIONS {
        tv::preflight(&req, origin.is_some(), stream)
    } else if !discovery
        && !(stream
            && matches!(
                *req.method(),
                axum::http::Method::GET | axum::http::Method::HEAD
            ))
        && req.headers().get("X-Surco-Key").map(|v| v.as_bytes()) != Some(server.key.as_bytes())
    {
        error(
            StatusCode::UNAUTHORIZED,
            "Código incorrecto. Copia el que aparece en la PC.",
        )
    } else {
        next.run(req).await
    };
    if let Some(origin) = origin {
        if stream {
            res.headers_mut().insert(
                header::ACCESS_CONTROL_EXPOSE_HEADERS,
                header::HeaderValue::from_static("Accept-Ranges, Content-Range, Content-Length"),
            );
        }
        res.headers_mut()
            .insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
        res.headers_mut()
            .append(header::VARY, header::HeaderValue::from_static("Origin"));
    }
    res.headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    res
}
async fn health(State(s): State<Shared>) -> Json<Value> {
    let mut info = s.identity.info();
    for (k, v) in json!({"ok":true,"sync":1,"lyrics":1,"tv":1,"tvStream":1,"tvCover":1,"stats":1})
        .as_object()
        .unwrap()
    {
        info[k] = v.clone();
    }
    Json(info)
}

#[derive(Deserialize)]
struct Submit {
    url: String,
}
async fn submit(
    State(server): State<Shared>,
    body: Result<Json<Submit>, JsonRejection>,
) -> Response {
    let Ok(Json(input)) = body else {
        return error(StatusCode::BAD_REQUEST, "Falta el campo url en JSON.");
    };
    let source = match sources::parse(&input.url) {
        Ok(s) => s,
        Err(e) => return error(StatusCode::BAD_REQUEST, &e),
    };
    let mut jobs = server.jobs.lock().unwrap();
    if let Some(job) = jobs.iter().find(|j| j.active() && j.source == source) {
        return Json(json!({"id":job.id})).into_response();
    }
    let id = random_hex::<8>();
    if server.queue.try_send(id.clone()).is_err() {
        return error(
            StatusCode::TOO_MANY_REQUESTS,
            "La cola está llena. Espera a que termine otra descarga.",
        );
    }
    // La cola permite hasta ocho solicitudes pendientes más una en curso.
    while jobs.len() >= 24 {
        if let Some(index) = jobs.iter().position(|j| !j.active()) {
            jobs.remove(index);
        } else {
            break;
        }
    }
    jobs.push_back(Job {
        id: id.clone(),
        source,
        status: "queued",
        message: "En cola en la PC".into(),
        total: 0,
        items: vec![],
    });
    Json(json!({"id":id})).into_response()
}

async fn status(State(server): State<Shared>, Path(id): Path<String>) -> Response {
    let job = server
        .jobs
        .lock()
        .unwrap()
        .iter()
        .find(|j| j.id == id)
        .cloned();
    match job {
        Some(job) => Json(job).into_response(),
        None => error(
            StatusCode::NOT_FOUND,
            "El trabajo ya no está disponible. Vuelve a pegar el enlace.",
        ),
    }
}
fn valid_audio(id: &str) -> bool {
    let Some(raw) = id
        .strip_prefix("yt")
        .filter(|x| x.len() == 22)
        .or_else(|| id.strip_prefix("sp").filter(|x| x.len() == 44))
    else {
        return false;
    };
    raw.bytes().all(|b| b.is_ascii_hexdigit())
}
async fn audio(State(server): State<Shared>, Path(id): Path<String>) -> Response {
    if !valid_audio(&id) {
        return error(StatusCode::BAD_REQUEST, "Identificador de pista inválido.");
    }
    sync::stream(server, id).await
}

async fn work(server: Shared, mut rx: mpsc::Receiver<String>) {
    while let Some(id) = rx.recv().await {
        let source = server.update(&id, |j| {
            j.status = "running";
            j.message = "Consultando el enlace…".into();
            j.source.clone()
        });
        let catalog = match sources::resolve(source).await {
            Ok(c) => c,
            Err(e) => {
                eprintln!("{e}");
                server.update(&id, |j| {
                    j.status = "error";
                    j.message = e;
                });
                continue;
            }
        };
        let total = catalog.tracks.len();
        println!("Se procesarán {total} pistas. {}", catalog.note);
        server.update(&id, |j| {
            j.total = total;
            j.items = catalog.tracks;
        });
        let mut ready = 0;
        for n in 0..total {
            let mut track = server.update(&id, |j| {
                j.message = format!("Procesando {} de {total}. {}", n + 1, catalog.note);
                let t = &mut j.items[n];
                if t.status == "pending" {
                    t.message = if t.video.is_some() {
                        "Preparando Opus…"
                    } else {
                        "Buscando en YouTube…"
                    }
                    .into();
                }
                t.clone()
            });
            if track.status == "error" {
                continue;
            }
            match media::download(&server.cache, &mut track).await {
                Ok(msg) => {
                    track.status = "ready";
                    track.message = msg;
                    ready += 1;
                }
                Err(e) => {
                    track.status = "error";
                    track.message = e;
                }
            }
            println!("  {}/{}  {}  {}", n + 1, total, track.title, track.message);
            server.update(&id, |j| j.items[n] = track);
        }
        server.update(&id, |j| {
            j.status = if ready > 0 { "done" } else { "error" };
            j.message = if ready == 0 && total == 1 {
                j.items[0].message.clone()
            } else if ready < total {
                format!(
                    "{ready} de {total} listas. {} sin descargar. {}",
                    total - ready,
                    catalog.note
                )
            } else {
                format!("Descarga completada. {ready} de {total}. {}", catalog.note)
            };
            println!("{}\n", j.message);
        });
    }
}

fn pairing_key(dir: &FsPath) -> io::Result<String> {
    let path = dir.join("clave.txt");
    if path.is_file() {
        let data = fs::read_to_string(path)?;
        let code = data.trim();
        if code.len() == 12 && code.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Ok(code.into());
        }
        return Err(io::Error::other(
            "Clave dañada. Mueve clave.txt y vuelve a iniciar el servidor.",
        ));
    }
    let key = random_hex::<6>();
    fs::write(path, &key)?;
    Ok(key)
}
fn discover_lan() -> Option<Ipv4Addr> {
    // Consultar la ruta IPv4 predeterminada mediante UDP no envía datagramas.
    let sock = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    sock.connect(("192.0.2.1", 80)).ok()?;
    match sock.local_addr().ok()?.ip() {
        IpAddr::V4(ip) if ip.is_private() => Some(ip),
        _ => None,
    }
}
fn routes(server: Shared) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/discover", get(discovery::get))
        .route(
            "/sync/stats",
            post(sync::stats::exchange).layer(DefaultBodyLimit::max(listening::LIMIT)),
        )
        .route("/jobs", post(submit).layer(DefaultBodyLimit::max(8 * 1024)))
        .route("/jobs/{id}", get(status))
        .route("/audio/{id}", get(audio))
        .route(
            "/sync",
            post(sync::merge).layer(DefaultBodyLimit::max(sync::MAX_JSON)),
        )
        .route("/sync/audio/{id}", get(sync::get).put(sync::put))
        .route("/tv/audio/{id}", get(tv::audio))
        .route("/tv/cover/{id}", get(tv::cover))
        .route("/tv/play/{id}", post(tv::play))
        .route(tv::STREAM, get(tv::stream))
        .route(
            "/sync/lyrics/{id}",
            get(sync::lyrics::get)
                .put(sync::lyrics::put)
                .layer(DefaultBodyLimit::max(sync::lyrics::MAX_BODY)),
        )
        .fallback(|| async { error(StatusCode::NOT_FOUND, "Ruta desconocida.") })
        .method_not_allowed_fallback(|| async {
            error(StatusCode::METHOD_NOT_ALLOWED, "Método no permitido.")
        })
        .layer(middleware::from_fn_with_state(server.clone(), authorize))
        .with_state(server)
}

async fn start() -> Result<(), String> {
    media::prerequisites().await?;
    let dir = env::var_os("SURCO_DATA")
        .map(PathBuf::from)
        .or_else(|| env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("Surco")))
        .unwrap_or_else(|| PathBuf::from("datos-surco"));
    let cache = dir.join("Audio");
    fs::create_dir_all(&cache).map_err(|e| format!("No se pudo crear la carpeta local. {e}"))?;
    sync::real_dir(&dir)
        .and_then(|_| sync::real_dir(&cache))
        .map_err(|_| "La carpeta de datos y Audio deben ser directorios locales sin enlaces.")?;
    let key = pairing_key(&dir).map_err(|e| e.to_string())?;
    let port: u16 = env::var("SURCO_PORT")
        .unwrap_or_else(|_| "8787".into())
        .parse()
        .ok()
        .filter(|p| *p > 0)
        .ok_or("Puerto incorrecto")?;
    let ip = match env::var("SURCO_IP") {
        Ok(s) => s
            .parse::<Ipv4Addr>()
            .ok()
            .filter(|v| v.is_private() || v.is_loopback())
            .ok_or("Indica una IPv4 privada en SURCO_IP.")?,
        Err(_) => discover_lan().unwrap_or(Ipv4Addr::LOCALHOST),
    };
    let listener = TcpListener::bind((ip, port)).await.map_err(|e| {
        format!("No se pudo escuchar en {ip}:{port}. Cierra otros servidores Surco. {e}")
    })?;
    let (queue, rx) = mpsc::channel(8);
    let server = Arc::new(Server {
        identity: discovery::Identity::open(&dir, ip, port).map_err(|e| e.to_string())?,
        key: key.clone(),
        streams: Mutex::default(),
        jobs: Mutex::new(VecDeque::new()),
        cache: cache.clone(),
        queue,
    });
    println!("\n  SURCO    ·    Servidor de música\n");
    if ip.is_loopback() {
        println!("  Modo local. Para usar el teléfono, conecta la PC a una red privada y reinicia el servidor.");
    }
    println!(
        "  Dirección      http://{ip}:{port}\n  Código         {key}\n\n  Audio          {}\n",
        cache.display()
    );
    println!("  Introduce la dirección y el código en Ajustes de Surco.");
    println!("  Usa solo una red privada de confianza. La conexión HTTP va sin cifrar.");
    println!("  Deja esta ventana abierta durante las descargas. Ctrl+C para salir.\n");
    if ip.is_private() {
        tokio::spawn(discovery::listen(server.clone()));
    }
    tokio::spawn(work(server.clone(), rx));
    let app = routes(server.clone());
    if !ip.is_loopback() {
        if let Ok(local) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await {
            let local_app = app.clone();
            tokio::spawn(async move {
                let _ = axum::serve(
                    local,
                    local_app.into_make_service_with_connect_info::<SocketAddr>(),
                )
                .await;
            });
        }
    }
    // La app de Windows administra SURCO_IP al lanzar su proceso hijo.
    // En modo independiente seguimos los cambios DHCP de la interfaz privada
    // sin perder descargas en curso, el puerto ni la identidad de la PC.
    let follow = ip.is_private() && env::var_os("SURCO_IP").is_none();
    let mut bound = ip;
    let mut listener = listener;
    loop {
        let task = axum::serve(
            listener,
            app.clone()
                .into_make_service_with_connect_info::<SocketAddr>(),
        );
        if !follow {
            return task.await.map_err(|e| e.to_string());
        }
        let replacement = async {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                let Some(next) = discover_lan().filter(|candidate| *candidate != bound) else {
                    continue;
                };
                if let Ok(socket) = TcpListener::bind((next, port)).await {
                    return (next, socket);
                }
            }
        };
        tokio::select! {
            ended=async {task.await}=>return ended.map_err(|e|e.to_string()),
            (next,socket)=replacement=>{
                listener=socket;
                bound=next;
                server.identity.update(next);
                println!("  Nueva dirección local  http://{next}:{port}");
            }
        }
    }
}

#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() {
    if let Err(e) = start().await {
        eprintln!("No se pudo iniciar Surco. {e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lan_and_file_validation() {
        assert!(local("192.168.1.3".parse().unwrap()));
        assert!(local("127.0.0.1".parse().unwrap()));
        assert!(!local("8.8.8.8".parse().unwrap()));
        assert!(valid_audio("yt4b49566979374c5f6c6f38"));
        assert!(!valid_audio("yt../../clave.txt"));
        assert!(!valid_audio("sp0000000000000000000000"));
    }
    #[test]
    fn stable_key() {
        let dir = env::temp_dir().join(random_hex::<12>());
        fs::create_dir(&dir).unwrap();
        let code = pairing_key(&dir).unwrap();
        assert_eq!(code.len(), 12);
        assert_eq!(pairing_key(&dir).unwrap(), code);
        fs::remove_dir_all(dir).unwrap();
    }
}
