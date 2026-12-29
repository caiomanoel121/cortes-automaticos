# Próxima versão (0.6.0-alpha.11, ainda sem instalador)

## Mudança

O alinhamento das legendas dos cortes exportados passou para `desktop/src/align.rs` (`speech.exe --align`). O lote de até três cortes usa uma só execução do Whisper, que antes carregava o modelo a cada corte. Se o processo em Rust falhar, o JavaScript refaz o trabalho. O refinamento opcional com Stable-ts e a extração do áudio continuam no JavaScript.

## Medição real

Ryzen 7 5700X, Radeon RX 5700 XT, Whisper Large-v3 Vulkan. Vídeo real de 7 min sem anotação humana, três cortes verticais de 20 s, transcrição reaproveitada. Duas rodadas por versão, com a ordem invertida na segunda.

| Etapa | Alpha 10 | Rust em lote |
|---|---|---|
| Alinhamento | 32,9 e 28,9 s | 22,3 e 19,1 s |
| Exportação completa | 46,2 e 42,2 s | 37,0 e 32,2 s |

Os três arquivos SRT saíram idênticos nas quatro rodadas. Com um só corte não há carga a economizar.

## Verificação

187 testes Node e 19 Rust passaram (6 selector, 12 speech, 1 motor). Clippy sem avisos em speech e selector. Os testes comparam os tempos com os do JavaScript em frases sintéticas, incluindo UTF-8 inválido, frases sem tempos DTW, corte sem fala, falha da GPU e saída ilegível.
