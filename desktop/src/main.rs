#![windows_subsystem = "windows"]
#![forbid(unsafe_code)]
use std::{
    io::{BufRead, BufReader},
    os::windows::process::CommandExt,
    process::{Child, Command, Stdio},
    time::Duration,
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

struct Worker(Child);
impl Drop for Worker {
    fn drop(&mut self) {
        drop(self.0.stdin.take());
        for _ in 0..30 {
            if matches!(self.0.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
fn main() {
    let result = tauri::Builder::default()
        .setup(|app| {
            let root = std::env::current_exe()?
                .parent()
                .ok_or("diretório ausente")?
                .to_path_buf();
            let data = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(data.join("logs"))?;
            let lock = std::fs::OpenOptions::new()
                .create(true)
                .truncate(false)
                .write(true)
                .open(data.join("alpha11.lock"))?;
            lock.try_lock()?;
            app.manage(lock);
            let mut worker = Worker(
                Command::new(root.join("tools/node.exe"))
                    .arg(root.join("lab-host.cjs"))
                    .current_dir(&root)
                    .env_remove("NODE_OPTIONS")
                    .env_remove("NODE_PATH")
                    .env("CORTES_APP_DATA", &data)
                    .env("CORTES_VIDEOS_DIR", data.join("videos"))
                    .creation_flags(0x08000000)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .spawn()?,
            );
            let stdout = worker.0.stdout.take().ok_or("canal ausente")?;
            let (send, recv) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let mut lines = BufReader::new(stdout).lines();
                let _ = send.send(lines.next());
                for item in lines {
                    if item.is_err() {
                        break;
                    }
                }
            });
            let line = recv
                .recv_timeout(Duration::from_secs(30))?
                .ok_or("servidor local encerrado")??;
            let (port, init): (u16, String) = serde_json::from_str(&line)?;
            let addr: tauri::Url = format!("http://127.0.0.1:{port}/").parse()?;
            let page = addr.clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(addr))
                .data_directory(data.join("webview"))
                .title("Cortes Automáticos · Laboratório Rust 11")
                .inner_size(1280., 820.)
                .min_inner_size(850., 580.)
                .on_navigation(move |url| url.origin() == page.origin() && url.path() == "/")
                .initialization_script(init)
                .build()?;
            window.on_window_event(move |event| {
                let _keep_alive = &worker;
                if let tauri::WindowEvent::Destroyed = event {
                    let _ = worker.0.id();
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!());
    if let Err(err) = result {
        eprintln!("{err}");
        std::process::exit(1)
    }
}
