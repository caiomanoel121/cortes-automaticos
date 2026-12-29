#![forbid(unsafe_code)]
use std::{
    fs::File,
    io::{self, ErrorKind::InvalidData, Read, Seek, SeekFrom, Write},
};

fn size(x: &[u8]) -> u32 {
    u32::from_le_bytes(x.try_into().unwrap())
}
fn scan(mut f: impl Read + Seek, mut out: impl Write) -> io::Result<()> {
    let bad = || io::Error::new(InvalidData, "expected mono PCM16 WAV at 16 kHz");
    let mut head = [0; 12];
    f.read_exact(&mut head)?;
    if &head[..4] != b"RIFF" || &head[8..] != b"WAVE" {
        return Err(bad());
    }
    let mut valid = false;
    let mut left = loop {
        let mut h = [0; 8];
        f.read_exact(&mut h)?;
        let n = size(&h[4..]) as u64;
        let next = f.stream_position()? + n + n % 2;
        match &h[..4] {
            b"fmt " if n >= 16 => {
                let mut fmt = [0; 16];
                f.read_exact(&mut fmt)?;
                valid = fmt[..4] == [1, 0, 1, 0]
                    && size(&fmt[4..8]) == 16000
                    && fmt[12..] == [2, 0, 16, 0];
            }
            b"data" if valid && n % 2 == 0 => break n,
            _ => (),
        }
        f.seek(SeekFrom::Start(next))?;
    };
    let mut buf = [0; 32000];
    let mut sec = 0;
    write!(out, "[")?;
    while left > 0 {
        let n = left.min(32000) as usize;
        f.read_exact(&mut buf[..n])?;
        left -= n as u64;
        let mut peak = 0_i32;
        let mut sum = 0_u64;
        let mut sub = [0.; 5];
        let k = n / 6400;
        for (j, chunk) in buf[..n].chunks(6400).enumerate() {
            let mut power = 0_u64;
            for x in chunk.as_chunks::<2>().0 {
                let v = i16::from_le_bytes([x[0], x[1]]) as i32;
                peak = peak.max(v.abs());
                power += (v * v) as u64;
            }
            sum += power;
            sub[j] = (power as f64 / 3200.).sqrt() / 32768.;
        }
        let rms = (sum as f64 / (n / 2) as f64).sqrt() / 32768.;
        let avg = sub[..k].iter().sum::<f64>() / k.max(1) as f64;
        let burst =
            (sub[..k].iter().map(|x| (x - avg).powi(2)).sum::<f64>() / k.max(1) as f64).sqrt();
        if sec > 0 {
            write!(out, ",")?
        }
        write!(
            out,
            r#"{{"second":{sec},"rms":{rms},"peak":{},"burst":{burst}}}"#,
            peak as f64 / 32768.
        )?;
        sec += 1;
    }
    writeln!(out, "]")
}
fn main() -> io::Result<()> {
    let file = File::open(std::env::args_os().nth(1).ok_or(InvalidData)?)?;
    let mut writer = io::BufWriter::new(io::stdout().lock());
    scan(file, &mut writer)?;
    writer.flush()
}
#[test]
fn reject_invalid() {
    assert!(scan(io::Cursor::new([0; 44]), io::sink()).is_err());
}
