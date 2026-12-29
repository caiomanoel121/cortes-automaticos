# Cortes Automáticos 0.6.0-alpha.9

## Teste local

Abra Cortes - Laboratório Rust 9 no Windows x64 com WebView2. Feche as Alphas 2 a 8 antes, pois o perfil br.cortesautomaticos.lab2 é compartilhado. A versão não tem assinatura digital e não foi publicada.

1. Analise duas vezes o mesmo vídeo de mais de 3 minutos com as mesmas opções. A sugestão deve se repetir.
2. Compare o corte de Normal com o de Máxima e anote qual ficou melhor.
3. Em caso de erro, anote o horário e revise %LOCALAPPDATA%\br.cortesautomaticos.lab2\logs antes de compartilhar.

## Mudança

A seleção feita pela IA local usa temperatura 0. A causa da variação e o teste controlado estão em AUDITORIA-ALPHA8.md. O restante é igual à Alpha 8. A API externa continua com temperatura 0,15.

## Ensaio no aplicativo instalado

Ryzen 7 5700X, Radeon RX 5700 XT, Whisper Large-v3 Vulkan, Qwen 3.5 9B. Trecho real de 7 min, sem anotação, um corte de 20 s, perfil novo e sem cache de transcrição.

| Modo | Transcrição | Até a revisão | Corte | Nota |
|---|---|---|---|---|
| Normal | 75,1 s | 124,4 s | 26,74 a 46,74 s | 92 |
| Máxima | 72,6 s | 150,3 s | 67,18 a 87,18 s | 77 |

São os mesmos cortes das duas rodadas por modo feitas antes do empacotamento. Isso mostra estabilidade em um vídeo e um computador, sem comprovar a qualidade da escolha.

## Verificação

181 testes Node e 17 Rust passaram (6 selector, 10 speech, 1 motor). Clippy sem avisos em speech e selector.

Instalador de 205379162 bytes. SHA-256 0DA7337E14013DBFA68DFC768BE5A88B88FBB14B4D72122C04AC44DD7A72EC21. 238 arquivos instalados conferidos por hash, abertura confirmada por uiReady e nenhum processo restante ao fechar.

## Pendências

Avaliar com pessoas a qualidade dos cortes de Normal e Máxima, continuar a migração para Rust, acelerar o modo Normal por outro caminho, validar o falante ativo com vídeos anotados e homologar em NVIDIA, Intel, outro Windows e lives de várias horas.
