//! Sincronización separada del servicio privado de descargas. Se ofrece
//! únicamente tras activarla en Ajustes, en una dirección IPv4 privada.
use crate::{
    download::{publish, Server},
    player::Task,
};
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    net::{Ipv4Addr, SocketAddr, TcpStream, UdpSocket},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, RecvTimeoutError, Sender},
        Arc,
    },
    thread,
    time::Duration,
};
use surco::shared_audio_id;

const OFFLINE: &str = "No se pudo conectar con el servidor de sincronización.";
const BUSY: &str =
    "Otro servidor ocupa el puerto 8787. Cierra la versión anterior de Surco y reintenta.";
const INVALID: &str = "Respuesta inesperada. Actualiza el servidor de Surco.";
const STATS_LIMIT: u64 = 4 * 1024 * 1024;
const LIMIT: u64 = 512 * 1024 * 1024;
type Result<T> = std::result::Result<T, String>;

fn local_ip() -> Result<Ipv4Addr> {
    let ip = || -> std::io::Result<_> {
        let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
        // Seleccionar la interfaz de la ruta por defecto no envía datagramas.
        socket.connect(("192.0.2.1", 80))?;
        Ok(socket.local_addr()?.ip())
    };
    match ip() {
        Ok(std::net::IpAddr::V4(ip)) if ip.is_private() => Ok(ip),
        _ => Err("Conecta la PC a una red privada con IPv4 y reintenta.".into()),
    }
}

fn call(tx: &Sender<Task>, command: Value) -> Result<Value> {
    let (answer, rx) = mpsc::channel();
    tx.send(Task::Sync(command, answer)).map_err(|_| OFFLINE)?;
    let v = rx
        .recv_timeout(Duration::from_secs(90))
        .map_err(|_| "La biblioteca tardó en responder.")?;
    if v["type"] == "error" || v.get("warning").is_some() {
        return Err(v["message"]
            .as_str()
            .unwrap_or("No se pudo guardar la biblioteca.")
            .into());
    }
    Ok(v)
}
fn parse(res: ureq::http::Response<ureq::Body>) -> Result<Value> {
    parse_limit(res, 8 * 1024 * 1024)
}
fn parse_limit(res: ureq::http::Response<ureq::Body>, limit: u64) -> Result<Value> {
    let ok = res.status().is_success();
    let bytes = res
        .into_body()
        .into_with_config()
        .limit(limit)
        .read_to_vec()
        .map_err(|_| INVALID)?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if !ok {
        return Err(data["error"].as_str().unwrap_or(INVALID).into());
    }
    Ok(data)
}
struct Hub {
    _child: Option<Server>,
    addr: SocketAddr,
    key: String,
    stats: bool,
}
impl Hub {
    fn open(folder: &Path, test: bool, closed: &AtomicBool) -> Result<Self> {
        let lan = if test { None } else { Some(local_ip()?) };
        if let Some(ip) = lan {
            let addr = SocketAddr::from((ip, 8787));
            if TcpStream::connect_timeout(&addr, Duration::from_millis(160)).is_ok() {
                // Reutilizar la instancia independiente del usuario. No la detenemos
                // al cerrar el reproductor y comprobamos la clave antes de compartir.
                let key = fs::read_to_string(folder.join("clave.txt")).map_err(|_| BUSY)?;
                let key = key.trim();
                if key.len() != 12 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err(BUSY.into());
                }
                return Ok(Self {
                    _child: None,
                    addr,
                    key: key.to_string(),
                    stats: false,
                });
            }
        }
        let server = Server::launch(folder, closed, lan)?;
        Ok(Self {
            addr: server.addr,
            key: server.key.clone(),
            stats: false,
            _child: Some(server),
        })
    }
    // La dirección y la clave proceden del servidor activo, nunca de la vista.
    // El gráfico se genera sólo cuando el usuario lo pide y no se escribe en disco.
    fn qr(&self) -> Option<Vec<String>> {
        let std::net::IpAddr::V4(host) = self.addr.ip() else {
            return None;
        };
        if !(host.is_private() || host.is_loopback())
            || self.key.len() != 12
            || !self.key.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return None;
        }
        let payload = format!(
            "surco://pair?v=1&host={host}&port={}&key={}",
            self.addr.port(),
            self.key
        );
        let code = qrcode::QrCode::new(payload.as_bytes()).ok()?;
        Some(
            (0..code.width())
                .map(|y| {
                    (0..code.width())
                        .map(|x| {
                            if code[(x, y)] == qrcode::Color::Dark {
                                '1'
                            } else {
                                '0'
                            }
                        })
                        .collect()
                })
                .collect(),
        )
    }
    fn url(&self, path: &str) -> String {
        format!("http://{}{path}", self.addr)
    }
}
struct Context {
    client: ureq::Agent,
    library: PathBuf,
    folder: PathBuf,
    worker: Sender<Task>,
    test: bool,
    closed: Arc<AtomicBool>,
    enabled: Arc<AtomicBool>,
}
impl Context {
    fn check(&self) -> Result<()> {
        if self.closed.load(Ordering::Acquire) || !self.enabled.load(Ordering::Acquire) {
            Err("Sincronización detenida.".into())
        } else {
            Ok(())
        }
    }
    fn connect(&self, slot: &mut Option<Hub>) -> Result<()> {
        if !self.test
            && slot
                .as_ref()
                .is_some_and(|h| local_ip().ok().map(std::net::IpAddr::V4) != Some(h.addr.ip()))
        {
            *slot = None
        }
        if slot.is_none() {
            *slot = Some(Hub::open(&self.folder, self.test, &self.closed)?)
        }
        let hub = slot.as_mut().unwrap();
        let status = self
            .client
            .get(hub.url("/health"))
            .header("X-Surco-Key", &hub.key)
            .call()
            .map_err(|_| OFFLINE)?;
        if !status.status().is_success() {
            return Err(BUSY.into());
        }
        let info = parse(status)?;
        if info["name"] != "Surco" || info["sync"] != 1 {
            return Err(INVALID.into());
        }
        hub.stats = info["stats"] == 1;
        Ok(())
    }
    fn transfer_stats(&self, hub: &Hub) -> Result<()> {
        self.check()?;
        let data = call(&self.worker, json!({"op":"stats_export"}))?.to_string();
        if data.len() as u64 > STATS_LIMIT {
            return Err("El historial supera los 4 MiB.".into());
        }
        self.check()?;
        let res = self
            .client
            .post(hub.url("/sync/stats"))
            .header("X-Surco-Key", &hub.key)
            .header("Content-Type", "application/json")
            .send(data)
            .map_err(|_| OFFLINE)?;
        let data = parse_limit(res, STATS_LIMIT)?;
        self.check()?;
        call(&self.worker, json!({"op":"stats_apply","data":data}))?;
        Ok(())
    }
    fn upload(&self, hub: &Hub, id: &str) -> Result<()> {
        let path = self.library.join(format!("{id}.opus"));
        let meta = path
            .symlink_metadata()
            .map_err(|_| "Archivo local ausente.")?;
        if !meta.is_file() || meta.len() > LIMIT {
            return Err("Se omitió un archivo local incompatible o mayor de 512 MiB.".into());
        }
        let file = File::open(path).map_err(|_| "No se pudo leer la canción.")?;
        let res = self
            .client
            .put(hub.url(&format!("/sync/audio/{id}")))
            .header("X-Surco-Key", &hub.key)
            .header("Content-Type", "audio/ogg")
            .send(file)
            .map_err(|_| "Se interrumpió la subida de una pista.")?;
        if parse(res)?["ok"] != true {
            return Err(INVALID.into());
        }
        Ok(())
    }
    fn download(&self, hub: &Hub, id: &str, name: &str) -> Result<()> {
        let mut res = self
            .client
            .get(hub.url(&format!("/sync/audio/{id}")))
            .header("X-Surco-Key", &hub.key)
            .call()
            .map_err(|_| OFFLINE)?;
        if !res.status().is_success() {
            return Err("Una pista aún no está disponible en el servidor.".into());
        }
        let size = res
            .body()
            .content_length()
            .filter(|n| (128..=LIMIT).contains(n))
            .ok_or(INVALID)?;
        let source = self.folder.join("Audio").join(format!("{id}.opus"));
        // Una publicación privada y otra compartida pueden coincidir. El motor
        // serializa las altas y el mismo identificador siempre representa la misma pista.
        let dest = self.library.join(format!("{id}.opus"));
        let fresh = !dest.exists();
        if fresh {
            publish(&self.library, &source, id, size, res.body_mut().as_reader())?;
        }
        let file_name = format!("{}.opus", name.chars().take(280).collect::<String>());
        let result = call(
            &self.worker,
            json!({"op":"import","id":id,"filename":file_name}),
        );
        if fresh && result.is_err() && dest.exists() {
            // Un archivo no reconocido no debe quedar visible al reiniciar.
            if let Err(reason) = &result {
                if reason.contains("Ogg Opus") || reason.contains("Archivo Opus no válido") {
                    let _ = fs::remove_file(&dest);
                }
            }
        }
        result.map(|_| ())
    }
    fn transfer_lyrics(
        &self,
        hub: &Hub,
        remote: &Value,
        only: Option<&std::collections::HashSet<&str>>,
        issues: &mut Vec<String>,
    ) -> Result<()> {
        if !remote.is_object() {
            issues.push("Actualiza el servidor para sincronizar las letras.".into());
            return Ok(());
        }
        let plan = call(
            &self.worker,
            json!({"op":"sync_lyrics_plan","tracks":remote}),
        )?;
        for direction in ["upload", "download"] {
            for id in plan[direction].as_array().ok_or(INVALID)? {
                self.check()?;
                let id = id
                    .as_str()
                    .filter(|s| shared_audio_id(s) || matches!(*s, "demo1" | "demo2" | "demo3"))
                    .ok_or(INVALID)?;
                if only.is_some_and(|ids| !ids.contains(id)) {
                    continue;
                }
                let url = hub.url(&format!("/sync/lyrics/{id}"));
                let result = if direction == "download" {
                    let response = self
                        .client
                        .get(&url)
                        .header("X-Surco-Key", &hub.key)
                        .call()
                        .map_err(|_| OFFLINE)?;
                    parse(response).and_then(|document| {
                        self.check()?;
                        call(
                            &self.worker,
                            json!({"op":"sync_lyrics_apply","id":id,"document":document}),
                        )
                        .map(|_| ())
                    })
                } else {
                    let current = call(&self.worker, json!({"op":"sync_lyrics_get","id":id}))?;
                    if current["type"] == "unchanged" {
                        continue;
                    }
                    self.check()?;
                    let response = self
                        .client
                        .put(&url)
                        .header("X-Surco-Key", &hub.key)
                        .header("Content-Type", "application/json")
                        .send(current["document"].to_string())
                        .map_err(|_| OFFLINE)?;
                    parse(response).and_then(|v| {
                        if v["ok"] == true {
                            Ok(())
                        } else {
                            Err(INVALID.into())
                        }
                    })
                };
                if let Err(reason) = result {
                    issues.push(reason);
                }
            }
        }
        Ok(())
    }
    fn cycle(&self, hub: &Hub, progress: impl Fn(usize, usize)) -> Result<(usize, usize)> {
        self.check()?;
        let exported = call(&self.worker, json!({"op":"sync_export"}))?;
        let body = exported.to_string();
        if body.len() > 8 * 1024 * 1024 {
            return Err(
                "La biblioteca supera el límite de intercambio de 8 MiB de metadatos.".into(),
            );
        }
        self.check()?;
        let res = self
            .client
            .post(hub.url("/sync"))
            .header("X-Surco-Key", &hub.key)
            .header("Content-Type", "application/json")
            .send(body)
            .map_err(|_| OFFLINE)?;
        let response = parse(res)?;
        let remote = &response["tracks"];
        if !remote.is_object() {
            return Err(INVALID.into());
        }
        let uploads = response["upload"].as_array().ok_or(INVALID)?;
        let plan = call(&self.worker, json!({"op":"sync_plan","tracks":remote}))?;
        let downloads = plan["download"].as_array().ok_or(INVALID)?;
        let total = uploads.len() + downloads.len();
        let mut issues = vec![];
        // Una lista grande o un audio inaccesible no deben bloquear las letras
        // importadas. Las pistas recién incorporadas se revisan al final.
        if let Err(e) = self.transfer_lyrics(hub, &response["lyrics"], None, &mut issues) {
            issues.push(e);
        }
        let mut added = std::collections::HashSet::new();
        let mut i = 0;
        for (is_upload, items) in [(false, downloads), (true, uploads)] {
            for item in items {
                self.check()?;
                let id = item
                    .as_str()
                    .filter(|s| shared_audio_id(s))
                    .ok_or(INVALID)?;
                i += 1;
                progress(i, total);
                let result = if is_upload {
                    if exported["tracks"].get(id).is_none() {
                        return Err(INVALID.into());
                    }
                    self.upload(hub, id)
                } else {
                    self.download(hub, id, remote[id]["name"].as_str().unwrap_or(id))
                };
                if !is_upload && result.is_ok() {
                    added.insert(id);
                }
                if let Err(err) = result {
                    issues.push(err);
                    if issues.last().is_some_and(|e| e == OFFLINE) {
                        return Err(OFFLINE.into());
                    }
                }
            }
        }
        self.check()?;
        call(&self.worker, json!({"op":"sync_apply","tracks":remote}))?;
        if !added.is_empty() && response["lyrics"].is_object() {
            self.transfer_lyrics(hub, &response["lyrics"], Some(&added), &mut issues)?;
        }
        if !issues.is_empty() {
            return Err(format!("{} pendientes. {}", issues.len(), issues[0]));
        }
        Ok((uploads.len(), downloads.len()))
    }
}

enum Request {
    Set(bool),
    Now,
    Status,
    PairQr(u64),
    Exit,
}
pub struct Link {
    tx: Sender<Request>,
    closed: Arc<AtomicBool>,
    enabled: Arc<AtomicBool>,
    pref: PathBuf,
    join: Option<thread::JoinHandle<()>>,
}
impl Link {
    pub fn start(
        data: &Path,
        worker: Sender<Task>,
        test: bool,
        emit: impl Fn(Value) + Send + 'static,
    ) -> Self {
        let pref = data.join("sincronizar");
        let active = pref.is_file() && !test;
        let enabled = Arc::new(AtomicBool::new(active));
        let closed = Arc::new(AtomicBool::new(false));
        let folder = if test {
            data.join("ServidorPrueba")
        } else {
            data.with_file_name("Surco")
        };
        let ctx = Context {
            worker,
            test,
            library: data.join("Biblioteca"),
            folder,
            enabled: enabled.clone(),
            closed: closed.clone(),
            client: ureq::Agent::config_builder()
                .proxy(None)
                .max_redirects(0)
                .http_status_as_error(false)
                .timeout_connect(Some(Duration::from_secs(3)))
                .timeout_global(Some(Duration::from_secs(120)))
                .build()
                .into(),
        };
        let (tx, rx) = mpsc::channel();
        let join = thread::spawn(move || {
            let mut slot = None;
            let mut state =
                json!({"type":"sync","enabled":active,"status":if active{"busy"}else{"off"}});
            let mut on = active;
            loop {
                let request = if on {
                    match rx.recv_timeout(Duration::from_secs(12)) {
                        Ok(r) => r,
                        Err(RecvTimeoutError::Timeout) => Request::Now,
                        Err(_) => break,
                    }
                } else {
                    match rx.recv() {
                        Ok(r) => r,
                        Err(_) => break,
                    }
                };
                match request {
                    Request::Exit => break,
                    Request::PairQr(req) => {
                        let matrix = if ctx.check().is_ok() {
                            slot.as_ref().and_then(Hub::qr)
                        } else {
                            None
                        };
                        emit(json!({"type":"pairQR","req":req,"matrix":matrix}));
                        continue;
                    }
                    Request::Status => {
                        emit(state.clone());
                        continue;
                    }
                    Request::Set(value) => {
                        on = value;
                        if !value {
                            slot = None;
                            state = json!({"type":"sync","enabled":false,"status":"off"});
                            emit(state.clone());
                        }
                    }
                    Request::Now => {}
                }
                if !on || ctx.check().is_err() {
                    continue;
                }
                if state["status"] != "ok" {
                    emit(
                        json!({"type":"sync","enabled":true,"status":"busy","message":"Conectando…"}),
                    );
                }
                let connected = ctx.connect(&mut slot);
                if let Err(e) = connected {
                    slot = None;
                    state = json!({"type":"sync","enabled":true,"status":"error","message":e});
                } else {
                    let hub = slot.as_ref().unwrap();
                    let status = |kind: &str, message: &str| json!({"type":"sync","enabled":true,"status":kind,"address":hub.url(""),"code":hub.key,"message":message,"external":hub._child.is_none()});
                    let result = ctx.cycle(hub, |i, total| {
                        emit(status(
                            "busy",
                            &format!("Sincronizando música · {i} de {total}"),
                        ))
                    });
                    state = match result {
                        Ok((0, 0)) => status("ok", "PC sincronizada con el servidor"),
                        Ok((up, down)) => {
                            status("ok", &format!("Enviadas {up} · Recibidas {down}"))
                        }
                        Err(e) => status("error", &e),
                    };
                    // Los errores del historial no convierten una sincronización
                    // de biblioteca correcta en un fallo de conexión.
                    state["stats"] = json!(if !hub.stats {
                        "unsupported"
                    } else if ctx.transfer_stats(hub).is_ok() {
                        "ok"
                    } else {
                        "pending"
                    });
                }
                if ctx.check().is_ok() {
                    emit(state.clone());
                }
            }
        });
        let link = Self {
            tx,
            closed,
            enabled,
            pref,
            join: Some(join),
        };
        link.wake();
        link
    }
    pub fn wake(&self) {
        if self.enabled.load(Ordering::Acquire) {
            let _ = self.tx.send(Request::Now);
        }
    }
    pub fn show_qr(&self, req: u64) {
        let _ = self.tx.send(Request::PairQr(req));
    }
    pub fn status(&self) {
        let _ = self.tx.send(Request::Status);
    }
    pub fn set(&self, on: bool) -> std::io::Result<()> {
        // Guardar el permiso antes de encolar trabajo de red. Si falla el
        // almacenamiento, una baja sigue teniendo efecto en esta sesión.
        let saved = if on {
            fs::write(&self.pref, b"1")
        } else if self.pref.exists() {
            fs::remove_file(&self.pref)
        } else {
            Ok(())
        };
        let enable = on && saved.is_ok();
        self.enabled.store(enable, Ordering::Release);
        let _ = self.tx.send(Request::Set(enable));
        saved
    }
    pub fn shutdown(&mut self) {
        self.closed.store(true, Ordering::Release);
        let _ = self.tx.send(Request::Exit);
        if let Some(h) = self.join.take() {
            // El Job Object de Windows limpia el auxiliar aun si una operación
            // de red se encuentra bloqueada al salir.
            for _ in 0..40 {
                if h.is_finished() {
                    let _ = h.join();
                    break;
                }
                thread::sleep(Duration::from_millis(25));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qr_contains_only_the_active_local_pairing() {
        let mut hub = Hub {
            _child: None,
            addr: "192.168.1.22:8787".parse().unwrap(),
            key: "012345abcdef".into(),
            stats: false,
        };
        let expected =
            qrcode::QrCode::new(b"surco://pair?v=1&host=192.168.1.22&port=8787&key=012345abcdef")
                .unwrap();
        let rows = hub.qr().unwrap();
        assert_eq!(rows.len(), expected.width());
        for (y, row) in rows.iter().enumerate() {
            assert_eq!(row.len(), expected.width());
            for (x, cell) in row.bytes().enumerate() {
                assert_eq!(cell == b'1', expected[(x, y)] == qrcode::Color::Dark);
            }
        }
        hub.key = "abcd&danger!".into();
        assert!(hub.qr().is_none());
        hub.key = "012345abcdef".into();
        hub.addr = "198.51.100.1:8787".parse().unwrap();
        assert!(hub.qr().is_none());
    }
}
