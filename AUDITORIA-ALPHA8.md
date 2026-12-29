# Cortes Automáticos 0.6.0-alpha.8

## Teste local

Abra Cortes - Laboratório Rust 8 no Windows x64 com WebView2. Feche as Alphas 2 a 7 antes, pois o perfil br.cortesautomaticos.lab2 é compartilhado. A versão não tem assinatura digital e não foi publicada.

1. Gere cortes de um vídeo com mais de 3 minutos e acompanhe a porcentagem da transcrição.
2. Pause durante a transcrição e retome. Os blocos prontos devem ser aproveitados.
3. Gere outra vez com o mesmo vídeo e confira a indicação de cache.
4. Em caso de erro, anote o horário e revise %LOCALAPPDATA%\br.cortesautomaticos.lab2\logs antes de compartilhar.

## Mudanças

- Cache de transcrição: o número de threads saiu da chave. Ele muda a velocidade, não o texto, e variava quando a detecção de hardware falhava. Transcrições guardadas por versões anteriores são refeitas uma vez.
- Transcrição em blocos: speech.exe passa a cortar o áudio, executar o Whisper, informar o progresso, repetir na CPU se a GPU falhar, salvar cada bloco e retomar. O arquivo de retomada mantém o formato, e Rust e JavaScript continuam um o trabalho do outro.
- Se o comando em Rust falhar, a transcrição volta ao JavaScript e registra whisper-rust no log. Falha do próprio Whisper não é repetida.
- Cancelar ou exceder o limite de tempo encerra também o Whisper.

O caminho em JavaScript continua no código como reserva e na edição estável. Servidor, orquestração, renderização, visão e editor ainda dependem de Node.

## Modo Normal: sem ganho

Ryzen 7 5700X, Radeon RX 5700 XT de 8 GB, Whisper Large-v3 Vulkan, Qwen 3.5 9B. CORREÇÃO.mp4, 36,76 s, um corte de 20 s, cinco rodadas alternadas por opção, perfil novo e sem cache de transcrição. Tempo até a revisão.

| Opção | Média | Mediana |
|---|---|---|
| A. Carregar o Qwen durante o Whisper, como na Alpha 7 | 32,3 s | 32,1 s |
| B. Carregar só depois do Whisper | 40,3 s | 40,1 s |
| C. Ler o modelo para a RAM durante o Whisper e carregar depois | 42,4 s | 40,3 s |

A meta era reduzir 15%. Nenhuma alternativa superou a opção A, que foi mantida. As 15 rodadas escolheram 12,54 a 32,54 s. A disputa pela GPU apareceu em uma das cinco rodadas de A, com o Whisper em 11,4 s contra mediana de 8,6 s, e custou menos que adiar o carregamento. A opção C não foi medida com o modelo fora do cache de disco do Windows.

## Paridade da transcrição

| Vídeo | Falas | Rust e JavaScript | Transcrição |
|---|---|---|---|
| CORREÇÃO.mp4, 37 s, 2 rodadas em Rust | 6 | textos e tempos idênticos | 8,8 e 8,6 s |
| Trecho real de 7 min, 3 blocos, 1 rodada em Rust | 128 | textos e tempos idênticos | 71,9 s, contra 72,4 s da Alpha 7 em seguida |

A migração não alterou a velocidade. Os 213 e 315 s registrados na Alpha 7 para o vídeo de 7 min não se repetiram nela mesma; a causa não foi identificada.

No vídeo de 7 min a Alpha 7 sugeriu 26,74 a 46,74 s em uma rodada e 130,66 a 150,66 s em outra, com a mesma transcrição. A Alpha 8 sugeriu 26,74 a 46,74 s. A escolha da IA varia entre rodadas.

Com falha simulada do comando em Rust, o vídeo de 37 s terminou pelo JavaScript com as mesmas falas. GPU indisponível, cancelamento, retomada, bloco ilegível e limite de tempo foram testados com um Whisper simulado.

## Verificação

181 testes Node e 17 Rust passaram (6 selector, 10 speech, 1 motor). Clippy sem avisos em speech e selector.

Instalador de 205378253 bytes. SHA-256 965908FA79BAF343C7B109FC97279CCE7F9225315E9BC21F7895688394C15024. 238 arquivos instalados conferidos por hash, abertura confirmada por uiReady e nenhum processo restante ao fechar.

## Depois do instalador: escolha estável dos cortes

Esta correção está no código e não está no instalador acima. Foi incluída na Alpha 9.

Em vídeos com mais de 180 s, ou com mais de um corte pedido, a seleção local usava temperatura 0,15 sem semente. No trecho de 7 min, seis repetições do mesmo pedido deram seis respostas. O terceiro candidato oscilava entre 75, 85 e 95 pontos e às vezes vencia o primeiro, sempre com 92. Com temperatura 0, seis repetições deram a mesma resposta, duas delas após recarregar o modelo.

Toda a seleção local passou a usar temperatura 0. Conferência no aplicativo, com a mesma transcrição e o modelo recarregado: Normal escolheu 26,74 a 46,74 s em 2 de 2 rodadas e Máxima escolheu 67,18 a 87,18 s em 2 de 2. Os 181 testes Node passaram.

Analisar de novo o mesmo vídeo com as mesmas opções tende a repetir os cortes. A estabilidade foi medida em um vídeo e um computador e não comprova que o corte escolhido seja o melhor. A API externa continua com temperatura 0,15.

## Pendências

Continuar a migração para Rust, acelerar o modo Normal por outro caminho, avaliar com pessoas a qualidade dos cortes escolhidos, validar o falante ativo com vídeos anotados e homologar em NVIDIA, Intel, outro Windows e lives de várias horas.
