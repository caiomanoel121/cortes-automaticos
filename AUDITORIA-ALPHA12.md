# Alpha 12

Gerada em 2026-12-29. Não publicada. As Alphas 9, 10 e 11 continuam instaladas.

## Correções

1. Legendas atrasadas em cortes com mais de uma frase (defeito das Alphas 10 e 11). A última palavra de cada frase podia durar até 1,5 s e empurrava as palavras da frase seguinte. Agora ela termina, no máximo, quando a próxima frase começa. A regra é a mesma em `desktop/src/align.rs` e `subtitle-tools.js`.
2. A análise parava com "identificadores de fala inválidos" quando a IA local respondia com linhas que não existem. Com temperatura 0, repetir o pedido dava o mesmo erro. Agora o aplicativo refaz o pedido uma vez, informando as linhas válidas. Se a resposta continuar inválida, o erro aparece como antes.

## Medições

Ryzen 7 5700X, 32 GB, RX 5700 XT 8 GB. Um corte vertical de 20 s, com legenda. Erro da legenda: diferença, em palavras, entre o que já foi dito e o que já apareceu, a cada segundo. A referência é outra transcrição do Whisper, não uma anotação humana.

| Trecho de 60 s | Até a revisão | Exportação | Erro da legenda |
|---|---|---|---|
| Alpha 11 | 59,6 s | 17,7 s | 2,65 (máx. 6) |
| Alpha 12, 2 rodadas seguidas | 30,9 e 31,2 s | 17,4 e 16,9 s | 0,53 (máx. 1) |
| 0.5.0 com Qwen 3.5 4B | 36,2 s | 71,6 s | 0,29 (máx. 2) |
| 0.5.0 com Qwen 4 35B | 182,1 s | 199,2 s | 0,44 (máx. 1) |

| Vídeo de 7 min | Até a revisão | Exportação | Erro da legenda | Corte sugerido |
|---|---|---|---|---|
| Alpha 11 com a correção 1 | 132,3 s | 27,7 s | 0,43 (máx. 2) | 26,74 a 46,74 s |
| 0.5.0 com Qwen 3.5 4B | 115,6 s | 82,6 s | 0,57 (máx. 2) | 26,74 a 46,74 s |
| 0.5.0 com Qwen 4 35B | 264,9 s | 155 s | 0,39 (máx. 1) | 210,4 a 230,4 s |

Uma rodada por linha, salvo indicação. A 0.5.0 rodou com as configurações do usuário, incluindo Stable-ts. As notas da IA não são comparáveis entre modelos, e nenhuma pessoa avaliou os cortes.

O tempo da Alpha 12 varia. Em outras duas rodadas do mesmo trecho, a revisão levou 40,6 e 99,1 s, e a exportação 72 e 25,7 s. O carregamento do modelo variou de 6 a 28 s e o alinhamento de 11 a 66 s, sem falha de GPU registrada. A memória de vídeo chega a 7,6 de 8 GB quando a exportação começa com o Qwen ainda carregado. Essa é a causa provável do alinhamento lento, ainda não comprovada.

Em um segundo trecho de 60 s, que antes parava com o erro 2, a análise terminou. A medição automática deu 3 palavras (máx. 19), por dois pontos em que a transcrição de referência ouviu palavras inexistentes. Sem eles, 0,67 (máx. 2, 12 pontos).

Em duas rodadas, o Whisper usado só na conferência fechou sem mensagem. A falha não se repetiu em quatro tentativas, e a causa não foi encontrada.

## Verificação

188 testes Node e 19 Rust passaram. Clippy sem avisos em speech e selector. 238 arquivos instalados iguais aos do pacote. O aplicativo abriu e fechou sem deixar processos.

Instalador `Cortes-Lab-Setup-0.6.0-alpha.12.exe`, 205440840 bytes.
SHA-256 `79DC98E5030B818D1D8B553F980082E0CC497959F449BA04DA962C12FFA91CB6`

## Falta

Vídeos de 10 a 120 min e lives longas, avaliação dos cortes por pessoas, NVIDIA, Intel e outro Windows. Servidor, renderização, rosto e editor continuam em JavaScript.
