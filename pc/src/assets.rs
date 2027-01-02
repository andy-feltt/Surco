use std::{borrow::Cow, fs, path::Path};
use wry::http::Response;

pub fn resource(path: &str, root: &Path) -> Response<Cow<'static, [u8]>> {
    let mut status = 200;
    let (mime, data): (&str, Cow<'static, [u8]>) = match path {
        "/" | "/index.html" => (
            "text/html; charset=utf-8",
            Cow::Borrowed(include_bytes!("../ui/index.html")),
        ),
        "/app.js" => (
            "application/javascript",
            Cow::Borrowed(include_bytes!("../ui/app.js")),
        ),
        "/icons.js" => (
            "application/javascript",
            Cow::Borrowed(include_bytes!("../../web/icons.js")),
        ),
        "/personalizar.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../../web/personalizar.css")),
        ),
        "/personalizar.js" => (
            "application/javascript",
            Cow::Borrowed(include_bytes!("../../web/personalizar.js")),
        ),
        "/style.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../../web/style.css")),
        ),
        "/escucha.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../ui/escucha.css")),
        ),
        "/escucha.js" => (
            "application/javascript",
            Cow::Borrowed(include_bytes!("../ui/escucha.js")),
        ),
        "/pc.css" => ("text/css", Cow::Borrowed(include_bytes!("../ui/pc.css"))),
        "/glass.css" => ("text/css", Cow::Borrowed(include_bytes!("../ui/glass.css"))),
        "/liquid.css" => (
            "text/css",
            Cow::Borrowed(include_bytes!("../../web/liquid.css")),
        ),
        "/fonts/dm-sans.woff2" => (
            "font/woff2",
            Cow::Borrowed(include_bytes!("../../web/fonts/dm-sans.woff2")),
        ),
        "/disc.svg" => (
            "image/svg+xml",
            Cow::Borrowed(include_bytes!("../../web/disc.svg")),
        ),
        "/fonts/mono.ttf" => (
            "font/ttf",
            Cow::Borrowed(include_bytes!("../../web/fonts/mono.ttf")),
        ),
        "/fonts/mono-bold.ttf" => (
            "font/ttf",
            Cow::Borrowed(include_bytes!("../../web/fonts/mono-bold.ttf")),
        ),
        "/fonts/jersey.ttf" => (
            "font/ttf",
            Cow::Borrowed(include_bytes!("../../web/fonts/jersey.ttf")),
        ),
        "/fonts/press.ttf" => (
            "font/ttf",
            Cow::Borrowed(include_bytes!("../../web/fonts/press.ttf")),
        ),
        "/covers/demo1.jpg" => (
            "image/jpeg",
            Cow::Borrowed(include_bytes!("../../web/covers/demo1.jpg")),
        ),
        "/covers/demo2.jpg" => (
            "image/jpeg",
            Cow::Borrowed(include_bytes!("../../web/covers/demo2.jpg")),
        ),
        "/covers/demo3.jpg" => (
            "image/jpeg",
            Cow::Borrowed(include_bytes!("../../web/covers/demo3.jpg")),
        ),
        _ => {
            let art = path
                .strip_prefix("/art/")
                .and_then(|s| s.strip_suffix(".jpg"))
                .filter(|s| {
                    !s.is_empty()
                        && s.len() <= 100
                        && s.bytes()
                            .all(|v| v.is_ascii_alphanumeric() || matches!(v, b'-' | b'_'))
                })
                .and_then(|id| fs::read(root.join(format!("{id}.jpg"))).ok());
            if let Some(bytes) = art {
                let mime = if bytes.starts_with(b"\x89PNG") {
                    "image/png"
                } else {
                    "image/jpeg"
                };
                (mime, Cow::Owned(bytes))
            } else {
                status = 404;
                ("text/plain", Cow::Borrowed(b""))
            }
        }
    };
    Response::builder().status(status).header("Content-Type",mime)
    .header("Content-Security-Policy","default-src 'none'; img-src 'self'; font-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
    .header("X-Content-Type-Options","nosniff")
    .header("Cache-Control","no-store").body(data).unwrap()
}
