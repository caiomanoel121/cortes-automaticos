# Windows x64
Use Node 24, Rust estável com cargo, rustfmt e clippy. A sessão usou Rust 1.101 GNU em TEMP/cortes-rustup e TEMP/cortes-cargo, sem mudança global de PATH.
1. Execute cargo build --release --manifest-path motor/Cargo.toml e cargo test --manifest-path motor/Cargo.toml.
2. Disponibilize tools da 0.5.0 incluindo FFmpeg e DLLs. Execute npm test e node scripts/bench-energy.cjs.
3. Com a prévia fechada, execute node scripts/preview-motor.cjs CAMINHO_BASE. A base é o checkout confiável 0.5.0 com node_modules/@electron/asar e release/stable050/win-unpacked. O script reaproveita o runtime e as dependências de produção.
4. Abra release/motor-preview/Cortes Automaticos.exe. Preserve a pasta completa. Perfil cortes-motor-preview, sem atualização automática. A janela conserva a versão do runtime estável. Não distribuir como instalador.

## Laboratório Tauri
No Windows x64 com Rust GNU, WinLibs MinGW64 e WebView2, execute cargo build --release --locked --manifest-path desktop/Cargo.toml e compile o motor PCM como acima. Use as ferramentas da distribuição estável. Execute npm test, node scripts/stage-lab.cjs release e makensis /INPUTCHARSET UTF8 desktop/lab.nsi. Use uma pasta de staging limpa para cada distribuição. Confira a presença de WebView2Loader.dll e tools/node.exe. Valide uiReady no arquivo logs/desktop.log do perfil do laboratório.

## Alpha 3
Execute node scripts/prepare-face.cjs em máquina de build e verifique o hash de YuNet. Use o catálogo versionado. A regeneração via node scripts/catalog.cjs requer revisão de licenças, hashes e versões. Compile todos os binários com cargo build --release --locked --manifest-path desktop/Cargo.toml. Execute cargo test --release --manifest-path desktop/Cargo.toml --bin selector e npm test com FACE_TEST_FFMPEG apontando para tools/ffmpeg.exe. Após montar a distribuição, execute node scripts/test-first-run.cjs e, com pesos disponíveis, node scripts/real-lab.cjs CAMINHO_DO_VIDEO. Este último usa perfil temporário e os modelos do laboratório.
