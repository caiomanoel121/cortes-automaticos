//! Removes speech placed on silence and Whisper repetition loops.
//! Same rules as `cleanTranscript` in video-analysis.js.
use super::{field, number, Result};
use serde_json::{json, Value};

const SILENCE_PEAK: f64 = 0.0005;

struct Audible(Vec<usize>);
impl Audible {
    fn new(peaks: &[Value]) -> Self {
        let mut total = 0;
        let mut sums = vec![0];
        for peak in peaks {
            total += usize::from(peak.as_f64().is_some_and(|p| p >= SILENCE_PEAK));
            sums.push(total);
        }
        Self(sums)
    }
    fn has(&self, row: &Value) -> Result<bool> {
        let first = number(row, "start")?.floor().max(0.) as usize;
        let last = (number(row, "end")?.ceil().max(0.) as usize).min(self.0.len() - 1);
        Ok(last > first && self.0[last] > self.0[first])
    }
    fn keep(&self, rows: &[Value]) -> Result<Vec<Value>> {
        let mut kept = Vec::with_capacity(rows.len());
        for row in rows {
            if self.has(row)? {
                kept.push(row.clone());
            }
        }
        Ok(kept)
    }
}

fn key(row: &Value) -> Result<String> {
    let text: String = field(row, "text")?
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric() || c.is_whitespace())
        .collect();
    Ok(text.split_whitespace().collect::<Vec<_>>().join(" "))
}

type Times = Vec<(f64, f64)>;

/// Six or more short, equal and adjacent phrases become one.
fn loops(rows: &[Value]) -> Result<(Vec<Value>, Times)> {
    let keys = rows.iter().map(key).collect::<Result<Vec<_>>>()?;
    let times = rows
        .iter()
        .map(|r| Ok((number(r, "start")?, number(r, "end")?)))
        .collect::<Result<Vec<_>>>()?;
    let short = |i: usize| times[i].1 - times[i].0 <= 2.5;
    let (mut kept, mut dropped) = (Vec::with_capacity(rows.len()), Vec::new());
    let mut i = 0;
    while i < rows.len() {
        let mut end = i + 1;
        if keys[i].contains(' ') && short(i) {
            while end < rows.len()
                && keys[end] == keys[i]
                && times[end].0 - times[end - 1].1 <= 0.35
                && short(end)
            {
                end += 1;
            }
        }
        if end - i >= 6 {
            kept.push(rows[i].clone());
            dropped.extend_from_slice(&times[i + 1..end]);
        } else {
            kept.extend_from_slice(&rows[i..end]);
        }
        i = end;
    }
    Ok((kept, dropped))
}

/// `captions` is null when captions and phrases are the same list.
pub fn clean(req: &Value) -> Result<Value> {
    let rows = req["segments"].as_array().ok_or("falas ausentes")?;
    let audible = Audible::new(req["peaks"].as_array().ok_or("energia ausente")?);
    let mut segments = audible.keep(rows)?;
    let silence = rows.len() - segments.len();
    let mut captions = match req["captions"].as_array() {
        Some(rows) if silence > 0 => Some(audible.keep(rows)?),
        Some(rows) => Some(rows.clone()),
        None => None,
    };
    let mut repeats = 0;
    if req["loops"] == true {
        let (kept, dropped) = loops(&segments)?;
        repeats = dropped.len();
        if repeats > 0 {
            segments = kept;
            if let Some(rows) = &mut captions {
                let mut left = Vec::with_capacity(rows.len());
                for row in rows.iter() {
                    let (start, end) = (number(row, "start")?, number(row, "end")?);
                    if !dropped.iter().any(|d| start >= d.0 && end <= d.1) {
                        left.push(row.clone());
                    }
                }
                *rows = left;
            }
        }
    }
    Ok(json!({"segments":segments,"captions":captions,"silence":silence,"repeats":repeats}))
}

#[test]
fn drops_silence_and_loops() {
    let row = |s: f64, text: &str| json!({"start":s,"end":s + 1.,"text":text});
    let mut rows: Vec<Value> = (0..6).map(|i| row(i as f64, "Ah, não!")).collect();
    rows.push(row(6., "Fim."));
    rows.push(row(8., "Fantasma"));
    let mut peaks = vec![json!(0.2); 8];
    peaks.extend([json!(0.0001), json!(0.)]);
    let out = clean(&json!({"segments":rows,"captions":null,"peaks":peaks,"loops":true})).unwrap();
    assert_eq!(out["segments"], json!([rows[0], rows[6]]));
    assert_eq!((&out["silence"], &out["repeats"]), (&json!(1), &json!(5)));
    assert!(out["captions"].is_null());
}
