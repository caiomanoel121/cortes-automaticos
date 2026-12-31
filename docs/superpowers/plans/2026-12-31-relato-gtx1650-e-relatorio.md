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
7. **Fechamento**: testes completos, revisão, amostra curta e instalador de teste. Publicar só com aprovação.

## Divisão
Tarefas 2, 4 e 5 criam arquivos próprios: um agente para cada uma. Tarefas 1, 3 e 6 e as ligações em `server.js` ficam na sessão principal. Uma revisão única no fim.
