# Alpha 13

Gerada em 2026-12-29. Não publicada. Traz as correções de lentidão descritas em AUDITORIA-ALPHA12.md.

## Vídeo longo

Vídeo sintético de 30 min: a amostra de 7 min repetida, modo Normal. Mede tempo e estabilidade, não a escolha em conteúdo variado. Ryzen 7 5700X, 32 GB, RX 5700 XT 8 GB, uma rodada.

| Etapa | Tempo |
|---|---|
| Transcrição | 332 s |
| Escolha dos cortes | 188 s |
| Total até a revisão | 528 s |
| Exportação de um corte com legenda | 16 s |

Corte sugerido de 26,74 a 46,74 s, o mesmo do vídeo de 7 min. Erro da legenda de 0,43 palavra (máx. 2).

O ensaio usou a primeira montagem da Alpha 13. A final tem o mesmo código e muda só a remoção de símbolos e caminhos de compilação e a pasta de licenças. Nela, um trecho de 60 s foi analisado e exportado sem erro.

## Pacote

- Executáveis sem símbolos e sem o caminho da pasta do usuário. Para isso, compile com `--remap-path-prefix` e, na janela, a partir de uma unidade temporária criada com `subst`, porque o Tauri grava a pasta do projeto.
- Licenças de terceiros em `licencas/`. FFmpeg é GPL 3.0.
- Nenhuma chave, e-mail ou caminho pessoal nos commits desde a 0.5.0.

## Verificação

189 testes Node e 20 Rust passaram. Clippy sem avisos em speech e selector. 240 arquivos instalados iguais aos do pacote.

Instalador `Cortes-Lab-Setup-0.6.0-alpha.13.exe`, 203873002 bytes.
SHA-256 `84BA3726CAC209AD295723416FE2BC5EDFD2D9ABCA84514336CCDAB1927660C0`

## Publicação

Só como prévia, com tag sem `v` (por exemplo `lab-0.6.0-alpha.13`). Tags `v...` disparam o canal estável, e a 0.5.0 instala essas versões sozinha.

## Falta

Avaliação dos cortes por pessoas, lives longas reais, NVIDIA, Intel e outro Windows.
