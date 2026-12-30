# Plano: correções, qualidade dos cortes, interface, envio e velocidade

Base: 0.12.1 publicada. Público: quem baixa pelo GitHub e nunca editou vídeo.

## Decisões do dono
- Ordem: bugs e qualidade primeiro.
- O que incomoda: escolhe momento fraco; começa ou acaba mal.
- Títulos chamativos e fiéis: só prometem o que é dito no corte.
- Se faltam momentos bons, entregar menos cortes e dizer o motivo.
- PC sem placa: a pessoa escolhe entre "Mais rápido" e "Mais preciso".
- Testes podem gerar cortes no PC do dono, com um vídeo curto de amostra. Nunca com vídeos do dono sem pedir.
- Envio sem conta de desenvolvedor: abrir a página oficial com tudo pronto.
- Economizar tokens. Publicar cada versão só com aprovação.

## Regras de execução
- Teste que falha antes de cada correção. Projetos antigos continuam abrindo. Sem dependência nova no npm.
- Até dois agentes por etapa, cada um em seu worktree e com arquivos exclusivos. Trechos de `server.js` ficam com a sessão principal.
- Cada agente recebe só a tarefa, os arquivos e o teste, e responde em até 200 palavras. Uma revisão por etapa.
- Suíte completa e prévia no fim de cada etapa. Nomes de modelos e ferramentas não aparecem na tela.

## Etapa 1: bugs (0.13.0)
| # | Problema | Correção | Arquivos | Pronto quando |
|---|---|---|---|---|
| 1.1 | "Mover componentes" e "Reparar" falham na versão do GitHub: os códigos de verificação de Node e FFmpeg são os do PC do dono (conferido no pacote publicado) | Gerar `tool-manifest` no empacotamento, a partir dos arquivos que vão no pacote | `scripts/`, `tool-manifest.js`, `maintenance.js`, validador | validador compara o manifesto com o pacote e barra diferença |
| 1.2 | O programa que baixa vídeos nunca se atualiza sozinho; se o YouTube mudar, os links falham até sair outro instalador | Quando o download falhar por versão antiga, buscar a oficial, conferir o código de verificação, guardar na pasta do app e tentar de novo uma vez | módulo novo `downloader-update.js`, chamada em `server.js` | verificação errada é recusada; sem internet mantém a atual |
| 1.3 | Na fila, falta de chave ou modelo marca todos os vídeos com erro | Pausar a fila quando só a pessoa pode resolver, também em erro 400 com código | `project-queue.js`, `server.js` ~4410 | fila com 3 vídeos pausa no primeiro e continua depois |
| 1.4 | Vídeo de link sem som mostra erro técnico em inglês | Checar o áudio após o download e explicar em português | `server.js` ~2010 | mensagem clara, sem texto do FFmpeg |
| 1.5 | Edição feita durante um processamento pode constar como salva sem ter sido gravada (provável) | Reproduzir; manter pendente e gravar depois | `project-review.js`, `editor-store.js` | teste com gravação bloqueada |
| 1.6 | Clicar em Gerar sem link vira notificação "Pendente" | Erro de preenchimento fica só na tela | `pilot-ui.js` | nenhum aviso criado |

## Etapa 2: qualidade dos cortes e textos (0.13.0)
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

## Etapa 3: interface e envio (0.14.0)
| # | Mudança |
|---|---|
| 3.1 | **Meus cortes** em cartões: miniatura, estado, um botão principal, "Apagar" discreto |
| 3.2 | **Espera**: "Faltam cerca de X min", "Pode minimizar", falha com frase simples e "Tentar de novo" |
| 3.3 | **Exportar**: uma única opção de legenda, igual à prévia (confirmar antes no app real) |
| 3.4 | **Título, descrição e hashtags** no Exportar e em cada corte pronto |
| 3.5 | **Enviar**: a página oficial já abre hoje, mas copia o caminho do arquivo. Passa a abrir a pasta com o vídeo selecionado e a ter "Copiar título" e "Copiar descrição" da rede escolhida |
| 3.6 | Editor em janela pequena sem rolagem na barra; botões com nome da ação; aviso de formato correto; sem "TalkNet", "WhisperX" ou nome de modelo |

O app não entra no site, não lê a conta e não clica em publicar pela pessoa.

### Envio direto: fora deste plano
- YouTube: possível só com cadastro no Google; as regras proíbem embutir credencial em projeto de código aberto, e há teto de envios por dia no projeto.
- Instagram: conta profissional, chave secreta e revisão da Meta; na prática, exige servidor.
- TikTok: sem auditoria, só publica como privado; as regras recusam apps que copiam conteúdo de outras plataformas.
- Rever se o dono criar os cadastros. YouTube seria o primeiro.

## Etapa 4: velocidade (0.15.0)
Medir antes e depois, com a mesma amostra; ganhos abaixo são estimativas.

| # | Mudança | Ganho esperado |
|---|---|---|
| 4.1 | Mesmo tamanho de contexto nos pedidos, para a IA não ser recarregada | 5 a 40 s por recarga evitada |
| 4.2 | Baixar só o áudio primeiro e buscar em HD só os cortes. Medir também o efeito no editor antes de ligar | minutos em vídeo longo |
| 4.3 | Baixar os trechos em paralelo (2 por vez) e sem recodificar, se o corte continuar exato | 2 a 3× com 3 ou mais cortes |
| 4.4 | PC sem placa: escolha "Mais rápido" ou "Mais preciso", pular silêncio | 3 a 5× na transcrição |
| 4.5 | Exportar 2 cortes ao mesmo tempo quando a placa de vídeo codifica | cerca de 1,5× |

## Fora do plano
Servidor próprio, conta paga, assinatura digital, envio automático pelo site das redes.
