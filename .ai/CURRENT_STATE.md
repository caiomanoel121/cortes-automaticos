# Alpha 8
Consulte AUDITORIA-ALPHA8.md, .ai/TASKS.json e .ai/CONTRACTS.md. Não publicar sem aprovação. Tauri ainda requer Node. Compilar motor e desktop em release, preparar face-assets, executar scripts/stage-lab.cjs release e depois desktop/lab.nsi. Se os atalhos de cargo ou rustfmt falharem, usar os executáveis da pasta toolchains. O laboratório requer speech.exe para transcrição e selector.exe para ajustar os limites editoriais. Preservar o projeto e a seleção manual de modelo.

A transcrição em blocos roda em desktop/src/whisper.rs, com volta ao JavaScript. O modo Normal não ficou mais rápido: adiar o carregamento do Qwen piorou o tempo. A seleção local usa temperatura 0 para repetir a mesma escolha; o instalador da Alpha 8 é anterior a essa correção.
