#![forbid(unsafe_code)]
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom, Write},
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn field<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v[key].as_str().ok_or_else(|| "campo ausente".into())
}
fn cache(req: &Value) -> Result<Value> {
    let db = Connection::open(Path::new(field(req, "dir")?).join("speech-v1.sqlite"))?;
    db.busy_timeout(std::time::Duration::from_millis(800))?;
    db.execute_batch("CREATE TABLE IF NOT EXISTS speech(id TEXT PRIMARY KEY,ts INTEGER NOT NULL,data TEXT NOT NULL)")?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as i64;
    db.execute("DELETE FROM speech WHERE ts < ?", [now - 604800000])?;
    if req["action"] == "save" {
        let data = serde_json::to_string(&req["entry"])?;
        if data.len() < 8 * 1024 * 1024 {
            let tx = db.unchecked_transaction()?;
            tx.execute(
                "INSERT OR REPLACE INTO speech VALUES(?,?,?)",
                params![field(req, "id")?, now, data],
            )?;
            tx.execute("DELETE FROM speech WHERE id IN (SELECT id FROM speech ORDER BY ts DESC,rowid DESC LIMIT -1 OFFSET 16)",[])?;
            tx.commit()?;
        }
        return Ok(json!({}));
    }
    let mut hash = Sha256::new();
    hash.update(field(req, "prefix")?.as_bytes());
    let mut input = File::open(field(req, "file")?)?;
    let mut buf = vec![0; 1024 * 1024];
    loop {
        let n = input.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    let id = format!("{:x}", hash.finalize());
    let row: Option<String> = db
        .query_row(
            "SELECT data FROM speech WHERE id=? AND length(data)<8388608",
            [&id],
            |r| r.get(0),
        )
        .optional()?;
    let hit = row.and_then(|s| serde_json::from_str::<Value>(&s).ok());
    Ok(json!({"id":id,"hit":hit}))
}
fn pcm(f: &mut File) -> Result<(u64, u64)> {
    let mut head = [0u8; 12];
    f.read_exact(&mut head)?;
    if &head[..4] != b"RIFF" || &head[8..] != b"WAVE" {
        return Err("WAV inválido".into());
    }
    let mut valid = false;
    loop {
        let mut h = [0u8; 8];
        f.read_exact(&mut h)?;
        let n = u32::from_le_bytes(h[4..].try_into()?) as u64;
        let offset = f.stream_position()?;
        if &h[..4] == b"fmt " && n >= 16 {
            let mut fmt = [0u8; 16];
            f.read_exact(&mut fmt)?;
            valid = fmt == [1, 0, 1, 0, 128, 62, 0, 0, 0, 125, 0, 0, 2, 0, 16, 0];
        } else if &h[..4] == b"data" && valid && n % 2 == 0 && offset + n <= f.metadata()?.len() {
            return Ok((offset, n));
        }
        f.seek(SeekFrom::Start(offset + n + n % 2))?;
    }
}
fn header(n: u32) -> Vec<u8> {
    let mut b = b"RIFF".to_vec();
    b.extend((36 + n).to_le_bytes());
    b.extend(b"WAVEfmt ");
    b.extend([
        16, 0, 0, 0, 1, 0, 1, 0, 128, 62, 0, 0, 0, 125, 0, 0, 2, 0, 16, 0,
    ]);
    b.extend(b"data");
    b.extend(n.to_le_bytes());
    b
}
fn range(i: u64, len: u64) -> Result<(u64, u64)> {
    let start = i.checked_mul(180 * 32000).ok_or("bloco")?;
    if start >= len {
        return Err("fora do áudio".into());
    }
    let offset = start.saturating_sub(3 * 32000);
    Ok((offset, (start + 183 * 32000).min(len) - offset))
}
fn slice(req: &Value) -> Result<Value> {
    let input = Path::new(field(req, "file")?);
    let mut f = File::open(input)?;
    let (base, len) = pcm(&mut f)?;
    let ids = req["ids"].as_array().ok_or("ids")?;
    if ids.len() > 4 {
        return Err("lote inválido".into());
    }
    for id in ids {
        let i = id.as_u64().ok_or("id")?;
        let (offset, n) = range(i, len)?;
        f.seek(SeekFrom::Start(base + offset))?;
        let dest = input.with_file_name(format!("bloco-{i}.wav"));
        let mut out = File::create_new(dest)?;
        out.write_all(&header(n as u32))?;
        if io::copy(&mut (&mut f).take(n), &mut out)? != n {
            return Err("leitura parcial".into());
        }
    }
    Ok(json!({"count":ids.len()}))
}
fn main() -> Result<()> {
    let req: Value = serde_json::from_reader(io::stdin())?;
    let v = if req["action"] == "slice" {
        slice(&req)?
    } else {
        cache(&req)?
    };
    serde_json::to_writer(io::stdout(), &v)?;
    Ok(())
}
#[test]
fn edges() {
    assert_eq!(header(20).len(), 44);
    assert_eq!(range(0, 400 * 32000).unwrap(), (0, 183 * 32000));
    assert_eq!(range(1, 400 * 32000).unwrap(), (177 * 32000, 186 * 32000));
    assert_eq!(range(2, 400 * 32000).unwrap(), (357 * 32000, 43 * 32000));
    assert!(range(3, 400 * 32000).is_err());
}
