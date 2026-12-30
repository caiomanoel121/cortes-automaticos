# Cortes Automáticos

Aplicativo para Windows que transcreve vídeos e sugere trechos para revisar, editar e exportar. Aceita arquivos do PC e links de replays do YouTube e da Twitch.

## Instalar no Windows

1. Baixe o instalador **CortesAutomaticos-Setup-<versão>.exe** na [release mais recente](https://github.com/caiomanoel121/cortes-automaticos/releases/latest).
2. Abra o instalador e, em seguida, o Cortes Automáticos. No primeiro uso, o app baixa os componentes de vídeo e transcrição. É preciso ter conexão com a internet para preparar esses componentes e os modelos escolhidos.
3. Cole o link de um replay ou selecione um arquivo do computador. Clique em **Gerar cortes**. Revise os trechos e exporte em horizontal ou vertical.

O app prepara o Ollama se você escolher a análise local. Recursos de transcrição por API, alinhamento preciso e acompanhamento de rosto são configuráveis. Use vídeos que você tem autorização para baixar e editar.

O app consulta o GitHub ao abrir e periodicamente. Quando encontrar uma nova release estável, baixa a atualização e aplica ao fechar o programa, depois que as tarefas em andamento terminarem.

## Desenvolver

Use Windows x64 com Git, PowerShell e Node.js 22 ou superior.

~~~powershell
npm ci
.\setup.ps1
npm test
npm start
~~~

Para gerar o instalador local:

~~~powershell
npm run dist:win
~~~

A pasta release recebe o instalador, o mapa de blocos e o manifesto de atualização. Na primeira abertura do instalador, as ferramentas externas são baixadas das fontes oficiais para o perfil do usuário.

## Publicar uma nova versão

Atualize a versão do package.json e do package-lock.json em um commit. Crie e envie a tag correspondente, como **v0.4.15**. O workflow **Publicar instalador Windows** executa os testes, gera o .exe e publica a release com os arquivos do atualizador. Use uma tag nova para cada versão; instalações existentes consultam a release estável mais recente.

## Apoiar o projeto (Pix)

Se o **Cortes Automáticos** te economiza tempo, você pode apoiar o desenvolvimento com qualquer valor via Pix:

- **Pix Copia e Cola:**

~~~text
00020126360014BR.GOV.BCB.PIX0114+55839934004685204000053039865802BR5925Caio Manoel Ribeiro Caval6009SAO PAULO62140510kFFnHfT29q6304C10E
~~~

![QR Code Pix](pix-qrcode.png)

## Componentes externos

- [Electron](https://github.com/electron/electron), [electron-builder e electron-updater](https://github.com/electron-userland/electron-builder).
- [yt-dlp](https://github.com/yt-dlp/yt-dlp), [FFmpeg](https://ffmpeg.org/) via [FFmpeg-Builds](https://github.com/FFmpeg-Builds/FFmpeg-Builds), [Node.js](https://nodejs.org/), [whisper.cpp](https://github.com/ggml-org/whisper.cpp), [DeepFilterNet](https://github.com/Rikorose/DeepFilterNet) e [MODNet](https://github.com/ZHKKKe/MODNet). O app baixa as ferramentas e o [modelo de transcrição](https://huggingface.co/ggerganov/whisper.cpp) na primeira configuração.
- [Ollama](https://ollama.com/), [TalkNet](https://github.com/TaoRuijie/TalkNet-ASD) e [ClipsAI](https://github.com/ClipsAI/clipsai), usados conforme os recursos habilitados.

