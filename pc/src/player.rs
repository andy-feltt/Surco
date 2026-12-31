use super::audio::{Audio, AudioEvent, Command, Transition};
use super::download::Downloads;
use serde_json::{json, Value};
use std::sync::Arc;
use std::{
    fs::{self, File},
    hash::{DefaultHasher, Hasher},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::mpsc::{self, Sender},
    thread,
};
use surco::Library;

// El motor de biblioteca vive en un hilo propio. La ventana y la tarjeta de
// sonido siguen respondiendo mientras se calculan las ondas de archivos largos.
pub enum Task {
    Ui(Value),
    Pick(Vec<PathBuf>),
    Continue(Batch),
    Transfer(u64, String, Result<Value, String>),
    Audio(AudioEvent),
    Sync(Value, Sender<Value>),
    Exit,
}
pub struct Batch {
    files: std::vec::IntoIter<PathBuf>,
    total: usize,
    count: usize,
    duplicates: usize,
    errors: usize,
}
impl Batch {
    fn new(paths: Vec<PathBuf>) -> Self {
        Self {
            total: paths.len(),
            files: paths.into_iter(),
            count: 0,
            duplicates: 0,
            errors: 0,
        }
    }
}
pub fn initial(dir: &Path) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    let marker = dir.join("inicializada");
    if !marker.exists() {
        for (id, bytes) in [
            ("demo1", include_bytes!("../../demo/demo1.opus").as_slice()),
            ("demo2", include_bytes!("../../demo/demo2.opus").as_slice()),
            ("demo3", include_bytes!("../../demo/demo3.opus").as_slice()),
        ] {
            let dest = dir.join(format!("{id}.opus"));
            if !dest.exists() {
                fs::write(&dest, bytes)?
            }
        }
        fs::write(marker, b"1")?;
    }
    Ok(())
}

fn stage(root: &Path, path: &Path) -> io::Result<(String, bool)> {
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    if !matches!(ext.as_str(), "opus" | "ogg" | "oga") || !path.is_file() {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    let mut source = File::open(path)?;
    let part = root.join("entrada.part");
    let mut output = File::create(&part)?;
    let mut hash = DefaultHasher::new();
    let mut buf = vec![0u8; 65536];
    loop {
        let len = source.read(&mut buf)?;
        if len == 0 {
            break;
        }
        output.write_all(&buf[..len])?;
        hash.write(&buf[..len]);
    }
    drop(output);
    let id = format!("pc{:016x}", hash.finish());
    let dest = root.join(format!("{id}.opus"));
    let fresh = !dest.exists();
    if fresh {
        fs::rename(&part, dest)?
    } else {
        fs::remove_file(&part)?
    }
    Ok((id, fresh))
}

fn local_hour() -> String {
    use windows_sys::Win32::{Foundation::SYSTEMTIME, System::SystemInformation::GetLocalTime};
    let mut dt = SYSTEMTIME::default();
    // SAFETY: la API escribe un SYSTEMTIME completo en esta variable local.
    unsafe { GetLocalTime(&mut dt) };
    format!(
        "{:04}-{:02}-{:02}T{:02}",
        dt.wYear, dt.wMonth, dt.wDay, dt.wHour
    )
}

pub fn start(
    root: PathBuf,
    emit: impl Fn(Value) + Send + 'static,
    silent: bool,
    downloads: Arc<Downloads>,
) -> (Sender<Task>, thread::JoinHandle<()>) {
    let (tx, rx) = mpsc::channel();
    let callback = tx.clone();
    let next = tx.clone();
    let job = thread::Builder::new()
        .name("Surco · Biblioteca".into())
        .stack_size(12 * 1024 * 1024)
        .spawn(move || {
            let audio = Audio::new(move |event| {
                let _ = callback.send(Task::Audio(event));
            });
            let mut library = Library::open(&root);
            library.send(r#"{"op":"stats_init","device":"Windows"}"#);
            let mut player = Player {
                library,
                root,
                audio,
                emit,
                generation: 0,
                last: 0,
                saved: 0,
                silent,
                downloads,
            };
            if silent {
                player.audio.send(Command::Volume(0.0));
            }
            while let Ok(task) = rx.recv() {
                match task {
                    Task::Exit => {
                        player.audio.send(Command::Stop);
                        player.checkpoint();
                        // Guardar también el último intervalo, aunque aún no hayan
                        // transcurrido 12 segundos desde el guardado periódico.
                        player.library.send(r#"{"op":"pause"}"#);
                        break;
                    }
                    Task::Ui(cmd) => player.apply(cmd),
                    Task::Sync(command, reply) => {
                        let op = command["op"].as_str().unwrap_or("");
                        if matches!(op, "sync_apply" | "import" | "stats_export") {
                            player.checkpoint();
                        }
                        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            player.library.send(&command.to_string())
                        }))
                        .unwrap_or_else(
                            |_| json!({"type":"error","message":"Archivo Opus no válido."}),
                        );
                        if result["type"] == "state" {
                            player.refresh_plan(&result);
                        }
                        if result["type"] == "state" || result["type"] == "lyrics_changed" {
                            (player.emit)(result.clone());
                        }
                        let _ = reply.send(result);
                    }
                    Task::Pick(paths) => player.pick(Batch::new(paths), &next),
                    Task::Continue(batch) => player.pick(batch, &next),
                    Task::Audio(event) => player.sound(event),
                    Task::Transfer(req, path, response) => {
                        let data = response.and_then(|data| {
                            if let Some(id) = path.strip_prefix("/audio/") {
                                player.import(id, id, true)?;
                            }
                            Ok(data)
                        });
                        (player.emit)(match data {
                            Ok(v) => json!({"type":"net","req":req,"data":v}),
                            Err(e) => json!({"type":"net","req":req,"error":e}),
                        })
                    }
                }
            }
        })
        .expect("No se pudo iniciar la biblioteca");
    (tx, job)
}

struct Player<F> {
    library: Library,
    root: PathBuf,
    audio: Audio,
    emit: F,
    generation: u64,
    last: u64,
    saved: u64,
    silent: bool,
    downloads: Arc<Downloads>,
}

impl<F: Fn(Value)> Player<F> {
    fn plan(&self, state: &Value) -> Option<Transition> {
        let next = state["transition"]["id"].as_str()?;
        let current = state["current"].as_str()?;
        let track = state["tracks"]
            .as_array()?
            .iter()
            .find(|t| t["id"] == current)?;
        Some(Transition {
            next: self.root.join(format!("{next}.opus")),
            duration_ms: track["duration"].as_u64()?,
            overlap_ms: state["transition"]["ms"].as_u64()?,
        })
    }
    fn refresh_plan(&self, state: &Value) {
        if state["playing"] == true {
            if let Some(id) = state["current"].as_str() {
                self.audio.send(Command::Plan {
                    generation: self.generation,
                    current: self.root.join(format!("{id}.opus")),
                    transition: self.plan(state),
                    enabled: state["crossfade"].as_u64().unwrap_or_default() > 0,
                });
            }
        }
    }
    fn checkpoint(&mut self) {
        if self.last != self.saved {
            self.library.send(
                &json!({
                    "op":"tick","position":self.last,"local":local_hour(),"device":"Windows"
                })
                .to_string(),
            );
            self.saved = self.last;
        }
    }
    fn sound(&mut self, event: AudioEvent) {
        match event {
            AudioEvent::Time(g, ms) if g == self.generation => {
                self.last = ms;
                if ms.abs_diff(self.saved) >= 2000 {
                    self.checkpoint()
                }
                (self.emit)(json!({"type":"time","position":ms}));
            }
            AudioEvent::Crossfade {
                generation,
                from,
                id,
                position,
            } if generation == self.generation => {
                self.apply(
                    json!({"op":"crossfade_advance","from":from,"id":id,"position":position}),
                );
            }
            AudioEvent::Ended(g) if g == self.generation => self.apply(json!({"op":"ended"})),
            AudioEvent::Error(g, msg) if g == self.generation => {
                self.apply(json!({"op":"failed"}));
                (self.emit)(json!({"type":"error","message":msg}));
            }
            _ => {}
        }
    }
    fn apply(&mut self, cmd: Value) {
        let op = cmd["op"].as_str().unwrap_or("");
        if matches!(op, "lyrics" | "lyrics_offset") {
            (self.emit)(self.library.send(&cmd.to_string()));
            return;
        }
        if op == "volume" {
            let value = cmd["value"].as_f64().unwrap_or_default().clamp(0., 1.) as f32;
            self.audio
                .send(Command::Volume(if self.silent { 0. } else { value }));
            return;
        }
        self.checkpoint();
        let mut result = self.library.send(&cmd.to_string());
        if op == "stats" {
            result["req"] = cmd["req"].clone();
        }
        if result["type"] == "state" {
            if op == "remove" {
                if let Some(key) = cmd["id"].as_str() {
                    self.downloads.forget(key);
                }
            }
            let id = result["current"].as_str().unwrap_or_default();
            let position = result["position"].as_u64().unwrap_or(0);
            self.last = position;
            self.saved = position;
            match result["action"].as_str().unwrap_or_default() {
                "play" | "seek" if result["playing"] == true => {
                    self.generation += 1;
                    self.audio.send(Command::Play {
                        path: self.root.join(format!("{id}.opus")),
                        position,
                        generation: self.generation,
                        transition: self.plan(&result),
                    });
                }
                "seek" => self.audio.send(Command::Seek(position)),
                "pause" => {
                    self.generation += 1;
                    self.audio.send(Command::Pause)
                }
                "stop" => {
                    self.generation += 1;
                    self.audio.send(Command::Stop)
                }
                _ => self.refresh_plan(&result),
            }
        } else if result["type"] == "unchanged" && op == "crossfade_advance" {
            // La cola pudo cambiar mientras WinMM consumía los últimos bloques.
            // Invalidar esos avisos y reanudar la pista que sigue en la biblioteca.
            self.apply(json!({"op":"play"}));
            return;
        } else if result["type"] == "error" && op == "session" {
            result["message"] = json!("Las canciones de esa lista ya no están en la biblioteca.");
        }
        (self.emit)(result);
    }
    fn import(&mut self, id: &str, name: &str, publish: bool) -> Result<(), String> {
        self.checkpoint();
        let msg = json!({"op":"import","id":id,"filename":name}).to_string();
        let result =
            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| self.library.send(&msg)))
                .map_err(|_| "No se pudo leer este archivo Opus.")?;
        if result["type"] == "error" {
            return Err(result["message"]
                .as_str()
                .unwrap_or("Archivo no válido.")
                .into());
        }
        self.refresh_plan(&result);
        if publish {
            (self.emit)(result);
        }
        Ok(())
    }
    fn pick(&mut self, mut batch: Batch, next: &Sender<Task>) {
        if let Some(path) = batch.files.next() {
            let index = batch.total - batch.files.len();
            if batch.total > 1 {
                (self.emit)(json!({"type":"importing","index":index,"total":batch.total}));
            }
            match stage(&self.root, &path) {
                Ok((id, fresh)) => {
                    let name = path.file_name().unwrap_or_default().to_string_lossy();
                    match self.import(&id, &name, index.is_multiple_of(15)) {
                        Ok(()) => {
                            if fresh {
                                batch.count += 1
                            } else {
                                batch.duplicates += 1
                            }
                        }
                        Err(_) => {
                            batch.errors += 1;
                            if fresh {
                                let _ = fs::remove_file(self.root.join(format!("{id}.opus")));
                                let _ = fs::remove_file(self.root.join(format!("{id}.jpg")));
                            }
                        }
                    }
                }
                Err(_) => {
                    batch.errors += 1;
                    let _ = fs::remove_file(self.root.join("entrada.part"));
                }
            }
        }
        // Intercalar los controles de transporte entre archivos de una selección grande.
        if batch.files.len() > 0 {
            let _ = next.send(Task::Continue(batch));
        } else {
            self.apply(json!({"op":"init"}));
            (self.emit)(
                json!({"type":"picked","count":batch.count,"errors":batch.errors,"duplicates":batch.duplicates}),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worker_exchanges_manual_lyrics_and_device_history() {
        use std::time::{Duration, SystemTime, UNIX_EPOCH};
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("surco-sharing-test-{nonce}"));
        fs::create_dir(&root).unwrap();
        let dir = root.join("Biblioteca");
        initial(&dir).unwrap();
        let (tx, events) = mpsc::channel();
        let (worker, handle) = start(
            dir.clone(),
            move |event| tx.send(event).unwrap(),
            true,
            Arc::new(Downloads::new(&root, &dir)),
        );
        let timeout = Duration::from_secs(5);
        let sync = |cmd| {
            let (reply, rx) = mpsc::channel();
            worker.send(Task::Sync(cmd, reply)).unwrap();
            rx.recv_timeout(timeout).unwrap()
        };

        // The picker and the LAN task share the library worker. Only a new
        // incoming revision should tell the open lyric sheet to reload.
        let result = sync(json!({"op":"lyrics_import","id":"demo2",
                                 "text":"[00:00.00]Primera\n[00:20.00]Segunda"}));
        assert_eq!(result["source"], "Archivo");
        sync(json!({"op":"lyrics_offset","id":"demo2","offset":500}));
        let local = sync(json!({"op":"sync_lyrics_get","id":"demo2"}))["document"].clone();
        assert_eq!(local["offset"], 500);
        assert_eq!(local["lines"][1]["ms"], 20000);
        let mut remote = local.clone();
        remote["version"] = json!(local["version"].as_u64().unwrap() + 1);
        remote["offset"] = json!(-1000);
        remote["lines"][1]["text"] = json!("Verso del teléfono");
        let change = sync(json!({"op":"sync_lyrics_apply","id":"demo2","document":remote}));
        assert_eq!(events.recv_timeout(timeout).unwrap(), change);
        assert_eq!(change["type"], "lyrics_changed");
        assert_eq!(change["id"], "demo2");
        let stale = sync(json!({"op":"sync_lyrics_apply","id":"demo2","document":local}));
        assert_eq!(stale["type"], "unchanged");
        worker
            .send(Task::Ui(json!({"op":"lyrics","id":"demo2","req":7})))
            .unwrap();
        let visible = events.recv_timeout(timeout).unwrap();
        assert_eq!(visible["req"], 7);
        assert_eq!(visible["offset"], -1000);
        assert_eq!(visible["lines"][1]["text"], "Verso del teléfono");

        let id = "4".repeat(32);
        let mut hours = [0; 24];
        hours[23] = 35000;
        let snapshot = json!({"label":"Android","id":id,"version":2,"hours":hours,
            "tracks":{"demo1":{"title":"Marea baja","artist":"Isla Norte","genre":"Ambient",
                "ms":35000,"plays":1,"skips":0}},
            "months":{"2026-12":{"demo1":{"ms":35000,"plays":1}}}});
        for _ in 0..2 {
            let result = sync(json!({"op":"stats_apply","data":{"devices":[snapshot]}}));
            assert_eq!(result["type"], "unchanged");
        }
        worker
            .send(Task::Ui(json!({"op":"stats","req":8,"deviceId":id})))
            .unwrap();
        let report = events.recv_timeout(timeout).unwrap();
        assert_eq!(report["req"], 8);
        assert_eq!(report["totalMs"], 35000);
        assert_eq!(report["hours"][23], 35000);
        assert_eq!(report["plays"], 1);
        assert_eq!(report["devices"].as_array().unwrap().len(), 2);
        let exported = sync(json!({"op":"stats_export"}));
        assert_eq!(exported["label"], "Windows");
        assert!(exported["tracks"].as_object().unwrap().is_empty());
        worker.send(Task::Exit).unwrap();
        handle.join().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    #[ignore = "Requiere una salida WinMM. Todas las muestras llevan volumen cero."]
    fn silent_crossfade_changes_the_track_once_and_keeps_its_clock() {
        use std::time::{Duration, SystemTime, UNIX_EPOCH};
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("surco-crossfade-test-{nonce}"));
        fs::create_dir(&root).unwrap();
        let dir = root.join("Biblioteca");
        initial(&dir).unwrap();
        let (tx, rx) = mpsc::channel();
        let (worker, handle) = start(
            dir.clone(),
            move |event| {
                let _ = tx.send(event);
            },
            true,
            Arc::new(Downloads::new(&root, &dir)),
        );
        let send = |cmd| worker.send(Task::Ui(cmd)).unwrap();
        let event = || {
            let e = rx.recv_timeout(Duration::from_secs(5)).unwrap();
            assert_ne!(e["type"], "error", "{e:?}");
            e
        };
        send(json!({"op":"crossfade","seconds":1}));
        assert_eq!(event()["crossfade"], 1);
        send(json!({"op":"seek","position":77400}));
        assert_eq!(event()["action"], "seek");
        send(json!({"op":"play"}));
        assert_eq!(event()["transition"]["id"], "demo2");
        let mut changed = false;
        loop {
            let value = event();
            if value["type"] == "state" {
                assert!(!changed);
                assert_eq!(value["action"], "crossfade");
                assert_eq!(value["current"], "demo2");
                assert_eq!(value["transition"]["id"], "demo3");
                assert!(value["position"].as_u64().unwrap() < 150);
                changed = true;
            } else if changed {
                let position = value["position"].as_u64().unwrap();
                assert!(position < 2000);
                if position >= 1050 {
                    break;
                }
            }
        }
        send(json!({"op":"pause"}));
        let paused = loop {
            let e = event();
            if e["type"] == "state" {
                break e;
            }
        };
        assert_eq!(paused["action"], "pause");
        assert_eq!(paused["current"], "demo2");
        assert!(paused["position"].as_u64().unwrap() >= 1050);
        worker.send(Task::Exit).unwrap();
        handle.join().unwrap();
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn copies_are_idempotent() {
        let tmp = std::env::temp_dir().join(format!("surco-import-test-{}", std::process::id()));
        fs::create_dir(&tmp).unwrap();
        let src = Path::new("../demo/demo1.opus");
        let (id, fresh) = stage(&tmp, src).unwrap();
        assert!(fresh);
        assert_eq!(stage(&tmp, src).unwrap(), (id.clone(), false));
        assert!(stage(&tmp, Path::new("Cargo.toml")).is_err());
        fs::remove_file(tmp.join(format!("{id}.opus"))).unwrap();
        fs::remove_dir(tmp).unwrap();
    }
}
