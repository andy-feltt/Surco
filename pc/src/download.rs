//! Cliente de la instancia privada de Surco. Nunca acepta del WebView una
//! dirección del servidor, una clave ni un nombre de archivo arbitrario.
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    os::windows::{
        io::{AsRawHandle, FromRawHandle, OwnedHandle},
        process::CommandExt,
    },
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::System::{
    JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    },
    Threading::CREATE_NO_WINDOW,
};

const STOPPED: &str = "El servicio de descargas se detuvo.";
const START_ERROR: &str = "No arrancó el servicio de descargas. Comprueba que yt-dlp, FFmpeg y curl estén instalados y en el PATH.";
const LOCAL_ERROR: &str = "No se pudo conectar con el servicio local. Reintenta la conexión.";
const SAVE_ERROR: &str =
    "No se pudo guardar la canción. Revisa el espacio y los permisos de la biblioteca.";
const INVALID_AUDIO: &str = "La descarga está incompleta o no es Ogg Opus.";
const MAX_AUDIO: u64 = 512 * 1024 * 1024;

// Windows cierra el servidor y su árbol de herramientas incluso si el reproductor
// termina de forma inesperada. El handle privado no se hereda en el proceso hijo.
fn job_handle() -> io::Result<OwnedHandle> {
    let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    // SAFETY: objeto sin nombre ni atributos. OwnedHandle recibe la propiedad una
    // sola vez. El puntero a info permanece válido durante SetInformationJobObject.
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(raw);
        if SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            std::ptr::from_ref(&info).cast(),
            std::mem::size_of_val(&info) as u32,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        Ok(job)
    }
}

pub(super) struct Server {
    child: Child,
    job: Option<OwnedHandle>,
    pub(super) addr: SocketAddr,
    pub(super) key: String,
}

impl Drop for Server {
    fn drop(&mut self) {
        drop(self.job.take());
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Server {
    fn start(dir: &Path, closed: &AtomicBool) -> Result<Self, String> {
        Self::launch(dir, closed, None)
    }

    pub(super) fn launch(
        dir: &Path,
        closed: &AtomicBool,
        lan: Option<Ipv4Addr>,
    ) -> Result<Self, String> {
        let exe = std::env::current_exe()
            .map_err(|e| e.to_string())?
            .with_file_name("Servidor")
            .join("SurcoServidor.exe");
        if !exe.is_file() {
            return Err(
                "Falta Servidor/SurcoServidor.exe. Extrae la carpeta completa de Surco.".into(),
            );
        }
        fs::create_dir_all(dir).map_err(|_| SAVE_ERROR)?;
        let job =
            job_handle().map_err(|e| format!("No se pudo preparar el servicio local. {e}"))?;
        let listener = TcpListener::bind((
            lan.unwrap_or(Ipv4Addr::LOCALHOST),
            if lan.is_some() { 8787 } else { 0 },
        ))
        .map_err(|_| "El puerto del servidor está ocupado. Comprueba la conexión con Android.")?;
        let addr = listener.local_addr().map_err(|_| LOCAL_ERROR)?;
        let mut cmd = Command::new(&exe);
        cmd.current_dir(dir)
            .env("SURCO_IP", addr.ip().to_string())
            .env("SURCO_PORT", addr.port().to_string())
            .env("SURCO_DATA", dir)
            .env("SURCO_OCULTO", "1")
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        drop(listener);
        let child = cmd
            .spawn()
            .map_err(|e| format!("No se pudo iniciar SurcoServidor.exe. {e}"))?;
        let mut server = Self {
            child,
            job: None,
            addr,
            key: String::new(),
        };
        // SAFETY: ambos handles siguen vivos durante y después de la asignación.
        if unsafe { AssignProcessToJobObject(job.as_raw_handle(), server.child.as_raw_handle()) }
            == 0
        {
            return Err(format!(
                "No se pudo agrupar el servicio local. {}",
                io::Error::last_os_error()
            ));
        }
        server.job = Some(job);
        let deadline = Instant::now() + Duration::from_secs(18);
        while Instant::now() < deadline {
            if closed.load(Ordering::Acquire) {
                return Err(STOPPED.into());
            }
            if server.child.try_wait().map_err(|_| START_ERROR)?.is_some() {
                return Err(START_ERROR.into());
            }
            if TcpStream::connect_timeout(&addr, Duration::from_millis(90)).is_ok() {
                let key = fs::read_to_string(dir.join("clave.txt")).map_err(|_| START_ERROR)?;
                if !hex(key.trim(), 12) {
                    return Err("La clave local no es válida.".into());
                }
                server.key = key.trim().to_owned();
                return Ok(server);
            }
            thread::sleep(Duration::from_millis(60));
        }
        Err(START_ERROR.into())
    }
}

pub struct Downloads {
    data: PathBuf,
    library: PathBuf,
    server: Mutex<Option<Server>>,
    closed: AtomicBool,
    client: ureq::Agent,
}

impl Downloads {
    pub fn new(data: &Path, library: &Path) -> Self {
        Self {
            data: data.join("Servidor"),
            library: library.to_owned(),
            server: Mutex::new(None),
            closed: AtomicBool::new(false),
            client: ureq::Agent::config_builder()
                .proxy(None)
                .max_redirects(0)
                .http_status_as_error(false)
                .timeout_connect(Some(Duration::from_secs(2)))
                .timeout_recv_response(Some(Duration::from_secs(5)))
                .timeout_global(Some(Duration::from_secs(150)))
                .build()
                .into(),
        }
    }

    fn endpoint(&self) -> Result<(SocketAddr, String), String> {
        let mut slot = self.server.lock().map_err(|_| STOPPED)?;
        if self.closed.load(Ordering::Acquire) {
            return Err(STOPPED.into());
        }
        if let Some(server) = slot.as_mut() {
            if server.child.try_wait().map_err(|_| STOPPED)?.is_none() {
                return Ok((server.addr, server.key.clone()));
            }
        }
        *slot = None;
        let server = Server::start(&self.data, &self.closed)?;
        let pair = (server.addr, server.key.clone());
        *slot = Some(server);
        Ok(pair)
    }

    pub fn shutdown(&self) {
        self.closed.store(true, Ordering::Release);
        if let Ok(mut slot) = self.server.lock() {
            *slot = None;
        }
    }

    /// Borrar también la entrada de caché cuando se quita una descarga de la biblioteca.
    pub fn forget(&self, id: &str) {
        if audio_id(id) {
            let cache = self.data.join("Audio");
            let _ = fs::remove_file(cache.join(format!("{id}.opus")));
            let _ = fs::remove_file(cache.join(format!("{id}.json")));
        }
    }

    pub fn request(&self, path: &str, url: Option<&str>) -> Result<Value, String> {
        match path {
            "/cancel" => {
                *self.server.lock().map_err(|_| STOPPED)? = None;
                return Ok(json!({"ok":true}));
            }
            "/health" => {}
            "/jobs" if url.is_some_and(|s| !s.trim().is_empty() && s.len() <= 4096) => {}
            "/jobs" => return Err("Comprueba el enlace de la canción o playlist.".into()),
            _ if path.strip_prefix("/jobs/").is_some_and(|id| hex(id, 16)) => {}
            _ if path.strip_prefix("/audio/").is_some_and(audio_id) => {}
            _ => return Err("Ruta de descarga no válida.".into()),
        }
        let (addr, key) = self.endpoint()?;
        let target = format!("http://{addr}{path}");
        let mut response = if path == "/jobs" {
            self.client
                .post(target)
                .header("X-Surco-Key", &key)
                .header("Content-Type", "application/json")
                .send(json!({"url":url}).to_string())
        } else {
            self.client.get(target).header("X-Surco-Key", &key).call()
        }
        .map_err(|_| LOCAL_ERROR)?;

        let status = response.status();
        if let Some(id) = path.strip_prefix("/audio/").filter(|_| status.is_success()) {
            let bytes = response
                .body()
                .content_length()
                .filter(|n| (128..=MAX_AUDIO).contains(n))
                .ok_or(INVALID_AUDIO)?;
            let source = self.data.join("Audio").join(format!("{id}.opus"));
            publish(
                &self.library,
                &source,
                id,
                bytes,
                response.body_mut().as_reader(),
            )?;
            return Ok(json!({"ok":true, "id":id}));
        }
        let bytes = response
            .body_mut()
            .with_config()
            .limit(32 * 1024 * 1024)
            .read_to_vec()
            .map_err(|_| LOCAL_ERROR)?;
        let data: Value =
            serde_json::from_slice(&bytes).map_err(|_| "Respuesta local inválida.")?;
        if !status.is_success() {
            return Err(data["error"].as_str().unwrap_or(LOCAL_ERROR).into());
        }
        Ok(data)
    }
}

fn hex(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|c| c.is_ascii_hexdigit())
}

fn audio_id(s: &str) -> bool {
    s.strip_prefix("yt").is_some_and(|x| hex(x, 22))
        || s.strip_prefix("sp").is_some_and(|x| hex(x, 44))
}

// El motor escanea solo los .opus. Los ficheros incompletos no son visibles y
// un segundo intento de la misma canción conserva la copia ya publicada.
pub(super) fn publish(
    dir: &Path,
    cache: &Path,
    id: &str,
    size: u64,
    mut input: impl Read,
) -> Result<(), String> {
    // Ambas vías de entrada comparten esta sección crítica, incluido el temporal.
    static PUBLISH: Mutex<()> = Mutex::new(());
    let _guard = PUBLISH.lock().map_err(|_| SAVE_ERROR)?;
    if !surco::shared_audio_id(id) {
        return Err(INVALID_AUDIO.into());
    }
    fs::create_dir_all(dir).map_err(|_| SAVE_ERROR)?;
    let final_path = dir.join(format!("{id}.opus"));
    if final_path.is_file() {
        return Ok(());
    }
    let temp = dir.join(format!("{id}.part"));
    let mut head = [0u8; 36];
    input.read_exact(&mut head).map_err(|_| INVALID_AUDIO)?;
    if &head[..4] != b"OggS" || &head[28..36] != b"OpusHead" {
        return Err(INVALID_AUDIO.into());
    }
    if temp.is_file() {
        fs::remove_file(&temp).map_err(|_| SAVE_ERROR)?;
    }
    // El servidor publica un archivo ya cerrado mediante rename. En NTFS la
    // caché y la biblioteca pueden compartir sus bytes con un enlace físico.
    // En otros volúmenes copiamos el cuerpo HTTP completo y comprobamos el tamaño.
    if cache
        .symlink_metadata()
        .is_ok_and(|m| m.is_file() && m.len() == size)
        && fs::hard_link(cache, &temp).is_ok()
    {
        if fs::rename(&temp, final_path).is_err() {
            let _ = fs::remove_file(&temp);
            return Err(SAVE_ERROR.into());
        }
        return Ok(());
    }
    let file = File::create_new(&temp).map_err(|_| SAVE_ERROR)?;
    let result = (|| {
        let mut output = file;
        output.write_all(&head).map_err(|_| SAVE_ERROR)?;
        let count = io::copy(&mut input.take(size), &mut output).map_err(|_| SAVE_ERROR)?;
        if count + head.len() as u64 != size {
            return Err(INVALID_AUDIO.to_owned());
        }
        output.sync_all().map_err(|_| SAVE_ERROR)?;
        drop(output);
        fs::rename(&temp, final_path).map_err(|_| SAVE_ERROR.to_owned())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_routes_before_starting_any_process() {
        let d = Downloads::new(Path::new("."), Path::new("."));
        for path in [
            "/audio/../clave.txt",
            "/audio/ytAB",
            "/jobs/..",
            "http://example.com/",
            "/health?",
        ] {
            assert_eq!(
                d.request(path, None).unwrap_err(),
                "Ruta de descarga no válida."
            );
        }
        assert!(audio_id("yt4b49566979374c5f6c6f38"));
        assert!(audio_id(&format!("sp{}", "A".repeat(44))));
        d.shutdown();
        assert_eq!(d.request("/health", None).unwrap_err(), STOPPED);
    }

    #[test]
    fn partial_audio_is_not_published() {
        let dir = std::env::temp_dir().join(format!("surco-transfer-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let id = "yt4b49566979374c5f6c6f38";
        let mut head = [0u8; 128];
        head[..4].copy_from_slice(b"OggS");
        head[28..36].copy_from_slice(b"OpusHead");
        let cache = dir.join("missing.opus");
        assert!(publish(&dir, &cache, id, 256, &head[..]).is_err());
        assert!(publish(&dir, &cache, id, 128, &[0u8; 128][..]).is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
        fs::remove_dir(dir).unwrap();
    }
}
