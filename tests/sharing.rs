//! Public client commands against independent libraries. The catalog carries
//! stamps only; fetching a document is a separate operation, as on the LAN.
use serde_json::{json, Value};
use std::{env, fs, path::PathBuf, time::UNIX_EPOCH};
use surco::Library;

const SONG: &str = "yt537572636f546573743031";
const LRC: &str = "[00:01.25]Mar de plata\n[00:02.75]Luna llena";

struct Device(PathBuf);

impl Device {
    fn new() -> Self {
        let dir = env::temp_dir().join(format!("surco-sharing-{:x}", fastrand::u64(..)));
        fs::create_dir(&dir).unwrap();
        for id in [SONG, "demo1", "demo2"] {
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
}

impl Drop for Device {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

fn send(lib: &mut Library, cmd: Value) -> Value {
    lib.send(&cmd.to_string())
}

fn op(lib: &mut Library, name: &str) -> Value {
    send(lib, json!({"op":name}))
}

fn get(lib: &mut Library, id: &str) -> Value {
    let response = send(lib, json!({"op":"sync_lyrics_get","id":id}));
    assert_eq!(response["type"], "lyric_upload");
    response["document"].clone()
}

fn apply(lib: &mut Library, id: &str, doc: &Value) -> Value {
    send(
        lib,
        json!({"op":"sync_lyrics_apply","id":id,"document":doc}),
    )
}

fn plan(lib: &mut Library, catalog: &Value) -> Value {
    send(lib, json!({"op":"sync_lyrics_plan","tracks":catalog}))
}

fn stamp(doc: &Value) -> Value {
    json!({"version":doc["version"],"revision":doc["revision"]})
}

fn adjust_and_sync(
    sender: &mut Library,
    receiver: &mut Library,
    catalog: &mut Value,
    id: &str,
    offset: i64,
) {
    send(
        sender,
        json!({"op":"lyrics_offset","id":id,"offset":offset}),
    );
    assert_eq!(plan(sender, catalog)["upload"], json!([id]));
    let edit = get(sender, id);
    catalog[id] = stamp(&edit);
    assert_eq!(plan(receiver, catalog)["download"], json!([id]));
    assert_eq!(apply(receiver, id, &edit)["type"], "lyrics_changed");
    assert_eq!(get(receiver, id)["offset"], offset);
}

#[test]
fn two_clients_exchange_synced_lyrics_and_offsets_without_touching_playback() {
    let (a, b) = (Device::new(), Device::new());
    let (mut pc, mut phone) = (a.open(), b.open());
    send(&mut pc, json!({"op":"crossfade","seconds":4}));
    send(&mut pc, json!({"op":"session","ids":[SONG,"demo2"]}));
    send(&mut pc, json!({"op":"seek","position":34800}));
    send(&mut phone, json!({"op":"select","id":"demo1"}));
    let pc_before = op(&mut pc, "init");
    let phone_before = op(&mut phone, "init");
    let local = send(
        &mut pc,
        json!({"op":"lyrics_import","id":"demo1","text":LRC}),
    );
    let query = send(&mut phone, json!({"op":"lyrics_query","id":SONG}));
    let online = send(
        &mut phone,
        json!({"op":"lyrics_result","id":SONG,"revision":query["revision"],
        "results":[{"trackName":"Marea baja","artistName":"Isla Norte","duration":78.8,
                    "syncedLyrics":"[00:01.02]Otro verso"}]}),
    );
    assert_eq!(local["source"], "Archivo");
    assert_eq!(online["source"], "LRCLIB");
    assert_eq!(plan(&mut pc, &json!({}))["upload"], json!(["demo1"]));
    assert_eq!(plan(&mut phone, &json!({}))["upload"], json!([SONG]));
    let first = get(&mut pc, "demo1");
    let second = get(&mut phone, SONG);
    let mut catalog = json!({"demo1":stamp(&first), (SONG):stamp(&second)});
    assert_eq!(
        plan(&mut pc, &catalog),
        json!({"download":[SONG],"upload":[]})
    );
    assert_eq!(
        plan(&mut phone, &catalog),
        json!({"download":["demo1"],"upload":[]})
    );
    assert_eq!(
        apply(&mut phone, "demo1", &first),
        json!({"type":"lyrics_changed","id":"demo1"})
    );
    assert_eq!(
        apply(&mut pc, SONG, &second),
        json!({"type":"lyrics_changed","id":SONG})
    );
    assert_eq!(send(&mut pc, json!({"op":"lyrics","id":SONG})), online);
    assert_eq!(send(&mut phone, json!({"op":"lyrics","id":"demo1"})), local);
    adjust_and_sync(&mut pc, &mut phone, &mut catalog, SONG, -500);
    adjust_and_sync(&mut phone, &mut pc, &mut catalog, "demo1", 1500);
    assert_eq!(op(&mut pc, "init"), pc_before);
    assert_eq!(op(&mut phone, "init"), phone_before);
    for mut client in [pc, phone, a.open(), b.open()] {
        assert_eq!(
            plan(&mut client, &catalog),
            json!({"download":[],"upload":[]})
        );
        assert_eq!(get(&mut client, SONG)["offset"], -500);
        assert_eq!(get(&mut client, "demo1")["offset"], 1500);
        assert_eq!(get(&mut client, "demo1")["lines"], local["lines"]);
    }
}

#[test]
fn legacy_cache_uses_file_time_and_does_not_republish_on_restart() {
    let device = Device::new();
    let path = device.0.join(format!("{SONG}.lyrics.json"));
    let old = json!({"source":"Archivo","lines":[{"text":"Agua","ms":750}],"offset":-1000,
                   "revision":678,"instrumental":false});
    fs::write(&path, old.to_string()).unwrap();
    let mtime = path
        .metadata()
        .unwrap()
        .modified()
        .unwrap()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64;
    let mut lib = device.open();
    let migrated = get(&mut lib, SONG);
    assert_eq!(migrated["version"], mtime);
    assert_eq!(migrated["revision"], 678);
    assert_eq!(migrated["offset"], -1000);
    let catalog = json!({(SONG):stamp(&migrated)});
    assert_eq!(
        plan(&mut device.open(), &catalog),
        json!({"upload":[],"download":[]})
    );
    send(&mut lib, json!({"op":"lyrics_offset","id":SONG,"offset":0}));
    let newer = get(&mut lib, SONG);
    assert!(newer["version"].as_u64().unwrap() > mtime);
    assert_eq!(plan(&mut lib, &catalog)["upload"], json!([SONG]));
    assert_eq!(apply(&mut lib, SONG, &migrated)["type"], "unchanged");
    assert_eq!(get(&mut device.open(), SONG), newer);
}

#[test]
fn reject_malformed_or_stale_documents_and_do_not_recreate_removed_tracks() {
    let device = Device::new();
    let mut lib = device.open();
    send(&mut lib, json!({"op":"lyrics_import","id":SONG,"text":LRC}));
    let mut doc = get(&mut lib, SONG);
    doc["revision"] = json!(8);
    doc["version"] = json!(doc["version"].as_u64().unwrap() + 10);
    let catalog = json!({(SONG):stamp(&doc)});
    assert_eq!(plan(&mut lib, &catalog)["download"], json!([SONG]));
    for (field, invalid) in [
        ("source", json!("unknown")),
        ("version", json!(1u64 << 53)),
        ("offset", json!(30001)),
        ("instrumental", json!(true)),
        ("lines", json!([{"ms":20,"text":"x"},{"ms":10,"text":"y"}])),
        ("lines", json!([{"ms":-1,"text":"x"},{"ms":10,"text":"y"}])),
        ("lines", json!([{"ms":0,"text":"\u{0}"}])),
    ] {
        let mut bad = doc.clone();
        bad[field] = invalid;
        assert_eq!(apply(&mut lib, SONG, &bad)["type"], "error");
    }
    assert_eq!(
        plan(&mut lib, &json!({(SONG):{"version":-1,"revision":0}}))["type"],
        "error"
    );
    assert_eq!(apply(&mut lib, SONG, &doc)["type"], "lyrics_changed");
    assert_eq!(apply(&mut lib, SONG, &doc)["type"], "unchanged");
    // Equal timestamps use the same deterministic revision order as the server.
    let mut loser = doc.clone();
    loser["revision"] = json!(7);
    loser["offset"] = json!(2000);
    assert_eq!(apply(&mut lib, SONG, &loser)["type"], "unchanged");
    assert_eq!(get(&mut lib, SONG), doc);
    send(&mut lib, json!({"op":"remove","id":SONG}));
    assert_eq!(apply(&mut lib, SONG, &doc)["type"], "unchanged");
    assert_eq!(apply(&mut lib, "../invalid", &doc)["type"], "unchanged");
    assert_eq!(plan(&mut lib, &catalog), json!({"upload":[],"download":[]}));
    assert!(!device.0.join(format!("{SONG}.lyrics.json")).exists());
}

fn advance(lib: &mut Library, state: &Value) -> Value {
    let plan = &state["transition"];
    send(
        lib,
        json!({"op":"crossfade_advance","from":state["current"],"id":plan["id"],
                    "position":187,"guard":plan["guard"]}),
    )
}

#[test]
fn crossfade_persists_and_rejects_stale_seeks_pauses_and_duplicate_handoffs() {
    let device = Device::new();
    let mut lib = device.open();
    let state = send(&mut lib, json!({"op":"session","ids":["demo1","demo2"]}));
    assert_eq!(state["crossfade"], 0);
    assert!(state["transition"].is_null());
    for bad in [json!(-1), json!(13), json!(1.5), json!("3")] {
        assert_eq!(
            send(&mut lib, json!({"op":"crossfade","seconds":bad}))["type"],
            "error"
        );
    }
    let planned = send(&mut lib, json!({"op":"crossfade","seconds":12}));
    assert_eq!(planned["transition"]["id"], "demo2");
    assert_eq!(planned["transition"]["ms"], 12000);
    let seek = send(&mut lib, json!({"op":"seek","position":12345}));
    assert_eq!(advance(&mut lib, &planned)["type"], "unchanged");
    assert_eq!(op(&mut lib, "init")["position"], 12345);
    assert!(op(&mut lib, "pause")["transition"].is_null());
    assert_eq!(advance(&mut lib, &seek)["type"], "unchanged");
    let active = op(&mut lib, "play");
    let next = advance(&mut lib, &active);
    assert_eq!(next["action"], "crossfade");
    assert_eq!(next["current"], "demo2");
    assert_eq!(next["position"], 187);
    assert_eq!(next["playing"], true);
    assert!(next["transition"].is_null());
    assert_eq!(advance(&mut lib, &active)["type"], "unchanged");
    let mut restored = device.open();
    let state = op(&mut restored, "init");
    assert_eq!(state["crossfade"], 12);
    assert_eq!(state["current"], "demo2");
    assert_eq!(state["position"], 187);
    assert!(state["transition"].is_null());
    op(&mut restored, "play");
    assert_eq!(op(&mut restored, "ended")["action"], "stop");
}

#[test]
fn overlap_is_limited_by_both_tracks_and_skips_very_short_clips() {
    let device = Device::new();
    let mut state = op(&mut device.open(), "init");
    // Only the core's duration metadata matters to the transition plan.
    for t in state["tracks"].as_array_mut().unwrap() {
        match t["id"].as_str().unwrap() {
            "demo1" => t["duration"] = json!(5400),
            "demo2" => t["duration"] = json!(300),
            _ => {}
        }
    }
    fs::write(device.0.join("surco.json"), state.to_string()).unwrap();
    let mut lib = device.open();
    send(&mut lib, json!({"op":"crossfade","seconds":12}));
    for pair in [[SONG, "demo1"], ["demo1", SONG]] {
        let playing = send(&mut lib, json!({"op":"session","ids":pair}));
        assert_eq!(playing["transition"]["ms"], 2700);
    }
    let playing = send(&mut lib, json!({"op":"session","ids":[SONG,"demo2"]}));
    assert!(playing["transition"].is_null());
}

#[test]
fn crossfade_follows_shuffle_and_repeat_but_never_overlaps_the_same_song() {
    let device = Device::new();
    let mut lib = device.open();
    send(&mut lib, json!({"op":"crossfade","seconds":5}));
    send(
        &mut lib,
        json!({"op":"session","ids":["demo1","demo2",SONG]}),
    );
    let shuffled = op(&mut lib, "shuffle");
    assert_eq!(shuffled["transition"]["id"], shuffled["queue"][1]);
    assert_eq!(
        advance(&mut lib, &shuffled)["current"],
        shuffled["queue"][1]
    );
    let last = op(&mut lib, "next");
    assert!(last["transition"].is_null());
    let loop_all = op(&mut lib, "repeat");
    assert_eq!(loop_all["transition"]["id"], loop_all["queue"][0]);
    let repeat_one = op(&mut lib, "repeat");
    assert!(repeat_one["transition"].is_null());
    assert_eq!(advance(&mut lib, &loop_all)["type"], "unchanged");
    assert_eq!(op(&mut lib, "ended")["current"], last["current"]);
    send(&mut lib, json!({"op":"session","ids":["demo1"]}));
    assert!(op(&mut lib, "repeat")["transition"].is_null());
    let playing = send(&mut lib, json!({"op":"session","ids":["demo1","demo2"]}));
    assert!(send(&mut lib, json!({"op":"crossfade","seconds":0}))["transition"].is_null());
    assert_eq!(advance(&mut lib, &playing)["type"], "unchanged");
}
