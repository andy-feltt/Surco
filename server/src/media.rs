//! Sólo se descargan identificadores validados en sources.rs. No se invoca un intérprete de comandos.
use super::sources::{match_video, Track};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::{
    path::{Path, PathBuf},
    process::{Output, Stdio},
    time::Duration,
};
use tokio::{fs, io::AsyncWriteExt, process::Command, time::timeout};

const LIMIT: u64 = 512 * 1024 * 1024;
const EXPIRED: &str = "La operación tardó demasiado. Vuelve a intentar la descarga.";
const YT_ERROR:&str="YouTube no entregó el audio. Comprueba el enlace, la conexión y la versión de yt-dlp en la PC.";

fn tool(name: &str) -> Command {
    let mut cmd = Command::new(name);
    #[cfg(windows)]
    if std::env::var_os("SURCO_OCULTO").is_some() {
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW en Surco para Windows
    }
    cmd.env_remove("SPOTIFY_ACCESS_TOKEN")
        .kill_on_drop(true)
        .stdin(Stdio::null());
    cmd
}

fn runtime() -> PathBuf {
    std::env::current_exe()
        .unwrap_or_default()
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("runtime")
}

fn ytdlp() -> Command {
    let mut cmd = tool("yt-dlp");
    let rt = runtime();
    if rt.join("qjs.exe").is_file() {
        cmd.args([
            "--js-runtimes",
            &format!("quickjs:{}", rt.join("qjs.exe").display()),
        ]);
    }
    if rt.join("yt_dlp_ejs").is_dir() {
        cmd.env("PYTHONPATH", &rt)
            .env("PYTHONDONTWRITEBYTECODE", "1");
    }
    cmd.args([
        "--ignore-config",
        "--no-plugin-dirs",
        "--encoding",
        "utf-8",
        "--no-color",
        "--no-progress",
        "--socket-timeout",
        "20",
        "--retries",
        "2",
        "--extractor-retries",
        "2",
        "--fragment-retries",
        "2",
    ]);
    cmd
}
async fn run(cmd: &mut Command, seconds: u64) -> Result<Output, String> {
    let program = cmd.as_std().get_program().to_string_lossy().into_owned();
    let output = timeout(Duration::from_secs(seconds), cmd.output())
        .await
        .map_err(|_| EXPIRED)?
        .map_err(|_| {
            format!("No se pudo ejecutar {program}. Comprueba su instalación en la PC.")
        })?;
    if !output.status.success() {
        let line = String::from_utf8_lossy(&output.stderr);
        // No se envían rutas del equipo ni argumentos de los procesos al cliente.
        let last = line
            .lines()
            .next_back()
            .unwrap_or_default()
            .chars()
            .filter(|c| !c.is_control())
            .take(380)
            .collect::<String>();
        eprintln!("{program} terminó con {}. {last}", output.status);
    }
    Ok(output)
}

pub async fn prerequisites() -> Result<(), String> {
    for (tool_name, flag) in [
        ("yt-dlp", "--version"),
        ("ffmpeg", "-version"),
        ("curl", "--version"),
    ] {
        let out = run(tool(tool_name).arg(flag), 15).await?;
        if !out.status.success() {
            return Err(format!("Revisa la instalación de {tool_name}."));
        }
    }
    Ok(())
}

pub async fn spotify_request(
    url: &str,
    token: Option<&str>,
    redirect: bool,
) -> Result<String, String> {
    let mut curl = tool("curl");
    curl.args([
        "-q",
        "--silent",
        "--show-error",
        "--proto",
        "=https",
        "--max-time",
        "25",
        "--max-filesize",
        "16777216",
        "--compressed",
    ]);
    if redirect {
        curl.args([
            "--output",
            if cfg!(windows) { "NUL" } else { "/dev/null" },
            "--write-out",
            "%{redirect_url}",
        ]);
    } else {
        curl.args(["--write-out", "\n%{http_code}"]);
    }
    if token.is_some() {
        curl.stdin(Stdio::piped()).args(["--header", "@-"]);
    }
    curl.args(["--", url])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = curl.spawn().map_err(|_| "No se encontró curl en la PC.")?;
    if let Some(token) = token {
        if token.is_empty() || !token.bytes().all(|b| b.is_ascii_graphic()) {
            return Err("El token de Spotify no es válido.".into());
        }
        let mut stdin = child.stdin.take().ok_or("Error al abrir curl.")?;
        stdin
            .write_all(format!("Authorization: Bearer {token}\n").as_bytes())
            .await
            .map_err(|_| "Error al consultar Spotify.")?;
    }
    let out = timeout(Duration::from_secs(30), child.wait_with_output())
        .await
        .map_err(|_| EXPIRED)?
        .map_err(|_| "Error al consultar Spotify.")?;
    if !out.status.success() {
        return Err("No pude conectar con Spotify. Comprueba la conexión de la PC.".into());
    }
    let data = String::from_utf8(out.stdout).map_err(|_| "Spotify envió datos inválidos.")?;
    if redirect {
        return Ok(data);
    }
    let (body, code) = data
        .rsplit_once('\n')
        .ok_or("Respuesta de Spotify incompleta.")?;
    match code {
        "200" => Ok(body.to_owned()),
        "401" => Err("Renueva el token de Spotify en la PC.".into()),
        "403" | "404" => Err("Spotify no dio acceso a ese enlace.".into()),
        "429" => Err("Spotify pide esperar antes de volver a intentarlo.".into()),
        _ => Err(format!("Spotify respondió con HTTP {code}.")),
    }
}

pub async fn youtube_rows(link: &str) -> Result<(Vec<Value>, String), String> {
    let out = run(
        ytdlp().args([
            "--flat-playlist",
            "--yes-playlist",
            "--ignore-errors",
            "--playlist-end",
            "10000",
            "--print",
            "%(.{id,title,channel,uploader,artist,track,duration,availability,live_status})j",
            "--",
            link,
        ]),
        600,
    )
    .await?;
    let rows: Vec<_> = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|s| serde_json::from_str(s).ok())
        .collect();
    if rows.is_empty() {
        return Err(if link.starts_with("ytsearch") {
            "No se encontraron coincidencias públicas en YouTube."
        } else {
            "YouTube no mostró canciones. Comprueba que la lista sea pública y esté disponible."
        }
        .into());
    }
    let stderr = String::from_utf8_lossy(&out.stderr);
    let note = if !out.status.success()
        || stderr.contains("unavailable videos")
        || stderr.contains("ERROR:")
    {
        "YouTube omitió videos no disponibles. La lista puede estar incompleta.".into()
    } else {
        String::new()
    };
    Ok((rows, note))
}

fn picture_tag(jpeg: &[u8]) -> String {
    // FLAC PICTURE (tipo 3, portada) en un comentario Vorbis de OpusTags.
    let mut data = Vec::new();
    data.extend(3u32.to_be_bytes());
    data.extend(10u32.to_be_bytes());
    data.extend(b"image/jpeg");
    for n in [0, 384, 384, 24, 0, jpeg.len() as u32] {
        data.extend(n.to_be_bytes());
    }
    data.extend(jpeg);
    format!(
        ";FFMETADATA1\nMETADATA_BLOCK_PICTURE={}\n",
        STANDARD.encode(data)
    )
}

async fn cover(work: &Path) -> Option<()> {
    let thumb = ["webp", "jpg", "jpeg", "png", "avif"]
        .iter()
        .map(|ext| format!("in.{ext}"))
        .find(|s| work.join(s).is_file())?;
    for quality in ["4", "10", "18"] {
        let out = run(
            tool("ffmpeg").current_dir(work).args([
                "-v",
                "error",
                "-nostdin",
                "-y",
                "-protocol_whitelist",
                "file",
                "-i",
                &thumb,
                "-an",
                "-vf",
                "scale=384:384:force_original_aspect_ratio=increase,crop=384:384,setsar=1",
                "-frames:v",
                "1",
                "-q:v",
                quality,
                "cover.jpg",
            ]),
            25,
        )
        .await
        .ok()?;
        if !out.status.success() {
            return None;
        }
        let image = fs::read(work.join("cover.jpg")).await.ok()?;
        if image.len() <= 39_000 {
            fs::write(work.join("cover.txt"), picture_tag(&image))
                .await
                .ok()?;
            return Some(());
        }
    }
    None
}

async fn opus(work: &Path, track: &Track, info: &Value) -> Result<(), String> {
    let ext = info["ext"]
        .as_str()
        .filter(|s| matches!(*s, "webm" | "mp4" | "m4a" | "ogg" | "opus" | "mkv" | "mp3"))
        .ok_or("El formato de origen no está disponible.")?;
    let input = format!("in.{ext}");
    let has_picture = cover(work).await.is_some();
    let mut cmd = tool("ffmpeg");
    cmd.current_dir(work).args([
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-protocol_whitelist",
        "file",
        "-i",
        &input,
    ]);
    if has_picture {
        cmd.args(["-f", "ffmetadata", "-i", "cover.txt", "-map_metadata", "1"]);
    } else {
        cmd.args(["-map_metadata", "-1"]);
    }
    cmd.args([
        "-map",
        "0:a:0",
        "-vn",
        "-metadata",
        &format!("title={}", track.title),
        "-metadata",
        &format!("artist={}", track.artist),
    ]);
    // Conserva el género si el proveedor lo identifica expresamente.
    // Las categorías generales de vídeo no describen un género musical.
    if let Some(value) = info["genre"]
        .as_str()
        .or_else(|| info["genres"].as_array()?.iter().find_map(Value::as_str))
    {
        let genre: String = value
            .trim()
            .chars()
            .filter(|c| !c.is_control())
            .take(280)
            .collect();
        if !genre.is_empty() {
            cmd.args(["-metadata", &format!("genre={genre}")]);
        }
    }
    // El motor móvil admite uno o dos canales. Conserva el flujo Opus compatible.
    if info["acodec"] == "opus" && matches!(info["audio_channels"].as_u64(), Some(1 | 2)) {
        cmd.args(["-c:a", "copy"]);
    } else {
        cmd.args([
            "-c:a", "libopus", "-b:a", "160k", "-vbr", "on", "-ar", "48000", "-ac", "2",
        ]);
    }
    cmd.args(["-f", "opus", "done.opus"]);
    let output = run(&mut cmd, 1200).await?;
    if !output.status.success() {
        return Err("FFmpeg no pudo crear el archivo Opus.".into());
    }
    let size = fs::metadata(work.join("done.opus"))
        .await
        .map_err(|_| "Falta el archivo Opus.")?
        .len();
    if size > LIMIT {
        return Err("El audio supera el límite de 512 MiB por canción.".into());
    }
    if size < 128 {
        return Err("El archivo de audio está vacío.".into());
    }
    Ok(())
}

async fn fetch(work: &Path, track: &mut Track) -> Result<String, String> {
    let video = match &track.video {
        Some(id) => id.clone(),
        None => match_video(track).await?,
    };
    let url = format!("https://www.youtube.com/watch?v={video}");
    let mut cmd = ytdlp();
    cmd.current_dir(work).args([
        "--no-playlist",
        "--no-simulate",
        "--max-filesize",
        "512M",
        "--match-filter",
        "!is_live & live_status != is_upcoming",
        "--abort-on-unavailable-fragments",
        "-f",
        "bestaudio[acodec=opus][audio_channels<=?2]/bestaudio/best",
        "--write-thumbnail",
        "-o",
        "in.%(ext)s",
        "--print",
        "after_move:%(.{id,title,artist,track,uploader,channel,duration,genre,genres,acodec,ext,audio_channels})j",
        "--",
        &url,
    ]);
    let out = run(&mut cmd, 1800).await?;
    let info: Value = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|s| serde_json::from_str::<Value>(s).ok())
        .find(|v| v["id"] == video)
        .ok_or(if out.status.success() {
            "No se recibió audio. Revisa el límite de 512 MiB y que el video no esté en directo."
        } else {
            YT_ERROR
        })?;
    if track.video.is_some() {
        track.set_youtube_tags(&info);
    }
    if track.artist.is_empty() {
        track.artist = "YouTube".into();
    }
    opus(work, track, &info).await?;
    Ok(video)
}

fn file_error(e: std::io::Error) -> String {
    eprintln!("Error de archivo: {e}");
    "No se pudo guardar en la PC. Revisa el espacio disponible y los permisos.".into()
}

pub async fn download(cache: &Path, track: &mut Track) -> Result<String, String> {
    use super::sync::{open_audio, publish, read_regular, real_dir};
    real_dir(cache).map_err(file_error)?;
    let audio = cache.join(format!("{}.opus", track.id));
    let sidecar = cache.join(format!("{}.json", track.id));
    if audio.symlink_metadata().is_ok() {
        open_audio(cache, &track.id).map_err(file_error)?;
        if let Ok(saved) = read_regular(&sidecar, 65536) {
            if let Ok(v) = serde_json::from_slice::<Value>(&saved) {
                track.set_youtube_tags(&v);
            }
        }
        return Ok("Ya estaba en la PC.".into());
    }
    // Publicación atómica en el mismo volumen. Un archivo parcial nunca se sirve al teléfono.
    let work = cache.join(format!("tmp-{}", super::random_hex::<8>()));
    fs::create_dir(&work).await.map_err(file_error)?;
    let result = async {
        let id = fetch(&work, track).await?;
        let meta = json!({"title":track.title,"artist":track.artist,"video":id});
        // Un PUT de sincronización puede adelantarse durante la descarga.
        // El primer archivo completo gana en ambas rutas.
        match publish(&work.join("done.opus"), &audio) {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                open_audio(cache, &track.id).map_err(file_error)?;
                return Ok("Ya estaba en la PC.".into());
            }
            result => result.map_err(file_error)?,
        }
        let saved = work.join("done.json");
        if fs::write(&saved, meta.to_string()).await.is_ok() {
            let _ = fs::rename(saved, &sidecar).await;
        }
        Ok(if track.video.is_some() {
            String::new()
        } else {
            format!("Coincidencia de YouTube · {id}")
        })
    }
    .await;
    let _ = fs::remove_dir_all(work).await;
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    #[ignore = "Necesita FFmpeg instalado"]
    async fn convert_and_tag() {
        let dir = std::env::temp_dir().join(super::super::random_hex::<10>());
        fs::create_dir(&dir).await.unwrap();
        let make = |name: &str, src: &str| {
            let mut c = tool("ffmpeg");
            c.current_dir(&dir)
                .args(["-v", "error", "-f", "lavfi", "-i", src, "-t", "1", name]);
            c
        };
        assert!(run(&mut make("in.m4a", "sine=frequency=880"), 10)
            .await
            .unwrap()
            .status
            .success());
        assert!(
            run(&mut make("in.jpg", "color=c=lime:s=384x384:d=0.04"), 10)
                .await
                .unwrap()
                .status
                .success()
        );
        let track = Track {
            id: "test".into(),
            title: "Mañana = hoy".into(),
            artist: "Música".into(),
            status: "pending",
            message: String::new(),
            duration: 1,
            video: None,
        };
        opus(
            &dir,
            &track,
            &json!({"ext":"m4a","acodec":"aac","genres":["Jazz latino"]}),
        )
        .await
        .unwrap();
        let contents = fs::read(dir.join("done.opus")).await.unwrap();
        for part in [
            "OpusHead",
            "OpusTags",
            "Mañana = hoy",
            "Música",
            "Jazz latino",
            "METADATA_BLOCK_PICTURE=",
        ] {
            assert!(
                contents.windows(part.len()).any(|s| s == part.as_bytes()),
                "{part}"
            );
        }
        fs::remove_dir_all(dir).await.unwrap();
    }
}
