//! El descubrimiento solo anuncia la dirección del servicio. Cada búsqueda
//! puede pedir una prueba nueva de que responde la PC que ya se vinculó.
use super::{error, random_hex, sync, Shared};
use axum::{
    extract::{RawQuery, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sha2::Sha256;
use std::{
    fs,
    io::{self, Write},
    net::Ipv4Addr,
    path::Path,
    sync::atomic::{AtomicU32, Ordering},
    time::{Duration, Instant},
};
use tokio::net::UdpSocket;

pub struct Identity {
    id: String,
    hostname: String,
    ip: AtomicU32,
    pub port: u16,
}
fn valid_hex(s: &str) -> bool {
    s.len() == 32
        && s.bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

impl Identity {
    pub fn open(dir: &Path, ip: Ipv4Addr, port: u16) -> io::Result<Self> {
        let path = dir.join("servidor.id");
        if !path.exists() {
            match fs::File::create_new(&path) {
                Ok(mut f) => f.write_all(random_hex::<16>().as_bytes())?,
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
                Err(e) => return Err(e),
            }
        }
        let id = String::from_utf8(sync::read_regular(&path, 32)?)
            .map_err(|_| io::ErrorKind::InvalidData)?;
        if !valid_hex(&id) {
            return Err(io::ErrorKind::InvalidData.into());
        }
        let hostname = std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .ok()
            .filter(|name| {
                !name.is_empty()
                    && name.len() <= 63
                    && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
            })
            .map(|name| format!("{}.local", name.to_ascii_lowercase()))
            .unwrap_or_default();
        Ok(Self {
            id,
            hostname,
            ip: AtomicU32::new(ip.into()),
            port,
        })
    }
    pub fn update(&self, ip: Ipv4Addr) {
        self.ip.store(ip.into(), Ordering::Release)
    }
    pub fn info(&self) -> Value {
        let ip = Ipv4Addr::from(self.ip.load(Ordering::Acquire));
        json!({"name":"Surco","ip":ip.to_string(),"port":self.port,"hostname":self.hostname,"serverId":self.id})
    }
    fn proof(&self, key: &str, nonce: &str) -> Option<Value> {
        if !valid_hex(nonce) {
            return None;
        }
        let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).ok()?;
        let mut body = self.info();
        let ip = body["ip"].as_str()?;
        mac.update(format!("SURCO/1 {nonce} {ip} {}", self.port).as_bytes());
        let proof = format!("{:x}", mac.finalize().into_bytes());
        body["nonce"] = json!(nonce);
        body["proof"] = json!(proof);
        Some(body)
    }
}
pub async fn get(State(s): State<Shared>, RawQuery(query): RawQuery) -> Response {
    let body = match query {
        None => s.identity.info(),
        Some(q) => match q
            .strip_prefix("nonce=")
            .and_then(|n| s.identity.proof(&s.key, n))
        {
            Some(value) => value,
            None => return error(StatusCode::BAD_REQUEST, "Solicitud de búsqueda incorrecta."),
        },
    };
    (
        [(axum::http::header::CACHE_CONTROL, "no-store")],
        Json(body),
    )
        .into_response()
}
pub async fn listen(s: Shared) {
    let Ok(socket) = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 38787)).await else {
        eprintln!("Descubrimiento UDP no disponible. Puedes vincular por QR o dirección.");
        return;
    };
    let mut buffer = [0u8; 64];
    let mut began = Instant::now();
    let mut sent = 0;
    loop {
        let Ok((len, sender)) = socket.recv_from(&mut buffer).await else {
            tokio::time::sleep(Duration::from_millis(500)).await;
            continue;
        };
        if !matches!(sender.ip(),std::net::IpAddr::V4(ip) if ip.is_private())
            || sender.port() < 1024
        {
            continue;
        }
        if began.elapsed() >= Duration::from_secs(1) {
            began = Instant::now();
            sent = 0;
        }
        if sent >= 24 {
            continue;
        }
        let Some(nonce) = std::str::from_utf8(&buffer[..len])
            .ok()
            .and_then(|msg| msg.strip_prefix("SURCO/1 "))
        else {
            continue;
        };
        let Some(answer) = s.identity.proof(&s.key, nonce) else {
            continue;
        };
        sent += 1;
        let _ = socket.send_to(answer.to_string().as_bytes(), sender).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identity_follows_changed_ip_and_survives_restart() {
        let dir = std::env::temp_dir().join(random_hex::<12>());
        fs::create_dir(&dir).unwrap();
        let old = Ipv4Addr::new(192, 168, 10, 12);
        let new = Ipv4Addr::new(192, 168, 10, 24);
        let id = Identity::open(&dir, old, 8787).unwrap();
        let key = random_hex::<6>();
        let nonce = random_hex::<16>();
        let before = id.proof(&key, &nonce).unwrap();
        id.update(new);
        let after = id.proof(&key, &nonce).unwrap();
        assert_eq!(after["serverId"], before["serverId"]);
        assert_eq!(after["ip"], new.to_string());
        assert_ne!(before["proof"], after["proof"]);
        assert_ne!(
            after["proof"],
            id.proof(&key, &random_hex::<16>()).unwrap()["proof"]
        );
        assert!(id.proof(&key, "invalid").is_none());
        let reopen = Identity::open(&dir, new, 8787).unwrap();
        assert_eq!(after, reopen.proof(&key, &nonce).unwrap());
        fs::remove_dir_all(dir).unwrap();
    }
}
