//! Ogg Opus → PCM estéreo de 48 kHz → dispositivo predeterminado de Windows.
//! El hilo de audio es el único propietario del archivo, el decodificador y WinMM.
use ogg::PacketReader;
use opus1::{Channels, OpusDecoder, SampleRate};
use std::{
    collections::VecDeque,
    fs::File,
    io::{BufReader, SeekFrom},
    mem::size_of,
    path::{Path, PathBuf},
    sync::mpsc::{self, RecvTimeoutError},
    thread,
    time::Duration,
};
use windows_sys::Win32::Media::Audio::*;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Transition {
    pub next: PathBuf,
    pub duration_ms: u64,
    pub overlap_ms: u64,
}

pub enum Command {
    Play {
        path: PathBuf,
        position: u64,
        generation: u64,
        transition: Option<Transition>,
    },
    Plan {
        generation: u64,
        current: PathBuf,
        transition: Option<Transition>,
        enabled: bool,
    },
    Pause,
    Seek(u64),
    Stop,
    Volume(f32),
}
#[derive(Debug)]
pub enum AudioEvent {
    Time(u64, u64),
    Crossfade {
        generation: u64,
        from: String,
        id: String,
        position: u64,
    },
    Ended(u64),
    Error(u64, String),
}

pub struct Audio(mpsc::Sender<Command>);

impl Audio {
    pub fn new(notify: impl Fn(AudioEvent) + Send + 'static) -> Self {
        let (tx, rx) = mpsc::channel();
        thread::Builder::new()
            .name("Surco · Opus".into())
            .stack_size(8 * 1024 * 1024)
            .spawn(move || worker(rx, notify))
            .expect("No se pudo iniciar el hilo de audio");
        Self(tx)
    }

    pub fn send(&self, command: Command) {
        let _ = self.0.send(command);
    }
}

type Result<T> = std::result::Result<T, &'static str>;
const BAD_AUDIO: &str = "No se pudo decodificar este archivo Ogg Opus.";
const DEVICE_ERROR: &str = "No se pudo reproducir el audio. Revisa la salida de sonido de Windows.";
const RATE: u32 = 48_000;
const PER_MS: u64 = RATE as u64 / 1000;
// Más de los 80 ms mínimos para que también converjan los predictores SILK.
const PRE_ROLL: u64 = 250 * PER_MS;
const MAX_FRAME: usize = 5760; // Paquete Opus de 120 ms.

struct Source {
    reader: PacketReader<BufReader<File>>,
    serial: u32,
    decoder: OpusDecoder,
    pcm: Vec<i16>,
    target: u64,
    cursor: u64,
    ended: bool,
}

impl Source {
    fn open(path: &Path, ms: u64) -> Result<Self> {
        let file = File::open(path).map_err(|_| "No se pudo abrir el archivo de la canción.")?;
        let mut reader = PacketReader::new(BufReader::new(file));
        let head = reader.read_packet_expected().map_err(|_| BAD_AUDIO)?;
        let h = &head.data;
        if h.len() < 19 || !h.starts_with(b"OpusHead") || !(1..=2).contains(&h[9]) {
            return Err(BAD_AUDIO);
        }
        let tags = reader.read_packet_expected().map_err(|_| BAD_AUDIO)?;
        if !tags.data.starts_with(b"OpusTags") {
            return Err(BAD_AUDIO);
        }
        let mut decoder =
            OpusDecoder::new(SampleRate::Hz48000, Channels::Stereo).map_err(|_| BAD_AUDIO)?;
        decoder.set_gain(i16::from_le_bytes([h[16], h[17]]));
        let skip = u16::from_le_bytes([h[10], h[11]]) as u64;
        let target = ms.saturating_mul(PER_MS).saturating_add(skip);
        let mut source = Self {
            reader,
            serial: head.stream_serial(),
            decoder,
            pcm: vec![0; MAX_FRAME * 2],
            target,
            cursor: 0,
            ended: false,
        };
        source.seek_page()?;
        Ok(source)
    }

    // La granulación de Ogg se refiere al final de la página. Nos situamos
    // antes del destino para dar al decodificador el contexto necesario.
    fn seek_page(&mut self) -> Result<()> {
        let limit = self.target.saturating_sub(PRE_ROLL);
        let mut margin = 2 * RATE as u64;
        if limit <= margin {
            return Ok(());
        }
        while limit > margin {
            if !matches!(
                self.reader.seek_absgp(Some(self.serial), limit - margin),
                Ok(true)
            ) {
                break;
            }
            loop {
                let p = self.reader.read_packet_expected().map_err(|_| BAD_AUDIO)?;
                if p.stream_serial() == self.serial && p.last_in_page() {
                    let end = p.absgp_page();
                    if end > 0 && end <= limit && !p.last_in_stream() {
                        self.cursor = end;
                        return Ok(());
                    }
                    break;
                }
            }
            margin = margin.saturating_mul(2);
        }
        // Archivo muy corto o una sola página con audio.
        self.reader
            .seek_bytes(SeekFrom::Start(0))
            .map_err(|_| BAD_AUDIO)?;
        for _ in 0..2 {
            self.reader.read_packet_expected().map_err(|_| BAD_AUDIO)?;
        }
        Ok(())
    }

    fn next(&mut self, volume: f32) -> Result<Option<Vec<i16>>> {
        while !self.ended {
            let packet = self.reader.read_packet_expected().map_err(|_| BAD_AUDIO)?;
            if packet.stream_serial() != self.serial {
                continue;
            }
            self.ended = packet.last_in_stream();
            let start = self.cursor;
            let frames = self
                .decoder
                .nb_samples(&packet.data)
                .map_err(|_| BAD_AUDIO)?;
            self.cursor += frames as u64;
            if self.cursor <= self.target.saturating_sub(PRE_ROLL) {
                continue;
            }
            let n = self
                .decoder
                .decode_i16(&packet.data, MAX_FRAME, &mut self.pcm)
                .map_err(|_| BAD_AUDIO)?;
            // En la última página, quitar el relleno que añadió el codificador.
            let end = (start + n as u64).min(packet.absgp_page());
            let first = start.max(self.target);
            if end > first {
                let samples = &self.pcm[2 * (first - start) as usize..2 * (end - start) as usize];
                if volume == 1.0 {
                    return Ok(Some(samples.to_vec()));
                }
                return Ok(Some(
                    samples
                        .iter()
                        .map(|&s| (s as f32 * volume).round() as i16)
                        .collect(),
                ));
            }
        }
        Ok(None)
    }
}

// Los paquetes Opus pueden durar entre 2,5 y 120 ms. Cada lector conserva el
// sobrante para poder superponer exactamente los mismos fotogramas estéreo.
const BLOCK: u64 = 20 * PER_MS;
struct Stream {
    source: Source,
    packet: Vec<i16>,
    consumed: usize,
}

impl Stream {
    fn open(path: &Path, ms: u64) -> Result<Box<Self>> {
        let mut source = Source::open(path, ms)?;
        let packet = source.next(1.0)?.ok_or(BAD_AUDIO)?;
        Ok(Box::new(Self {
            source,
            packet,
            consumed: 0,
        }))
    }

    fn read(&mut self, frames: u64) -> Result<Vec<i16>> {
        let size = 2 * frames as usize;
        let mut pcm = Vec::with_capacity(size);
        while pcm.len() < size {
            if self.consumed == self.packet.len() {
                let Some(packet) = self.source.next(1.0)? else {
                    break;
                };
                self.packet = packet;
                self.consumed = 0;
            }
            let end = self.packet.len().min(self.consumed + size - pcm.len());
            pcm.extend_from_slice(&self.packet[self.consumed..end]);
            self.consumed = end;
        }
        Ok(pcm)
    }
}

struct Outgoing {
    stream: Box<Stream>,
    progress: f64,
    remaining: u64,
}

// Curva de potencia constante. Si dos picos coinciden, reducir ambos canales
// por el mismo factor para respetar el balance sin saturar las muestras.
fn blend(input: &mut [i16], tail: &[i16], progress: f64, remaining: u64, volume: f32) {
    let step = (1.0 - progress) / remaining.max(1) as f64;
    let (old_frames, _) = tail.as_chunks::<2>();
    for (i, frame) in input.as_chunks_mut::<2>().0.iter_mut().enumerate() {
        let Some(old) = old_frames.get(i) else {
            frame[0] = (frame[0] as f32 * volume).round() as i16;
            frame[1] = (frame[1] as f32 * volume).round() as i16;
            continue;
        };
        let phase = (progress + step * i as f64) as f32 * std::f32::consts::FRAC_PI_2;
        let (a, b) = phase.sin_cos();
        let left = frame[0] as f32 * a + old[0] as f32 * b;
        let right = frame[1] as f32 * a + old[1] as f32 * b;
        let gain = volume.min(32767.0 / left.abs().max(right.abs()).max(1.0));
        frame[0] = (left * gain).round() as i16;
        frame[1] = (right * gain).round() as i16;
    }
}

struct Mixer {
    head: Box<Stream>,
    path: PathBuf,
    cursor: u64,
    plan: Option<Transition>,
    ready: Option<Box<Stream>>,
    tail: Option<Outgoing>,
}

impl Mixer {
    fn new(path: PathBuf, ms: u64, plan: Option<Transition>) -> Result<Self> {
        Ok(Self {
            head: Stream::open(&path, ms)?,
            path,
            cursor: ms * PER_MS,
            plan,
            ready: None,
            tail: None,
        })
    }

    fn schedule(&mut self, plan: Option<Transition>, enabled: bool) {
        if self.plan != plan {
            self.ready = None;
            self.plan = plan;
        }
        if !enabled {
            if let Some(tail) = &mut self.tail {
                // Completar la rampa en 60 ms evita un clic al desactivarla.
                tail.remaining = tail.remaining.min(60 * PER_MS);
            }
        }
    }

    fn prepare(&mut self) -> Option<(String, String)> {
        let plan = self.plan.as_ref()?;
        let left = (plan.duration_ms * PER_MS).saturating_sub(self.cursor);
        let overlap = plan.overlap_ms * PER_MS;
        if self.ready.is_none() && left <= overlap + 1500 * PER_MS {
            // Validar también el primer paquete antes de tocar la ganancia.
            match Stream::open(&plan.next, 0) {
                Ok(stream) => self.ready = Some(stream),
                Err(_) => {
                    self.plan = None;
                    return None;
                }
            }
        }
        if left > overlap || left == 0 || self.tail.is_some() {
            return None;
        }
        let from = self.path.file_stem()?.to_str()?.to_owned();
        let id = plan.next.file_stem()?.to_str()?.to_owned();
        let incoming = self.ready.take()?;
        let plan = self.plan.take()?;
        self.tail = Some(Outgoing {
            stream: std::mem::replace(&mut self.head, incoming),
            progress: 0.0,
            remaining: left,
        });
        self.cursor = 0;
        self.path = plan.next;
        Some((from, id))
    }

    fn render(&mut self, volume: f32) -> Result<Vec<i16>> {
        let mut frames = BLOCK;
        if let Some(plan) = &self.plan {
            let boundary = plan.duration_ms.saturating_sub(plan.overlap_ms) * PER_MS;
            if self.cursor < boundary {
                frames = frames.min(boundary - self.cursor);
            }
        }
        if let Some(tail) = &self.tail {
            frames = frames.min(tail.remaining);
        }
        let mut pcm = self.head.read(frames)?;
        let n = pcm.len() as u64 / 2;
        self.cursor += n;
        if let Some(tail) = &mut self.tail {
            // Si falla el final de la anterior, la pista nueva sigue sonando.
            let old = tail.stream.read(n).unwrap_or_default();
            blend(&mut pcm, &old, tail.progress, tail.remaining, volume);
            tail.progress += (1.0 - tail.progress) * n as f64 / tail.remaining as f64;
            tail.remaining -= n;
            if tail.remaining == 0 || old.len() < pcm.len() {
                self.tail = None;
            }
        } else if volume != 1.0 {
            for s in &mut pcm {
                *s = (*s as f32 * volume).round() as i16;
            }
        }
        Ok(pcm)
    }
}

const HEADER: u32 = size_of::<WAVEHDR>() as u32;

struct Block {
    header: WAVEHDR,
    samples: Vec<i16>,
}

struct Output {
    handle: HWAVEOUT,
    pending: VecDeque<*mut Block>,
    queued: u64,
    played: u64,
}

impl Output {
    fn open() -> Result<Self> {
        let format = WAVEFORMATEX {
            wFormatTag: WAVE_FORMAT_PCM as u16,
            nChannels: 2,
            nSamplesPerSec: RATE,
            nAvgBytesPerSec: RATE * 4,
            nBlockAlign: 4,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        let mut handle = std::ptr::null_mut();
        // SAFETY: ambos punteros permanecen válidos durante la llamada, sin callback.
        if unsafe { waveOutOpen(&mut handle, WAVE_MAPPER, &format, 0, 0, CALLBACK_NULL) } != 0 {
            return Err(DEVICE_ERROR);
        }
        Ok(Self {
            handle,
            pending: VecDeque::new(),
            queued: 0,
            played: 0,
        })
    }

    fn write(&mut self, mut samples: Vec<i16>) -> Result<()> {
        let frames = samples.len() as u64 / 2;
        let header = WAVEHDR {
            lpData: samples.as_mut_ptr().cast(),
            dwBufferLength: (frames * 4) as u32,
            ..WAVEHDR::default()
        };
        let block = Box::into_raw(Box::new(Block { header, samples }));
        // SAFETY: cabecera y PCM tienen direcciones estables. WinMM conserva la
        // propiedad del bloque preparado hasta que UnprepareHeader lo libere.
        unsafe {
            let hdr = &raw mut (*block).header;
            if waveOutPrepareHeader(self.handle, hdr, HEADER) != 0 {
                drop(Box::from_raw(block));
                return Err(DEVICE_ERROR);
            }
            self.pending.push_back(block);
            if waveOutWrite(self.handle, hdr, HEADER) != 0 {
                return Err(DEVICE_ERROR);
            }
        }
        self.queued += frames;
        Ok(())
    }

    fn collect(&mut self) -> Result<()> {
        while let Some(&block) = self.pending.front() {
            // SAFETY: no accedemos al contenido de un bloque todavía en uso.
            unsafe {
                match waveOutUnprepareHeader(self.handle, &raw mut (*block).header, HEADER) {
                    WAVERR_STILLPLAYING => break,
                    0 => {
                        self.pending.pop_front();
                        let block = Box::from_raw(block);
                        let frames = block.samples.len() as u64 / 2;
                        self.queued -= frames;
                        self.played += frames;
                    }
                    _ => return Err(DEVICE_ERROR),
                }
            }
        }
        Ok(())
    }
}

impl Drop for Output {
    fn drop(&mut self) {
        // SAFETY: reset cancela la cola. Si falla la liberación del controlador
        // conservamos su memoria en lugar de invalidar los punteros en uso.
        unsafe {
            waveOutReset(self.handle);
            for block in self.pending.drain(..) {
                if waveOutUnprepareHeader(self.handle, &raw mut (*block).header, HEADER) == 0 {
                    drop(Box::from_raw(block));
                }
            }
            waveOutClose(self.handle);
        }
    }
}

struct Handoff {
    at: u64,
    from: String,
    id: String,
}

struct Playback {
    mixer: Mixer,
    output: Output,
    handoff: Option<Handoff>,
    anchor: u64,
    base: u64,
    last_ms: u64,
}

impl Playback {
    fn new(path: PathBuf, ms: u64, plan: Option<Transition>) -> Result<Self> {
        Ok(Self {
            mixer: Mixer::new(path, ms, plan)?,
            output: Output::open()?,
            handoff: None,
            anchor: 0,
            base: ms,
            last_ms: ms,
        })
    }

    fn pump(&mut self, volume: f32, generation: u64, notify: &impl Fn(AudioEvent)) -> Result<bool> {
        self.output.collect()?;
        // El reloj sigue al audio consumido por WinMM, no a la lectura por
        // adelantado. Al comenzar la mezcla se cambian portada, letra y tiempo.
        if self
            .handoff
            .as_ref()
            .is_some_and(|h| self.output.played >= h.at)
        {
            let Handoff { at, from, id } = self.handoff.take().unwrap();
            // Atribuir el último bloque antes del fundido a la pista saliente.
            let prior = self.base + (at - self.anchor) / PER_MS;
            if prior > self.last_ms {
                notify(AudioEvent::Time(generation, prior));
            }
            self.base = 0;
            self.anchor = at;
            self.last_ms = (self.output.played - at) / PER_MS;
            notify(AudioEvent::Crossfade {
                generation,
                from,
                id,
                position: self.last_ms,
            });
        }
        let ms = self.base + (self.output.played - self.anchor) / PER_MS;
        if ms - self.last_ms >= 150 {
            self.last_ms = ms;
            notify(AudioEvent::Time(generation, ms));
        }
        while self.output.queued < PER_MS * 100 {
            if let Some((from, id)) = self.mixer.prepare() {
                self.handoff = Some(Handoff {
                    at: self.output.played + self.output.queued,
                    from,
                    id,
                });
            }
            let samples = self.mixer.render(volume)?;
            if samples.is_empty() {
                break;
            }
            self.output.write(samples)?;
        }
        if self.output.queued == 0 && ms > self.last_ms {
            notify(AudioEvent::Time(generation, ms));
        }
        Ok(self.output.queued == 0)
    }
}

fn worker(rx: mpsc::Receiver<Command>, notify: impl Fn(AudioEvent)) {
    let mut active: Option<Playback> = None;
    let mut generation = 0;
    let mut volume = 1.0;
    loop {
        let cmd = if active.is_some() {
            match rx.recv_timeout(Duration::from_millis(10)) {
                Ok(cmd) => Some(cmd),
                Err(RecvTimeoutError::Timeout) => None,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        } else {
            let Ok(cmd) = rx.recv() else { return };
            Some(cmd)
        };
        let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| -> Result<()> {
            match cmd {
                Some(Command::Play {
                    path,
                    position,
                    generation: next,
                    transition,
                }) => {
                    generation = next;
                    active = None;
                    active = Some(Playback::new(path, position, transition)?);
                }
                Some(Command::Plan {
                    generation: g,
                    current,
                    transition,
                    enabled,
                }) => {
                    if let Some(track) = &mut active {
                        if generation == g && track.mixer.path == current {
                            track.mixer.schedule(transition, enabled);
                        }
                    }
                }
                Some(Command::Pause | Command::Stop) => active = None,
                Some(Command::Seek(position)) => {
                    if let Some(old) = active.take() {
                        let path = old.mixer.path.clone();
                        let plan = old.mixer.plan.clone();
                        drop(old);
                        active = Some(Playback::new(path, position, plan)?);
                    }
                }
                Some(Command::Volume(value)) => volume = value.clamp(0.0, 1.0),
                None => {}
            }
            if let Some(track) = active.as_mut() {
                if track.pump(volume, generation, &notify)? {
                    active = None;
                    notify(AudioEvent::Ended(generation));
                }
            }
            Ok(())
        }))
        .unwrap_or(Err(BAD_AUDIO));
        if let Err(message) = outcome {
            active = None;
            notify(AudioEvent::Error(generation, message.to_owned()));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn demo() -> PathBuf {
        Path::new(file!())
            .parent()
            .unwrap()
            .join("../../demo/demo1.opus")
    }

    #[test]
    fn seek_and_end_trim() {
        // demo1 tiene 3 780 967 muestras de granulación final y un pre-skip de 312.
        let frames = 3_780_967 - 312;
        for ms in [77_238, 78_010, 78_762] {
            let mut source = Source::open(&demo(), ms).unwrap();
            let mut count = 0;
            while let Some(samples) = source.next(1.0).unwrap() {
                count += samples.len() as u64 / 2;
            }
            assert_eq!(count, frames - ms * PER_MS);
        }
    }

    #[test]
    fn gain_is_applied_only_to_app_samples() {
        let mut quiet = Source::open(&demo(), 13_409).unwrap();
        let mut loud = Source::open(&demo(), 13_409).unwrap();
        let muted = quiet.next(0.0).unwrap().unwrap();
        let music = loud.next(1.0).unwrap().unwrap();
        assert_eq!(muted.len(), music.len());
        assert!(muted.iter().all(|&sample| sample == 0));
        assert!(music.iter().any(|&sample| sample.abs() > 10));
    }

    #[test]
    fn equal_power_stereo_with_peak_and_volume_control() {
        let mut new = [0, 10000, 0, 10000];
        blend(&mut new, &[10000, 0, 10000, 0], 0.0, 2, 1.0);
        assert_eq!(new, [10000, 0, 7071, 7071]);
        let mut peaks = [30000, -15000];
        let old = peaks;
        blend(&mut peaks, &old, 0.5, 1, 1.0);
        assert_eq!(peaks[0], 32767);
        assert!((i32::from(peaks[1]) + 16384).abs() <= 1);
        blend(&mut peaks, &old, 0.5, 1, 0.0);
        assert_eq!(peaks, [0, 0]);
    }

    fn transition() -> Transition {
        Transition {
            next: demo().with_file_name("demo2.opus"),
            duration_ms: 78763,
            overlap_ms: 1000,
        }
    }

    #[test]
    fn packet_boundaries_do_not_move_the_start_or_repeat_the_intro() {
        let plan = transition();
        let mut mixer = Mixer::new(demo(), 77010, Some(plan.clone())).unwrap();
        let mut prior = Stream::open(&demo(), 77010).unwrap();
        let mut next = Stream::open(&plan.next, 0).unwrap();
        let mut frames = 0;
        let switch = loop {
            if let Some(ids) = mixer.prepare() {
                break ids;
            }
            let pcm = mixer.render(1.).unwrap();
            assert!(!pcm.is_empty());
            let n = pcm.len() as u64 / 2;
            assert_eq!(pcm, prior.read(n).unwrap());
            frames += n;
        };
        assert_eq!(switch, ("demo1".into(), "demo2".into()));
        assert_eq!(frames, 753 * PER_MS);
        let mut both = false;
        while mixer.tail.is_some() {
            assert!(mixer.prepare().is_none());
            let pcm = mixer.render(1.).unwrap();
            let n = pcm.len() as u64 / 2;
            assert!(n > 0);
            let old = prior.read(n).unwrap();
            let new = next.read(n).unwrap();
            both |= pcm != old && pcm != new;
        }
        assert!(both);
        assert_eq!(mixer.cursor, PER_MS * 1000);
        assert_eq!(mixer.render(1.).unwrap(), next.read(BLOCK).unwrap());
    }

    #[test]
    fn changed_queue_and_unavailable_file_keep_the_current_audio() {
        let mut mixer = Mixer::new(demo(), 77650, Some(transition())).unwrap();
        assert!(mixer.prepare().is_none());
        assert!(mixer.ready.is_some());
        mixer.schedule(None, false);
        assert!(mixer.ready.is_none());
        let mut missing = transition();
        missing.next = demo().with_file_name("no-such-track.opus");
        mixer.schedule(Some(missing), true);
        let mut baseline = Stream::open(&demo(), 77650).unwrap();
        loop {
            assert!(mixer.prepare().is_none());
            let pcm = mixer.render(1.).unwrap();
            assert_eq!(pcm, baseline.read(BLOCK).unwrap());
            if pcm.is_empty() {
                break;
            }
        }
    }

    #[test]
    fn disabling_an_active_overlap_releases_the_tail() {
        let mut mixer = Mixer::new(demo(), 77900, Some(transition())).unwrap();
        assert!(mixer.prepare().is_some());
        assert_eq!(mixer.tail.as_ref().unwrap().remaining, 863 * PER_MS);
        mixer.render(0.0).unwrap();
        mixer.schedule(None, false);
        for _ in 0..3 {
            mixer.render(0.0).unwrap();
        }
        assert!(mixer.tail.is_none());
        assert_eq!(mixer.path, transition().next);
        assert_eq!(mixer.cursor, 80 * PER_MS);
    }

    #[test]
    #[ignore = "Necesita una salida de sonido de Windows. Prueba a volumen cero."]
    fn silent_playback() {
        let (tx, events) = mpsc::channel();
        let audio = Audio::new(move |event| {
            let _ = tx.send(event);
        });
        audio.send(Command::Volume(0.0));
        audio.send(Command::Play {
            path: demo(),
            position: 0,
            generation: 1,
            transition: None,
        });
        let next = || events.recv_timeout(Duration::from_secs(3)).unwrap();
        assert!(matches!(next(), AudioEvent::Time(1, _)));
        audio.send(Command::Seek(78_100));
        loop {
            match next() {
                AudioEvent::Time(1, _) => continue,
                AudioEvent::Ended(1) => break,
                e => panic!("{e:?}"),
            }
        }
    }
}
