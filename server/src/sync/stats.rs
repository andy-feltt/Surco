//! El equipo propietario publica su resumen completo. Conservamos solo la
//! última versión de cada equipo y respondemos con los demás.
use super::{error, lock_catalog, read_regular, Shared, Temp};
use crate::listening::{Peers, Snapshot, LIMIT, MAX_DEVICES};
use axum::{
    extract::{rejection::JsonRejection, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

fn merge(cache: &Path, snapshot: Snapshot) -> io::Result<Peers> {
    let (root, _lock) = lock_catalog(cache)?;
    let path = root.join("estadisticas.json");
    let mut group: Peers = match read_regular(&path, LIMIT as u64) {
        Ok(data) => serde_json::from_slice(&data)?,
        Err(e) if e.kind() == io::ErrorKind::NotFound => Peers::default(),
        Err(e) => return Err(e),
    };
    if !group.valid() {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let id = snapshot.id.clone();
    let old = group.devices.iter().position(|d| d.id == id);
    if old.is_none_or(|i| group.devices[i].version < snapshot.version) {
        match old {
            Some(i) => group.devices[i] = snapshot,
            None if group.devices.len() < MAX_DEVICES => group.devices.push(snapshot),
            _ => return Err(io::ErrorKind::FileTooLarge.into()),
        }
        let data = serde_json::to_vec(&group)?;
        if data.len() > LIMIT {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        let (tmp, mut f) = Temp::new(root)?;
        f.write_all(&data)?;
        f.sync_all()?;
        drop(f);
        fs::rename(&tmp.0, path)?;
    }
    group.devices.retain(|s| s.id != id);
    Ok(group)
}
pub(crate) async fn exchange(
    State(server): State<Shared>,
    body: Result<Json<Snapshot>, JsonRejection>,
) -> Response {
    let snapshot = match body {
        Ok(Json(s)) if s.valid() => s,
        Err(e) if e.status() == StatusCode::PAYLOAD_TOO_LARGE => {
            return error(StatusCode::PAYLOAD_TOO_LARGE, "El historial supera 4 MiB.")
        }
        _ => {
            return error(
                StatusCode::BAD_REQUEST,
                "El resumen de escucha no es válido.",
            )
        }
    };
    match tokio::task::spawn_blocking(move || merge(&server.cache, snapshot)).await {
        Ok(Ok(group)) => Json(group).into_response(),
        Ok(Err(e)) if e.kind() == io::ErrorKind::FileTooLarge => error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Se alcanzó el límite del historial compartido.",
        ),
        _ => error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "No se pudo guardar el historial compartido.",
        ),
    }
}
