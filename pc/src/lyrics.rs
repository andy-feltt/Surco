//! The UI supplies an existing track ID, never an HTTP URL or a local path.
use crate::player::Task;
use serde_json::{json, Value};
use std::{
    fs::File,
    io::Read,
    path::Path,
    sync::mpsc::{self, Sender},
    thread,
    time::Duration,
};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

const FILE_ERROR: &str = "No se pudo leer el archivo. Elige una letra .lrc o .txt en UTF-8.";
const OFFLINE: &str = "No se pudo conectar con LRCLIB. Revisa tu conexión y vuelve a intentarlo.";
const TEMPORARY: &str = "LRCLIB no está disponible. Vuelve a intentarlo más tarde.";
const LIMIT: u64 = 256 * 1024;
const RESPONSE_LIMIT: u64 = 4 * 1024 * 1024;
type Result<T> = std::result::Result<T, &'static str>;

fn read_file(path: &Path) -> Result<String> {
    let file = File::open(path).map_err(|_| FILE_ERROR)?;
    if !file.metadata().is_ok_and(|m| m.is_file()) {
        return Err(FILE_ERROR);
    }
    let mut text = String::new();
    file.take(LIMIT + 1)
        .read_to_string(&mut text)
        .map_err(|_| FILE_ERROR)?;
    if text.len() as u64 > LIMIT {
        return Err("El archivo de letra debe ocupar como máximo 256 KiB.");
    }
    Ok(text)
}

fn search(url: &str) -> Result<Value> {
    if !url.starts_with("https://lrclib.net/api/search?") {
        return Err(TEMPORARY);
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .max_redirects(0)
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(7)))
        .timeout_global(Some(Duration::from_secs(20)))
        .build()
        .into();
    let response = agent
        .get(url)
        .header("User-Agent", "Surco/1.2 (Windows)")
        .header("Accept", "application/json")
        .call()
        .map_err(|err| match err {
            ureq::Error::Timeout(_) => "LRCLIB tardó en responder. Vuelve a intentarlo.",
            _ => OFFLINE,
        })?;
    match response.status().as_u16() {
        200 => {}
        204 | 404 => return Ok(json!([])),
        429 => return Err("LRCLIB recibió muchas consultas. Inténtalo en unos minutos."),
        _ => return Err(TEMPORARY),
    }
    let body = response
        .into_body()
        .into_with_config()
        .limit(RESPONSE_LIMIT)
        .read_to_vec()
        .map_err(|_| TEMPORARY)?;
    let data: Value = serde_json::from_slice(&body).map_err(|_| TEMPORARY)?;
    if !data.is_array() {
        return Err(TEMPORARY);
    }
    Ok(data)
}

// Only the library worker touches the cache, in the same queue as track removal
// and imports. Dialogs and external I/O always run on a separate thread.
fn process(worker: &Sender<Task>, command: Value) -> Result<Value> {
    let (reply, rx) = mpsc::channel();
    worker
        .send(Task::Sync(command, reply))
        .map_err(|_| FILE_ERROR)?;
    let answer = rx
        .recv_timeout(Duration::from_secs(60))
        .map_err(|_| "La biblioteca tardó en responder.")?;
    if answer["type"] == "lyrics" || answer["type"] == "lyrics_query" {
        Ok(answer)
    } else {
        Err(FILE_ERROR)
    }
}

fn request(worker: &Sender<Task>, cmd: &Value) -> Result<Value> {
    let id = &cmd["id"];
    let req = &cmd["req"];
    let action = if cmd["op"] == "lyrics_pick" {
        match rfd::FileDialog::new()
            .set_title("Abrir letra para esta canción")
            .add_filter("Letras en UTF-8", &["lrc", "txt"])
            .pick_file()
        {
            Some(path) => json!({"op":"lyrics_import","id":id,"req":req,"text":read_file(&path)?}),
            None => json!({"op":"lyrics","id":id,"req":req}),
        }
    } else {
        let query = process(worker, json!({"op":"lyrics_query","id":id,"req":req}))?;
        if query["type"] != "lyrics_query" {
            return Ok(query);
        }
        let results = search(query["url"].as_str().ok_or(TEMPORARY)?)?;
        json!({"op":"lyrics_result","id":id,"req":req,"revision":query["revision"],"results":results})
    };
    let edited = action["op"] != "lyrics";
    let mut result = process(worker, action)?;
    if edited && result["kind"] != "error" {
        result["changed"] = json!(true);
    }
    Ok(result)
}

pub(crate) fn start(worker: Sender<Task>, cmd: Value, emit: impl FnOnce(Value) + Send + 'static) {
    thread::spawn(move || {
        let answer = request(&worker, &cmd).unwrap_or_else(|message| {
            json!({
                "type":"lyrics","kind":"error","id":cmd["id"],"req":cmd["req"],"message":message,
                "lines":[],"offset":0,"source":""
            })
        });
        emit(answer);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_example_and_remote_boundary() {
        let sample = Path::new(env!("CARGO_MANIFEST_DIR")).join("../demo/Marea-baja.lrc");
        assert!(read_file(&sample).unwrap().contains("[00:05.45]"));
        assert!(search("http://lrclib.net/api/search?q=X").is_err());
        assert!(search("https://lrclib.net.other.example/api/search?q=X").is_err());
    }
    #[test]
    #[ignore = "Optional check of the public API, no user data"]
    fn live_provider() {
        let records =
            search("https://lrclib.net/api/search?track_name=Imagine&artist_name=John%20Lennon")
                .unwrap();
        assert!(records
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v["syncedLyrics"].is_string()));
    }
}
