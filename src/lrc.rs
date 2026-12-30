//! Line timings shared by the Android and Windows players.
use ogg::PacketReader;
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    io::{BufReader, Read, Seek},
    path::Path,
};

const MAX_BYTES: usize = 256 * 1024;
const MAX_LINES: usize = 1500;
const DAY_MS: i64 = 86_400_000;
const LIMIT: &str = "La letra supera los 256 KiB o los 1500 versos.";
const INVALID: &str = "Revisa las marcas de tiempo del archivo LRC.";
const EMPTY: &str = "El archivo no contiene una letra legible.";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Line {
    /// Absolute playback time in milliseconds, or -1 for plain text.
    pub ms: i64,
    pub text: String,
}

fn timestamp(tag: &str) -> Option<i64> {
    fn digits(s: &str) -> Option<i64> {
        s.bytes()
            .all(|c| c.is_ascii_digit())
            .then(|| s.parse().ok())?
    }
    let (mins, rest) = tag.split_once(':')?;
    let (secs, millis) = match rest.split_once(['.', ',', ':']) {
        Some((s, f)) if (1..=3).contains(&f.len()) => (s, digits(f)? * [0, 100, 10, 1][f.len()]),
        Some(_) => return None,
        None => (rest, 0),
    };
    let min = digits(mins)?;
    let sec = digits(secs)?;
    if min >= 1440 || sec >= 60 || secs.len() > 2 {
        return None;
    }
    Some(min * 60_000 + sec * 1000 + millis)
}

// Enhanced LRC often marks every word. Preserve punctuation, whitespace and
// literal angle brackets when removing those markers for line playback.
fn verse(text: &str) -> String {
    let mut parts = text.split('<');
    let mut clean = String::from(parts.next().unwrap_or_default());
    for part in parts {
        if let Some((_, rest)) = part
            .split_once('>')
            .filter(|(tag, _)| timestamp(tag).is_some())
        {
            clean.push_str(rest);
        } else {
            clean.push('<');
            clean.push_str(part);
        }
    }
    clean.trim().to_owned()
}

pub(crate) fn parse(text: &str) -> Result<Vec<Line>, &'static str> {
    if text.len() > MAX_BYTES {
        return Err(LIMIT);
    }
    if text
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
    {
        return Err(EMPTY);
    }
    let mut plain = Vec::new();
    let mut timed = Vec::new();
    let mut offset = 0;
    let mut budget = MAX_BYTES;
    for raw in text.trim_start_matches('\u{feff}').split(['\r', '\n']) {
        let mut row = raw.trim();
        let mut times = Vec::new();
        while let Some(rest) = row.strip_prefix('[') {
            let Some((tag, tail)) = rest.split_once(']') else {
                if rest.starts_with(|ch: char| ch.is_ascii_digit()) && rest.contains(':') {
                    return Err(INVALID);
                }
                break;
            };
            let Some((key, value)) = tag.split_once(':') else {
                break;
            };
            let key = key.trim();
            if key.starts_with(|ch: char| ch.is_ascii_digit()) {
                if times.len() + timed.len() >= MAX_LINES {
                    return Err(LIMIT);
                }
                times.push(timestamp(tag.trim()).ok_or(INVALID)?);
            } else if key.eq_ignore_ascii_case("offset") {
                offset = value.trim().parse::<i64>().map_err(|_| INVALID)?;
                if !(-DAY_MS..=DAY_MS).contains(&offset) {
                    return Err(INVALID);
                }
            } else if !matches!(
                key.to_ascii_lowercase().as_str(),
                "ar" | "ti" | "al" | "by" | "au" | "re" | "ve" | "length" | "tool" | "la" | "id"
            ) {
                break;
            }
            row = tail.trim_start();
        }
        if row.len() > 8192 {
            return Err("Uno de los versos es demasiado largo.");
        }
        let text = verse(row);
        if times.is_empty() {
            if !text.is_empty() {
                if plain.len() >= MAX_LINES {
                    return Err(LIMIT);
                }
                plain.push(Line { ms: -1, text });
            }
            continue;
        }
        // A short list of repeated timestamps could expand a single long
        // verse into megabytes. Charge the expanded length before cloning.
        budget = budget
            .checked_sub(times.len() * (text.len().max(3) + 1))
            .ok_or(LIMIT)?;
        timed.extend(times.into_iter().map(|ms| Line {
            ms,
            text: text.clone(),
        }));
    }
    if timed.iter().all(|line| line.text.is_empty()) {
        return if plain.is_empty() {
            Err(EMPTY)
        } else {
            Ok(plain)
        };
    }

    // The file-wide LRC offset may appear after the verses. A positive
    // offset advances them. The player's additional delay is separate.
    timed.sort_by_key(|line| line.ms);
    let mut lines: Vec<Line> = Vec::new();
    for mut line in timed {
        line.ms = (line.ms - offset).max(0);
        if line.ms > DAY_MS {
            return Err(INVALID);
        }
        if let Some(prev) = lines.last_mut().filter(|p| p.ms == line.ms) {
            if !line.text.is_empty() && prev.text != line.text {
                if !prev.text.is_empty() {
                    prev.text.push('\n');
                }
                prev.text.push_str(&line.text);
            }
        } else {
            lines.push(line);
        }
    }
    for line in &mut lines {
        if line.text.is_empty() {
            line.text.push('♪');
        }
    }
    Ok(lines)
}

fn opus_lyrics(input: impl Read + Seek) -> Option<Vec<Line>> {
    fn number(data: &mut &[u8]) -> Option<usize> {
        let (n, rest) = data.split_first_chunk::<4>()?;
        *data = rest;
        Some(u32::from_le_bytes(*n) as usize)
    }
    fn field<'a>(data: &mut &'a [u8]) -> Option<&'a [u8]> {
        let size = number(data)?;
        let (value, rest) = data.split_at_checked(size)?;
        *data = rest;
        Some(value)
    }
    // Bound the two header packets, including possible embedded artwork.
    let mut reader = PacketReader::new(input.take(8 * 1024 * 1024));
    let head = reader.read_packet().ok()??;
    if head.data.len() < 19 || !head.data.starts_with(b"OpusHead") {
        return None;
    }
    let tags = reader.read_packet().ok()??;
    if tags.stream_serial() != head.stream_serial() {
        return None;
    }
    let mut data = tags.data.strip_prefix(b"OpusTags")?;
    field(&mut data)?; // Vendor.
    let count = number(&mut data)?;
    let mut plain = None;
    for _ in 0..count.min(4096) {
        let tag = field(&mut data)?;
        if tag.len() > MAX_BYTES + 65 {
            continue;
        }
        let Some((key, text)) = std::str::from_utf8(tag)
            .ok()
            .and_then(|s| s.split_once('='))
        else {
            continue;
        };
        if key.len() > 64
            || !matches!(
                key.to_ascii_uppercase()
                    .replace([' ', '_', '-'], "")
                    .as_str(),
                "LYRICS"
                    | "SYNCEDLYRICS"
                    | "UNSYNCEDLYRICS"
                    | "SYNCHRONIZEDLYRICS"
                    | "UNSYNCHRONIZEDLYRICS"
                    | "LRC"
                    | "USLT"
                    | "SYLT"
            )
        {
            continue;
        }
        if let Ok(lines) = parse(text) {
            if lines.first()?.ms >= 0 {
                return Some(lines);
            }
            plain.get_or_insert(lines);
        }
    }
    plain
}

pub(crate) fn embedded(path: &Path) -> Option<Vec<Line>> {
    if !path.symlink_metadata().ok()?.is_file() {
        return None;
    }
    opus_lyrics(BufReader::new(File::open(path).ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ogg::writing::{PacketWriteEndInfo, PacketWriter};
    use std::io::Cursor;

    fn line(ms: i64, text: &str) -> Line {
        Line {
            ms,
            text: text.to_owned(),
        }
    }

    #[test]
    fn repeated_verses_offset_and_word_timings() {
        let source = "\u{feff}[ti:Prueba]\r\n[AR:Surco]\r\n\
            [00:12.03] [00:01.005]<00:01.005>Vuel<00:01.8>ve <3\n\
            [0:05.2] \r[0:08]Otra vez\n[offset:+250]";
        assert_eq!(
            parse(source).unwrap(),
            [
                line(755, "Vuelve <3"),
                line(4950, "♪"),
                line(7750, "Otra vez"),
                line(11_780, "Vuelve <3")
            ]
        );
    }

    #[test]
    fn grouped_lines_share_one_seek_target() {
        let source = "[offset:-120]\n[0:01.07]\n[0:01.07]Luz\n[0:01.07]Luz\n[00:01.070]Light";
        assert_eq!(parse(source).unwrap(), [line(1190, "Luz\nLight")]);
        assert_eq!(
            parse("[00:00.3]Sol\n[offset:500]").unwrap(),
            [line(0, "Sol")]
        );
    }

    #[test]
    fn plain_lyrics_have_no_invented_time() {
        let src = "[ar:Surco]\n[Coro]\n¡Hola!\n\nこんにちは";
        assert_eq!(
            parse(src).unwrap(),
            [
                line(-1, "[Coro]"),
                line(-1, "¡Hola!"),
                line(-1, "こんにちは")
            ]
        );
    }

    #[test]
    fn rejects_invalid_or_excessive_input() {
        for input in [
            "",
            "\r\n",
            "[ti:X]\n[00:12]",
            "abc\0",
            "[01:60]f",
            "[0:02.1",
            "[offset:99999999999999]\nx",
            "[99999999999999999999:00.0]x",
        ] {
            assert!(parse(input).is_err(), "{input}");
        }
        assert!(parse(&"a".repeat(MAX_BYTES + 1)).is_err());
        assert!(parse(&"b\n".repeat(MAX_LINES + 1)).is_err());
        assert!(parse(&("[0:01]".repeat(1024) + &"a".repeat(512))).is_err());
    }

    fn stream(comments: &[&[u8]]) -> Cursor<Vec<u8>> {
        let mut writer = PacketWriter::new(Vec::new());
        let mut head = b"OpusHead".to_vec();
        head.extend([1, 2, 0, 0, 128, 187, 0, 0, 0, 0, 0]);
        writer
            .write_packet(head, 1, PacketWriteEndInfo::EndPage, 0)
            .unwrap();
        let mut tags = b"OpusTags".to_vec();
        tags.extend(0_u32.to_le_bytes());
        tags.extend((comments.len() as u32).to_le_bytes());
        for field in comments {
            tags.extend((field.len() as u32).to_le_bytes());
            tags.extend_from_slice(field);
        }
        writer
            .write_packet(tags, 1, PacketWriteEndInfo::EndStream, 0)
            .unwrap();
        Cursor::new(writer.into_inner())
    }

    #[test]
    fn prefers_synced_opus_tags_and_tolerates_invalid_comments() {
        let file = stream(&[
            b"lyrics=\xff",
            b"UNSYNCEDLYRICS=Prueba",
            b"synced_lyrics=[00:03.25]Luz",
        ]);
        assert_eq!(opus_lyrics(file).unwrap(), [line(3250, "Luz")]);
        assert_eq!(
            opus_lyrics(stream(&[b"LYRICS=Prueba"])).unwrap(),
            [line(-1, "Prueba")]
        );
        assert!(opus_lyrics(stream(&[b"TITLE=Sol"])).is_none());
        assert!(opus_lyrics(Cursor::new(b"OggS")).is_none());
    }
}
