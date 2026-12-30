# 0.12.0 (local, não publicada)
0.12.0 pronta localmente: Melhorar áudio, Melhorar imagem, equalizador, nitidez, granulado e luz piscando. Funções com modelo aguardam decisão do dono. Não publicada.

# 0.11.0 (local, não publicada)
0.11.0 pronta localmente: narração, som em faixa, música que abaixa na fala, legenda animada e modelos salvos. Não publicada.

# 0.10.0 (local, não publicada)
0.10.0 pronta localmente: ritmo por trecho, curvas, quadro parado, reverso, filtros, máscaras e mistura. Não publicada.

# 0.9.0 (local, não publicada)
0.9.0 pronta localmente: apagar vídeo pelo texto, movimento com pontos e animações, transições. Não publicada.

# 0.8.0 (local, não publicada)
Editor em uma tela (editor-store.js é o dono do corte, da seleção e do histórico; clip-time.js converte tempos; clip-source.js exporta trechos; result-view.js mostra até 10 s renderizados). Plano em docs/superpowers/plans/2026-12-30-atualizacao-2-editor.md. Falta conferir no app instalado.

# 0.7.0 (local, não publicada)
Interface nova: Criar enxuta, Configurações em três grupos, Meus cortes e duas IAs automáticas (model-engine.cjs, choosePair). Plano em docs/superpowers/plans/2026-12-30-atualizacao-1-criar-e-configuracoes.md. Prévia com dados falsos: node scripts/preview-ui.cjs. Ícone: scripts/gera-icone.ps1 a partir de logo.svg. Falta conferir no aplicativo instalado e publicar com aprovação. A atualização 2 cuida do editor.

# 0.6.0
A 0.6.0 usa a janela e o atualizador da 0.5.0 (Electron), com o motor em Rust em resources. Publicada em 2026-12-29 pela tag v0.6.0 (384a8c8). O instalador público confere com o latest.yml. O servidor abriu o aplicativo com ajustes da 0.5.0. Ainda falta gerar um corte na versão publicada e testar a atualização em um computador com a 0.5.0.

# Alpha 13 (Tauri, só testes)
Consulte AUDITORIA-ALPHA13.md, AUDITORIA-ALPHA12.md, AUDITORIA-ALPHA11.md, AUDITORIA-ALPHA10.md, .ai/TASKS.json e .ai/CONTRACTS.md. Não publicar sem aprovação. Tauri ainda requer Node. Compilar motor e desktop em release, preparar face-assets, executar scripts/stage-lab.cjs release e depois desktop/lab.nsi. Se os atalhos de cargo ou rustfmt falharem, usar os executáveis da pasta toolchains. O laboratório requer speech.exe para transcrição e selector.exe para ajustar os limites editoriais. Preservar o projeto e a seleção manual de modelo.

A transcrição em blocos roda em desktop/src/whisper.rs, com volta ao JavaScript. A limpeza da transcrição roda em desktop/src/cleanup.rs. O Qwen é lido sem mmap quando há RAM, e as legendas dos cortes usam tempos DTW do Whisper. O alinhamento delas roda em desktop/src/align.rs, em lote e com volta ao JavaScript. A seleção local usa temperatura 0 para repetir a mesma escolha.

O repositório Git comum fica em Desktop/chatgpt/cortes-repo desde 2026-12-29. A pasta antiga cortes-fix-01a2ba2b, em TEMP, não deve ser usada. As ferramentas de compilação (cortes-rustup, cortes-winlibs, cortes-cargo-a4) continuam em TEMP e podem ser apagadas pelo Windows.
