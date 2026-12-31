//! Bounded decoder for FLAC picture blocks in OpusTags.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::io::Read;

pub(crate) fn number(buf: &mut &[u8], big: bool) -> Option<usize> {
    let mut data = [0; 4];
    buf.read_exact(&mut data).ok()?;
    Some(if big {
        u32::from_be_bytes(data)
    } else {
        u32::from_le_bytes(data)
    } as usize)
}
pub(crate) fn field<'a>(buf: &mut &'a [u8], big: bool) -> Option<&'a [u8]> {
    let len = number(buf, big)?;
    let (out, rest) = buf.split_at_checked(len)?;
    *buf = rest;
    Some(out)
}
pub(crate) fn picture(value: &str) -> Option<Vec<u8>> {
    if value.len() > 6_000_000 {
        return None;
    }
    let raw = STANDARD.decode(value).ok()?;
    let mut b = raw.as_slice();
    number(&mut b, true)?;
    field(&mut b, true)?;
    field(&mut b, true)?;
    b = b.get(16..)?;
    let img = field(&mut b, true)?;
    if !img.starts_with(&[255, 216, 255]) && !img.starts_with(b"\x89PNG\r\n\x1a\n") {
        return None;
    }
    Some(img.to_vec())
}
