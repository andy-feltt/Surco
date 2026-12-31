use super::{
    error, fold,
    listening::{valid_month, Count, Peers, Snapshot, Song, LIMIT},
    Library,
};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs,
    io::{self, Write},
    path::Path,
    time::Instant,
};

#[derive(Default)]
pub(super) struct History {
    own: Snapshot,
    peers: Peers,
    session_ms: u64,
    last: Option<Instant>,
    dirty: bool,
    saved: Option<Instant>,
    loaded: bool,
}
fn write(root: &Path, name: &str, data: &impl serde::Serialize) -> io::Result<()> {
    let temp = root.join(format!("stats-{:016x}.part", fastrand::u64(..)));
    let mut file = fs::File::create_new(&temp)?;
    let res = (|| {
        file.write_all(&serde_json::to_vec(data)?)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, root.join(name))
    })();
    if res.is_err() {
        let _ = fs::remove_file(temp);
    }
    res
}
impl History {
    fn init(&mut self, root: &Path, label: &str) -> io::Result<()> {
        if self.loaded {
            return Ok(());
        }
        let path = root.join("escucha.json");
        self.own = match fs::read(path) {
            Ok(bytes) => {
                let s: Snapshot = serde_json::from_slice(&bytes)?;
                if !s.valid() {
                    return Err(io::ErrorKind::InvalidData.into());
                }
                s
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let name = if matches!(label, "Windows" | "Android") {
                    label
                } else if cfg!(target_os = "android") {
                    "Android"
                } else {
                    "Windows"
                };
                let s = Snapshot {
                    id: format!("{:032x}", fastrand::u128(..)),
                    label: name.into(),
                    version: 1,
                    ..Default::default()
                };
                write(root, "escucha.json", &s)?;
                s
            }
            Err(e) => return Err(e),
        };
        self.peers = fs::read(root.join("otros-equipos.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<Peers>(&b).ok())
            .filter(Peers::valid)
            .unwrap_or_default();
        self.loaded = true;
        Ok(())
    }
    fn mark(&mut self) {
        self.dirty = true;
        self.own.version = self.own.version.saturating_add(1);
    }
    fn flush(&mut self, root: &Path) -> io::Result<()> {
        if self.dirty {
            write(root, "escucha.json", &self.own)?;
            self.saved = Some(Instant::now());
            self.dirty = false;
        }
        Ok(())
    }
    fn receive(&mut self, root: &Path, data: &Value) -> io::Result<()> {
        let mut peers: Peers = serde_json::from_value(data.clone())?;
        if !peers.valid() || serde_json::to_vec(&peers)?.len() > LIMIT {
            return Err(io::ErrorKind::InvalidData.into());
        }
        peers.devices.retain(|x| x.id != self.own.id);
        for incoming in &mut peers.devices {
            if let Some(saved) = self
                .peers
                .devices
                .iter()
                .find(|d| d.id == incoming.id && d.version > incoming.version)
            {
                incoming.clone_from(saved);
            }
        }
        if peers != self.peers {
            write(root, "otros-equipos.json", &peers)?;
            self.peers = peers;
        }
        Ok(())
    }
    fn report(&self, filter: &str) -> Value {
        let mut devices = vec![];
        let mut songs: BTreeMap<&str, Song> = BTreeMap::new();
        let mut months: BTreeMap<&str, Summary> = BTreeMap::new();
        let mut totals = Summary::default();
        let mut hours = [0u64; 24];
        let mut skips = 0u64;
        for d in std::iter::once(&self.own).chain(&self.peers.devices) {
            let mut dm = 0u64;
            let mut dp = 0u64;
            let mut ds = 0u64;
            let chosen = filter.is_empty() || filter == d.id;
            for (id, s) in &d.tracks {
                dm += s.ms;
                dp += s.plays;
                ds += s.skips;
                if !chosen {
                    continue;
                }
                let t = songs.entry(id).or_default();
                if t.title.is_empty() {
                    t.title.clone_from(&s.title);
                    t.artist.clone_from(&s.artist);
                }
                t.ms += s.ms;
                t.plays += s.plays;
                t.skips += s.skips;
                totals.add(s, s.ms, s.plays);
                skips += s.skips;
            }
            devices.push(json!({"id":d.id,"label":d.label,"ms":dm,"plays":dp,"skips":ds,"local":d.id==self.own.id}));
            if !chosen {
                continue;
            }
            for (out, n) in hours.iter_mut().zip(d.hours) {
                *out += n;
            }
            for (month, rows) in &d.months {
                let item = months.entry(month).or_default();
                for (id, c) in rows {
                    if let Some(s) = d.tracks.get(id) {
                        item.add(s, c.ms, c.plays);
                    }
                }
            }
        }
        let months:Vec<_>=months.iter().rev().take(24).rev().map(|(ym,item)|{
            json!({"month":ym,"artist":item.artists.best(),"genre":item.genres.best(),"ms":item.ms,"plays":item.plays})
        }).collect();
        let mut ranked: Vec<_> = songs.into_iter().collect();
        let rows = |items: &[(&str, Song)], skip: bool| {
            items.iter().filter(|(_,s)| if skip{s.skips>0}else{s.plays>0})
            .take(10).map(|(id,s)|json!({"id":id,"title":s.title,"artist":s.artist,"ms":s.ms,"plays":s.plays,"skips":s.skips})).collect::<Vec<_>>()
        };
        ranked.sort_by_key(|(_, s)| std::cmp::Reverse((s.plays, s.ms)));
        let tracks = rows(&ranked, false);
        ranked.sort_by_key(|(_, s)| std::cmp::Reverse(s.skips));
        json!({"type":"stats","totalMs":totals.ms,"plays":totals.plays,"skips":skips,"artists":totals.artists.top(),"genres":totals.genres.top(),
               "tracks":tracks,"skipped":rows(&ranked,true),"hours":hours,"months":months,"devices":devices})
    }
}
#[derive(Default)]
struct Ranking(BTreeMap<String, (String, Count)>);
impl Ranking {
    fn add(&mut self, name: &str, ms: u64, plays: u64) {
        if name.trim().is_empty() {
            return;
        }
        let item = self
            .0
            .entry(fold(name))
            .or_insert_with(|| (name.into(), Count::default()));
        item.1.ms += ms;
        item.1.plays += plays;
    }
    fn best(&self) -> &str {
        self.0
            .values()
            .max_by_key(|(_, n)| (n.ms, n.plays))
            .map(|(name, _)| name.as_str())
            .unwrap_or("")
    }
    fn top(&self) -> Vec<Value> {
        let mut list: Vec<_> = self.0.values().collect();
        list.sort_by_key(|(_, n)| std::cmp::Reverse((n.ms, n.plays)));
        list.iter()
            .take(10)
            .map(|(name, n)| json!({"name":name,"ms":n.ms,"plays":n.plays}))
            .collect()
    }
}
#[derive(Default)]
struct Summary {
    artists: Ranking,
    genres: Ranking,
    ms: u64,
    plays: u64,
}
impl Summary {
    fn add(&mut self, t: &Song, ms: u64, plays: u64) {
        self.ms += ms;
        self.plays += plays;
        if t.artist != "Artista desconocido" {
            self.artists.add(&t.artist, ms, plays);
        }
        self.genres.add(&t.genre, ms, plays);
    }
}
fn local_hour(local: &str) -> Option<(&str, usize)> {
    if local.len() != 13
        || !local.is_ascii()
        || !valid_month(&local[..7])
        || &local[7..8] != "-"
        || &local[10..11] != "T"
    {
        return None;
    }
    let day = local[8..10].parse::<u8>().ok()?;
    let hour = local[11..].parse::<usize>().ok()?;
    ((1..=31).contains(&day) && hour < 24).then_some((&local[..7], hour))
}
impl Library {
    pub(super) fn stats_command(&mut self, cmd: &Value) -> Value {
        let h = &mut self.history;
        if h.init(&self.root, cmd["device"].as_str().unwrap_or(""))
            .is_err()
        {
            return error("No se pudo abrir el historial de escucha.");
        }
        if h.flush(&self.root).is_err() {
            return error("No se pudo guardar el historial de escucha.");
        }
        match cmd["op"].as_str() {
            Some("stats") => h.report(cmd["deviceId"].as_str().unwrap_or("")),
            Some("stats_export") => serde_json::to_value(&h.own).unwrap(),
            Some("stats_apply") if h.receive(&self.root, &cmd["data"]).is_err() => {
                error("Resumen de escucha inválido.")
            }
            _ => json!({"type":"unchanged"}),
        }
    }
    // El tiempo procede del decodificador, limitado por el reloj monotónico.
    // Pausar, buscar y fundir pistas nunca añaden el salto de posición.
    pub(super) fn record_tick(&mut self, cmd: &Value, new_pos: u64) {
        if !self.db.playing {
            return;
        }
        let Some((month, hour)) = cmd["local"].as_str().and_then(local_hour) else {
            return;
        };
        let Some(id) = self.db.current.as_ref() else {
            return;
        };
        if cmd["id"].as_str().is_some_and(|s| s != id) {
            return;
        }
        let h = &mut self.history;
        let now = Instant::now();
        let last = h.last.replace(now);
        let Some(previous) = last else {
            return;
        };
        let delta = new_pos.saturating_sub(self.db.position);
        let elapsed = now.duration_since(previous).as_millis() as u64;
        if delta == 0 || delta > elapsed + 1250 || delta > 60_000 {
            return;
        }
        let ms = delta.min(elapsed + 120);
        if h.init(&self.root, cmd["device"].as_str().unwrap_or(""))
            .is_err()
        {
            return;
        }
        let Some(t) = self.db.tracks.iter().find(|t| &t.id == id) else {
            return;
        };
        let min_ms = (t.duration / 2).clamp(1, 30_000);
        let plays = u64::from(h.session_ms < min_ms && h.session_ms + ms >= min_ms);
        h.session_ms += ms;
        let d = &mut h.own;
        let entry = d.tracks.entry(id.clone()).or_insert_with(|| Song {
            title: t.title.clone(),
            artist: t.artist.clone(),
            genre: t.genre.clone().unwrap_or_default(),
            ..Default::default()
        });
        entry.ms += ms;
        entry.plays += plays;
        d.hours[hour] += ms;
        let c = d
            .months
            .entry(month.into())
            .or_default()
            .entry(id.clone())
            .or_default();
        c.ms += ms;
        c.plays += plays;
        if d.months.len() > 24 {
            d.months.pop_first();
        }
        h.mark();
        if h.saved.is_none_or(|time| time.elapsed().as_secs() >= 12) {
            let _ = h.flush(&self.root);
        }
    }
    pub(super) fn transport_changed(
        &mut self,
        op: &str,
        action: &str,
        old: Option<&str>,
        position: u64,
    ) {
        if action == "none" {
            return;
        }
        let h = &mut self.history;
        let reset = matches!(
            op,
            "select"
                | "session"
                | "next"
                | "prev"
                | "ended"
                | "remove"
                | "crossfade_advance"
                | "failed"
        );
        if reset {
            if let Some(id) = old.filter(|id| {
                Some(*id) != self.db.current.as_deref()
                    && matches!(op, "next" | "prev" | "select" | "session")
                    && h.session_ms > 0
            }) {
                if let Some(t) = self.db.tracks.iter().find(|t| t.id == id) {
                    if position * 10 < t.duration * 9 {
                        if let Some(s) = h.own.tracks.get_mut(id) {
                            s.skips += 1;
                            h.mark();
                        }
                    }
                }
            }
            h.session_ms = 0;
        }
        h.last = self.db.playing.then(Instant::now);
        if reset || !self.db.playing {
            let _ = h.flush(&self.root);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{env, path::PathBuf, time::Duration};
    struct Example(PathBuf);
    impl Example {
        fn new() -> Self {
            let root = env::temp_dir().join(format!("surco-stats-{:x}", fastrand::u64(..)));
            fs::create_dir(&root).unwrap();
            for id in ["demo1", "demo2"] {
                fs::copy(
                    format!("{}/demo/{}.opus", env!("CARGO_MANIFEST_DIR"), id),
                    root.join(format!("{id}.opus")),
                )
                .unwrap();
            }
            Self(root)
        }
        fn start(&self) -> Library {
            let mut l = Library::open(&self.0);
            assert_eq!(
                send(&mut l, json!({"op":"stats_init","device":"Android"}))["type"],
                "unchanged"
            );
            l
        }
    }
    impl Drop for Example {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn send(l: &mut Library, cmd: Value) -> Value {
        l.send(&cmd.to_string())
    }
    fn play(l: &mut Library, pos: u64, elapsed: u64, hour: &str) {
        l.history.last = Some(Instant::now() - Duration::from_millis(elapsed));
        send(l, json!({"op":"tick","position":pos,"local":hour}));
    }
    #[test]
    fn progress_counts_plays_skips_local_hours_and_months() {
        let e = Example::new();
        let mut l = e.start();
        l.db.tracks
            .iter_mut()
            .find(|s| s.id == "demo1")
            .unwrap()
            .genre = Some("Jazz".into());
        send(&mut l, json!({"op":"session","ids":["demo1","demo2"]}));
        let h = "2026-07-01T08";
        play(&mut l, 27500, 27500, h);
        send(&mut l, json!({"op":"pause"}));
        play(&mut l, 27500, 30000, h);
        send(&mut l, json!({"op":"play"}));
        play(&mut l, 30000, 2500, h);
        play(&mut l, 32000, 2000, h);
        send(&mut l, json!({"op":"seek","position":45000}));
        play(&mut l, 47000, 2000, h);
        send(&mut l, json!({"op":"next"}));
        play(&mut l, 2000, 2000, "2026-08-14T19");
        send(&mut l, json!({"op":"ended"}));
        let r = send(&mut l, json!({"op":"stats"}));
        assert_eq!(r["totalMs"], 36000);
        assert_eq!(r["hours"][8], 34000);
        assert_eq!(r["hours"][19], 2000);
        assert_eq!(r["tracks"][0]["id"], "demo1");
        assert_eq!(r["plays"], 1);
        assert_eq!(r["skips"], 1);
        assert_eq!(r["skipped"][0]["id"], "demo1");
        assert_eq!(r["genres"][0]["name"], "Jazz");
        assert_eq!(r["genres"][0]["ms"], 34000);
        assert_eq!(r["artists"][0]["name"], "Isla Norte");
        assert_eq!(r["months"][0]["month"], "2026-07");
        assert_eq!(r["months"][1]["month"], "2026-08");
        assert_eq!(r["months"][1]["artist"], "Vega Solar");
        assert_eq!(r["devices"][0]["label"], "Android");
        assert_eq!(r, send(&mut e.start(), json!({"op":"stats"})));
    }
    #[test]
    fn late_ticks_unverified_progress_and_auto_transitions_are_not_skips() {
        let e = Example::new();
        let mut l = e.start();
        send(&mut l, json!({"op":"session","ids":["demo1","demo2"]}));
        let hour = "2026-12-14T21";
        play(&mut l, 42000, 5, hour);
        send(
            &mut l,
            json!({"op":"tick","position":45000,"id":"demo2","local":hour}),
        );
        assert_eq!(l.db.position, 42000);
        play(&mut l, 44000, 2000, hour);
        send(&mut l, json!({"op":"crossfade","seconds":5}));
        send(
            &mut l,
            json!({"op":"crossfade_advance","from":"demo1","id":"demo2","position":0}),
        );
        play(&mut l, 1000, 1000, hour);
        send(&mut l, json!({"op":"ended"}));
        let r = send(&mut l, json!({"op":"stats"}));
        assert_eq!(r["totalMs"], 3000);
        assert_eq!(r["plays"], 0);
        assert_eq!(r["skips"], 0);
        for malformed in [
            "2026-00-11T22",
            "2026-12-12T24",
            "bad",
            "2026-12-42T10",
            "2026-12-12Té",
        ] {
            assert!(local_hour(malformed).is_none());
        }
    }
    #[test]
    fn peer_snapshots_survive_restart_and_retries_and_do_not_echo() {
        let (e, other) = (Example::new(), Example::new());
        let (mut l, mut phone) = (e.start(), other.start());
        send(&mut phone, json!({"op":"select","id":"demo2"}));
        play(&mut phone, 30000, 30000, "2026-12-14T09");
        let remote = send(&mut phone, json!({"op":"stats_export"}));
        let own = send(&mut l, json!({"op":"stats_export"}));
        let cmd = json!({"op":"stats_apply","data":{"devices":[remote,own]}});
        for _ in 0..2 {
            assert_eq!(send(&mut l, cmd.clone())["type"], "unchanged");
        }
        let mut reloaded = e.start();
        let all = send(&mut reloaded, json!({"op":"stats"}));
        assert_eq!(all["devices"].as_array().unwrap().len(), 2);
        assert_eq!(all["totalMs"], 30000);
        assert_eq!(all["plays"], 1);
        assert_eq!(
            send(&mut reloaded, json!({"op":"stats","deviceId":own["id"]}))["totalMs"],
            0
        );
        assert_eq!(
            send(&mut reloaded, json!({"op":"stats","deviceId":remote["id"]}))["totalMs"],
            30000
        );
        assert_eq!(send(&mut reloaded, json!({"op":"stats_export"})), own);
        let mut bad = cmd.clone();
        bad["data"]["devices"][0]["label"] = json!("invalid");
        assert_eq!(send(&mut reloaded, bad)["type"], "error");
        assert_eq!(send(&mut reloaded, json!({"op":"stats"})), all);
    }
}
