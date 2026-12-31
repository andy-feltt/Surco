mod cover;
mod listening;
mod lrc;
mod lyrics;
mod opus;
mod stats;
mod sync;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
};
pub use sync::shared_audio_id;
use unicode_normalization::{char::is_combining_mark, UnicodeNormalization};

#[derive(Serialize, Deserialize, Debug)]
struct Track {
    id: String,
    title: String,
    artist: String,
    album: String,
    #[serde(default)]
    genre: Option<String>,
    bytes: u64,
    duration: u64,
    added: u64,
    cover: bool,
    favorite: bool,
    #[serde(default)]
    favorite_version: u64,
    wave: Vec<u8>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Data {
    tracks: Vec<Track>,
    current: Option<String>,
    position: u64,
    queue: Vec<String>,
    sort: String,
    repeat: u8,
    shuffle: bool,
    crossfade: u8,
    #[serde(default, skip_serializing_if = "HashSet::is_empty")]
    excluded: HashSet<String>,
    #[serde(skip)]
    playing: bool,
}
#[derive(Default)]
pub struct Library {
    root: PathBuf,
    db: Data,
    query: String,
    filter: String,
    lyric_stamps: std::collections::HashMap<String, (u64, u32)>,
    transport_generation: u64,
    history: stats::History,
}
fn fold(txt: &str) -> String {
    txt.to_lowercase()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect()
}
fn error(msg: &str) -> Value {
    json!({"type":"error","message":msg})
}
impl Library {
    pub fn open(root: &Path) -> Self {
        let mut db: Data = fs::read(root.join("surco.json"))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        if db.sort.is_empty() {
            db.sort = "recent".into()
        }
        db.crossfade = db.crossfade.min(12);
        db.tracks
            .retain(|t| opus::valid_id(&t.id) && root.join(format!("{}.opus", t.id)).is_file());
        // Read only the header once to migrate libraries from before 1.8.
        for t in db.tracks.iter_mut().filter(|t| t.genre.is_none()) {
            t.genre =
                Some(opus::read_genre(&root.join(format!("{}.opus", t.id))).unwrap_or_default());
        }
        let mut ids: Vec<String> = fs::read_dir(root)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|f| {
                f.file_name()
                    .to_str()?
                    .strip_suffix(".opus")
                    .map(str::to_owned)
            })
            .collect();
        ids.sort();
        for id in ids {
            if db.tracks.iter().all(|t| t.id != id) {
                let added = if id.starts_with("demo") {
                    0
                } else {
                    db.tracks.len() as u64 + 1
                };
                if let Some(t) = opus::load(root, &id, &id, added) {
                    db.tracks.push(t)
                }
            }
        }
        let mut s = Self {
            root: root.into(),
            db,
            filter: "all".into(),
            ..Self::default()
        };
        s.reconcile();
        s.scan_lyrics();
        let offset = root.join("position.json");
        if let Ok(bytes) = fs::read(&offset) {
            if let Ok((id, position)) = serde_json::from_slice::<(String, u64)>(&bytes) {
                if let Some(track) = s.current().filter(|t| t.id == id) {
                    s.db.position = position.min(track.duration.saturating_sub(1));
                }
            }
        }
        let _ = s.save();
        s
    }
    fn save(&self) -> std::io::Result<()> {
        let path = self.root.join("surco.new");
        fs::write(&path, serde_json::to_vec(&self.db)?)?;
        fs::rename(path, self.root.join("surco.json"))?;
        let _ = fs::remove_file(self.root.join("position.json"));
        Ok(())
    }
    fn current(&self) -> Option<&Track> {
        self.db
            .tracks
            .iter()
            .find(|t| Some(&t.id) == self.db.current.as_ref())
    }
    fn order(&self) -> Vec<String> {
        let q = fold(self.query.trim());
        let mut tracks: Vec<_> = self
            .db
            .tracks
            .iter()
            .filter(|t| {
                let downloaded = t.id.starts_with("yt") || t.id.starts_with("sp");
                let show = match self.filter.as_str() {
                    "favorites" => t.favorite,
                    "downloads" => downloaded,
                    "local" => !downloaded && !t.id.starts_with("demo"),
                    _ => true,
                };
                show && (q.is_empty()
                    || fold(&format!("{} {} {}", t.title, t.artist, t.album)).contains(&q))
            })
            .collect();
        match self.db.sort.as_str() {
            "artist" => tracks.sort_by_cached_key(|t| (fold(&t.artist), fold(&t.title))),
            "title" => tracks.sort_by_cached_key(|t| fold(&t.title)),
            "long" => tracks.sort_by_key(|t| std::cmp::Reverse(t.duration)),
            "short" => tracks.sort_by_key(|t| t.duration),
            "old" => tracks.sort_by_key(|t| t.added),
            _ => tracks.sort_by_key(|t| std::cmp::Reverse(t.added)),
        }
        tracks.into_iter().map(|t| t.id.clone()).collect()
    }
    fn reconcile(&mut self) {
        let ids: HashSet<_> = self.db.tracks.iter().map(|t| &t.id).collect();
        // Queue commands and the playback cursor identify an entry by its track ID.
        let mut seen = HashSet::new();
        self.db
            .queue
            .retain(|id| ids.contains(id) && seen.insert(id.clone()));
        if self.current().is_none() {
            self.db.current = self
                .order()
                .into_iter()
                .next()
                .or_else(|| self.db.tracks.first().map(|t| t.id.clone()));
            self.db.position = 0;
            self.db.playing = false;
        }
        if self.db.queue.is_empty()
            || self
                .db
                .current
                .as_ref()
                .is_some_and(|id| !self.db.queue.contains(id))
        {
            self.reset_queue();
        }
    }
    fn reset_queue(&mut self) {
        let mut ids = self.order();
        if let Some(cur) = self.db.current.as_ref() {
            if self.db.shuffle || !ids.contains(cur) {
                ids.retain(|id| id != cur);
                if self.db.shuffle {
                    fastrand::shuffle(&mut ids)
                }
                ids.insert(0, cur.clone());
            }
        }
        self.db.queue = ids;
    }
    // The two players share the same transition plan. Natural playback only
    // overlaps distinct tracks, never a repeated single or a manual skip.
    fn transition(&self) -> Option<(&str, u64)> {
        let db = &self.db;
        if db.crossfade == 0 || !db.playing || db.repeat == 2 {
            return None;
        }
        let current = self.current()?;
        let i = db.queue.iter().position(|v| v == &current.id)?;
        let id = db.queue.get(i + 1).or_else(|| {
            if db.repeat == 1 {
                db.queue.first()
            } else {
                None
            }
        })?;
        if *id == current.id {
            return None;
        }
        let next = db.tracks.iter().find(|t| &t.id == id)?;
        let overlap = (u64::from(db.crossfade) * 1000).min(current.duration.min(next.duration) / 2);
        (overlap >= 200).then_some((id.as_str(), overlap))
    }
    fn step(&mut self, op: &str) -> &'static str {
        let n = self.db.queue.len();
        if n == 0 {
            return "none";
        }
        let i = self
            .db
            .queue
            .iter()
            .position(|id| Some(id) == self.db.current.as_ref())
            .unwrap_or_default();
        let restart = op == "prev" && self.db.position > 3500;
        self.db.position = 0;
        if op == "ended" && self.db.repeat == 0 && i + 1 == n {
            self.db.playing = false;
            return "stop";
        }
        let next = if restart || (op == "ended" && self.db.repeat == 2) {
            i
        } else if op == "prev" {
            (i + n - 1) % n
        } else {
            (i + 1) % n
        };
        self.db.current = Some(self.db.queue[next].clone());
        self.db.playing = true;
        "play"
    }
    pub fn send(&mut self, text: &str) -> Value {
        let Ok(cmd) = serde_json::from_str::<Value>(text) else {
            return error("Instrucción incorrecta");
        };
        let arg = |key: &str| cmd[key].as_str().unwrap_or_default();
        let op = arg("op");
        let id = arg("id");
        let mut action = "none";
        let previous = self.db.current.clone();
        let old_position = self.db.position;
        match op {
            "init" => {}
            "stats_init" | "stats" | "stats_export" | "stats_apply" => {
                return self.stats_command(&cmd)
            }
            "lyrics" | "lyrics_import" | "lyrics_query" | "lyrics_result" | "lyrics_offset" => {
                return self.lyrics(&cmd);
            }
            "sync_export" => return self.export(),
            "sync_lyrics_plan" => return self.lyric_plan(&cmd["tracks"]),
            "sync_lyrics_get" => return self.lyric_get(id),
            "sync_lyrics_apply" => return self.lyric_apply(id, &cmd["document"]),
            "sync_plan" => return self.missing(&cmd["tracks"]),
            "sync_apply" => {
                if !self.merge_favorites(&cmd["tracks"]) {
                    return json!({"type":"unchanged"});
                }
            }
            "import" => {
                if !self.db.tracks.iter().any(|t| t.id == id) {
                    let added = self
                        .db
                        .tracks
                        .iter()
                        .map(|t| t.added)
                        .max()
                        .unwrap_or_default()
                        + 1;
                    let Some(t) = opus::load(&self.root, id, arg("filename"), added) else {
                        return error("Elige un archivo Ogg Opus mono o estéreo válido.");
                    };
                    self.db.excluded.remove(id);
                    self.db.tracks.push(t);
                    self.db.queue.push(id.to_owned());
                    self.reconcile();
                }
            }
            "remove" => {
                if self.db.tracks.iter().any(|t| t.id == id) {
                    if fs::remove_file(self.root.join(format!("{id}.opus"))).is_err() {
                        return error("No se pudo quitar la copia de Surco.");
                    }
                    let _ = fs::remove_file(self.root.join(format!("{id}.jpg")));
                    let _ = fs::remove_file(self.root.join(format!("{id}.lyrics.json")));
                    self.lyric_stamps.remove(id);
                    if self.db.current.as_deref() == Some(id) {
                        action = "stop"
                    }
                    if shared_audio_id(id) {
                        self.db.excluded.insert(id.to_owned());
                    }
                    self.db.tracks.retain(|t| t.id != id);
                    self.reconcile();
                }
            }
            "filter" => {
                if let Some(q) = cmd["query"].as_str() {
                    self.query = q.chars().take(200).collect()
                }
                if let Some(f) = cmd["filter"].as_str() {
                    self.filter = f.to_owned()
                }
                if let Some(sort) = cmd["sort"].as_str() {
                    self.db.sort = sort.to_owned()
                }
            }
            "favorite" => {
                if let Some(t) = self.db.tracks.iter_mut().find(|t| t.id == id) {
                    t.toggle_favorite();
                }
            }
            "session" => {
                // Keep the source order even when the library is sorted by date.
                let available: HashSet<_> = self.db.tracks.iter().map(|t| t.id.as_str()).collect();
                let mut seen = HashSet::new();
                let ids: Vec<_> = cmd["ids"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_str)
                    .filter(|id| available.contains(id) && seen.insert(*id))
                    .map(str::to_owned)
                    .collect();
                let Some(first) = ids.first() else {
                    return error("Ya no hay canciones de esa lista en tu teléfono.");
                };
                self.db.current = Some(first.clone());
                self.db.queue = ids;
                self.db.shuffle = false;
                self.db.position = 0;
                self.db.playing = true;
                self.db.repeat = 0;
                action = "play";
            }
            "queue_move" | "queue_remove" => {
                let Some(from) = self.db.queue.iter().position(|entry| entry == id) else {
                    return error("Esta canción ya no está en la cola.");
                };
                if op == "queue_remove" {
                    if self.db.current.as_deref() == Some(id) {
                        return error("Cambia de canción para quitar esta pista de la cola.");
                    }
                    self.db.queue.remove(from);
                } else {
                    let Some(to) = cmd["to"]
                        .as_u64()
                        .and_then(|n| usize::try_from(n).ok())
                        .filter(|&n| n < self.db.queue.len())
                    else {
                        return error("La posición de la cola ya no es válida.");
                    };
                    let entry = self.db.queue.remove(from);
                    self.db.queue.insert(to, entry);
                }
                // Invalidate a queued crossfade callback, without restarting the audio.
                self.transport_generation = self.transport_generation.wrapping_add(1);
            }
            "select" => {
                if !self.db.tracks.iter().any(|t| t.id == id) {
                    return error("No se encontró esa canción.");
                }
                self.db.current = Some(id.to_owned());
                if cmd["keep_queue"] != true || !self.db.queue.iter().any(|entry| entry == id) {
                    self.reset_queue();
                }
                self.db.position = 0;
                self.db.playing = true;
                action = "play";
            }
            "play" | "pause" | "toggle" => {
                if self.current().is_some() {
                    self.db.playing = op == "play" || (op == "toggle" && !self.db.playing);
                    action = if self.db.playing { "play" } else { "pause" };
                }
            }
            "next" | "prev" | "ended" => action = self.step(op),
            "failed" => {
                self.db.playing = false;
                action = "stop"
            }
            "seek" | "tick" => {
                let dur = self.current().map(|t| t.duration).unwrap_or(0);
                let new_pos = cmd["position"]
                    .as_u64()
                    .unwrap_or_default()
                    .min(dur.saturating_sub(1));
                if op == "tick" {
                    if cmd["id"]
                        .as_str()
                        .is_some_and(|s| Some(s) != self.db.current.as_deref())
                    {
                        return json!({"type":"unchanged"});
                    }
                    self.record_tick(&cmd, new_pos);
                }
                self.db.position = new_pos;
                if op == "seek" {
                    action = "seek"
                }
            }
            "repeat" => self.db.repeat = (self.db.repeat + 1) % 3,
            "crossfade" => {
                let Some(seconds) = cmd["seconds"].as_u64().filter(|s| *s <= 12) else {
                    return error("Elige un fundido de 0 a 12 segundos.");
                };
                self.db.crossfade = seconds as u8;
            }
            "crossfade_advance" => {
                if self.db.current.as_deref() != Some(arg("from"))
                    || cmd["guard"]
                        .as_u64()
                        .is_some_and(|v| v != self.transport_generation)
                    || !self.transition().is_some_and(|(next, _)| next == id)
                {
                    return json!({"type":"unchanged"});
                }
                self.db.current = Some(id.to_owned());
                self.db.position = cmd["position"]
                    .as_u64()
                    .unwrap_or_default()
                    .min(self.current().unwrap().duration.saturating_sub(1));
                action = "crossfade";
            }
            "shuffle" => {
                self.db.shuffle = !self.db.shuffle;
                self.reset_queue()
            }
            _ => return error("Acción desconocida"),
        }
        if op == "tick" {
            // A playback checkpoint should not rewrite the entire library.
            let _ = fs::write(
                self.root.join("position.json"),
                json!([self.db.current, self.db.position]).to_string(),
            );
            return json!({"type":"time","position":self.db.position});
        }
        self.transport_changed(op, action, previous.as_deref(), old_position);
        let save = op != "init" && (op != "filter" || cmd["sort"].is_string());
        let failed = save && self.save().is_err();
        if failed && op == "import" {
            self.db.tracks.retain(|t| t.id != id);
            self.reconcile();
            return error("No hay espacio para guardar la biblioteca.");
        }
        let mut state = serde_json::to_value(&self.db).unwrap();
        state["type"] = json!("state");
        state["playing"] = json!(self.db.playing);
        if action != "none" {
            self.transport_generation = self.transport_generation.wrapping_add(1);
        }
        state["transition"] = self
            .transition()
            .map(|(id, ms)| json!({"id":id,"ms":ms,"guard":self.transport_generation}))
            .unwrap_or(Value::Null);
        state["action"] = json!(action);
        state["order"] = json!(self.order());
        state["query"] = json!(self.query);
        state["filter"] = json!(self.filter);
        if failed {
            state["warning"] = json!("No se pudieron guardar los cambios.")
        }
        state
    }
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use jni::{
        objects::{JClass, JString},
        sys::jstring,
        JNIEnv,
    };
    use std::sync::Mutex;
    static ENGINE: Mutex<Option<Library>> = Mutex::new(None);
    #[no_mangle]
    pub extern "system" fn Java_app_surco_MainActivity_core(
        mut env: JNIEnv,
        _class: JClass,
        root: JString,
        cmd: JString,
    ) -> jstring {
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let path: String = env.get_string(&root).unwrap().into();
            let cmd: String = env.get_string(&cmd).unwrap().into();
            let mut lock = ENGINE.lock().unwrap_or_else(|e| e.into_inner());
            lock.get_or_insert_with(|| Library::open(Path::new(&path)))
                .send(&cmd)
        }))
        .unwrap_or_else(|_| error("No se pudo procesar el archivo de audio."));
        env.new_string(result.to_string())
            .map(|s| s.into_raw())
            .unwrap_or(std::ptr::null_mut())
    }
}
