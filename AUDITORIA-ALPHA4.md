# Cortes Automáticos 0.6.0-alpha.4

## Teste local no Windows x64
Abra Cortes - Laboratório Rust 4 com as Alphas 2 e 3 fechadas. O executável e o atalho são próprios. O perfil br.cortesautomaticos.lab2 é compartilhado para aproveitar os modelos locais. Duplique projetos de testes antes de editar. O aplicativo precisa do WebView2 e dos modelos de IA compatíveis. Instalador sem assinatura, sem publicação.

1. Confira placa, memória e resultados do diagnóstico. Confirme Qwen 3.5 9B antes de iniciar.
2. Gere um corte em Normal. Na revisão confira pergunta, contexto e conclusão. Compare com Máxima.
3. No editor vertical use “Seguir quem fala”. Confira as mudanças de falante e marque o rosto manualmente em caso de dúvida. Exporte um corte selecionado e confira o áudio e as legendas.
4. Em caso de falha, registre o horário e consulte %LOCALAPPDATA%\br.cortesautomaticos.lab2\logs. Revise os dados antes de compartilhar.

## Mudanças
- Cache de transcrições em Rust com SHA-256 e SQLite, até 16 entradas e expiração em sete dias. Divisão direta de PCM mono 16 kHz em blocos de 180 segundos com margens de três segundos. FFmpeg continua disponível se a divisão nativa falhar.
- Instruções editoriais para o Qwen, ajuste de limites por frases e perguntas adjacentes antes de resolver IDs no seletor Rust. Invalidação de medições antigas. Avaliação semântica por transcrição isolada.
- YuNet local com movimento da boca e nível de áudio no trecho do editor. Não identifica pessoas pelo nome. Ruído, dublagem e falas simultâneas podem induzir erro.

## Evidências
- 158 testes Node aprovados com FFmpeg, quatro Rust (motor, seletor e áudio). Após invalidar o histórico de pontuação, repetição de 14 testes focados aprovada. Clippy em speech e selector e formatação verificados. Teste de primeira execução e cache aprovado.
- Windows, Radeon RX 5700 XT, Whisper Large-v3 Vulkan e Qwen 3.5 9B. CORREÇÃO.mp4 de 36,76 s com solicitação de um corte de 20 s. Tempo até a revisão sem exportação. Normal 87,372 s com concorrência e 41,814 s em repetição isolada. Máxima 72,621 s com revisão contextual. Alpha 3 registrou 42,167 e 67,270 s. Amostra insuficiente para afirmar aceleração. O vídeo curto não usa a divisão em blocos. Teste PCM sintético de 390 s comparou todas as amostras dos três blocos.
- Seis exemplos de referência, saída bruta do Qwen com contexto 8192. Quatro acertos em lote em 29,38 s e cinco isolados em 31,05 s. Uma pergunta inicial ausente. Sem certificação de qualidade geral.
- Vídeo QUANTO entre 30 e 50 s gerou 18 pontos de rastreamento em 3,55 s. Sem anotações humanas para calcular precisão.
- Instalador de 205279688 bytes. SHA-256 882DB2119B913031DC6D164FB0A12A1F54629022D3727FEE98290566EC4B217A. Atalho verificado, 238 arquivos idênticos por hash e interface confirmada por uiReady.

- Diagnóstico instalado aprovado nas sete verificações de CPU H.264, AMF, D3D11VA, PCM, Whisper Vulkan, Whisper CPU e Qwen 9B. Recomendação de oito threads e lotes de até quatro.

## Pendências
A migração é parcial. Tauri ainda inicia o servidor Node. Orquestração, editor, integração com FFmpeg e visão continuam dependentes de JavaScript. O vinculador GNU avisou sobre manifestos duplicados. Ainda falta validar em outro Windows, NVIDIA, vídeos longos anotados, troca de falantes, desempenho sustentado e recuperação após falhas. Não homologado para produção.
