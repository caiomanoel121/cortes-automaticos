# Cortes Automáticos 0.6.0-alpha.7

## Teste local

Abra Cortes - Laboratório Rust 7 no Windows x64 com WebView2. Feche as Alphas 2 a 6 antes, pois o perfil br.cortesautomaticos.lab2 é compartilhado. A versão não tem assinatura digital e não foi publicada.

1. Gere um corte em Qualidade Máxima e compare o tempo com a Alpha 6.
2. No editor vertical, use "Seguir quem fala" num diálogo com pausas. A câmera deve ficar na última pessoa durante a pausa e cortar para a próxima, sem deslizar pelo vazio.
3. Em caso de erro, anote o horário e revise %LOCALAPPDATA%\br.cortesautomaticos.lab2\logs antes de compartilhar.

## Correções da revisão final

- Falante ativo: o editor interpolava entre pontos separados por silêncio e enquadrava o espaço entre duas pessoas. O rastreamento agora segura a última posição e corta quando a próxima pessoa está distante.
- Falante ativo: a falha do medidor Rust encerrava a análise. Agora volta ao leitor JavaScript, como previsto em CONTRACTS.md.
- Hardware: uma releitura malsucedida apagava a GPU já detectada e levava a transcrição à CPU. A última detecção válida é mantida.
- Transcrição longa: um bloco ilegível descartava os demais do mesmo lote. A leitura volta ao JavaScript por bloco, que preserva os anteriores ao defeito e informa o número.
- Transcrição longa: falas na divisa de 180 s podiam sair fora de ordem, o que impedia o cache e descartava sugestões. A junção em Rust agora ordena pelo início.
- Pastas: um atalho de pasta que o Windows não consegue resolver passava pela proteção que separa os modelos originais. Agora é recusado.
- Desinstalador: com o aplicativo aberto, removia o próprio desinstalador e deixava os arquivos. Agora pede para fechar e interrompe.
- project-flow.test.js usava OLLAMA_MODELS do computador. O teste ficou isolado.

## Migração

Rust passa a planejar os blocos do Whisper e a medir a energia de áudio do falante ativo. A migração continua parcial. Servidor, orquestração, renderização, visão e editor dependem de JavaScript e Node.

## Desempenho

Ryzen 7 5700X, Radeon RX 5700 XT, Whisper Large-v3 Vulkan, Qwen 3.5 9B. CORREÇÃO.mp4, 36,76 s, um corte vertical de 20 s. Rodadas alternadas entre versões no mesmo período, perfil novo e sem cache de transcrição. Medidas em .ai/ab7.log, feitas antes das correções acima.

| Modo | Alpha 6 | Alpha 7 | Diferença |
|---|---|---|---|
| Normal, 3 rodadas | 35,2 / 26,5 / 31,7 s, média 31,1 | 28,9 / 34,1 / 32,9 s, média 31,9 | sem ganho |
| Máxima, 2 rodadas | 57,7 / 58,0 s, média 57,9 | 39,6 / 40,7 s, média 40,2 | 30,5% mais rápida |

Em Máxima, seleção e revisão passaram a usar o mesmo contexto, sem recarregar o modelo. Em Normal, antecipar o carregamento do Qwen não reduziu o total: numa rodada o Whisper dobrou de tempo, sinal de disputa pela GPU de 8 GB. Todas as rodadas escolheram 12,54 a 32,54 s. Uma amostra curta não comprova ganho em vídeos longos.

## Ensaio de 7 minutos

Mesmo computador, aplicativo instalado, trecho real de 420 s dividido em 3 blocos de fala, um corte em Normal. Vídeo sem anotação: o ensaio verifica o funcionamento, não a qualidade do corte.

| Rodada | Transcrição | Até a revisão | Resultado |
|---|---|---|---|
| 1, sem cache | 315,0 s | não chegou | limite de tempo do script |
| 2, cache da rodada 1 | 213,2 s | 284,1 s | codigo=1, "cache ausente" |
| 3, cache da rodada 2 | 0,2 s | 65,1 s | codigo=0, corte de 26,74 a 46,74 s |

A transcrição das rodadas 1 e 2 foi idêntica, com 128 falas. O cache não foi aproveitado na rodada 2 porque a chave inclui o número de threads: 4 na primeira e 8 na segunda. As duas chaves foram recalculadas e só esse valor difere. Quatro é o valor usado quando a detecção de hardware falha, causa provável na rodada 1, que estava lenta, mas sem registro que a confirme. O efeito é transcrever de novo, sem perda de dados. A correção ficou para a Alpha 8, para o código continuar igual ao do instalador.

No mesmo trecho, o falante ativo gerou 179 pontos válidos para 60 s de vídeo em 14,6 s.

## Verificação

174 testes Node e 14 Rust passaram (6 selector, 7 speech, 1 motor). Clippy sem avisos de código em speech e selector. O vinculador GNU ainda informa manifestos duplicados.

Instalador de 205314622 bytes. SHA-256 E3BB6C68855FB15121E3EE916DB7440EA4E580DBE2C29D80852E0AE0B5790CC3. 238 arquivos instalados conferidos por hash, abertura confirmada por uiReady e nenhum processo restante ao fechar.

## Pendências

Retirar o número de threads da chave do cache de transcrição, concluir a migração para Rust, acelerar o modo Normal, validar o falante ativo com vídeos anotados e homologar em NVIDIA, Intel, outro Windows e lives de várias horas.
