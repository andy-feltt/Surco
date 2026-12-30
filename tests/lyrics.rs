//! End-to-end commands against an isolated copy of the Opus demo. No network.
use serde_json::{json, Value};
use std::{env, fs, path::PathBuf};
use surco::Library;

const SONG: &str = "yt537572636f546573743031";
const LRC: &str = "[offset:+100]\n[00:01.250]Al amanecer\n[00:04.00]Vuelve el sol";

struct Fixture(PathBuf);

impl Fixture {
    fn new() -> Self {
        let dir = env::temp_dir().join(format!("surco-lyrics-{:x}", fastrand::u64(..)));
        fs::create_dir(&dir).unwrap();
        for id in ["demo1", SONG] {
            fs::copy(
                concat!(env!("CARGO_MANIFEST_DIR"), "/demo/demo1.opus"),
                dir.join(format!("{id}.opus")),
            )
            .unwrap();
        }
        Self(dir)
    }

    fn open(&self) -> Library {
        Library::open(&self.0)
    }

    // Simulate a downloaded video's metadata without requesting real music.
    fn with_tags(&self, title: &str, artist: &str) -> Library {
        drop(self.open());
        let path = self.0.join("surco.json");
        let mut db: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let song = db["tracks"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|t| t["id"] == SONG)
            .unwrap();
        song["title"] = json!(title);
        song["artist"] = json!(artist);
        fs::write(path, serde_json::to_vec(&db).unwrap()).unwrap();
        self.open()
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn send(lib: &mut Library, cmd: Value) -> Value {
    let response = lib.send(&cmd.to_string());
    if cmd["op"].as_str().unwrap().starts_with("lyrics") {
        assert_eq!(response["id"], cmd["id"]);
        assert_eq!(response["req"], cmd["req"]);
        assert!(matches!(
            response["type"].as_str(),
            Some("lyrics" | "lyrics_query")
        ));
    }
    response
}

fn read(lib: &mut Library) -> Value {
    send(lib, json!({"op":"lyrics","id":SONG}))
}

fn query(lib: &mut Library) -> Value {
    let request = send(lib, json!({"op":"lyrics_query","id":SONG,"req":7}));
    assert_eq!(request["type"], "lyrics_query");
    assert!(request["revision"].is_u64());
    request
}

fn results(lib: &mut Library, query: &Value, items: Value) -> Value {
    send(
        lib,
        json!({"op":"lyrics_result","id":SONG,"req":7,
        "revision":query["revision"],"results":items}),
    )
}

fn match_record() -> Value {
    json!({"trackName":"Marea baja","artistName":"Isla Norte","duration":78.8,
           "syncedLyrics":"[00:01]Primera línea","plainLyrics":"Primera línea"})
}

#[test]
fn imports_and_adjustments_persist_per_song_without_changing_playback() {
    let f = Fixture::new();
    let mut lib = f.open();
    send(&mut lib, json!({"op":"select","id":"demo1"}));
    send(&mut lib, json!({"op":"seek","position":10500}));
    let before = send(&mut lib, json!({"op":"init"}));
    assert_eq!(before["playing"], true);
    assert_eq!(read(&mut lib)["kind"], "empty");
    let timed = send(
        &mut lib,
        json!({"op":"lyrics_import","id":SONG,"text":LRC,"req":11}),
    );
    assert_eq!(timed["kind"], "synced");
    assert_eq!(timed["source"], "Archivo");
    assert_eq!(timed["lines"][0]["ms"], 1150);
    for (delay, expected) in [(31000, 30000), (-31000, -30000), (0, 0), (500, 500)] {
        let adjusted = send(
            &mut lib,
            json!({"op":"lyrics_offset","id":SONG,"offset":delay}),
        );
        assert_eq!(adjusted["offset"], expected);
        assert_eq!(adjusted["lines"], timed["lines"]);
    }
    assert_eq!(
        send(&mut lib, json!({"op":"lyrics","id":"demo1"}))["kind"],
        "instrumental"
    );
    assert_eq!(send(&mut lib, json!({"op":"init"})), before);
    drop(lib);
    let mut restored = f.open();
    let saved = read(&mut restored);
    assert_eq!(saved["offset"], 500);
    assert_eq!(saved["lines"], timed["lines"]);
    assert_eq!(send(&mut restored, json!({"op":"init"}))["position"], 10500);
}

#[test]
fn failed_replacements_preserve_cache_and_removal_discards_it() {
    let f = Fixture::new();
    let mut lib = f.open();
    let good = send(&mut lib, json!({"op":"lyrics_import","id":SONG,"text":LRC}));
    for invalid in ["", "[00:84]Error", "Nulo\0", &"x".repeat(262145)] {
        let failed = send(
            &mut lib,
            json!({"op":"lyrics_import","id":SONG,"text":invalid,"req":5}),
        );
        assert_eq!(failed["kind"], "error");
        assert_eq!(read(&mut lib), good);
    }
    let pending = query(&mut lib);
    assert_eq!(
        send(&mut lib, json!({"op":"remove","id":SONG}))["type"],
        "state"
    );
    assert_eq!(
        results(&mut lib, &pending, json!([match_record()]))["kind"],
        "error"
    );
    assert_eq!(read(&mut lib)["kind"], "error");
    assert_eq!(
        send(
            &mut lib,
            json!({"op":"lyrics_import","id":"../invalid","text":LRC})
        )["kind"],
        "error"
    );
    fs::copy(f.0.join("demo1.opus"), f.0.join(format!("{SONG}.opus"))).unwrap();
    assert_eq!(read(&mut f.open())["kind"], "empty");
}

#[test]
fn query_normalizes_video_tags_and_ranks_matching_recordings() {
    let f = Fixture::new();
    let mut lib = f.with_tags(
        "Lúz & Mar – Sol + Sal? (Video Oficial) [HD]",
        "Lúz & Mar - Topic",
    );
    let lookup = query(&mut lib);
    assert_eq!(lookup["url"], "https://lrclib.net/api/search?track_name=Sol%20%2B%20Sal%3F&artist_name=L%C3%BAz%20%26%20Mar");
    let items = json!([
        {"trackName":"Sol + Sal? (Live)","artistName":"Lúz & Mar","duration":78.76,"syncedLyrics":"[0:01]Otro título"},
        {"trackName":"Sol + Sal?","artistName":"Otra banda","duration":78.76,"syncedLyrics":"[0:01]Otro artista"},
        {"trackName":"Sol + Sal?","artistName":"Lúz & Mar","duration":157,"syncedLyrics":"[0:01]Otra duración"},
        {"trackName":"Sol + Sal?","artistName":"Lúz & Mar","duration":78.76,"plainLyrics":"Sin tiempos"},
        {"trackName":"SOL SAL","artistName":"Luz Mar","duration":77.5,"syncedLyrics":"[0:01]Versión correcta"}
    ]);
    let selected = results(&mut lib, &lookup, items);
    assert_eq!(selected["kind"], "synced");
    assert_eq!(selected["source"], "LRCLIB");
    assert_eq!(selected["lines"][0]["text"], "Versión correcta");
    assert_eq!(read(&mut f.open())["lines"], selected["lines"]);
}

#[test]
fn missing_artist_requires_a_close_duration_match() {
    let f = Fixture::new();
    let mut lib = f.with_tags("Marea baja", "Artista desconocido");
    let lookup = query(&mut lib);
    assert_eq!(
        lookup["url"],
        "https://lrclib.net/api/search?track_name=Marea%20baja"
    );
    let mut wrong = match_record();
    wrong["duration"] = json!(85);
    for bad in [json!([wrong]), json!([]), json!(null)] {
        assert_eq!(results(&mut lib, &lookup, bad)["kind"], "error");
        assert_eq!(read(&mut lib)["kind"], "empty");
    }
    assert_eq!(
        results(&mut lib, &lookup, json!([match_record()]))["kind"],
        "synced"
    );
}

#[test]
fn stale_result_or_less_complete_match_cannot_overwrite_local_work() {
    let f = Fixture::new();
    let mut lib = f.open();
    let request = query(&mut lib);
    send(&mut lib, json!({"op":"lyrics_import","id":SONG,"text":LRC}));
    let local = send(
        &mut lib,
        json!({"op":"lyrics_offset","id":SONG,"offset":-500}),
    );
    assert_eq!(
        results(&mut lib, &request, json!([match_record()]))["kind"],
        "error"
    );
    let new_request = query(&mut lib);
    let mut plain = match_record();
    plain["syncedLyrics"] = Value::Null;
    assert_eq!(
        results(&mut lib, &new_request, json!([plain]))["kind"],
        "error"
    );
    assert_eq!(read(&mut lib), local);
}

#[test]
fn unavailable_timestamps_fall_back_to_plain_text_or_instrumental() {
    let f = Fixture::new();
    let mut lib = f.open();
    let lookup = query(&mut lib);
    let mut record = match_record();
    record["syncedLyrics"] = Value::Null;
    record["plainLyrics"] = Value::Null;
    record["instrumental"] = json!(true);
    assert_eq!(
        results(&mut lib, &lookup, json!([record]))["kind"],
        "instrumental"
    );
    let update = query(&mut lib);
    let mut plain = match_record();
    plain["syncedLyrics"] = json!("[00:74]Marca inválida");
    let fallback = results(&mut lib, &update, json!([plain]));
    assert_eq!(fallback["kind"], "plain");
    assert_eq!(fallback["lines"], json!([{"ms":-1,"text":"Primera línea"}]));
    assert_eq!(
        send(
            &mut lib,
            json!({"op":"lyrics_offset","id":SONG,"offset":500})
        )["kind"],
        "error"
    );
    assert_eq!(read(&mut f.open())["lines"], fallback["lines"]);
}
