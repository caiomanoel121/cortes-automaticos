# 0.5.0

## Estúdio integrado e cortes guiados pelo áudio

- Alterne entre os modos Simples e Profissional sem fechar o projeto. Edite vídeo, áudio e legendas em faixas independentes dentro do aplicativo.
- Exporte um único corte sem mudar a seleção dos demais. Revise ganchos, gere mais cortes e compare versões de capas.
- A seleção usa a transcrição e os picos de áudio. Quando há trechos suficientes, o Whisper prioriza essas janelas. Para analisar toda a fala, desligue Picos de áudio. O acompanhamento de rosto fica no editor.
- Acompanhe o trecho atual e o progresso da transcrição. Corrigimos o cálculo por lote que podia parecer parado perto de 70%. Se a GPU parar de responder, o aplicativo tenta a CPU.
- Consulte avisos no sino. Em caso de falha, escolha **Abrir pasta de logs** e envie o arquivo cortes.log com o horário do problema. O envio é manual.

### Instalação no Windows x64

Use **CortesAutomaticos-Setup-0.5.0.exe** ou a atualização do aplicativo estável. A edição de testes continua separada. O Ollama e os modelos de IA continuam externos ao instalador. Esta versão não tem assinatura digital.

# Patch Notes — Cortes Automáticos

## v0.4.15

### Novidades e melhorias
- **Modo rápido (áudio primeiro + ganchos no áudio):**
  - Em links do YouTube/Twitch, o app baixa **somente o áudio** primeiro (`ba/b`), analisa picos de energia/reações (gritos, sustos, risadas e heatmap quando disponível) via `audio-hooks.js`, transcreve **apenas as janelas candidatas** e baixa em HD **somente os trechos escolhidos** (`yt-dlp --download-sections`), reduzindo drasticamente o tempo de espera em lives longas.
  - Janelas de gancho agora são estritamente disjuntas (sem sobreposição), evitando palavras duplicadas nas legendas.
- **Editor de vídeo embutido restaurado na revisão:**
  - Nova opção **Abrir no editor antes de exportar** (ligada por padrão) para revisar, cortar e ajustar legendas/enquadramento antes da exportação final.
- **Gancho no topo corrigido:**
  - Opção **Gancho no topo** desativada por padrão; quando ativada, o título de gancho é exibido apenas nos primeiros **4 segundos** em vez de ficar travado durante todo o corte.
- **Exclusão de projetos aprimorada:**
  - Caixa de confirmação ao apagar um projeto agora permite **excluir também os arquivos gerados** (vídeo baixado, áudio, trechos seletivos, cortes `.mp4`, legendas `.srt` e capas `.jpg`) e marcar **Não exibir esta caixa de diálogo novamente**.
- **Apoiar o projeto (Pix):**
  - Adicionado botão **Apoiar projeto (Pix)** no app com QR Code e Pix Copia e Cola, além da seção de apoio no `README.md`.

## Prévia local do motor
Leitura PCM em Rust, cobertura integral da fala, revisão contextual opcional e cache de codificador. Sem publicação.
