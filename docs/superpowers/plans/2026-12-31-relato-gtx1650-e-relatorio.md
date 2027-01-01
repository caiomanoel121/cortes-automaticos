# 0.14.0: lentidão em placas pequenas, falso erro de internet, webcam e relatório

Relato: vídeo de 20 a 25 min, app travado em 64–68%, cerca de 40 min no total, erro de internet em 80%, webcam cortada.
PC: Ryzen 3 3200G, 16 GB, GTX 1650 (4 GB na maioria dos modelos). Falta o registro desse PC para confirmar o item 3.

## Causas
| Sintoma | Causa | Certeza |
|---|---|---|
| Tempo restante só cresce, barra parada | `library-ui.js` `remaining` divide o tempo pela barra inteira. O download anda rápido até 53%, e a transcrição só ocupa de 65% a 72% | Confirmada no código |
| "Internet caiu" em 80% | `simpleError` chama de internet qualquer `timeout` ou `fetch failed`. Em 80% só a IA local trabalha, com limite de 5 min por resposta (`requestClipRanking`) | Mensagem reproduzida; o estouro no PC dele é provável |
| Transcrição muito lenta | Large-v3 reserva 3,7 GB de vídeo; Turbo, 0,86 GB. O app usa a Large-v3 em qualquer placa | Memória medida (RX 5700 XT); efeito na GTX 1650 é hipótese |
| Webcam cortada | `simpleClip` recorta sempre 25% × 25% do canto, sem procurar a câmera | Confirmada no código |
| Linha do tempo só arrasta em cima | O arraste está ligado só à régua e às faixas (`editor-screen.js`). O vazio abaixo mostra a mãozinha, mas não responde | Confirmada no código |

Medição: 170 s de fala, RX 5700 XT, uma rodada, com carregamento: Large-v3 17,1 s; Turbo 8,4 s.

## Decisões do usuário
- Placa pequena: perguntar qual transcrição usar, com o tempo estimado de cada uma.
- Relatório com tudo: peças, versão, erros, tempos, opções, título, link e falas.
- Envio por arquivo e também por relato no GitHub.
- Permissão só nas Configurações, desligada por padrão.

## Regras
- Nada é enviado sozinho. Chaves, cookies, senhas e e-mail nunca entram. O nome do usuário do Windows some dos caminhos.
- O GitHub é público: o texto preenchido leva só a parte técnica. O arquivo completo a pessoa anexa, com aviso antes.
- Projetos antigos continuam abrindo. Teste que falha antes de cada correção.

## Tarefas
1. **IA local lenta não é erro de internet** (`server.js`, `library-ui.js`, `workflow-support.js`)
   - Chamada local sem o limite de 5 min do `fetch`; para só com o motor morto ou 20 min sem resposta.
   - Tempo esgotado não apaga a análise parcial.
   - Mensagem de internet só em download ou serviço online. Na IA local: "A IA do seu PC demorou demais. Continue de onde parou."
   - Testes: resposta após o limite antigo; motor morto; mensagem por etapa.
2. **Tempo restante de verdade** (novo `eta.js`, `library-ui.js`, `simple-mode.js`)
   - Conta por etapa: ritmo da etapa atual mais a previsão das próximas, pelos vídeos anteriores do próprio PC.
   - A transcrição ocupa uma fatia da barra proporcional ao tempo dela. A tela mostra "trecho 3 de 8".
   - Testes: download rápido seguido de fala lenta não aumenta a previsão; retomada; primeiro vídeo.
3. **Perguntar qual transcrição** (novo `speech-choice.js`, `server.js`, tela Criar, Configurações)
   - Aparece quando a Large-v3 não cabe na placa com folga para o Windows. Mostra as duas opções, com tempo estimado e o aviso de perda de palavras.
   - Tempo vem do histórico do PC; sem histórico, aparece como "estimativa".
   - Guarda a resposta, que pode ser mudada nas Configurações. A fila usa a resposta guardada.
   - Testes: 4, 6 e 8 GB; sem placa; fila; escolha guardada.
4. **Achar a webcam** (novo `webcam-find.js`, `face.cjs`, `server.js`)
   - Usa o detector de rosto já incluído, em alguns quadros, perto do canto escolhido; amplia até as bordas da câmera.
   - Sem certeza, mantém o recorte atual. Uma busca por vídeo.
   - Testes: quatro cantos, câmera maior que 25%, sem câmera, rosto do jogo no meio da tela.
5. **Relatório** (novos `report.js`, `report-ui.js`; Configurações → Diagnóstico)
   - Chave desligada por padrão. Ligada, guarda até 20 vídeos: peças, versão, modelos, tempo por etapa, erros, opções, título, link e falas.
   - Botões: Ver o que será enviado, Salvar arquivo, Relatar no GitHub, Apagar dados.
   - Testes: desligado não grava; limite; segredos e nome do usuário removidos; apagar.
   - Desenho da tela aprovado pelo usuário antes de programar.
6. **Arrastar a linha do tempo em qualquer ponto** (`editor-screen.js`, `editor-theme.css`)
   - O arraste passa a valer na área toda, inclusive no vazio abaixo das faixas e nas laterais. Arrastar um item continua movendo o item.
   - Clique no vazio continua levando o cursor até o ponto e soltando a seleção.
   - Testes: arrastar no vazio, na régua, entre faixas e sobre um item.
7. **Download** (`early-audio.js`, novo `section-relay.js`, `server.js`)
   - Kick: baixar primeiro a qualidade 160p, só para tirar o áudio, e o vídeo bom em segundo plano, como já é feito no YouTube. Reserva: o download atual.
   - Trechos do YouTube: servidor local entrega ao ffmpeg pedaços de poucos MB, alguns adiantados. Erro 401/403/404/410 renova o endereço uma vez; depois volta ao método atual. Só escuta em 127.0.0.1, com caminho aleatório.
   - O servidor local só entra se for bem mais rápido em três vídeos e sem mais erros 403.
   - Testes: áudio e vídeo da Kick com o mesmo tempo; pausa e retomada; recusa no meio; cancelamento.
8. **Fechamento**: testes completos, revisão, amostra curta e instalador de teste. Publicar só com aprovação.

## Divisão
Tarefas 2, 4 e 5 criam arquivos próprios: um agente para cada uma. Tarefas 1, 3, 6 e 7 e as ligações em `server.js` ficam na sessão principal. Uma revisão única no fim.

## Referência: Mister Download Manager
Licença GPL-3.0: usar as ideias, sem copiar código. Para o YouTube ele também usa o yt-dlp.
Medições de 31/12/2026, uma rodada cada, internet do PC de desenvolvimento, vídeos públicos:
- Medida corrigida (a primeira contava errado com várias conexões). 10 pedaços: Twitch 1 conexão 12 MB/s, 4 32 a 38, 8 55. Kick 1 conexão 12 a 24, 4 34 a 36, 8 47.
- YouTube: metade dos endereços para de responder depois de 20 MB, mesmo com 1 conexão. O download atual já usa blocos de 10 MB; dividir mais ficou de fora.
- Método novo: Kick de 30 min, áudio em 14 s e vídeo em 41 s; Twitch de 38 min, 18 s e 43 s, os dois ao mesmo tempo.
- O servidor local de trechos ficou de fora: a tela atual sempre baixa o vídeo inteiro.
- Transcrição, 7 min, RX 5700 XT: Large-v3 40,2 s; Turbo Q5 18,7 s, 6,8% de palavras diferentes da Large-v3; Turbo Q8 18,8 s, 5,9%.
- YouTube, trecho de 60 s em 1080p pelo método atual: 45 s para 36,5 MB.
- Kick, mesmos 40 s: 160p 1,46 MB, 1080p 42,3 MB. Mesmo formato de áudio, início e duração.

## Escolha pela transcrição (pedido de 31/12/2026)

`speech-pick.js` escolhe momentos e limites sem IA. A IA local só aprova ou reprova. A API segue como antes.

Medidas em RX 5700 XT e Ryzen 7 5700X, uma rodada cada. Roteiros inventados, com 36 histórias marcadas. As regras foram ajustadas olhando esses mesmos roteiros, então a nota é otimista.

| Modelo | Método | Histórias achadas |
|---|---|---|
| 9B | antes | 30 de 36 |
| 9B | transcrição + jurada | 35 de 36 |
| 4B | antes | 32 de 36 |
| 4B | transcrição + jurada | 30 de 36 |

Modo desempenho: Whisper na CPU, 20 s de áudio, 8 fios 8,6 s, 16 fios 7,0 s. Sem ganho que compense e fora da versão: dois Whispers na mesma placa (14%), duas leituras da IA juntas (8%), três exportações juntas (3%).

## Correção 0.14.1 (31/12/2026)
Relato real de uma GTX 1650 com a IA 4B: cortes de 20 a 30 s e de qualidade ruim. As regras tinham sido ajustadas em histórias inventadas curtas.
Medidas na RX 5700 XT, 4B, uma rodada: roteiros inventados 34 de 36 histórias (0.14.0: 30; 0.13.1: 32). Jurada diante de textos prontos: 18 de 18 bons aprovados, 8 de 10 enrolações barradas. Amostra real de 7 min, duração padrão: 3 cortes de 55, 59 e 128 s em 56 s.
Não medido: GTX 1650.
