//! Word times for the captions of the exported clips.
//! Same rules as `clipWords` in subtitle-tools.js.
use super::{
    cues, field, number,
    whisper::{recognize, Item},
    Result,
};
use serde_json::{json, Value};
use std::{fs, path::Path};

fn row(text: &str, start: f64, end: f64) -> Value {
    json!({"text":text,"start":start,"end":end})
}

/// Start of each word, when every one has a usable DTW time.
fn starts(tokens: &Value, words: usize) -> Option<Vec<f64>> {
    let mut out: Vec<f64> = Vec::with_capacity(words);
    for token in tokens.as_array()? {
        let text = token["text"].as_str()?;
        if text.starts_with("[_") {
            continue;
        }
        if text.starts_with(char::is_whitespace) || out.is_empty() {
            out.push(token["t_dtw"].as_f64()? / 100.);
        }
    }
    let ordered = out
        .iter()
        .enumerate()
        .all(|(i, &t)| t >= if i > 0 { out[i - 1] } else { 0. });
    (out.len() == words && ordered).then_some(out)
}

/// `until` is when the next phrase begins.
fn phrase_words(
    cue: &Value,
    starts: Option<&[f64]>,
    [from, to, after, until]: [f64; 4],
) -> Result<Vec<Value>> {
    let parts: Vec<&str> = field(cue, "text")?.split_whitespace().collect();
    let count = parts.len();
    let mut out = Vec::with_capacity(count);
    if let Some(starts) = starts {
        let begin = from.max(after);
        let minimum = ((to - begin) / (count * 2) as f64).min(0.065);
        if minimum <= 0. {
            return Ok(out);
        }
        let mut cursor = begin;
        for (i, text) in parts.iter().enumerate() {
            let latest = to - (count - i - 1) as f64 * minimum;
            let start = cursor.max((from + starts[i]).min(latest - minimum));
            let next = starts.get(i + 1).map_or(until, |t| from + t);
            // A caption leaves the screen during a pause.
            let end = (start + minimum).max(latest.min(next).min(start + 1.5));
            cursor = end;
            out.push(row(text, start, end));
        }
        return Ok(out);
    }
    let weights: Vec<f64> = parts
        .iter()
        .map(|part| {
            let letters = part.chars().filter(|c| c.is_alphanumeric());
            letters.map(char::len_utf16).sum::<usize>().max(1) as f64
        })
        .collect();
    let total: f64 = weights.iter().sum();
    let start = (from + number(cue, "start")?).max(after);
    let end = to
        .min(from + number(cue, "end")?)
        .min(start + (count as f64 * 0.85).max(1.5));
    if end <= start {
        return Ok(out);
    }
    let mut cursor = start;
    for (i, text) in parts.iter().enumerate() {
        let next = if i + 1 == count {
            end
        } else {
            cursor + (end - start) * weights[i] / total
        };
        out.push(row(text, cursor, next));
        cursor = next;
    }
    Ok(out)
}

fn clip_words(doc: &Value, from: f64, to: f64) -> Result<Vec<Value>> {
    let mut phrases = Vec::new();
    for phrase in doc["transcription"]
        .as_array()
        .ok_or("formato de transcrição")?
    {
        for cue in cues(&json!({"transcription":[phrase]}))? {
            let count = field(&cue, "text")?.split_whitespace().count();
            let starts = starts(&phrase["tokens"], count);
            phrases.push((cue, starts));
        }
    }
    let mut words: Vec<Value> = Vec::new();
    for (i, (cue, starts)) in phrases.iter().enumerate() {
        let after = words.last().map_or(Ok(from), |w| number(w, "end"))?;
        // Without this limit the last word would hold back the whole next phrase.
        let until = match phrases.get(i + 1) {
            Some((_, Some(next))) => from + next[0],
            Some((next, None)) => from + number(next, "start")?,
            None => to,
        };
        words.extend(phrase_words(
            cue,
            starts.as_deref(),
            [from, to, after, until],
        )?);
    }
    Ok(words)
}

/// One Whisper run for all clips, so the model loads once.
pub fn work(req: &Value) -> Result<Value> {
    let clips = req["clips"].as_array().ok_or("cortes ausentes")?;
    if clips.is_empty() || clips.len() > 4 {
        return Err("lote inválido".into());
    }
    let mut items = Vec::with_capacity(clips.len());
    let mut total = 0.;
    for (i, clip) in clips.iter().enumerate() {
        let length = number(clip, "to")? - number(clip, "from")?;
        items.push(Item {
            i,
            start: total,
            end: total + length,
            input: field(clip, "input")?.into(),
            output: field(clip, "output")?.into(),
        });
        total += length;
    }
    let backend = recognize(req, Path::new(field(req, "dir")?), &items, total)?;
    let mut out = Vec::with_capacity(clips.len());
    for (item, clip) in items.iter().zip(clips) {
        // Whisper may split one letter between two tokens, which is not valid UTF-8.
        let bytes = fs::read(item.json())?;
        let doc = serde_json::from_str(&String::from_utf8_lossy(&bytes))?;
        out.push(clip_words(
            &doc,
            number(clip, "from")?,
            number(clip, "to")?,
        )?);
    }
    Ok(json!({"clips":out,"backend":backend}))
}

#[test]
fn words_follow_the_voice() {
    let doc = json!({"transcription":[{"offsets":{"from":0,"to":10000},"text":" Mas isso.","tokens":[
        {"text":"[_BEG_]","t_dtw":-1},{"text":" Mas","t_dtw":50},{"text":" is","t_dtw":600},{"text":"so.","t_dtw":620}]}]});
    let words = clip_words(&doc, 100., 110.).unwrap();
    assert_eq!(words, [row("Mas", 100.5, 102.), row("isso.", 106., 107.5)]);
}
