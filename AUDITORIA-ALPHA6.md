# Cortes Automáticos 0.6.0-alpha.6

## Teste local

Abra Cortes - Laboratório Rust 6 no Windows x64 com WebView2. Feche as Alphas 2 a 5 antes de abrir. A pasta e o atalho são independentes, mas o perfil br.cortesautomaticos.lab2 é compartilhado para reaproveitar modelos e configurações. Use uma cópia do projeto. A trava de instância cobre duas execuções da Alpha 6. A versão não tem assinatura digital e não foi publicada.

1. Confira a GPU e o modelo no diagnóstico. Importe um vídeo falado de até 90 segundos ainda não analisado. Peça um corte em Qualidade Normal e verifique se início e conclusão fazem sentido.
2. Compare com Máxima. Ao repetir o mesmo áudio com opções de transcrição iguais, confira a indicação de cache.
3. No editor vertical teste “Seguir quem fala” em diálogo com pausas. Verifique enquadramento e legendas após exportar um corte. Marque o rosto manualmente se necessário.
4. Em caso de erro, registre o horário e revise o conteúdo de %LOCALAPPDATA%\br.cortesautomaticos.lab2\logs antes de compartilhar.

## Migração e desempenho

Rust passa a calcular a duração do PCM no acesso ao cache, reunir blocos do Whisper pela posição central das falas nas sobreposições e agrupar palavras sem alterar os tempos das legendas originais. FFprobe cobre formatos não reconhecidos. Ainda há dependências de Node no servidor, orquestração, renderização e visão. O editor usa JavaScript.

O carregamento do Qwen 3.5 9B pode começar durante o Whisper em solicitações locais de um corte em Normal, com áudio de até 90 segundos, contexto adaptativo e aceleração automática. Exige mais de 14 GiB livres de RAM no início, pelo menos 10 GiB na segunda checagem e detecção de placa com pelo menos 7 GiB e 4 GiB livres. O diagnóstico de VRAM é uma estimativa. Sem recursos suficientes, o carregamento permanece sequencial. O pedido compacto usa uma única janela de até 180 segundos e limita a resposta a uma sugestão. A seleção continua baseada na transcrição, sem rastrear rostos antes do editor.

## Ensaios

Ryzen 7 5700X, Radeon RX 5700 XT, Whisper Large-v3 Vulkan, Qwen 3.5 9B. Arquivo CORREÇÃO.mp4, 36,76 segundos. Um corte vertical fixo de 20 segundos. Cada execução usou perfil temporário novo, sem cache de transcrição. Medida da solicitação até a revisão, sem exportação, com consulta a cada segundo. O cache de disco do Windows não foi reiniciado.

A Alpha 5 levou 43,883 s. Um ensaio intermediário de 35,048 s na Alpha 6 devolveu somente um trecho genérico e foi excluído da comparação. O pedido compacto foi corrigido para exigir a melhor sequência disponível e nota baixa quando faltar contexto.

Com o pedido corrigido, as duas execuções finais em Normal levaram 35,063 e 34,964 s. A média de 35,014 s foi 20,2% inferior à referência. Ambas escolheram 12,54 a 32,54 s com nota 42, mesmo intervalo da Alpha 5, que atribuiu nota 85. O vídeo é uma explicação técnica. A diferença de pontuação exige revisão humana. O diagnóstico confirmou pré-carregamento e 50 tokens gerados em ambas as execuções.

A revisão contextual em Máxima levou 69,289 s. O percurso de Máxima foi exercitado antes do último ajuste exclusivo do pedido compacto em Normal. Uma amostra curta não demonstra melhoria geral de qualidade ou de velocidade em vídeos longos.

## Falante ativo

Após silêncio, oclusão ou perda de rosto, o algoritmo volta a exigir evidência de movimento. No teste sintético com dois rostos a 8 fps, houve 23 indicações corretas em 34 quadros com fala visível, seis abstenções no silêncio ou na oclusão e duas trocas em 375 ms. Onze quadros com fala visível ficaram sem indicação.

Na entrevista real de 73,56 s, os primeiros 30 s levaram 2,408 s e geraram 45 pontos. As regiões horizontais em quatro janelas foram estimadas visualmente em amostras de um quadro por segundo. Foram 0 pontos de 0 a 1,75 s, 6 de 2,5 a 6,5 s, 29 de 7,5 a 22 s e 6 de 25,5 a 30 s. Todos os 41 pontos nessas janelas ficaram na região esperada. Quatro pontos fora das janelas não foram avaliados. Isso verifica o enquadramento em uma amostra, sem rotulação independente do áudio por falante. Não é uma taxa de acerto geral.

## Verificação

167 testes Node e 10 Rust passaram. Formatação e Clippy nos binários speech e selector passaram. O vinculador GNU ainda informa manifestos duplicados. Falta homologar em outro Windows, NVIDIA e lives longas.

Instalador de 205303928 bytes. SHA-256 8B3FA6F99695C1ECCFFA885B88B0CA63284F7AFEEE3F42F7CFD5D76A862303D4. Atalho e 238 arquivos verificados, abertura confirmada por uiReady e trava de arquivo testada. O diagnóstico anterior foi reutilizado.
