#![forbid(unsafe_code)]
use serde_json::{json, Value};
use std::io;
fn choose(input: &Value) -> Option<Value> {
    let manual = input["manual"].as_str();
    let maximum = input["mode"] == "maximum";
    let gpu = if input["cpuOnly"] == true {
        0.
    } else {
        input["vram"].as_f64().unwrap_or(0.) * 0.92
    };
    // A CPU plan cannot use a small GPU allocation as extra system RAM.
    let gpu = if gpu > 1. { gpu } else { 0. };
    let ram = (input["ram"].as_f64().unwrap_or(0.) * 0.78 - 1.).max(0.);
    let mut plans = vec![];
    for c in input["catalog"].as_array()? {
        let id = c["id"].as_str()?;
        let reference = id == "qwen3.5:9b";
        if let Some(wanted) = manual {
            if wanted != id {
                continue;
            }
        } else if c["manualOnly"] == true
            || id.starts_with("qwen3.5:4b")
            || (!reference && c["installed"] != true)
        {
            continue;
        }
        if !matches!(
            c["quant"].as_str()?,
            "Q4_K_M" | "Q5_K_M" | "Q6_K" | "Q8_0" | "FP16"
        ) {
            continue;
        }
        let perf = &c["perf"];
        let score = perf["score"]
            .as_f64()
            .filter(|n| *n >= 0. && *n <= 100. && perf["cases"].as_u64().unwrap_or(0) >= 6);
        let prompt = perf["promptRate"].as_f64().unwrap_or(0.);
        let generation = perf["rate"].as_f64().unwrap_or(0.);
        let measured = score.is_some() && prompt > 0. && generation > 0.;
        let passed = measured && score.unwrap_or_default() >= 83.;
        if manual.is_none() && !reference && !passed {
            continue;
        }
        let weights = c["bytes"].as_f64()? / 1073741824.;
        let context = if input["context"].as_u64().is_some() {
            input["context"].as_u64()?
        } else if maximum && weights + 2.5 < gpu {
            16384
        } else {
            8192
        };
        let need = weights + 0.65 + (context as f64 / 8192.) * 0.55 * (weights / 6.).sqrt();
        let limited = need > ram + gpu;
        let full = gpu > 0. && gpu >= need;
        let offload = if full {
            "GPU integral preferencial"
        } else if gpu > 1. {
            "Híbrido CPU/GPU"
        } else {
            "CPU"
        };
        let backend = if gpu <= 1. {
            "CPU"
        } else {
            input["backend"].as_str().unwrap_or("Ollama automático")
        };
        let mut seconds = if measured {
            perf["loadMs"].as_f64().unwrap_or_default() / 1000.
                + input["promptTokens"].as_f64().unwrap_or(8192.) / prompt
                + input["outputTokens"].as_f64().unwrap_or(512.) / generation
        } else {
            f64::INFINITY
        };
        if measured && !full {
            let spill = (need - gpu).max(0.);
            let copy = input["copyMBs"].as_f64().unwrap_or(0.);
            let cpu = input["cpuMops"].as_f64().unwrap_or(0.);
            if copy > 0. && cpu > 0. {
                let tokens = input["outputTokens"].as_f64().unwrap_or(512.);
                seconds = seconds.max(spill * 1024. * tokens / copy + tokens / cpu);
            }
        }
        let rank = if limited {
            3
        } else if passed {
            0
        } else if reference {
            1
        } else {
            2
        };
        let quality = if maximum {
            -score.unwrap_or_default()
        } else {
            0.
        };
        let reason = if limited {
            "Memória livre insuficiente com margem de segurança. Feche outros programas ou selecione outra configuração."
        } else if manual.is_some() {
            "Seleção manual. A memória indicada é uma estimativa."
        } else if !measured {
            "Referência 9B. A comparação semântica local ainda está pendente."
        } else if !passed {
            "Abaixo do limiar experimental. Revise os cortes antes de exportar."
        } else if maximum {
            "Maior pontuação local entre as opções medidas que cabem na memória."
        } else {
            "Menor tempo estimado entre as opções aprovadas no teste local."
        };
        plans.push(((rank,quality,seconds),json!({"model":id,"quant":c["quant"],"memoryGB":(need*10.).ceil()/10.,"context":context,"backend":backend,"offload":offload,"limited":limited,"score":score,"reason":reason,"estimatedSelectionSeconds":if measured{Some(seconds.round())}else{None}})));
    }
    plans
        .into_iter()
        .min_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal))
        .map(|v| v.1)
}
fn line(segment: &Value) -> &str {
    segment[2].as_str().unwrap_or_default().trim()
}

fn terminal(text: &str) -> Option<char> {
    text.trim_end_matches(['"', '\'', '”', ')'])
        .chars()
        .next_back()
}

fn complete(text: &str) -> bool {
    matches!(terminal(text), Some('.' | '!' | '?' | '…'))
}

fn adjacent(left: &Value, right: &Value) -> bool {
    let (Some(end), Some(start)) = (left[1].as_f64(), right[0].as_f64()) else {
        return false;
    };
    !line(left).is_empty() && !line(right).is_empty() && (-0.25..=1.2).contains(&(start - end))
}

// Match the ASCII word boundaries used by the editorial patterns.
fn boundary(c: char) -> bool {
    !c.is_ascii_alphanumeric() && c != '_'
}

fn continues(left: &Value, right: &Value) -> bool {
    let text = line(left);
    if !adjacent(left, right) || complete(text) {
        return false;
    }
    text.ends_with([',', ';', ':'])
        || line(right).starts_with(char::is_lowercase)
        || matches!(
            text.rsplit(boundary)
                .next()
                .unwrap_or_default()
                .to_ascii_lowercase()
                .as_str(),
            "porque" | "mas" | "quando" | "se" | "que" | "e"
        )
}

fn answer(text: &str) -> bool {
    let lower = text.to_lowercase();
    [
        "sim",
        "não",
        "eu",
        "porque",
        "por isso",
        "na verdade",
        "foi",
        "claro",
    ]
    .iter()
    .any(|prefix| {
        lower
            .strip_prefix(*prefix)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(boundary))
    })
}

// Only expand to nearby sentence boundaries. Keep unpunctuated streams unchanged.
fn refine(segments: &[Value], first: usize, last: usize) -> (usize, usize) {
    let mut start = first;
    let mut end = last;
    while start > first.saturating_sub(2) && continues(&segments[start - 1], &segments[start]) {
        start -= 1;
    }
    if start > 0
        && adjacent(&segments[start - 1], &segments[start])
        && !complete(line(&segments[start - 1]))
    {
        start = first;
    }
    if start > 0
        && adjacent(&segments[start - 1], &segments[start])
        && terminal(line(&segments[start - 1])) == Some('?')
        && terminal(line(&segments[start])) != Some('?')
        && answer(line(&segments[start]))
    {
        start -= 1;
    }
    while end - last < 2
        && end + 1 < segments.len()
        && continues(&segments[end], &segments[end + 1])
    {
        end += 1;
    }
    if !complete(line(&segments[end])) {
        end = last;
    }
    (start, end)
}

fn resolve(data: &Value) -> Option<Value> {
    let segments = data["segments"].as_array()?;
    let mut out = vec![];
    let mut seen = std::collections::HashSet::new();
    for item in data["items"].as_array()? {
        let (Some(a), Some(b)) = (item["start_id"].as_u64(), item["end_id"].as_u64()) else {
            continue;
        };
        if a > b || b >= segments.len() as u64 {
            continue;
        }
        let (a, b) = refine(segments, a as usize, b as usize);
        if !seen.insert((a, b)) {
            continue;
        }
        let span = &segments[a..=b];
        let mut last = -1.;
        let mut valid = true;
        for pair in span {
            let (Some(start), Some(end)) = (pair[0].as_f64(), pair[1].as_f64()) else {
                valid = false;
                break;
            };
            if start < 0. || start < last || end <= start {
                valid = false;
                break;
            }
            last = start;
        }
        if valid {
            let mut candidate = item.clone();
            candidate["start_id"] = json!(a);
            candidate["end_id"] = json!(b);
            candidate["start"] = span.first()?[0].clone();
            candidate["end"] = span.last()?[1].clone();
            out.push(candidate);
        }
    }
    Some(Value::Array(out))
}
#[test]
fn timeline() {
    let q = json!({"segments":[[0,7],[7,22]],"items":[{"start_id":0,"end_id":1,"start":999},{"start_id":1,"end_id":0},{"start_id":0,"end_id":2},{"start_id":0,"end_id":1}]});
    let clips = resolve(&q).unwrap();
    assert_eq!(clips.as_array().unwrap().len(), 1);
    assert_eq!(clips[0]["start"], 0);
    assert_eq!(clips[0]["end"], 22);
}
#[test]
fn expands_and_deduplicates_answers_before_resolving_times() {
    let q = json!({
        "segments": [[0,2,"Você saiu?”"], [2,4,"Não, fiquei porque"],
                     [4,6,"a ponte caiu."], [6,8,"E amanhã?"]],
        "items": [{"start_id":1,"end_id":1}, {"start_id":2,"end_id":2}]
    });
    assert_eq!(
        resolve(&q).unwrap(),
        json!([{"start_id":0,"end_id":2,"start":0,"end":6}])
    );
}

#[test]
fn respects_pauses_questions_and_word_boundaries() {
    let lines = json!([
        [0, 0.5, "Tudo certo?"],
        [2, 4, "Eu corro."],
        [4, 6, "Eu posso?"],
        [6, 8, "Foi ontem?"],
        [8, 10, "Simples assim."]
    ]);
    for index in [1, 3, 4] {
        assert_eq!(
            refine(lines.as_array().unwrap(), index, index),
            (index, index)
        );
    }
}

#[test]
fn leaves_unfinished_or_distant_sentences_alone() {
    let lines = json!([
        [0, 2, "essa"],
        [2, 4, "foi"],
        [4, 6, "a"],
        [6, 8, "última"],
        [8, 10, "vez"]
    ]);
    let lines = lines.as_array().unwrap();
    assert_eq!(refine(lines, 3, 3), (3, 3));
    assert_eq!(refine(lines, 0, 0), (0, 0));
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let data: Value = serde_json::from_reader(io::stdin())?;
    println!(
        "{}",
        (if data["segments"].is_array() {
            resolve(&data)
        } else {
            choose(&data)
        })
        .ok_or("nenhuma opção validada")?
    );
    Ok(())
}
#[test]
fn decisions() {
    let mut q = json!({"ram":22,"vram":8,"catalog":[]});
    for (id, n, score, rate) in [
        ("qwen3.5:4b", 4, 100, 99),
        ("qwen3.5:9b", 6, 83, 15),
        ("qwen3.5:35b-a3b", 20, 100, 5),
    ] {
        q["catalog"].as_array_mut().unwrap().push(json!({"id":id,"bytes":n as u64*1073741824,"quant":"Q4_K_M","installed":true,"manualOnly":n==4,"perf":{"score":score,"cases":6,"promptRate":150,"rate":rate}}));
    }
    assert_eq!(choose(&q).unwrap()["model"], "qwen3.5:9b");
    q["mode"] = json!("maximum");
    assert_eq!(choose(&q).unwrap()["model"], "qwen3.5:35b-a3b");
    q["ram"] = json!(6);
    assert_eq!(choose(&q).unwrap()["model"], "qwen3.5:9b");
    q["manual"] = json!("qwen3.5:35b-a3b");
    assert_eq!(choose(&q).unwrap()["limited"], true);
    q["manual"] = json!("qwen3.5:4b");
    assert_eq!(choose(&q).unwrap()["model"], "qwen3.5:4b");
}

#[test]
fn automatic_selection_requires_passing_results_and_respects_cpu_memory() {
    let mut q = json!({"ram":22,"vram":8,"mode":"maximum","catalog":[
        {"id":"qwen3.5:9b","bytes":6442450944_u64,"quant":"Q4_K_M"},
        {"id":"qwen3.5:35b-a3b","bytes":21474836480_u64,"quant":"Q4_K_M","installed":true,
         "perf":{"score":67,"cases":6,"promptRate":150,"rate":15}},
        {"id":"qwen3.5:4b-q8_0","bytes":5157983852_u64,"quant":"Q8_0","installed":true,
         "perf":{"score":100,"cases":6,"promptRate":150,"rate":15}}
    ]});
    assert_eq!(choose(&q).unwrap()["model"], "qwen3.5:9b");
    q["cpuOnly"] = json!(true);
    q["ram"] = json!(9);
    let plan = choose(&q).unwrap();
    assert_eq!(plan["backend"], "CPU");
    assert_eq!(plan["limited"], true);
}
