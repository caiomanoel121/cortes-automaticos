//! Runs Whisper block by block. The checkpoint format is shared with
//! `resumeChunks` in workflow-support.js, so either side can resume the other.
use super::{block, cues, field, number, slice, stitch, Result};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    fs,
    io::{self, BufRead, BufReader, Read, Write},
    path::{Component, Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::mpsc::{channel, RecvTimeoutError, Sender},
    time::Duration,
};

/// Whisper itself failed. Repeating the work in JavaScript would not help.
#[derive(Debug)]
struct Failed(String);
impl std::fmt::Display for Failed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for Failed {}

/// Never leave Whisper running when this process stops early.
struct Running(Child);
impl Drop for Running {
    fn drop(&mut self) {
        if matches!(self.0.try_wait(), Ok(Some(_))) {
            return;
        }
        // Like stopVideoProcess: end the whole tree, not only the direct child.
        let system = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
        let _ = Command::new(Path::new(&system).join("System32/taskkill.exe"))
            .args(["/PID", &self.0.id().to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn emit(event: Value) -> Result<()> {
    let mut out = io::stdout().lock();
    writeln!(out, "{event}")?;
    out.flush()?;
    Ok(())
}

pub fn main(request: &str, work: fn(&Value) -> Result<Value>) -> Result<()> {
    let req: Value = serde_json::from_slice(&fs::read(request)?)?;
    match work(&req) {
        Ok(result) => {
            fs::write(field(&req, "result")?, serde_json::to_vec(&result)?)?;
            emit(json!({"event":"done"}))
        }
        Err(error) if error.is::<Failed>() => {
            emit(json!({"event":"failed","message":error.to_string()}))
        }
        Err(error) => Err(error),
    }
}

struct Checkpoint<'a> {
    file: Option<&'a Path>,
    signature: &'a str,
    chunks: Vec<Value>,
}
impl<'a> Checkpoint<'a> {
    fn open(file: Option<&'a Path>, signature: &'a str) -> Self {
        let chunks = file
            .and_then(|f| fs::read(f).ok())
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            .filter(|v| v["signature"] == signature)
            .and_then(|mut v| match v["chunks"].take() {
                Value::Array(rows) => Some(rows),
                _ => None,
            })
            .unwrap_or_default();
        Self {
            file,
            signature,
            chunks,
        }
    }
    fn has(&self, i: usize) -> bool {
        self.chunks.get(i).is_some_and(|c| c["cues"].is_array())
    }
    fn save(&mut self, i: usize, value: Value) -> Result<()> {
        if self.chunks.len() <= i {
            self.chunks.resize(i + 1, Value::Null);
        }
        self.chunks[i] = value;
        let Some(file) = self.file else {
            return Ok(());
        };
        if let Some(dir) = file.parent() {
            fs::create_dir_all(dir)?;
        }
        let temp = file.with_extension(format!("{}.tmp", std::process::id()));
        let mut out = fs::File::create(&temp)?;
        out.write_all(&serde_json::to_vec(
            &json!({"signature":self.signature,"chunks":self.chunks}),
        )?)?;
        out.sync_all()?;
        drop(out);
        fs::rename(&temp, file)?;
        Ok(())
    }
}

pub struct Item {
    pub i: usize,
    pub start: f64,
    pub end: f64,
    pub input: PathBuf,
    pub output: PathBuf,
}
impl Item {
    pub fn json(&self) -> PathBuf {
        let mut name = self.output.clone().into_os_string();
        name.push(".json");
        name.into()
    }
}

pub fn work(req: &Value) -> Result<Value> {
    let audio = Path::new(field(req, "audio")?);
    let dir = audio.parent().ok_or("pasta do áudio")?;
    let duration = number(req, "duration")?;
    let total = super::plan(duration)?.as_array().map_or(0, Vec::len);
    let chunked = total > 1;
    let size = req["batch"].as_u64().unwrap_or(1).clamp(1, 4) as usize;
    let mut saved = Checkpoint::open(
        req["checkpoint"].as_str().map(Path::new),
        field(req, "signature")?,
    );
    let ids: Vec<usize> = (0..total).collect();
    for batch in ids.chunks(size) {
        let mut pending = Vec::new();
        for &i in batch.iter().filter(|&&i| !saved.has(i)) {
            let b = block(i as u64, duration)?;
            pending.push(Item {
                i,
                start: b.start,
                end: b.end,
                input: if chunked {
                    dir.join(format!("bloco-{i}.wav"))
                } else {
                    audio.to_path_buf()
                },
                output: dir.join(format!("transcricao-{i}")),
            });
        }
        if !pending.is_empty() {
            for item in &pending {
                remove(&item.json())?;
                if chunked {
                    remove(&item.input)?;
                }
            }
            if chunked {
                let ids: Vec<usize> = pending.iter().map(|item| item.i).collect();
                slice(&json!({"file":audio,"ids":ids}))?;
            }
            let outcome = recognize(req, dir, &pending, duration);
            let backend = outcome.as_ref().ok().copied();
            for item in &pending {
                let rows = read_cues(&item.json());
                match rows {
                    Ok(rows) => saved.save(item.i, json!({"backend":backend,"cues":rows}))?,
                    // Keep every readable block before reporting the original failure.
                    Err(_) if outcome.is_err() => {}
                    Err(_) => {
                        return Err(Failed(format!(
                            "Não consegui ler a transcrição do bloco {}.",
                            item.i + 1
                        ))
                        .into())
                    }
                }
            }
            outcome?;
            if chunked {
                for item in &pending {
                    remove(&item.input)?;
                }
            }
        }
        if let Some(&last) = batch.last() {
            progress(block(last as u64, duration)?.end / duration)?;
        }
    }
    let mut batches = Vec::with_capacity(total);
    let mut backends: Vec<&str> = Vec::new();
    for (i, chunk) in saved.chunks.iter().take(total).enumerate() {
        let b = block(i as u64, duration)?;
        if let Some(name) = chunk["backend"].as_str().filter(|n| !backends.contains(n)) {
            backends.push(name);
        }
        batches.push(json!({"start":b.start,"end":b.end,"offset":b.offset,"cues":chunk["cues"]}));
    }
    let mut result = stitch(&json!({
        "batches":batches,"duration":duration,"chunked":chunked,"splitWords":req["splitWords"]
    }))?;
    result["backend"] = backends.join(" / ").into();
    Ok(result)
}

fn read_cues(file: &Path) -> Result<Vec<Value>> {
    cues(&serde_json::from_slice(&fs::read(file)?)?)
}

fn progress(fraction: f64) -> Result<()> {
    emit(json!({"event":"progress","percent":fraction * 100.}))
}

fn remove(file: &Path) -> Result<()> {
    match fs::remove_file(file) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.into()),
        _ => Ok(()),
    }
}

pub fn recognize(req: &Value, dir: &Path, items: &[Item], duration: f64) -> Result<&'static str> {
    let wants_gpu = req["useGpu"] == true;
    if let Some(exe) = req["gpuExe"].as_str() {
        match run(req, exe, true, dir, items, duration) {
            Ok(seen) => {
                let backend = if seen {
                    "GPU Vulkan"
                } else {
                    "GPU sem confirmação"
                };
                emit(json!({"event":"backend","gpu":true,"confirmed":seen}))?;
                return Ok(backend);
            }
            Err(error) if error.is::<Failed>() => {
                emit(json!({"event":"gpu-failed","message":error.to_string()}))?
            }
            Err(error) => return Err(error),
        }
    }
    emit(json!({"event":"backend","gpu":false,"wanted":wants_gpu}))?;
    run(req, field(req, "cpuExe")?, false, dir, items, duration)?;
    Ok(if wants_gpu {
        "CPU (Vulkan indisponível)"
    } else {
        "CPU"
    })
}

fn arguments(req: &Value, gpu: bool, dir: &Path, items: &[Item]) -> Result<Vec<PathBuf>> {
    let model = Path::new(field(req, "model")?);
    // Some Windows builds of whisper.cpp cannot open Unicode paths passed on
    // the command line. It runs in `dir`, so file names are enough there.
    let plain = |p: &Path| {
        p.to_str()
            .is_some_and(|s| s.bytes().all(|b| (32..127).contains(&b)))
    };
    let short = !plain(model) || !plain(dir);
    let name = |p: &Path| {
        if short {
            p.file_name().map(PathBuf::from).unwrap_or_default()
        } else {
            p.to_path_buf()
        }
    };
    let model_arg = if plain(model) {
        model.to_path_buf()
    } else if let Some(path) = relative(dir, model).filter(|p| plain(p)) {
        path
    } else {
        let staged = dir.join(name(model));
        if !staged.exists() && fs::hard_link(model, &staged).is_err() {
            fs::copy(model, &staged)?;
        }
        name(model)
    };
    let mut args: Vec<PathBuf> = vec!["-m".into(), model_arg];
    for item in items {
        args.extend(["-f".into(), name(&item.input)]);
    }
    for option in req["options"].as_array().ok_or("opções ausentes")? {
        args.push(option.as_str().ok_or("opção inválida")?.into());
    }
    if !gpu {
        args.push("--no-gpu".into());
    }
    for item in items {
        args.extend(["-of".into(), name(&item.output)]);
    }
    Ok(args)
}

fn relative(from: &Path, to: &Path) -> Option<PathBuf> {
    let a: Vec<Component> = from.components().collect();
    let b: Vec<Component> = to.components().collect();
    let common = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    if common == 0 {
        return None;
    }
    let mut path: PathBuf = a[common..].iter().map(|_| "..").collect();
    path.extend(&b[common..]);
    Some(path)
}

fn pump(stream: impl Read + Send + 'static, error: bool, tx: Sender<(bool, String)>) {
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stream);
        let mut line = Vec::new();
        while matches!(reader.read_until(b'\n', &mut line), Ok(n) if n > 0) {
            let text = String::from_utf8_lossy(&line).trim_end().to_string();
            if tx.send((error, text)).is_err() {
                break;
            }
            line.clear();
        }
    });
}

fn percent(line: &str) -> Option<f64> {
    let tail = line.rsplit_once("progress")?.1.trim_start();
    let tail = tail.strip_prefix('=')?.trim_start();
    tail[..tail.find('%')?].parse().ok()
}

fn on_vulkan(line: &str) -> bool {
    let line = line.to_ascii_lowercase();
    line.split_once("whisper_backend_init_gpu: using vulkan")
        .is_some_and(|(_, tail)| {
            tail.trim_start_matches(|c: char| c.is_ascii_digit())
                .starts_with(" backend")
        })
}

/// Outside the Windows file cache, Whisper took over a minute to load a model that the
/// disk delivers in three seconds. Reading it in large blocks fills that cache first.
fn read_ahead(model: &Path) -> io::Result<u64> {
    let mut file = fs::File::open(model)?;
    let mut block = vec![0; 8 * 1024 * 1024];
    let mut total = 0;
    loop {
        match file.read(&mut block)? {
            0 => return Ok(total),
            n => total += n as u64,
        }
    }
}

fn run(
    req: &Value,
    exe: &str,
    gpu: bool,
    dir: &Path,
    items: &[Item],
    duration: f64,
) -> Result<bool> {
    let model = PathBuf::from(field(req, "model")?);
    let (sender, loaded) = channel::<()>();
    let mut loading = Some(sender);
    std::thread::spawn(move || {
        // Windows may empty the cache halfway through, so repeat until the model is loaded.
        // Whisper reports a missing or unreadable model itself.
        while read_ahead(&model).is_ok()
            && loaded.recv_timeout(Duration::from_secs(1)) == Err(RecvTimeoutError::Timeout)
        {
        }
    });
    let child = Command::new(exe)
        .args(arguments(req, gpu, dir, items)?)
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| Failed(format!("Não consegui iniciar o Whisper. {e}")))?;
    let mut child = Running(child);
    let (tx, rx) = channel();
    pump(child.0.stdout.take().ok_or("saída")?, false, tx.clone());
    pump(child.0.stderr.take().ok_or("erros")?, true, tx);
    let idle =
        Duration::from_secs(
            req["idleSeconds"]
                .as_u64()
                .unwrap_or(if gpu { 240 } else { 600 }),
        );
    let mut recent: VecDeque<String> = VecDeque::new();
    let (mut seen, mut finished) = (false, 0);
    loop {
        let (error, line) = match rx.recv_timeout(idle) {
            Ok(message) => message,
            Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => {
                return Err(Failed("Tempo limite do Whisper sem resposta. Tente novamente com menos trechos e envie o log em Notificações.".into()).into())
            }
        };
        seen |= on_vulkan(&line);
        if line.contains("model size") {
            loading.take();
        }
        if line
            .to_ascii_lowercase()
            .contains("output_json: saving output to")
        {
            finished = (finished + 1).min(items.len() - 1);
        }
        if let Some(p) = percent(&line) {
            let item = &items[finished];
            progress((item.start + (item.end - item.start) * p / 100.) / duration)?;
        }
        if error {
            if recent.len() == 4 {
                recent.pop_front();
            }
            recent.push_back(line);
        }
    }
    let status = child.0.wait()?;
    if status.success() {
        return Ok(seen);
    }
    let code = match status.code() {
        Some(n) if !(0..=255).contains(&n) => format!("0x{:X}", n as u32),
        Some(n) => n.to_string(),
        None => "desconhecido".into(),
    };
    let text: Vec<String> = recent.into();
    let text: String = text.join(" ").chars().take(575).collect();
    Err(Failed(format!("{text} Código de saída: {code}.").trim().into()).into())
}

#[test]
fn reads_the_whole_model_ahead() {
    let file = std::env::temp_dir().join(format!("cortes-modelo-{}", std::process::id()));
    fs::write(&file, vec![7; 9 * 1024 * 1024]).unwrap();
    let read = read_ahead(&file);
    fs::remove_file(&file).unwrap();
    assert_eq!(read.unwrap(), 9 * 1024 * 1024);
    assert!(read_ahead(&file).is_err());
}

#[test]
fn reads_whisper_lines() {
    assert_eq!(
        percent("whisper_print_progress_callback: progress =  35%"),
        Some(35.)
    );
    assert_eq!(percent("progress = ?%"), None);
    assert!(on_vulkan("whisper_backend_init_gpu: using Vulkan0 backend"));
    assert!(!on_vulkan("whisper_backend_init_gpu: no GPU found"));
}

#[test]
fn relative_model_path() {
    let path = relative(
        Path::new("C:/a/ção/job"),
        Path::new("C:/a/ção/models/m.bin"),
    )
    .unwrap();
    assert_eq!(path, Path::new("../models/m.bin"));
    assert!(relative(Path::new("C:/a"), Path::new("D:/m.bin")).is_none());
}

#[test]
fn checkpoint_requires_same_signature() {
    let dir = std::env::temp_dir().join(format!("cortes-ponto-{}", std::process::id()));
    let file = dir.join("p.json");
    let mut first = Checkpoint::open(Some(&file), "a");
    first.save(1, json!({"backend":"CPU","cues":[]})).unwrap();
    let same = Checkpoint::open(Some(&file), "a");
    assert!(same.has(1) && !same.has(0) && !same.has(2));
    assert!(!Checkpoint::open(Some(&file), "b").has(1));
    fs::remove_dir_all(dir).unwrap();
}
