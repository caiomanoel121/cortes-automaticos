# Cortes Automáticos 0.6.0-alpha.10

## Teste local

Abra Cortes - Laboratório Rust 10 no Windows x64 com WebView2. Feche a Alpha 9 antes, pois o perfil br.cortesautomaticos.lab2 é compartilhado. A versão não tem assinatura digital e não foi publicada.

1. Exporte um corte com legenda de um vídeo em que a pessoa faz pausas. As palavras devem aparecer junto com a voz.
2. Compare o tempo do modo Normal com o da Alpha 9.
3. Em caso de erro, anote o horário e revise %LOCALAPPDATA%\br.cortesautomaticos.lab2\logs antes de compartilhar.

## Mudanças

- Qwen lido direto do disco (`use_mmap:false`) quando há pelo menos 15 GB de RAM, fora do modo CPU e do ajuste manual da GPU. O pré-carregamento durante o Whisper é dispensado nesse caso.
- Legendas do corte com tempos DTW do próprio Whisper. Antes, a frase era dividida pelo número de letras e as pausas eram ignoradas. Sem tempos válidos, a divisão antiga continua.
- Limpeza da transcrição (falas em silêncio e repetições) em `desktop/src/cleanup.rs`, com volta ao JavaScript em caso de falha. Os números JSON passam a ser lidos em Rust sem arredondamento.

## Medições reais

Ryzen 7 5700X, Radeon RX 5700 XT, 32 GB de RAM, Whisper Large-v3 Vulkan, Qwen 3.5 9B. Vídeos reais sem anotação humana.

Modo Normal, vídeo de 37 s, cinco rodadas alternadas por versão, perfil novo e sem cache:

| Versão | Média até a revisão | Rodadas (s) |
|---|---|---|
| Alpha 9 | 33,7 s | 33,0 33,2 33,0 33,0 36,2 |
| Alpha 10 | 25,2 s | 25,3 24,0 25,2 24,2 27,3 |

São 25% a menos, com o mesmo corte de 12,54 a 32,54 s nas dez rodadas. Em Máxima, duas rodadas por versão: 47,7 s e 28,0 s. Essas foram feitas antes de dispensar o pré-carregamento, que só atua em Normal. Quando o modelo não estava no cache do Windows, a carga na Alpha 10 levou de 18 a 44 s em outros ensaios. O ganho, portanto, varia.

No vídeo de 7 min, o aplicativo instalado repetiu os cortes da Alpha 9: 26,74 a 46,74 s em Normal e 67,18 a 87,18 s em Máxima.

Tempo das palavras, dois cortes de 20 s. O áudio foi cortado a cada segundo e transcrito de novo para contar as palavras já ditas (33 pontos válidos):

| Fonte | Erro médio | Máximo | Viés |
|---|---|---|---|
| Divisão por letras (Alpha 9) | 2,18 palavras | 6 | +2,18 |
| DTW (Alpha 10) | 0,58 palavra | 2 | +0,09 |

> Correção de 2026-12-29: o erro de 0,58 palavra foi medido nos tempos brutos do Whisper, não na legenda exportada. Em cortes com mais de uma frase, a legenda desta versão atrasa (2,65 palavras em um trecho). Corrigido na Alpha 12.

Em cinco trechos, as palavras que começavam em silêncio passaram de 48 para 4 em 424. Após algumas pausas a legenda ainda atrasa até cerca de 0,9 s. O alinhamento soma cerca de 1,5 s por corte de 20 s.

Exportações conferidas: 1080x1920 e 1920x1080, áudio e vídeo com 20,000 s, mesma taxa de quadros da origem, sem legendas sobrepostas ou fora do vídeo.

## Verificação

185 testes Node e 18 Rust passaram (6 selector, 11 speech, 1 motor). A limpeza em Rust deu resultado idêntico ao JavaScript em 40 transcrições sintéticas, com e sem divisão por palavra. Clippy sem avisos em speech e selector.

Instalador de 205433013 bytes. SHA-256 38B96A92F2DA5CF00148008F0779C4C9595A51D9679BD9A686E889CC5981BF97. 238 arquivos instalados conferidos por hash, abertura confirmada por uiReady e nenhum processo restante ao fechar.

## Pendências

Avaliar com pessoas a qualidade dos cortes em vídeos de 10 a 120 min, homologar em NVIDIA, Intel, outro Windows e lives de várias horas, comparar com a 0.5.0 antes de distribuir e continuar a migração de server.js (servidor, renderização, rosto e editor seguem em JavaScript).
