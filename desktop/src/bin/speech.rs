#![forbid(unsafe_code)]
#[path = "../align.rs"]
mod align;
#[path = "../cleanup.rs"]
mod cleanup;
#[path = "../whisper.rs"]
mod whisper;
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
    let duration = pcm(&mut input)
        .ok()
        .map(|(_, len)| len as f64 / PCM_BYTES_PER_SECOND);
    input.rewind()?;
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
    let plan = duration.filter(|d| *d > 0.).map(plan).transpose()?;
    Ok(json!({"id":id,"hit":hit,"duration":duration,"plan":plan}))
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
const PCM_BYTES_PER_SECOND: f64 = 32_000.;
const BLOCK: f64 = 180.;
const OVERLAP: f64 = 3.;

struct Block {
    start: f64,
    end: f64,
    offset: f64,
    span: f64,
}

fn block(i: u64, duration: f64) -> Result<Block> {
    let start = i as f64 * BLOCK;
    if start >= duration {
        return Err("fora do áudio".into());
    }
    let end = (start + BLOCK).min(duration);
    let offset = (start - OVERLAP).max(0.);
    let span = (end + OVERLAP).min(duration) - offset;
    Ok(Block {
        start,
        end,
        offset,
        span,
    })
}

fn plan(duration: f64) -> Result<Value> {
    // Bound allocation by the maximum size of a RIFF PCM data chunk.
    if !duration.is_finite() || duration <= 0. || duration > u32::MAX as f64 / PCM_BYTES_PER_SECOND
    {
        return Err("duração inválida".into());
    }
    let mut rows = Vec::new();
    for i in 0..(duration / BLOCK).ceil() as u64 {
        let b = block(i, duration)?;
        rows.push(json!({
            "i":i,"start":b.start,"end":b.end,"offset":b.offset,"span":b.span
        }));
    }
    Ok(Value::Array(rows))
}

fn range(i: u64, len: u64) -> Result<(u64, u64)> {
    let b = block(i, len as f64 / PCM_BYTES_PER_SECOND)?;
    let bytes = |seconds: f64| (seconds * PCM_BYTES_PER_SECOND).round() as u64;
    Ok((bytes(b.offset), bytes(b.span)))
}

#[test]
fn plan_boundaries() {
    assert_eq!(plan(180.).unwrap().as_array().unwrap().len(), 1);
    let rows = plan(360.125).unwrap();
    assert_eq!(
        rows[1],
        json!({"i":1,"start":180.0,"end":360.0,"offset":177.0,"span":183.125})
    );
    assert_eq!(
        rows[2],
        json!({"i":2,"start":360.0,"end":360.125,"offset":357.0,"span":3.125})
    );
    let len = 360 * 32000 + 2;
    assert_eq!(range(1, len).unwrap(), (177 * 32000, 183 * 32000 + 2));
    assert_eq!(range(2, len).unwrap(), (357 * 32000, 3 * 32000 + 2));
    assert!(range(u64::MAX, len).is_err());
    for invalid in [0., -1., f64::NAN, f64::INFINITY, f64::MAX] {
        assert!(plan(invalid).is_err());
    }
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
fn seconds(v: &Value) -> Option<f64> {
    if let Some(n) = v.as_f64() {
        return Some(n);
    }
    v.as_str()?.split(':').try_fold(0., |acc, p| {
        Some(acc * 60. + p.replace(',', ".").parse::<f64>().ok()?)
    })
}
fn cues(doc: &Value) -> Result<Vec<Value>> {
    let rows = doc["transcription"]
        .as_array()
        .or_else(|| doc["segments"].as_array())
        .ok_or("formato de transcrição")?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let text = row["text"].as_str().unwrap_or("").trim();
        if text.is_empty() {
            continue;
        }
        let time = |key: &str, alt: &str| {
            seconds(&row["timestamps"][key])
                .or_else(|| seconds(&row[alt]))
                .or_else(|| row["offsets"][key].as_f64().map(|n| n / 1000.))
        };
        let (Some(start), Some(end)) = (time("from", "start"), time("to", "end")) else {
            return Err("tempo ausente".into());
        };
        if !start.is_finite() || !end.is_finite() || start < 0. {
            return Err("tempo inválido".into());
        }
        if end > start {
            out.push(json!({"start":start,"end":end,"text":text}))
        }
    }
    Ok(out)
}
fn transcriptions(req: &Value) -> Result<Value> {
    let paths = req["paths"].as_array().ok_or("arquivos ausentes")?;
    if paths.len() > 4 {
        return Err("lote inválido".into());
    }
    let mut results = vec![];
    for p in paths {
        let bytes = std::fs::read(p.as_str().ok_or("caminho inválido")?)?;
        results.push(cues(&serde_json::from_slice(&bytes)?)?);
    }
    Ok(json!(results))
}
#[test]
fn timestamps() {
    let doc = json!({"transcription":[{"timestamps":{"from":"00:01:00,300","to":"00:01:01.500"},"text":" olá "},{"offsets":{"from":61500,"to":62000},"text":"sim"},{"start":62,"end":62,"text":"x"}]});
    assert_eq!(
        cues(&doc).unwrap(),
        vec![
            json!({"start":60.3,"end":61.5,"text":"olá"}),
            json!({"start":61.5,"end":62.0,"text":"sim"})
        ]
    );
    assert!(cues(&json!({"segments":[{"text":"oi","start":1}]})).is_err());
}
fn number(v: &Value, key: &str) -> Result<f64> {
    v[key].as_f64().ok_or_else(|| "tempo ausente".into())
}

fn ends_sentence(text: &str) -> bool {
    let mut chars = text.chars().rev();
    let last = match chars.next() {
        Some('"' | '\'' | '’' | '”' | ')') => chars.next(),
        other => other,
    };
    matches!(last, Some('.' | '!' | '?' | '…'))
}

fn merge_speech_segments(cues: &[Value]) -> Result<Vec<Value>> {
    let mut merged: Vec<Value> = Vec::new();
    for cue in cues {
        let start = number(cue, "start")?;
        number(cue, "end")?;
        let text = field(cue, "text")?;
        if let Some(last) = merged.last_mut() {
            let previous = field(last, "text")?;
            if start - number(last, "end")? < 0.9
                && previous.split(' ').count() < 24
                && !ends_sentence(previous)
            {
                last["text"] = Value::String(format!("{previous} {text}"));
                last["end"] = cue["end"].clone();
                continue;
            }
        }
        merged.push(cue.clone());
    }
    Ok(merged)
}

fn stitch(req: &Value) -> Result<Value> {
    let batches = req["batches"].as_array().ok_or("blocos ausentes")?;
    let mut cues = Vec::new();
    for batch in batches {
        let rows = batch["cues"].as_array().ok_or("legendas ausentes")?;
        if req["chunked"] != true {
            cues.extend_from_slice(rows);
            continue;
        }
        let duration = number(req, "duration")?;
        let start = number(batch, "start")?;
        let end = number(batch, "end")?;
        let offset = number(batch, "offset")?;
        for row in rows {
            let from = number(row, "start")?;
            let to = number(row, "end")?;
            // Assign each overlapping cue to the half-open block containing its midpoint.
            let midpoint = offset + (from + to) / 2.;
            let from = offset + from;
            let to = duration.min(offset + to);
            if midpoint >= start && midpoint < end && to > from {
                cues.push(json!({"start":from,"end":to,"text":field(row,"text")?}));
            }
        }
    }
    // Whisper can time the same overlap differently in each block.
    cues.sort_by(|a, b| {
        let start = |v: &Value| v["start"].as_f64().unwrap_or(0.);
        start(a).total_cmp(&start(b))
    });
    let mut result = json!({});
    if req["splitWords"] == true {
        result["phrases"] = Value::Array(merge_speech_segments(&cues)?);
    }
    result["cues"] = Value::Array(cues);
    Ok(result)
}

#[test]
fn stitch_orders_cues_across_blocks() {
    let output = stitch(&json!({
        "duration":190,"chunked":true,"splitWords":false,
        "batches":[
            {"start":0,"end":180,"offset":0,"cues":[
                {"start":179.5,"end":180.3,"text":"primeiro"}]},
            {"start":180,"end":190,"offset":177,"cues":[
                {"start":2,"end":5,"text":"segundo"}]}
        ]
    }))
    .unwrap();
    assert_eq!(output["cues"][0]["start"], 179.0);
    assert_eq!(output["cues"][1]["start"], 179.5);
}

#[test]
fn stitch_boundary_and_tail() {
    let output = stitch(&json!({
        "duration":185,"chunked":true,"splitWords":false,
        "batches":[
            {"start":0,"end":180,"offset":0,"cues":[
                {"start":179,"end":181,"text":"duplicate"}]},
            {"start":180,"end":185,"offset":177,"cues":[
                {"start":0,"end":1,"text":"context"},
                {"start":2,"end":4,"text":"boundary"},
                {"start":6,"end":9,"text":"tail"}]}
        ]
    }))
    .unwrap();
    assert_eq!(
        output,
        json!({"cues":[
            {"start":179.0,"end":181.0,"text":"boundary"},
            {"start":183.0,"end":185.0,"text":"tail"}
        ]})
    );
}

#[test]
fn stitch_preserves_words_and_breaks_phrases() {
    let words = json!([
        {"start":0,"end":1,"text":"Olá"},
        {"start":1,"end":2,"text":"mundo!”"},
        {"start":2,"end":3,"text":"Sim"},
        {"start":4,"end":5,"text":"claro"}
    ]);
    let output = stitch(&json!({
        "chunked":false,"splitWords":true,"batches":[{"cues":words}]
    }))
    .unwrap();
    assert_eq!(output["cues"], words);
    assert_eq!(
        output["phrases"],
        json!([
            {"start":0,"end":2,"text":"Olá mundo!”"}, words[2], words[3]
        ])
    );
    let repeated = vec![json!({"start":0,"end":1,"text":"a"}); 25];
    assert_eq!(merge_speech_segments(&repeated).unwrap().len(), 2);
}

fn levels(mut stream: impl Read) -> Result<Vec<f64>> {
    let mut buf = [0u8; 2000];
    let mut out = Vec::new();
    loop {
        let mut pos = 0;
        while pos < buf.len() {
            let n = stream.read(&mut buf[pos..])?;
            if n == 0 {
                break;
            }
            pos += n;
        }
        if pos == 0 {
            break;
        }
        if pos % 2 != 0 {
            return Err("PCM truncado".into());
        }
        let power: f64 = buf[..pos]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|p| f64::from(i16::from_le_bytes(*p)).powi(2))
            .sum();
        out.push((power / (pos / 2) as f64).sqrt() / 32768.);
        if pos < buf.len() {
            break;
        }
    }
    Ok(out)
}
#[test]
fn levels_keep_last_partial_frame() {
    let mut wave = vec![0u8; 2000];
    wave.extend_from_slice(&i16::MIN.to_le_bytes());
    assert_eq!(levels(&wave[..]).unwrap(), vec![0., 1.]);
    assert!(levels(&wave[..2001]).is_err());
}
fn main() -> Result<()> {
    if std::env::args().nth(1).as_deref() == Some("--levels") {
        let result = levels(io::stdin().lock())?;
        serde_json::to_writer(io::stdout(), &result)?;
        return Ok(());
    }
    let work = match std::env::args().nth(1).as_deref() {
        Some("--transcribe") => Some(whisper::work as fn(&Value) -> Result<Value>),
        Some("--align") => Some(align::work as _),
        _ => None,
    };
    if let Some(work) = work {
        return whisper::main(&std::env::args().nth(2).ok_or("pedido ausente")?, work);
    }
    let req: Value = serde_json::from_reader(io::stdin())?;
    let v = if req["action"] == "plan" {
        plan(number(&req, "duration")?)?
    } else if req["action"] == "clean" {
        cleanup::clean(&req)?
    } else if req["action"] == "stitch" {
        stitch(&req)?
    } else if req["action"] == "transcriptions" {
        transcriptions(&req)?
    } else if req["action"] == "slice" {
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
