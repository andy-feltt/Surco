use serde_json::{json, Value};
use std::{env, fs, path::PathBuf};
use surco::Library;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let path = env::temp_dir().join(format!("surco-core-{:x}", fastrand::u64(..)));
        fs::create_dir(&path).unwrap();
        for i in 1..=3 {
            let name = format!("demo{i}.opus");
            fs::copy(
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("demo")
                    .join(&name),
                path.join(&name),
            )
            .unwrap();
        }
        Self(path)
    }
    fn open(&self) -> Library {
        Library::open(&self.0)
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap()
    }
}
fn cmd(lib: &mut Library, op: &str) -> Value {
    lib.send(&json!({"op":op}).to_string())
}

#[test]
fn queue_edits_preserve_library_and_transport() {
    let f = Fixture::new();
    let mut lib = f.open();
    lib.send(r#"{"op":"session","ids":["demo1","demo2","demo3","demo2"]}"#);
    lib.send(r#"{"op":"tick","position":20400}"#);
    let before = lib.send(r#"{"op":"crossfade","seconds":5}"#);
    assert_eq!(before["queue"], json!(["demo1", "demo2", "demo3"]));
    let moved = lib.send(r#"{"op":"queue_move","id":"demo3","to":1}"#);
    assert_eq!(moved["action"], "none");
    assert_eq!(moved["transition"]["id"], "demo3");
    assert_eq!(moved["position"], 20400);
    assert_eq!(moved["playing"], true);
    let edited = lib.send(r#"{"op":"queue_move","id":"demo3","to":2}"#);
    assert_eq!(edited["queue"], before["queue"]);
    let stale = json!({"op":"crossfade_advance","from":"demo1","id":"demo2",
        "guard":before["transition"]["guard"],"position":20});
    assert_eq!(lib.send(&stale.to_string())["type"], "unchanged");
    let shortened = lib.send(r#"{"op":"queue_remove","id":"demo2"}"#);
    assert_eq!(shortened["queue"], json!(["demo1", "demo3"]));
    assert_eq!(shortened["transition"]["id"], "demo3");
    assert_eq!(shortened["tracks"], before["tracks"]);
    assert_eq!(shortened["order"], before["order"]);
    let mut restored = f.open();
    let state = cmd(&mut restored, "init");
    assert_eq!(state["queue"], shortened["queue"]);
    assert_eq!(state["position"], 20400);
    assert_eq!(cmd(&mut restored, "next")["current"], "demo3");
    let moved = restored.send(r#"{"op":"queue_move","id":"demo3","to":0}"#);
    assert_eq!(moved["current"], "demo3");
    assert_eq!(moved["queue"], json!(["demo3", "demo1"]));
    assert_eq!(cmd(&mut restored, "next")["current"], "demo1");
}

#[test]
fn invalid_queue_edits_leave_current_and_queue_intact() {
    let f = Fixture::new();
    let mut lib = f.open();
    let before = cmd(&mut lib, "init");
    for request in [
        json!({"op":"queue_remove","id":"demo1"}),
        json!({"op":"queue_remove","id":"unknown"}),
        json!({"op":"queue_move","id":"demo2","to":-1}),
        json!({"op":"queue_move","id":"demo2","to":3}),
        json!({"op":"queue_move","id":"demo2"}),
    ] {
        assert_eq!(lib.send(&request.to_string())["type"], "error");
    }
    let after = cmd(&mut lib, "init");
    assert_eq!(before["queue"], after["queue"]);
    assert_eq!(before["current"], after["current"]);
}

#[test]
fn opus_metadata_and_pcm() {
    let f = Fixture::new();
    let mut l = f.open();
    let state = cmd(&mut l, "init");
    let song = &state["tracks"][0];
    assert_eq!(song["title"], "Marea baja");
    assert_eq!(song["artist"], "Isla Norte");
    assert_eq!(song["duration"], 78763);
    let waveform = song["wave"].as_array().unwrap();
    assert_eq!(waveform.len(), 34);
    assert!(waveform.contains(&json!(100)));
    assert_ne!(waveform[0], waveform[10]);
    let shared = cmd(&mut l, "sync_export");
    for track in state["tracks"].as_array().unwrap() {
        let id = track["id"].as_str().unwrap();
        assert_eq!(shared["tracks"][id]["wave"], track["wave"]);
    }
}
#[test]
fn sort_search_and_filter() {
    let f = Fixture::new();
    let mut l = f.open();
    assert_eq!(
        l.send(r#"{"op":"filter","sort":"long"}"#)["order"],
        json!(["demo3", "demo1", "demo2"])
    );
    assert_eq!(
        l.send(r#"{"op":"filter","sort":"artist"}"#)["order"],
        json!(["demo3", "demo1", "demo2"])
    );
    assert_eq!(
        l.send(r#"{"op":"filter","query":"ORBITA"}"#)["order"],
        json!(["demo2"])
    );
    l.send(r#"{"op":"favorite","id":"demo3"}"#);
    assert_eq!(
        l.send(r#"{"op":"filter","query":"","filter":"favorites"}"#)["order"],
        json!(["demo3"])
    );
    let mut restored = f.open();
    assert_eq!(cmd(&mut restored, "init")["sort"], "artist");
    assert_eq!(
        restored.send(r#"{"op":"filter","filter":"favorites"}"#)["order"],
        json!(["demo3"])
    );
}
#[test]
fn queue_previous_repeat_and_progress() {
    let f = Fixture::new();
    let mut l = f.open();
    assert_eq!(cmd(&mut l, "toggle")["action"], "play");
    assert_eq!(cmd(&mut l, "next")["current"], "demo2");
    l.send(r#"{"op":"tick","position":19990}"#);
    let mut restored = f.open();
    let state = cmd(&mut restored, "init");
    assert_eq!(state["position"], 19990);
    assert_eq!(state["current"], "demo2");
    assert_eq!(state["playing"], false);
    assert_eq!(cmd(&mut restored, "prev")["current"], "demo2");
    assert_eq!(cmd(&mut restored, "prev")["current"], "demo1");
    assert_eq!(cmd(&mut restored, "prev")["current"], "demo3");
    assert_eq!(cmd(&mut restored, "ended")["action"], "stop");
    cmd(&mut restored, "repeat");
    assert_eq!(cmd(&mut restored, "ended")["current"], "demo1");
    cmd(&mut restored, "repeat");
    assert_eq!(cmd(&mut restored, "ended")["current"], "demo1");
    let shuffled = cmd(&mut restored, "shuffle");
    assert_eq!(shuffled["queue"][0], "demo1");
    assert_eq!(shuffled["queue"].as_array().unwrap().len(), 3);
    assert_eq!(cmd(&mut restored, "failed")["playing"], false);
}
#[test]
fn imports_downloads_dedup_and_invalid() {
    let f = Fixture::new();
    let mut l = f.open();
    fs::write(f.0.join("bad.opus"), b"OggS").unwrap();
    assert_eq!(l.send(r#"{"op":"import","id":"bad"}"#)["type"], "error");
    assert_eq!(
        l.send(r#"{"op":"import","id":"../demo1"}"#)["type"],
        "error"
    );
    let id = "yt5631533149666f58385967";
    fs::copy(f.0.join("demo1.opus"), f.0.join(format!("{id}.opus"))).unwrap();
    for _ in 0..2 {
        let s = l.send(&json!({"op":"import","id":id,"filename":"a.opus"}).to_string());
        assert_eq!(s["tracks"].as_array().unwrap().len(), 4);
        assert_eq!(s["order"][0], id);
    }
    assert_eq!(
        l.send(r#"{"op":"filter","filter":"downloads"}"#)["order"],
        json!([id])
    );
}
#[test]
fn playlist_and_remove_current() {
    let f = Fixture::new();
    let mut l = f.open();
    let s = l.send(r#"{"op":"session","ids":["demo2","missing","demo1"]}"#);
    assert_eq!(s["queue"], json!(["demo2", "demo1"]));
    assert_eq!(s["playing"], true);
    assert_eq!(cmd(&mut l, "next")["current"], "demo1");
    let s = l.send(r#"{"op":"remove","id":"demo1"}"#);
    assert_eq!(s["action"], "stop");
    assert_ne!(s["current"], "demo1");
    assert!(!f.0.join("demo1.opus").exists());
    l.send(r#"{"op":"remove","id":"demo2"}"#);
    l.send(r#"{"op":"remove","id":"demo3"}"#);
    assert!(cmd(&mut l, "play")["current"].is_null());
    assert_eq!(cmd(&mut l, "next")["action"], "none");
}

#[test]
fn jump_within_the_active_playlist_preserves_order_and_repeat() {
    let f = Fixture::new();
    let mut l = f.open();
    l.send(r#"{"op":"session","ids":["demo3","demo1","demo2"]}"#);
    cmd(&mut l, "repeat");
    let state = l.send(r#"{"op":"select","id":"demo1","keep_queue":true}"#);
    assert_eq!(state["queue"], json!(["demo3", "demo1", "demo2"]));
    assert_eq!(state["repeat"], 1);
    assert_eq!(cmd(&mut l, "prev")["current"], "demo3");
    assert_eq!(
        l.send(r#"{"op":"select","id":"demo1"}"#)["queue"],
        json!(["demo1", "demo2", "demo3"])
    );
}

#[test]
fn favorites_converge_while_offline_without_touching_playback() {
    let fa = Fixture::new();
    let fb = Fixture::new();
    let mut a = fa.open();
    let mut b = fb.open();
    let apply = |l: &mut Library, tracks: &Value| {
        l.send(&json!({"op":"sync_apply","tracks":tracks}).to_string())
    };
    b.send(r#"{"op":"select","id":"demo2"}"#);
    b.send(r#"{"op":"seek","position":1500}"#);
    a.send(r#"{"op":"favorite","id":"demo1"}"#);
    let snap = cmd(&mut a, "sync_export")["tracks"].clone();
    let merged = apply(&mut b, &snap);
    assert_eq!(merged["current"], "demo2");
    assert_eq!(merged["playing"], true);
    assert_eq!(merged["position"], 1500);
    assert_eq!(merged["action"], "none");
    assert_eq!(merged["tracks"][0]["favorite"], true);
    assert_eq!(apply(&mut b, &snap)["type"], "unchanged");
    b.send(r#"{"op":"favorite","id":"demo1"}"#);
    b = fb.open();
    assert_eq!(apply(&mut b, &snap)["type"], "unchanged");
    let newer = cmd(&mut b, "sync_export")["tracks"].clone();
    assert_eq!(apply(&mut a, &newer)["tracks"][0]["favorite"], false);
    assert_eq!(cmd(&mut fa.open(), "sync_export")["tracks"], newer);
}
#[test]
fn downloaded_files_are_only_requested_once_and_removal_stays_local() {
    let f = Fixture::new();
    let mut a = f.open();
    let id = "yt5631533149666f58385967";
    let remote =
        json!({id:{"favorite":false,"version":0,"name":"sample"},"../unsafe":{},"demo3":{}});
    let plan = json!({"op":"sync_plan","tracks":remote}).to_string();
    assert_eq!(a.send(&plan)["download"], json!([id]));
    let install = |l: &mut Library| {
        fs::copy(f.0.join("demo1.opus"), f.0.join(format!("{id}.opus"))).unwrap();
        l.send(&json!({"op":"import","id":id,"filename":"a.opus"}).to_string());
        assert_eq!(l.send(&plan)["download"], json!([]));
    };
    install(&mut a);
    a.send(&json!({"op":"remove","id":id}).to_string());
    a = f.open();
    assert_eq!(a.send(&plan)["download"], json!([]));
    assert!(cmd(&mut a, "sync_export")["tracks"][id].is_null());
    install(&mut a);
    assert_eq!(cmd(&mut a, "sync_export")["tracks"][id]["favorite"], false);
}
#[test]
fn initial_sync_preserves_legacy_favorites() {
    let f = Fixture::new();
    let mut a = f.open();
    let mut legacy = cmd(&mut a, "init");
    legacy["tracks"][0]["favorite"] = json!(true);
    for t in legacy["tracks"].as_array_mut().unwrap() {
        t.as_object_mut().unwrap().remove("favorite_version");
    }
    fs::write(f.0.join("surco.json"), legacy.to_string()).unwrap();
    let first = cmd(&mut f.open(), "sync_export");
    assert_eq!(first["tracks"]["demo1"]["version"], 1);
    assert_eq!(first["tracks"]["demo2"]["version"], 0);
    assert!(surco::shared_audio_id(
        "099bd4bc-d778-43ce-9614-a4d098f14acb"
    ));
    assert!(surco::shared_audio_id("pcaa554433ccdd0011"));
    assert!(!surco::shared_audio_id("pc..aaaaaaaaaaaaaa"));
}
