//! Ogg Opus import. Read comments and the final granule, then sample
//! short PCM windows to draw an inexpensive, track-specific overview.
use super::cover::{field, number, picture};
use super::Track;
use ogg::PacketReader;
use opus1::{Channels, OpusDecoder, SampleRate};
use std::{
    fs::{self, File},
    io::BufReader,
    path::Path,
};

pub(super) fn read_genre(path: &Path) -> Option<String> {
    let file = File::open(path).ok()?;
    let mut reader = PacketReader::new(BufReader::new(file));
    reader.read_packet().ok()??;
    let tags = reader.read_packet().ok()??;
    let mut buf = tags.data.strip_prefix(b"OpusTags")?;
    field(&mut buf, false)?;
    let count = number(&mut buf, false)?;
    for _ in 0..count.min(4096) {
        let bytes = field(&mut buf, false)?;
        if let Some((k, v)) = std::str::from_utf8(bytes)
            .ok()
            .and_then(|s| s.split_once('='))
        {
            if k.eq_ignore_ascii_case("genre") && !v.trim().is_empty() {
                return Some(
                    v.trim()
                        .chars()
                        .filter(|c| !c.is_control())
                        .take(280)
                        .collect(),
                );
            }
        }
    }
    None
}
fn comments(mut buf: &[u8], track: &mut Track, art: &Path) -> Option<()> {
    field(&mut buf, false)?;
    let count = number(&mut buf, false)?;
    for _ in 0..count.min(4096) {
        let tag = field(&mut buf, false)?;
        let Ok(tag) = std::str::from_utf8(tag) else {
            continue;
        };
        let Some((k, v)) = tag.split_once('=') else {
            continue;
        };
        let v = v.trim();
        if v.is_empty() || k.len() > 64 {
            continue;
        }
        let text = || v.chars().filter(|c| !c.is_control()).take(280).collect();
        match k.to_ascii_uppercase().as_str() {
            "TITLE" => track.title = text(),
            "ARTIST" => track.artist = text(),
            "ALBUM" => track.album = text(),
            "GENRE" if track.genre.as_deref() == Some("") => track.genre = Some(text()),
            "METADATA_BLOCK_PICTURE" if !track.cover => {
                track.cover = picture(v).is_some_and(|img| fs::write(art, img).is_ok())
            }
            _ => {}
        }
    }
    Some(())
}

fn waveform(snips: &[Vec<u8>], channels: usize) -> Vec<u8> {
    let mut levels = Vec::with_capacity(34);
    let output = if channels == 1 {
        Channels::Mono
    } else {
        Channels::Stereo
    };
    let Ok(mut decoder) = OpusDecoder::new(SampleRate::Hz48000, output) else {
        return vec![];
    };
    let mut pcm = vec![0.0f32; 5760 * channels];
    for bin in 0..34 {
        let pkt = &snips[(bin * 2 + 1) * snips.len() / 68];
        let n = decoder.decode(pkt, 5760, &mut pcm).unwrap_or_default() * channels;
        let energy = pcm[..n].iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / n.max(1) as f64;
        levels.push(energy.sqrt());
    }
    let peak = levels.iter().copied().fold(1.0e-8, f64::max);
    levels
        .into_iter()
        .map(|v| (10. + 90. * (v / peak).powf(0.7)) as u8)
        .collect()
}
pub(super) fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 100
        && id
            .bytes()
            .all(|v| v.is_ascii_alphanumeric() || matches!(v, b'_' | b'-'))
}
pub fn load(root: &Path, id: &str, filename: &str, added: u64) -> Option<Track> {
    if !valid_id(id) {
        return None;
    }
    let file = File::open(root.join(format!("{id}.opus"))).ok()?;
    let bytes = file.metadata().ok()?.len();
    let mut reader = PacketReader::new(BufReader::new(file));
    let head = reader.read_packet().ok()??;
    if !head.data.starts_with(b"OpusHead") || head.data.len() < 19 {
        return None;
    }
    let skip = u16::from_le_bytes([head.data[10], head.data[11]]) as u64;
    let channels = head.data[9] as usize;
    if !(1..=2).contains(&channels) {
        return None;
    }
    let tags = reader.read_packet().ok()??;
    let comment = tags.data.strip_prefix(b"OpusTags")?;
    let mut granule = 0;
    let mut snips = Vec::new();
    // Keep a uniformly decimated sample even on unusually long recordings.
    let mut step = 8;
    let mut index = 0usize;
    while let Some(p) = reader.read_packet().ok()? {
        if p.stream_serial() != head.stream_serial() {
            continue;
        }
        if index.is_multiple_of(step) && !p.data.is_empty() && p.data.len() <= 8192 {
            if snips.len() >= 512 {
                snips = snips.into_iter().step_by(2).collect();
                step *= 2;
            }
            snips.push(p.data.clone());
        }
        index += 1;
        if p.last_in_stream() {
            granule = p.absgp_page();
            break;
        }
    }
    if snips.is_empty() || granule <= skip || granule > 48_000 * 86400 {
        return None;
    }
    let duration = (granule - skip) / 48;
    let fallback = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(id);
    let mut track = Track {
        id: id.into(),
        title: fallback.chars().take(280).collect(),
        artist: "Artista desconocido".into(),
        album: String::new(),
        genre: Some(String::new()),
        bytes,
        added,
        cover: false,
        favorite: false,
        favorite_version: 0,
        duration,
        wave: waveform(&snips, channels),
    };
    comments(comment, &mut track, &root.join(format!("{id}.jpg")))?;
    Some(track)
}
