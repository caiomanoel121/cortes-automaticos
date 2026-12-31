# Plano: correções, qualidade dos cortes, interface, envio e velocidade

Base: 0.12.1 publicada. Público: quem baixa pelo GitHub e nunca editou vídeo.

## Decisões do dono
- Tudo sai em uma versão só, a 0.13.0. Ordem do trabalho: bugs, qualidade, interface e envio, velocidade. Um instalador de teste no PC do dono ao fim da etapa 3.
- O que incomoda: escolhe momento fraco; começa ou acaba mal.
- Títulos chamativos e fiéis: só prometem o que é dito no corte.
- Se faltam momentos bons, entregar menos cortes e dizer o motivo.
- PC sem placa: a pessoa escolhe entre "Mais rápido" e "Mais preciso".
- Testes podem gerar cortes no PC do dono, com um vídeo curto de amostra. Nunca com vídeos do dono sem pedir.
- Envio sem conta de desenvolvedor: abrir a página oficial com tudo pronto.
- Interface: roxo e logo atuais, mais ousada: capas grandes, botões grandes, mais cor e animação, menos texto. O dono viu o desenho das três telas e pediu a mesma organização com mais ousadia.
- **Editor** entra no menu do topo e abre uma tela de escolha.
- Legendas: seis estilos virais novos, amostra em movimento e ajuste de cor, tamanho e lugar já na tela Criar.
- Economizar tokens. Publicar cada versão só com aprovação.

## Regras de execução
- Teste que falha antes de cada correção. Projetos antigos continuam abrindo. Sem dependência nova no npm.
- Até dois agentes por etapa, cada um em seu worktree e com arquivos exclusivos. Trechos de `server.js` ficam com a sessão principal.
- Cada agente recebe só a tarefa, os arquivos e o teste, e responde em até 200 palavras. Uma revisão por etapa.
- Suíte completa e prévia no fim de cada etapa. Nomes de modelos e ferramentas não aparecem na tela.

## Etapa 1: bugs
| # | Problema | Correção | Arquivos | Pronto quando |
|---|---|---|---|---|
| 1.1 | "Mover componentes" e "Reparar" falham na versão do GitHub: os códigos de verificação de Node e FFmpeg são os do PC do dono (conferido no pacote publicado) | Gerar `tool-manifest` no empacotamento, a partir dos arquivos que vão no pacote | `scripts/`, `tool-manifest.js`, `maintenance.js`, validador | validador compara o manifesto com o pacote e barra diferença |
| 1.2 | O programa que baixa vídeos nunca se atualiza sozinho; se o YouTube mudar, os links falham até sair outro instalador | Quando o download falhar por versão antiga, buscar a oficial, conferir o código de verificação, guardar na pasta do app e tentar de novo uma vez | módulo novo `downloader-update.js`, chamada em `server.js` | verificação errada é recusada; sem internet mantém a atual |
| 1.3 | Na fila, falta de chave ou modelo marca todos os vídeos com erro | Pausar a fila quando só a pessoa pode resolver, também em erro 400 com código | `project-queue.js`, `server.js` ~4410 | fila com 3 vídeos pausa no primeiro e continua depois |
| 1.4 | Vídeo de link sem som mostra erro técnico em inglês | Checar o áudio após o download e explicar em português | `server.js` ~2010 | mensagem clara, sem texto do FFmpeg |
| 1.5 | Edição feita durante um processamento pode constar como salva sem ter sido gravada (provável) | Reproduzir; manter pendente e gravar depois | `project-review.js`, `editor-store.js` | teste com gravação bloqueada |
| 1.6 | Clicar em Gerar sem link vira notificação "Pendente" | Erro de preenchimento fica só na tela | `pilot-ui.js` | nenhum aviso criado |

## Etapa 2: qualidade dos cortes e textos
Primeiro a régua: 12 transcrições inventadas (conversa, jogo, aula, entrevista), com momentos bons, começo e fim marcados. Guardar o resultado atual antes de mudar.

| # | Problema | Correção |
|---|---|---|
| 2.1 | Nota única, sem critérios | Notas separadas de gancho, contexto e desfecho, somadas no código; Normal e Máxima |
| 2.2 | Sem pausa por perto, o corte fica com o limite cru (`naturalReviewBounds`); duração fixa muda o começo depois do ajuste (`clip-checks.fixed`) | Encaixar começo e fim em falas completas usando o tempo das palavras; duração fixa vira "perto de X segundos"; borda incompleta perde nota |
| 2.3 | A segunda passada completa a lista com repetidos (`selectRankedClips`) | Entregar só os bons, com aviso "Encontramos 6 momentos bons" |
| 2.4 | Picos de áudio chegam como lista solta | Marcar o pico na própria fala |
| 2.5 | Título só vale se for frase literal, senão vira "Trecho da live · 1:23" (`groundClip`) | Título livre, checado contra a fala: nomes, números e negações precisam existir no corte; reserva é a melhor frase dita |
| 2.6 | Descrição copia frases; não há texto por rede | Um pedido curto por corte: título, descrição e hashtags para YouTube, Instagram e TikTok, com limites no código |
| 2.7 | Mudar começo ou fim não atualiza o título; exportação corta palavra ao meio em 72 letras | Oferecer "Atualizar título" e cortar no fim da palavra |
| 2.8 | Títulos editados pela pessoa não ensinam o app | Usar até 3 títulos editados como exemplo, só no PC |

Metas contra a régua, iguais ou melhores em todas: momento certo (sobreposição ≥ 50%), começo e fim completos ≥ 90%, zero repetidos, zero "Trecho da live", zero nome ou número inventado, tempo de IA até 15% maior.
Mudança que não melhorar a régua não entra.

### Resultado (feito em 30/12/2026)
Régua em `scripts/cut-quality.cjs`: 14 transcrições **inventadas**, 38 histórias. Nenhum vídeo real anotado foi medido. Hardware: RX 5700 XT 8 GB, 32 GB de RAM.

| Medida | Leve, 45 s: antes (12 vídeos) → depois (14) | Leve, automático: antes → depois | Normal, 45 s, só conferência: antes → depois |
|---|---|---|---|
| Histórias achadas | 33/36 → 34/38 | 17/38 → 27/38 | 15/18 → 15/18 |
| Começo em fala completa | 6% → 100% | 100% → 100% | 6% → 100% |
| Fim em fala completa | 76% → 100% | 100% → 100% | 94% → 100% |
| Do começo ao desfecho, sem sobra | 0% → 80% | 44% → 63% | 0% → 80% |
| Conversa sobrando | 37% → 4% | 16% → 14% | 38% → 9% |

- Normal no automático, só depois: 12/18 histórias, 75% completas. Não há medida de antes.
- 2.1 saiu diferente: pedir três notas na mesma pergunta piorou a escolha. No lugar, uma segunda pergunta curta lê cada corte sozinho.
- 2.5 saiu mais rígido: a IA pode encurtar uma fala, mas não trocar palavras. O título livre inventava fatos.
- 2.4 não entrou: a régua não tem áudio para provar ganho.
- A segunda pergunta passa da meta de 15% de tempo de IA. Tratar na Etapa 4, junto com o modelo normal, que rende perto de 10 palavras por segundo neste PC contra 80 do leve.

## Etapa 3: interface e envio
| # | Tela | Mudança | Pronto quando |
|---|---|---|---|
| 3.1 | Criar, legendas | Hoje é uma fileira de nomes. Passa a ser uma grade de amostras em movimento, com a legenda sobre uma imagem em pé. A amostra usa as mesmas medidas do vídeo final | cada amostra igual ao quadro exportado |
| 3.2 | Criar, legendas | Seis estilos novos com contorno forte e animação, além dos cinco atuais e de "Sem legenda"; todos disponíveis no editor | prévia e exportação iguais nos três formatos |
| 3.3 | Criar, legendas | Abaixo da grade: cor, tamanho e lugar (em cima, meio, embaixo), aplicados à amostra na hora e lembrados na próxima vez | a escolha chega a todos os cortes gerados |
| 3.4 | Criar | Formato com figuras maiores; qualidade, quantidade, duração e conteúdo em "Mais opções" | tudo cabe em 1280×800 sem rolar antes de "Mais opções" |
| 3.5 | Topo | **Editor** no menu, com a tela "O que vamos editar?": projetos recentes com capa, ou um vídeo do PC, sem IA. "Editar um vídeo sem IA" sai de Criar | sem projetos, mostra só o vídeo do PC |
| 3.6 | Meus cortes | Um cartão grande por vídeo: capa, nome, quantos cortes, quantos exportados, progresso com tempo restante. Um botão principal; apagar e abrir pasta em "…" | projeto antigo sem capa ganha uma do vídeo; vídeo ausente avisa |
| 3.7 | Cortes para escolher | Ao abrir um vídeo ou terminar de gerar: capa grande que toca, título e descrição editáveis, duração, nota em palavras, e Exportar, Editar, Trocar capa e Descartar com desfazer. Setas e teclado passam ao próximo; faixa de capas embaixo | funciona com 1 e com 30 cortes, só pelo teclado também |
| 3.8 | Espera | "Faltam cerca de X min", "Pode minimizar"; falha com frase simples e "Tentar de novo" | nenhuma mensagem técnica na tela |
| 3.9 | Exportar | Uma única opção de legenda, igual à prévia | o vídeo sai como a prévia |
| 3.10 | Enviar | A página oficial já abre hoje, mas copia o caminho do arquivo. Passa a abrir a pasta com o vídeo selecionado e a ter "Copiar título" e "Copiar descrição" de cada rede | testado nas três redes até a página abrir |
| 3.11 | Editor | Barra sem rolagem em janela pequena; botões com o nome da ação; aviso de formato correto; sem nome de modelo ou ferramenta | 900×720 e 1280×800 |

Animações curtas, desligadas para quem reduz movimento no Windows, sem pesar em PC fraco. Contraste e foco visíveis.
O app não entra no site, não lê a conta e não clica em publicar pela pessoa.
Antes do código: um desenho mais ousado de 3.1, 3.6 e 3.7 para o dono aprovar.

### Envio direto: fora deste plano
- YouTube: possível só com cadastro no Google; as regras proíbem embutir credencial em projeto de código aberto, e há teto de envios por dia no projeto.
- Instagram: conta profissional, chave secreta e revisão da Meta; na prática, exige servidor.
- TikTok: sem auditoria, só publica como privado; as regras recusam apps que copiam conteúdo de outras plataformas.
- Rever se o dono criar os cadastros. YouTube seria o primeiro.

## Etapa 4: velocidade
Medir antes e depois, com a mesma amostra; ganhos abaixo são estimativas.

| # | Mudança | Ganho esperado |
|---|---|---|
| 4.1 | Mesmo tamanho de contexto nos pedidos, para a IA não ser recarregada | 5 a 40 s por recarga evitada |
| 4.2 | Baixar só o áudio primeiro e buscar em HD só os cortes. Medir também o efeito no editor antes de ligar | minutos em vídeo longo |
| 4.3 | Baixar os trechos em paralelo (2 por vez) e sem recodificar, se o corte continuar exato | 2 a 3× com 3 ou mais cortes |
| 4.4 | PC sem placa: escolha "Mais rápido" ou "Mais preciso", pular silêncio | 3 a 5× na transcrição |
| 4.5 | Exportar 2 cortes ao mesmo tempo quando a placa de vídeo codifica | cerca de 1,5× |

### Resultado (feito em 31/12/2026)
Hardware: Ryzen 7 5700X, RX 5700 XT 8 GB, 32 GB. Vídeo: 200 s de uma amostra real, sem anotação de cortes. Uma rodada por medida.

| Medida | Antes | Depois |
|---|---|---|
| Transcrição de 180 s, placa | 37 s | 22 s (12 s em "Mais rápida") |
| Modo Normal até ter os cortes | 96 s e nenhum corte (44 s só carregando a IA) | 39 s, 2 cortes |
| Exportar 1 corte de 60 s, perfil Leve | 51 s | 20 a 25 s |
| Exportar 3 cortes de 20 s | 21 s, um por vez | 17 s, dois por vez |
| Transcrição de 60 s sem placa, versão compacta | 94 s com 2 núcleos | 59 s com 4 |

- IA leve contra a completa na régua inventada, 18 histórias: 16 contra 15 em 45 s; 11 contra 12 no automático.
- 4.2 feita de outro jeito: um só baixador traz o áudio e segue com o vídeo inteiro, então o editor não perde nada. Vídeo real de 10 min (83 MB): de 124 s para 122 s em internet rápida. Com 700 KB/s: 135 s; pela conta, seriam perto de 240 s esperando o vídeo. Dois baixadores no mesmo vídeo levavam erro 403, por isso é um só.
- 4.3: trechos em dupla, só em projetos antigos sem o vídeo inteiro. 4 trechos: 144 s para 93 s, com um 403 em cada rodada. O trecho recusado é repetido sozinho. Continua recodificando.
- 4.4: sem placa, "Mais rápida" só ganha 28% (42 s contra 59 s, 8 núcleos). Virou escolha, não padrão.
- 4.4, silêncio: 110 s de áudio com 50 s de silêncio (sintético), sem placa: 51 s para 34 s. Erro mediano no início das palavras 0,02 s para 0,00 s. O filtro pronto do Whisper levava 24 s, mas o erro subia para 0,13 s, então não foi usado. Fala sem silêncio longo não muda.

## Fora do plano
Servidor próprio, conta paga, assinatura digital, envio automático pelo site das redes.
