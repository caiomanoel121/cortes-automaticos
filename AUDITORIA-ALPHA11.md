# Cortes Automáticos 0.6.0-alpha.11

> Defeito conhecido: em cortes com mais de uma frase, a legenda atrasa. Corrigido na Alpha 12 (AUDITORIA-ALPHA12.md).

Abra Cortes - Laboratório Rust 11 e feche as Alphas 9 e 10 antes, pois o perfil br.cortesautomaticos.lab2 é compartilhado. Sem assinatura digital e não publicada.

## Mudança

O alinhamento das legendas dos cortes exportados passou para `desktop/src/align.rs` (`speech.exe --align`). O lote de até três cortes usa uma só execução do Whisper, que antes carregava o modelo a cada corte. Se o processo em Rust falhar, o JavaScript refaz o trabalho. O refinamento opcional com Stable-ts e a extração do áudio continuam no JavaScript.

## Medição real

Ryzen 7 5700X, Radeon RX 5700 XT, Whisper Large-v3 Vulkan. Vídeo real de 7 min sem anotação humana, três cortes verticais de 20 s, transcrição reaproveitada. Duas rodadas por versão, com a ordem invertida na segunda.

| Etapa | Alpha 10 | Rust em lote |
|---|---|---|
| Alinhamento | 32,9 e 28,9 s | 22,3 e 19,1 s |
| Exportação completa | 46,2 e 42,2 s | 37,0 e 32,2 s |

Depois do empacotamento, o aplicativo instalado foi medido na ordem Alpha 11, 11, 10, 11:

| Etapa | Alpha 10 | Alpha 11 |
|---|---|---|
| Alinhamento | 38,5 s | 37,2, 29,0 e 23,6 s |
| Exportação completa | 51,0 s | 52,8, 43,3 e 38,0 s |

Somando todas as rodadas, o alinhamento foi de 33,4 para 26,2 s em média e a exportação de 46,5 para 40,7 s. O tempo varia muito conforme o estado do computador, e a primeira rodada após instalar não teve ganho. Não houve retorno ao JavaScript.

Os três arquivos SRT saíram idênticos nas oito rodadas. Com um só corte não há carga a economizar.

## Verificação

187 testes Node e 19 Rust passaram (6 selector, 12 speech, 1 motor). Clippy sem avisos em speech e selector. Os testes comparam os tempos com os do JavaScript em frases sintéticas, incluindo UTF-8 inválido, frases sem tempos DTW, corte sem fala, falha da GPU e saída ilegível.

Instalador de 205439324 bytes. SHA-256 74F1BE17A6623FFA2254F14D5E1982A401FA2C47D9AFA41FDF2331A413F6E8AD. 238 arquivos instalados conferidos por hash, abertura confirmada por uiReady e nenhum processo restante ao fechar.

## Publicação

Não publicar com tag `v…`: ela aciona .github/workflows/release.yml, que publica o canal estável, e o aplicativo 0.5.0 baixa e instala atualizações sozinho. As notas em release-notes/0.6.0-alpha.11.md são um rascunho.

## Pendências

Avaliação humana em vídeos de 10 a 120 min, NVIDIA, Intel, outro Windows, lives longas, comparação completa com a 0.5.0 e migração do servidor, renderização, rosto e editor.
