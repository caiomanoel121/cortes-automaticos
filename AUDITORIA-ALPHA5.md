# Cortes Automáticos 0.6.0-alpha.5

## Teste local
Use o atalho Cortes - Laboratório Rust 5 no Windows x64 com WebView2. Feche as Alphas 2 a 4 antes de abrir. Há um executável separado, mas o perfil br.cortesautomaticos.lab2 é compartilhado para reaproveitar modelos e configurações. Teste em uma cópia do projeto. Sem assinatura digital e sem publicação.

1. Abra o diagnóstico e confira a placa, o modelo selecionado e o backend de transcrição.
2. Gere um corte em Normal, repita com o mesmo arquivo e verifique o uso do cache. Compare a pergunta, a resposta e o fim do trecho com Máxima.
3. No editor vertical use “Seguir quem fala” num diálogo com pausas e mudança de câmera. Se necessário, marque o rosto manualmente. Exporte um único corte e verifique enquadramento e legendas.
4. Se ocorrer uma falha, registre o horário e revise os arquivos de %LOCALAPPDATA%\br.cortesautomaticos.lab2\logs antes de compartilhá-los.

## Mudanças verificadas
- Rust interpreta em lote os arquivos JSON de transcrição do Whisper na análise principal. Ajusta os limites por frase e pergunta e elimina pares de IDs repetidos após o ajuste. A recuperação de lotes parciais mantém o leitor JS.
- O cache desconsidera o modo editorial quando os demais parâmetros de transcrição coincidem. A chave mudou e as entradas da Alpha 4 podem exigir uma transcrição inicial.
- Qwen evita repetir a última janela já coberta e calcular diversidade para um único corte fixo. As novas tentativas usam limites de contexto. A transcrição enviada mantém tempos com até duas casas decimais.
- YuNet reutiliza um tensor por solicitação e evita inferências em silêncio preservando o quadro imediatamente anterior à fala. O rastreamento associa cada rosto a uma única trajetória por quadro e descarta a pontuação após lacunas.

## Medições locais
Radeon RX 5700 XT, Whisper Large-v3 Vulkan e Qwen 3.5 9B. CORREÇÃO.mp4 de 36,76 segundos, pedido de um corte vertical de 20 segundos. Os tempos vão até a revisão, sem exportação. Um ensaio por condição na Alpha 5.

| Condição | Alpha 4 | Alpha 5 |
| --- | ---: | ---: |
| Normal sem cache, execução isolada | 41,814 s | 46,005 s |
| Normal com cache | sem medição | 34,828 s |
| Máxima com revisão contextual | 72,621 s | 71,215 s |

O reaproveitamento foi confirmado pelo backend e economizou 11,177 segundos em Normal. Sem cache, Normal ficou mais lento neste ensaio. Não há base para afirmar ganho geral de velocidade ou de qualidade semântica.

Nos primeiros 20 segundos do mesmo vídeo, os três tempos do rastreador foram 1759, 1596 e 1684 ms na Alpha 4 e 1593, 1476 e 1525 ms na Alpha 5. Nenhuma execução gerou pontos. O teste sintético de áudio atrasado usou cinco inferências em oito quadros. O acerto de falante requer vídeos anotados.

## Verificação e limites
163 testes Node, cinco do seletor, dois de voz e um do motor Rust aprovados. Formatação, Clippy do seletor e voz e teste de primeira execução e reaproveitamento do diagnóstico passaram. O vinculador GNU manteve o aviso de manifestos duplicados.

A migração segue parcial. Tauri usa Node para o servidor e a orquestração. O editor, a integração com FFmpeg e a visão usam JavaScript. Faltam homologação em outro Windows e NVIDIA, avaliação de qualidade com vídeos anotados, testes longos e recuperação sob falhas reais.

SHA-256 do instalador local A3CECC574726AA2066059D9E6809CCCE30DED0539D31F72BE5A722442F119B58.

Instalador de 205295242 bytes. Atalho verificado, 238 arquivos idênticos por hash e janela do executável instalado confirmada com uiReady.
