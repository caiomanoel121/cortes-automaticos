# Alpha 12
Consulte AUDITORIA-ALPHA12.md, AUDITORIA-ALPHA11.md, AUDITORIA-ALPHA10.md, .ai/TASKS.json e .ai/CONTRACTS.md. Não publicar sem aprovação. Tauri ainda requer Node. Compilar motor e desktop em release, preparar face-assets, executar scripts/stage-lab.cjs release e depois desktop/lab.nsi. Se os atalhos de cargo ou rustfmt falharem, usar os executáveis da pasta toolchains. O laboratório requer speech.exe para transcrição e selector.exe para ajustar os limites editoriais. Preservar o projeto e a seleção manual de modelo.

A transcrição em blocos roda em desktop/src/whisper.rs, com volta ao JavaScript. A limpeza da transcrição roda em desktop/src/cleanup.rs. O Qwen é lido sem mmap quando há RAM, e as legendas dos cortes usam tempos DTW do Whisper. O alinhamento delas roda em desktop/src/align.rs, em lote e com volta ao JavaScript. A seleção local usa temperatura 0 para repetir a mesma escolha.

O repositório Git comum fica em Desktop/chatgpt/cortes-repo desde 2026-12-29. A pasta antiga cortes-fix-01a2ba2b, em TEMP, não deve ser usada. As ferramentas de compilação (cortes-rustup, cortes-winlibs, cortes-cargo-a4) continuam em TEMP e podem ser apagadas pelo Windows.
