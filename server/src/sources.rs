//! Estructura un enlace en identificadores. Ninguna URL recibida se pasa a un descargador.
use crate::media::{spotify_request, youtube_rows};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use url::Url;

const MAX: usize = 10_000;
const LINKS: &str = "Pega el enlace de una canción o una playlist de YouTube o Spotify.";
const SPOTIFY_EMPTY: &str = "Spotify no mostró canciones. Comprueba la visibilidad de la lista o configura SPOTIFY_ACCESS_TOKEN en la PC.";
pub const EMBED_NOTICE: &str = "Spotify solo muestra la vista pública, que puede ser parcial. Las coincidencias de YouTube pueden variar.";

#[derive(Debug, Clone, PartialEq)]
pub enum Source {
    Video(String),
    List(String, Option<String>),
    Spotify { id: String, playlist: bool },
    Short(String),
}

fn ascii_id(id: &str) -> bool {
    id.bytes()
        .all(|x| x.is_ascii_alphanumeric() || x == b'_' || x == b'-')
}

fn video_id(id: &str) -> bool {
    id.len() == 11 && ascii_id(id)
}
fn spotify_id(id: &str) -> bool {
    id.len() == 22 && id.bytes().all(|x| x.is_ascii_alphanumeric())
}

pub fn parse(input: &str) -> Result<Source, String> {
    let input = input.trim();
    if input.len() > 4096 || input.contains(['\n', '\r', '\0', '\\']) {
        return Err(LINKS.into());
    }
    let with_scheme = if input.contains("://") {
        input.to_owned()
    } else {
        format!("https://{input}")
    };
    let url = Url::parse(&with_scheme).map_err(|_| LINKS)?;
    if !matches!(url.scheme(), "http" | "https")
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(LINKS.into());
    }
    let path: Vec<_> = url.path().trim_matches('/').split('/').collect();
    let query = |field: &str| {
        url.query_pairs()
            .find(|(key, _)| key == field)
            .map(|(_, v)| v.into_owned())
    };
    match url.host_str().unwrap_or_default() {
        host @ ("youtube.com"
        | "www.youtube.com"
        | "music.youtube.com"
        | "m.youtube.com"
        | "youtu.be"
        | "www.youtu.be"
        | "www.youtube-nocookie.com") => {
            let raw_video = match path.as_slice() {
                [id] if host.ends_with("youtu.be") => Some(id.to_string()),
                ["watch"] => query("v"),
                ["shorts" | "embed" | "live" | "v", id] => Some(id.to_string()),
                _ => None,
            }
            .filter(|id| video_id(id));
            if let Some(id) = query("list").filter(|id| !id.is_empty()) {
                if (2..=150).contains(&id.len()) && ascii_id(&id) {
                    let seed = if id.starts_with("RD") {
                        raw_video
                    } else {
                        None
                    };
                    return Ok(Source::List(id, seed));
                }
                return Err("El identificador de la playlist no es válido.".into());
            }
            raw_video.map(Source::Video).ok_or_else(|| LINKS.into())
        }
        "open.spotify.com" | "play.spotify.com" => {
            let mut p = path.as_slice();
            if p.first().is_some_and(|s| s.starts_with("intl-")) {
                p = &p[1..];
            }
            if p.first() == Some(&"embed") {
                p = &p[1..];
            }
            match p {
                [kind @ ("track" | "playlist"), id] if spotify_id(id) => Ok(Source::Spotify {
                    id: id.to_string(),
                    playlist: *kind == "playlist",
                }),
                ["user", _, "playlist", id] if spotify_id(id) => Ok(Source::Spotify {
                    id: id.to_string(),
                    playlist: true,
                }),
                _ => Err(LINKS.into()),
            }
        }
        host @ ("spotify.link" | "spotify.app.link" | "spoti.fi")
            if path.len() == 1 && (3..=160).contains(&path[0].len()) && ascii_id(path[0]) =>
        {
            Ok(Source::Short(format!("https://{host}/{}", path[0])))
        }
        _ => Err(LINKS.into()),
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct Track {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub status: &'static str,
    pub message: String,
    #[serde(skip)]
    pub duration: u64,
    #[serde(skip)]
    pub video: Option<String>,
}

fn field(v: &Value, names: &[&str]) -> String {
    names
        .iter()
        .filter_map(|k| v[k].as_str())
        .find(|s| !s.trim().is_empty())
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control())
        .take(180)
        .collect::<String>()
        .trim()
        .to_owned()
}

impl Track {
    fn pending(source: &str, id: &str) -> Self {
        let hex: String = id.bytes().map(|b| format!("{b:02x}")).collect();
        Self {
            id: format!("{source}{hex}"),
            title: String::new(),
            artist: String::new(),
            status: "pending",
            message: String::new(),
            duration: 0,
            video: None,
        }
    }
    fn unavailable(n: usize, title: String, reason: &str) -> Self {
        Self {
            id: format!("missing{n}"),
            title: if title.is_empty() {
                format!("Pista {}", n + 1)
            } else {
                title
            },
            artist: String::new(),
            status: "error",
            message: reason.into(),
            duration: 0,
            video: None,
        }
    }
    pub fn set_youtube_tags(&mut self, v: &Value) {
        let title = field(v, &["track", "title"]);
        let artist = field(v, &["artist", "channel", "uploader"]);
        if !title.is_empty() {
            self.title = title;
        }
        if !artist.is_empty() {
            self.artist = artist.trim_end_matches(" - Topic").to_owned();
        }
    }
    fn youtube(v: &Value, n: usize) -> Self {
        let id = field(v, &["id"]);
        let title = field(v, &["title"]);
        if !video_id(&id)
            || matches!(
                v["availability"].as_str(),
                Some("private" | "premium_only" | "subscriber_only" | "needs_auth")
            )
            || matches!(title.as_str(), "[Private video]" | "[Deleted video]")
        {
            return Self::unavailable(n, title, "Video privado, eliminado o restringido.");
        }
        if matches!(v["live_status"].as_str(), Some("is_live" | "is_upcoming")) {
            return Self::unavailable(n, title, "La emisión aún no ha terminado.");
        }
        let mut t = Self::pending("yt", &id);
        t.video = Some(id);
        t.set_youtube_tags(v);
        t.duration = v["duration"].as_f64().unwrap_or_default() as u64;
        t
    }
    fn spotify(v: &Value, n: usize) -> Self {
        let id = field(v, &["id", "uri"]);
        let id = id.strip_prefix("spotify:track:").unwrap_or(&id);
        let title = field(v, &["title", "name"]);
        let mut artist = field(v, &["subtitle"]);
        if artist.is_empty() {
            artist = v["artists"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|a| a["name"].as_str())
                .collect::<Vec<_>>()
                .join(", ");
            artist = artist
                .chars()
                .filter(|c| !c.is_control())
                .take(180)
                .collect();
        }
        if !spotify_id(id)
            || title.is_empty()
            || artist.is_empty()
            || v["type"].as_str().is_some_and(|k| k != "track")
            || v["is_local"].as_bool() == Some(true)
        {
            return Self::unavailable(n, title, "No hay una canción identificable en Spotify.");
        }
        let mut t = Self::pending("sp", id);
        t.title = title;
        t.artist = artist;
        t.duration = v["duration_ms"]
            .as_u64()
            .or_else(|| v["duration"].as_u64())
            .unwrap_or_default()
            / 1000;
        t
    }
}

pub struct Catalog {
    pub tracks: Vec<Track>,
    pub note: String,
}

fn spotify_embed(body: &str, playlist: bool) -> Result<Vec<Track>, String> {
    let serialized = body
        .split_once("id=\"__NEXT_DATA__\"")
        .and_then(|(_, s)| s.split_once('>'))
        .and_then(|(_, s)| s.split_once("</script>"))
        .ok_or(SPOTIFY_EMPTY)?
        .0;
    let doc: Value = serde_json::from_str(serialized).map_err(|_| SPOTIFY_EMPTY)?;
    let entity = doc
        .pointer("/props/pageProps/state/data/entity")
        .ok_or(SPOTIFY_EMPTY)?;
    if playlist {
        let songs = entity["trackList"].as_array().ok_or(SPOTIFY_EMPTY)?;
        Ok(songs
            .iter()
            .enumerate()
            .map(|(n, s)| Track::spotify(s, n))
            .collect())
    } else {
        Ok(vec![Track::spotify(entity, 0)])
    }
}

fn append_api_page(tracks: &mut Vec<Track>, page: &Value) -> Result<bool, String> {
    let rows = page["items"].as_array().ok_or(SPOTIFY_EMPTY)?;
    for row in rows {
        let v = row
            .get("item")
            .or_else(|| row.get("track"))
            .unwrap_or(&Value::Null);
        tracks.push(Track::spotify(v, tracks.len()));
    }
    Ok(!rows.is_empty() && !page["next"].is_null())
}

async fn spotify_api(id: &str, playlist: bool, token: &str) -> Result<Vec<Track>, String> {
    let mut songs = Vec::new();
    loop {
        let path = if playlist {
            format!("playlists/{id}/items?limit=50&offset={}", songs.len())
        } else {
            format!("tracks/{id}")
        };
        let body = spotify_request(
            &format!("https://api.spotify.com/v1/{path}"),
            Some(token),
            false,
        )
        .await?;
        let page: Value = serde_json::from_str(&body).map_err(|_| SPOTIFY_EMPTY)?;
        if !playlist {
            return Ok(vec![Track::spotify(&page, 0)]);
        }
        if !append_api_page(&mut songs, &page)? || songs.len() >= MAX {
            break;
        }
    }
    if songs.is_empty() {
        return Err(SPOTIFY_EMPTY.into());
    }
    Ok(songs)
}

async fn spotify(id: &str, playlist: bool) -> Result<Catalog, String> {
    let mut note = if playlist {
        EMBED_NOTICE.into()
    } else {
        "Se buscará una coincidencia de YouTube.".to_owned()
    };
    if let Ok(token) = std::env::var("SPOTIFY_ACCESS_TOKEN") {
        match spotify_api(id, playlist, token.trim()).await {
            Ok(tracks) => {
                return Ok(Catalog {
                    tracks,
                    note: "Las coincidencias de YouTube pueden variar.".into(),
                })
            }
            Err(e) => note = format!("{e} {note}"),
        }
    }
    let kind = if playlist { "playlist" } else { "track" };
    let page = spotify_request(
        &format!("https://open.spotify.com/embed/{kind}/{id}"),
        None,
        false,
    )
    .await?;
    Ok(Catalog {
        tracks: spotify_embed(&page, playlist)?,
        note,
    })
}

pub async fn resolve(mut source: Source) -> Result<Catalog, String> {
    // Cada redirección se valida antes de realizar otra petición.
    for _ in 0..3 {
        let Source::Short(short_url) = &source else {
            break;
        };
        let url = spotify_request(short_url, None, true).await?;
        source = parse(&url).map_err(|_| {
            "No se pudo abrir el enlace corto. Copia la dirección de open.spotify.com."
        })?;
        if !matches!(source, Source::Spotify { .. } | Source::Short(_)) {
            return Err(LINKS.into());
        }
    }
    let mut result = match source {
        Source::Short(_) => return Err("Pega el enlace largo de Spotify.".into()),
        Source::Spotify { id, playlist } => spotify(&id, playlist).await?,
        Source::Video(id) => Catalog {
            tracks: vec![Track::youtube(
                &serde_json::json!({"id":id,"title":"Video de YouTube"}),
                0,
            )],
            note: String::new(),
        },
        Source::List(id, seed) => {
            let link = if let Some(seed) = seed {
                format!("https://www.youtube.com/watch?v={seed}&list={id}")
            } else {
                format!("https://www.youtube.com/playlist?list={id}")
            };
            let (rows, note) = youtube_rows(&link).await?;
            let tracks = rows
                .iter()
                .enumerate()
                .map(|(n, v)| Track::youtube(v, n))
                .collect();
            Catalog { tracks, note }
        }
    };
    if result.tracks.is_empty() {
        return Err("Lista vacía o sin acceso. Comprueba que el enlace sea público.".into());
    }
    if result.tracks.len() >= MAX {
        result.tracks.truncate(MAX);
        result.note.push_str(" Se procesan hasta 10 000 entradas.");
    }
    let before = result.tracks.len();
    let mut ids = HashSet::new();
    result.tracks.retain(|t| ids.insert(t.id.clone()));
    let duplicates = before - result.tracks.len();
    if duplicates > 0 {
        result
            .note
            .push_str(&format!(" Se omitieron {duplicates} repetidas."));
    }
    Ok(result)
}

fn words(s: &str) -> Vec<String> {
    s.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}
fn overlap(target: &[String], found: &[String]) -> u64 {
    100 * target.iter().filter(|word| found.contains(word)).count() as u64
        / target.len().max(1) as u64
}

// Se exige título y artista. La duración distingue entre versiones, mezclas y videos muy largos.
fn score(t: &Track, candidate: &Track) -> Option<i64> {
    candidate.video.as_ref()?;
    let title = words(&t.title);
    let artist = words(t.artist.split(',').next()?);
    let mut found = words(&candidate.title);
    let name = overlap(&title, &found);
    found.extend(words(&candidate.artist));
    let singer = overlap(&artist, &found);
    let delta = candidate.duration.abs_diff(t.duration);
    if name < 55
        || singer < 50
        || (t.duration > 0 && candidate.duration > 0 && delta > 35.max(t.duration / 6))
    {
        return None;
    }
    let alt = [
        "cover",
        "live",
        "karaoke",
        "remix",
        "slowed",
        "sped",
        "instrumental",
        "reverb",
    ]
    .iter()
    .any(|&v| found.iter().any(|w| w == v) && !title.iter().any(|w| w == v));
    Some((name + singer) as i64 - delta.min(60) as i64 - if alt { 80 } else { 0 })
}

pub async fn match_video(track: &Track) -> Result<String, String> {
    let query = format!("ytsearch5:{} {} audio", track.artist, track.title);
    let (rows, _) = youtube_rows(&query).await?;
    rows.iter()
        .enumerate()
        .map(|(i, v)| Track::youtube(v, i))
        .filter_map(|c| Some((score(track, &c)?, c.video?)))
        .max_by_key(|(s, _)| *s)
        .map(|(_, id)| id)
        .ok_or_else(|| {
            "No encontré una versión con título, artista y duración compatibles en YouTube.".into()
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    #[ignore = "Consulta únicamente metadatos públicos por Internet"]
    async fn live_playlist_metadata() {
        for link in [
            "https://open.spotify.com/playlist/37i9dQZEVXbMDoHDwVN2tF",
            "https://music.youtube.com/watch?v=KIViy7L_lo8&list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs",
        ] {
            let list = resolve(parse(link).unwrap()).await.unwrap();
            println!("{link} → {} pistas. {}", list.tracks.len(), list.note);
            assert!(list.tracks.len() > 1);
            assert!(list
                .tracks
                .iter()
                .any(|t| t.status == "pending" && !t.title.is_empty() && !t.artist.is_empty()));
        }
        let song = resolve(parse("https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC").unwrap())
            .await
            .unwrap();
        assert_eq!(song.tracks.len(), 1);
        let found = match_video(&song.tracks[0]).await.unwrap();
        assert!(video_id(&found));
        println!("Coincidencia de metadatos Spotify → YouTube: {found}");
    }

    #[test]
    fn list_wins_over_video() {
        for link in [
            "https://www.youtube.com/playlist?list=PLabc_67",
            "https://music.youtube.com/watch?v=KIViy7L_lo8&list=PLabc_67&si=H4",
            "youtu.be/KIViy7L_lo8?list=PLabc_67",
        ] {
            assert_eq!(parse(link).unwrap(), Source::List("PLabc_67".into(), None));
        }
        assert_eq!(
            parse("youtu.be/KIViy7L_lo8?si=x").unwrap(),
            Source::Video("KIViy7L_lo8".into())
        );
        assert!(matches!(
            parse("https://open.spotify.com/intl-es/playlist/37i9dQZEVXbMDoHDwVN2tF?si=foo")
                .unwrap(),
            Source::Spotify { playlist: true, .. }
        ));
        assert!(matches!(
            parse("https://spotify.link/a23b5").unwrap(),
            Source::Short(_)
        ));
    }
    #[test]
    fn reject_untrusted_domains_and_paths() {
        for link in [
            "https://youtube.com.invalid/watch?v=01234567890",
            "file:///audio",
            "http://localhost",
            "https://evil@youtube.com/watch?v=01234567890",
            "https://youtu.be/abcdefghijk?list=%2f..%2f",
            "https://spotify.link/remote/code",
            "https://open.spotify.com/playlist/not-a-playlist",
        ] {
            assert!(parse(link).is_err(), "{link}");
        }
    }
    #[test]
    fn api_pages_and_public_widget() {
        let id = "4uLU6hMCjMI75M1A2tKUQC";
        let t = json!({"name":"Title","artists":[{"name":"Artist"}],"id":id,"duration_ms":180000});
        let mut songs = Vec::new();
        assert!(append_api_page(&mut songs, &json!({"items":[{"item":t}],"next":"more"})).unwrap());
        assert!(!append_api_page(
            &mut songs,
            &json!({"items":[{"track":t},{"item":null}],"next":null})
        )
        .unwrap());
        assert_eq!(songs[2].status, "error");
        let doc = json!({"props":{"pageProps":{"state":{"data":{"entity":{"trackList":[{"uri":format!("spotify:track:{id}"),"title":"Title","subtitle":"Artist","duration":180000}]}}}}}});
        let html = format!("<script id=\"__NEXT_DATA__\" type=\"application/json\">{doc}</script>");
        let preview = spotify_embed(&html, true).unwrap();
        assert_eq!(preview[0].id, songs[0].id);
        assert_eq!(preview[0].duration, 180);
        let candidate = |s: &str, d: u64| {
            Track::youtube(
                &json!({"id":"abcdefghijk","title":s,"channel":"Artist - Topic","duration":d}),
                0,
            )
        };
        assert!(score(&preview[0], &candidate("Title", 181)).is_some());
        assert!(score(&preview[0], &candidate("Title", 850)).is_none());
        assert!(score(&preview[0], &candidate("Unrelated", 180)).is_none());
    }
}
