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
    let ram = (input["ram"].as_f64().unwrap_or(0.) * 0.78 - 1.).max(0.);
    let mut plans = vec![];
    for c in input["catalog"].as_array()? {
        let id = c["id"].as_str()?;
        let reference = id == "qwen3.5:9b";
        if let Some(wanted) = manual {
            if wanted != id {
                continue;
            }
        } else if c["manualOnly"] == true || (!reference && c["installed"] != true) {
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
        if manual.is_none()
            && !reference
            && (!measured || !maximum && score.unwrap_or_default() < 83.)
        {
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
        let limited = need > ram + gpu || (gpu <= 1. && need > ram);
        let full = gpu >= need;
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
        let passed = measured && score.unwrap_or_default() >= 83.;
        let rank = if limited {
            3
        } else if maximum && measured || passed {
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
fn resolve(data: &Value) -> Option<Value> {
    let segments = data["segments"].as_array()?;
    let mut out = vec![];
    let mut seen = std::collections::HashSet::new();
    for item in data["items"].as_array()? {
        let (Some(a), Some(b)) = (item["start_id"].as_u64(), item["end_id"].as_u64()) else {
            continue;
        };
        if a > b || b >= segments.len() as u64 || !seen.insert((a, b)) {
            continue;
        }
        let span = &segments[a as usize..=b as usize];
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
