#![windows_subsystem = "windows"]
mod assets;
mod audio;
mod download;
mod lyrics;
mod player;
mod sync;

use download::Downloads;
use player::Task;
use serde_json::{json, Value};
use std::{env, fs, io, path::PathBuf, sync::Arc, thread};
use tao::{
    dpi::{LogicalSize, PhysicalPosition, PhysicalSize},
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoopBuilder},
    platform::windows::{IconExtWindows, WindowBuilderExtWindows},
    window::{Fullscreen, Icon, Window, WindowBuilder},
};
use wry::{
    DragDropEvent, NewWindowResponse, WebContext, WebView, WebViewBuilder, WebViewBuilderExtWindows,
};

const TITLE: &str = "Surco";
const INDEX: &str = "surco://localhost/index.html";
const MIN_SIZE: LogicalSize<f64> = LogicalSize::new(730., 530.);
const FLOAT_SIZE: LogicalSize<f64> = LogicalSize::new(378., 146.);

// Una sola ventana y un solo reproductor. Guardar primero la geometría normal
// permite volver de un minirreproductor incluso si se abrió desde pantalla completa.
struct Placement {
    position: Option<PhysicalPosition<i32>>,
    size: PhysicalSize<u32>,
    maximized: bool,
    fullscreen: Option<Fullscreen>,
}

#[derive(Default)]
struct Floating {
    original: Option<Placement>,
    last_position: Option<PhysicalPosition<i32>>,
}

impl Floating {
    fn set(&mut self, window: &Window, on: bool) {
        if on == self.original.is_some() {
            return;
        }
        if on {
            let monitor = window.current_monitor();
            let fullscreen = window.fullscreen();
            if fullscreen.is_some() {
                window.set_fullscreen(None);
            }
            let maximized = window.is_maximized();
            if maximized {
                window.set_maximized(false);
            }
            self.original = Some(Placement {
                position: window.outer_position().ok(),
                size: window.inner_size(),
                maximized,
                fullscreen,
            });
            window.set_min_inner_size(None::<LogicalSize<f64>>);
            window.set_decorations(false);
            window.set_resizable(false);
            window.set_maximizable(false);
            window.set_inner_size(FLOAT_SIZE);
            let saved = self.last_position.filter(|p| {
                window.available_monitors().any(|m| {
                    let origin = m.position();
                    let size = FLOAT_SIZE.to_physical::<i32>(m.scale_factor());
                    p.x >= origin.x && p.y >= origin.y
                        && p.x + size.width <= origin.x + m.size().width as i32
                        && p.y + size.height <= origin.y + m.size().height as i32
                })
            });
            if let Some(pos) = saved {
                window.set_outer_position(pos);
            } else if let Some(m) = monitor {
                let scale = m.scale_factor();
                let origin = m.position();
                let size = FLOAT_SIZE.to_physical::<i32>(scale);
                window.set_outer_position(PhysicalPosition::new(
                    origin.x + (m.size().width as i32 - size.width - (24. * scale) as i32).max(0),
                    origin.y + (m.size().height as i32 - size.height - (78. * scale) as i32).max(0),
                ));
            }
            window.set_always_on_top(true);
        } else if let Some(old) = self.original.take() {
            self.last_position = window.outer_position().ok();
            window.set_always_on_top(false);
            window.set_decorations(true);
            window.set_resizable(true);
            window.set_maximizable(true);
            if let Some(position) = old.position {
                window.set_outer_position(position);
            }
            window.set_min_inner_size(Some(MIN_SIZE));
            window.set_inner_size(old.size);
            if old.maximized {
                window.set_maximized(true);
            }
            if old.fullscreen.is_some() {
                window.set_fullscreen(old.fullscreen);
            }
        }
    }
}

fn local_uri(uri: &str) -> bool {
    matches!(
        uri,
        INDEX | "http://surco.localhost/index.html" | "https://surco.localhost/index.html"
    )
}
enum Msg {
    Input(Value),
    Output(Value),
    Drop(Vec<PathBuf>),
}

fn notify(view: &WebView, event: &Value) {
    let _ = view.evaluate_script(&format!("if(window.onSurco)window.onSurco({event});"));
}

fn alert(msg: &str) {
    rfd::MessageDialog::new()
        .set_title(TITLE)
        .set_level(rfd::MessageLevel::Error)
        .set_description(msg)
        .show();
}

fn main() {
    let test = env::args_os().any(|s| s == "--prueba" || s == "--prueba-android");
    if let Err(e) = start(test) {
        if test {
            let _ = fs::write(test_dir().join("resultado.txt"), e.to_string());
        } else {
            alert(&format!("No se pudo abrir Surco.\n\n{e}"));
        }
        std::process::exit(1);
    }
}

fn test_dir() -> PathBuf {
    env::temp_dir().join(format!("Surco-Prueba-{}", std::process::id()))
}

fn start(test: bool) -> Result<(), Box<dyn std::error::Error>> {
    let bridge = test && env::args_os().any(|s| s == "--prueba-android");
    let data = if test {
        test_dir()
    } else {
        PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("Falta la carpeta de datos de Windows.")?)
            .join("SurcoPC")
    };
    fs::create_dir_all(&data)?;
    let lock = fs::File::options()
        .write(true)
        .create(true)
        .truncate(false)
        .open(data.join("surco.lock"))?;
    if let Err(err) = lock.try_lock() {
        if matches!(err, fs::TryLockError::WouldBlock) {
            use windows_sys::Win32::UI::WindowsAndMessaging::*;
            let title: Vec<u16> = TITLE.encode_utf16().chain(Some(0)).collect();
            // SAFETY: el título es una cadena UTF-16 terminada en cero.
            unsafe {
                let other = FindWindowW(std::ptr::null(), title.as_ptr());
                if !other.is_null() {
                    if IsIconic(other) != 0 {
                        ShowWindow(other, SW_RESTORE);
                    }
                    SetForegroundWindow(other);
                }
            }
            return Ok(());
        }
        return Err(io::Error::other(err).into());
    }
    let library = data.join("Biblioteca");
    player::initial(&library)?;
    let events = EventLoopBuilder::<Msg>::with_user_event().build();
    let mut size = LogicalSize::new(1140., 800.);
    if let Some(m) = events.primary_monitor() {
        let area = m.size().to_logical::<f64>(m.scale_factor());
        size.width = 1140_f64.min(area.width - 54.).max(730.);
        size.height = 800_f64.min(area.height - 110.).max(530.);
    }
    let window = WindowBuilder::new()
        .with_title(TITLE)
        .with_theme(Some(tao::window::Theme::Dark))
        .with_window_icon(Icon::from_resource(1, None).ok())
        .with_inner_size(size)
        .with_min_inner_size(MIN_SIZE)
        .with_drag_and_drop(false)
        .with_focused(!test)
        .with_visible(!test)
        .build(&events)?;
    let root = library.clone();
    let ui = events.create_proxy();
    let drags = ui.clone();
    let mut ctx = WebContext::new(Some(data.join("Interfaz")));
    let mut builder = WebViewBuilder::new_with_web_context(&mut ctx)
        .with_custom_protocol("surco".into(), move |_, request| {
            assets::resource(request.uri().path(), &root)
        })
        .with_initialization_script(
            "window.Surco = Object.freeze({send: t=>window.ipc.postMessage(t)});",
        )
        .with_url(INDEX)
        .with_ipc_handler(move |req| {
            if !local_uri(&req.uri().to_string()) || req.body().len() > 512 * 1024 {
                return;
            }
            if let Ok(cmd) = serde_json::from_str(req.body()) {
                let _ = ui.send_event(Msg::Input(cmd));
            }
        })
        .with_navigation_handler(|url| local_uri(&url))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_background_color((21, 22, 25, 255))
        .with_devtools(false)
        .with_browser_accelerator_keys(false)
        .with_drag_drop_handler(move |event| {
            let message = match event {
                DragDropEvent::Enter { .. } => Msg::Output(json!({"type":"drag","over":true})),
                DragDropEvent::Leave => Msg::Output(json!({"type":"drag","over":false})),
                DragDropEvent::Drop { paths, .. } => Msg::Drop(paths),
                _ => return true,
            };
            let _ = drags.send_event(message);
            true
        });
    if test && !bridge {
        let mut test_library = surco::Library::open(&library);
        let example = test_library.send(
            &json!({
                "op":"lyrics_import","id":"demo1","text":include_str!("../../demo/Marea-baja.lrc")
            })
            .to_string(),
        );
        if example["kind"] != "synced" {
            return Err("No se pudo preparar la prueba de letra.".into());
        }
        // El catálogo de prueba se resuelve dentro de la caché de la instancia
        // temporal. Así se ejercitan HTTP, publicación e importación sin Internet.
        let id = "SurcoTest01";
        let name: String = id.bytes().map(|b| format!("{b:02x}")).collect();
        let cache = data.join("Servidor").join("Audio");
        fs::create_dir_all(&cache)?;
        fs::copy(
            library.join("demo3.opus"),
            cache.join(format!("yt{name}.opus")),
        )?;
        builder = builder.with_initialization_script(format!(
            "window.pruebaEnlace='https://youtu.be/{id}';\n{}",
            include_str!("../prueba.js")
        ));
    }
    let view = builder.build(&window)?;
    let downloads = Arc::new(Downloads::new(&data, &library));
    let proxy = events.create_proxy();
    let (worker, thread) = player::start(
        library.clone(),
        move |event| {
            let _ = proxy.send_event(Msg::Output(event));
        },
        test,
        downloads.clone(),
    );
    let listener = events.create_proxy();
    let mut link = sync::Link::start(&data, worker.clone(), test, move |status| {
        let _ = listener.send_event(Msg::Output(status));
    });
    if bridge {
        // Integración con un emulador mediante adb reverse. Sin direcciones LAN,
        // sin catálogo real y sin modificar la biblioteca del usuario.
        let id = "yt537572636f546573743031";
        fs::copy(
            library.join("demo3.opus"),
            library.join(format!("{id}.opus")),
        )?;
        worker
            .send(Task::Ui(
                json!({"op":"import","id":id,"filename":"Muestra.opus"}),
            ))
            .ok();
        worker
            .send(Task::Ui(json!({"op":"favorite","id":"demo1"})))
            .ok();
        // Un documento local y su desfase deben llegar completos al emulador.
        let (reply, ack) = std::sync::mpsc::channel();
        worker.send(Task::Sync(
            json!({"op":"lyrics_import","id":"demo2",
            "text":"[00:00.00]Órbita de prueba\n[00:20.00]Segunda señal"}),
            reply.clone(),
        ))?;
        worker.send(Task::Sync(
            json!({"op":"lyrics_offset","id":"demo2","offset":500}),
            reply,
        ))?;
        if ack.recv()?["kind"] != "synced" || ack.recv()?["offset"] != 500 {
            return Err("No se pudo preparar la prueba de intercambio de letras.".into());
        }
        link.set(true)?;
        let stop = events.create_proxy();
        let end = data.join("fin");
        thread::spawn(move || {
            for _ in 0..1200 {
                if end.exists() {
                    break;
                }
                thread::sleep(std::time::Duration::from_secs(1));
            }
            let _ = stop.send_event(Msg::Input(
                json!({"op":"test","result":"OK · Fin de prueba Android"}),
            ));
        });
    }
    let mut handle = Some(thread);
    let lyric_events = events.create_proxy();
    let mut test_status = 1;
    let mut floating = Floating::default();
    events.run(move |event, _, flow| {
        let _keep = (&window, &lock, &ctx);
        let report_fullscreen = || {
            notify(
                &view,
                &json!({"type":"fullscreen","value":window.fullscreen().is_some()}),
            );
        };
        let report_floating = |enabled: bool| {
            notify(&view, &json!({"type":"floating","value":enabled,"top":window.is_always_on_top()}));
        };
        *flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(Msg::Output(e)) => {
                if e["type"] == "picked"
                    || (e["type"]=="lyrics" && e["changed"]==true)
                    || (e["type"] == "net"
                        && e["data"]["id"].as_str().is_some_and(surco::shared_audio_id))
                {
                    link.wake();
                }
                if bridge && e["type"] == "sync" {
                    if let Some(address) = e["address"].as_str() {
                        let _ = fs::write(data.join("direccion.txt"), address);
                    }
                    if e["status"] == "error" {
                        let _ = fs::write(data.join("error.txt"), e["message"].to_string());
                    }
                }
                notify(&view, &e);
            }
            Event::UserEvent(Msg::Drop(paths)) => {
                notify(&view, &json!({"type":"drag","over":false}));
                if !paths.is_empty() {
                    let _ = worker.send(Task::Pick(paths));
                }
            }
            Event::UserEvent(Msg::Input(cmd)) => match cmd["op"].as_str().unwrap_or_default() {
                "floating" => {
                    if let Some(enabled) = cmd["value"].as_bool() {
                        floating.set(&window, enabled);
                    }
                    report_fullscreen();
                    report_floating(floating.original.is_some());
                }
                "float_drag" if floating.original.is_some() => {
                    let _ = window.drag_window();
                }
                "float_close" if floating.original.is_some() => *flow = ControlFlow::Exit,
                "fullscreen" if floating.original.is_none() => {
                    if let Some(enabled) = cmd["value"].as_bool() {
                        // Tao usa el monitor actual y restaura la posición y el estado
                        // maximizado de la ventana al salir del modo sin bordes.
                        window.set_fullscreen(enabled.then_some(Fullscreen::Borderless(None)));
                    }
                    report_fullscreen();
                }
                "lyrics" | "lyrics_offset" => {
                    let offset=cmd["op"]=="lyrics_offset";
                    let _ = worker.send(Task::Ui(cmd));
                    if offset {link.wake();}
                }
                "lyrics_pick" | "lyrics_search" => {
                    let proxy = lyric_events.clone();
                    lyrics::start(worker.clone(), cmd, move |answer| {
                        let _ = proxy.send_event(Msg::Output(answer));
                    });
                }
                "pairQR" => link.show_qr(cmd["req"].as_u64().unwrap_or_default()),
                "syncStatus" => link.status(),
                "syncNow" => link.wake(),
                "syncSet" => {
                    if link.set(cmd["enabled"] == true).is_err(){
                        notify(&view,&json!({"type":"error","message":"No se pudo guardar el ajuste. Verifica los permisos y el espacio disponible."}));
                    }
                },
                "theme" => window.set_theme(Some(if cmd["dark"] == true {
                    tao::window::Theme::Dark
                } else {
                    tao::window::Theme::Light
                })),
                "pick" => {
                    let tx = worker.clone();
                    thread::spawn(move || {
                        if let Some(paths) = rfd::FileDialog::new()
                            .set_title("Importar música en Surco")
                            .add_filter("Ogg Opus", &["opus", "ogg", "oga"])
                            .pick_files()
                        {
                            let _ = tx.send(Task::Pick(paths));
                        }
                    });
                }
                "net" => {
                    let req = cmd["req"].as_u64().unwrap_or_default();
                    let path = cmd["path"].as_str().unwrap_or_default().to_owned();
                    let d = downloads.clone();
                    let tx = worker.clone();
                    thread::spawn(move || {
                        let result =
                            d.request(&path, cmd["url"].as_str().filter(|s| !s.is_empty()));
                        let _ = tx.send(Task::Transfer(req, path, result));
                    });
                }
                "openLibrary" => {
                    let _ = std::process::Command::new("explorer.exe")
                        .arg(&library)
                        .spawn();
                }
                "testImport" if test => {
                    let path = library.join("demo1.opus");
                    let _ = worker.send(Task::Pick(vec![path.clone(), path]));
                }
                "test" if test => {
                    let msg = cmd["result"].as_str().unwrap_or("Error de prueba");
                    let _ = fs::write(data.join("resultado.txt"), msg);
                    test_status = if msg.starts_with("OK") { 0 } else { 1 };
                    *flow = ControlFlow::Exit;
                }
                "init" | "toggle" | "next" | "prev" | "play" | "pause" | "select" | "session"
                | "filter" | "seek" | "repeat" | "shuffle" | "favorite" | "remove" | "volume" | "crossfade"
                | "queue_move" | "queue_remove" | "stats" => {
                    if cmd["op"] == "init" {
                        report_fullscreen();
                        report_floating(floating.original.is_some());
                    }
                    let changed = cmd["op"] == "favorite";
                    let _ = worker.send(Task::Ui(cmd));
                    if changed {
                        link.wake();
                    }
                }
                _ => {}
            },
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => *flow = ControlFlow::Exit,
            Event::LoopDestroyed => {
                link.shutdown();
                let _ = worker.send(Task::Exit);
                downloads.shutdown();
                if let Some(h) = handle.take() {
                    let _ = h.join();
                }
                if test {
                    std::process::exit(test_status)
                }
            }
            _ => {}
        }
    })
}
