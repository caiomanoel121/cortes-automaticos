# Bugs e velocidade

> Para quem executar: superpowers:executing-plans, tarefa por tarefa, teste falhando antes de cada correção.

**Objetivo:** ninguém perder vídeo nem título, e os cortes ficarem prontos bem antes, sem piorar a escolha.
**Base:** três revisões do código em 01/01/2027, conferidas nos trechos citados, e um projeto real.

## Regras
- Público que nunca editou vídeo. Tudo automático, sem nome de modelo na tela normal.
- Cada tarefa: teste que falha, correção, `npm test`, clique no app empacotado.
- Mudança na escolha ou na transcrição: vídeo real, duração padrão, IA 4B. Não publicar se alguma medição piorar sem o usuário aceitar.
- Medir só com a placa livre. Publicar e mudar o visual só com aprovação.

## Medida de partida (real, Ryzen 7 5700X, RX 5700 XT 8 GB, vídeo de 942 s, 7 cortes, IA 9B)
| Etapa | Tempo |
|---|---|
| Transcrever (Large-v3) | 352 s |
| Escolher | 198 s: carga 50, leitura 28, escrita 119 (963 palavras-peça, 10 julgados, 7 aprovados) |
| Até a revisão | 568 s |
| Alinhar legendas ao exportar | 293 s, cerca de 42 s por corte |
| Gravar os vídeos | 113 s somados, não é tempo de relógio |

Ressalvas: uma rodada só. A transcrição saiu quase 4 vezes mais lenta que na medição de 7 min (40,2 s); pode ter havido disputa pela placa. Parte da carga de 50 s pode ser a recarga já corrigida na 0.14.1.

## Parte 1: correções (0.14.3)

### 1. Nunca apagar nem sobrescrever vídeo de outro projeto (grave, entrou na 0.14.2)
`server.js` (apagar projeto, `outputName`, `handleReviewAdjustment`, `trash-unsaved-clips`), `workflow-support.js`.
- [ ] `fileStamp(file)` devolve `{size,time}`; guardar em cada item de `completed`. `ownsFile(file,item)` só é verdadeiro se bater.
- [ ] Apagar projeto: só remove o MP4, a capa e a legenda quando `ownsFile`. Item da 0.14.2, sem marca: não remove se outro projeto citar o mesmo nome. Usar a Lixeira em vez de `rmSync`.
- [ ] `outputName` só repete o nome se o arquivo não existir ou for do próprio corte. O ajuste respeita os nomes reservados.
- [ ] Descartar não salvos também tira a capa e o item de `completed`; apagar projeto também tira o "(legendado)".
- Testes: A exporta "Foo", o arquivo sai, B exporta "Foo", apagar A mantém o de B; reexportar A gera "Foo (2)".

### 2. Título digitado não se perde
`project-review.js` (`cortesStore.save`), `editor-store.js` (`open`), `server.js` (ação `text`, `duplicate-cut`).
- [ ] `open` do mesmo projeto reaplica a mudança pendente e grava, em vez de descartar.
- [ ] A ação `text` marca `titleEdited:true` quando o título muda. Editar um corte pronto mantém o título da pessoa.
- Testes: digitar durante `jobPollActive` e reabrir mantém o texto; reexportar mantém o título digitado.

### 3. Avisos e mensagens
`picker-ui.js`, `server.js` (`returnToChoice`).
- [ ] Trocar de corte ou de projeto limpa o aviso e o "Desfazer".
- [ ] Falha ao exportar diz a causa conhecida: disco cheio, pasta sem permissão, vídeo original ausente.

### 4. Telas
- [ ] "Serviço online": o rótulo "Endereço da API" fica acima do campo (`bold.css:396`, `display:contents` solta o rótulo na linha do cartão).
- [ ] Janela coberta: `pollJobStatus` (`app.js:439`) hoje não consulta nada; passar a consultar a cada 6 s.
- [ ] "+" com a IA real, e a prévia depois de exportar um corte só.
- Fica para decisão do usuário: manter o "+" depois de exportar todos os cortes.

### 5. Roteiro de cliques no app empacotado, antes de cada publicação
- [ ] Guardar o roteiro em `scripts/`, com pasta de dados separada: gerar, "+", editar título, exportar um, exportar todos, cancelar, exportar de novo, apagar projeto, trocar capa, legenda, relatório, cada tela de Configurações, atualizar por cima da versão anterior.

## Parte 2: velocidade (0.15.0)
Uma mudança por vez, com antes e depois. Estimativas, não medidas.

### 6. Medir direito
- [ ] `returnToChoice` passa a fechar o tempo da etapa; registrar tempo de relógio da gravação e a carga da IA por pedido. Repetir a medida de partida com a placa livre.

### 7. Legenda pronta antes de exportar (até 293 s a menos na espera)
`server.js:2391-2416`, `alignCutBatch`. Hoje cada exportação abre o Whisper de novo e transcreve o corte.
- [ ] Alinhar todos os cortes numa chamada só, em segundo plano, com a revisão aberta; guardar por início, fim e modelo.
- [ ] "+", gerar descrição ou exportar param ou esperam esse trabalho. Nunca junto com a IA na placa de 4 GB.
- Aceite: legenda idêntica à de hoje na amostra.

### 8. Transcrição mais rápida (cerca de 190 s a menos no vídeo de partida)
`speech-choice.js`. Hoje só a memória da placa decide; a partir de uns 5,2 GB fica a Large-v3.
- [ ] Comparar Large-v3 e Turbo Q8 contra texto corrigido à mão, não uma contra a outra (os 5,9% são diferença entre elas, não erro).
- [ ] Se empatar, Turbo Q8 vira o padrão e a Large-v3 continua como opção.

### 9. IA escreve menos (35 a 75 s a menos)
`judgeSpeechClips`.
- [ ] Jurado só aprova; título, descrição e tags saem depois, só dos aprovados.
- [ ] Medir 4B contra 9B quando a 9B não couber inteira na placa: aqui ela escreveu só 8 peças por segundo.
- Aceite: histórias achadas não caem de 34 de 36 na 4B; títulos comparados lado a lado.

### 10. Gravação em fila contínua (cerca de 10 s)
`scheduler.js:31`. Hoje cada par espera o mais lento.

## Depois
Rust e Tauri em plano separado, com a velocidade já medida.

## Pedido de 01/01/2027: conhecer o PC do cliente
O app já lê processador, memória e placa, e mede a IA local. Falta usar medida própria na previsão da transcrição.
- [ ] No primeiro uso, medir a transcrição num trecho curto e mostrar o tempo medido no lugar da "estimativa".
- [ ] A pergunta "Como transcrever neste PC?" só aparece se a medida mostrar que a mais precisa é lenta demais.
- [ ] Antes de vender: revisar com advogado as licenças em `licencas/TERCEIROS.txt` (há GPL), os modelos e o uso de vídeos de terceiros.
