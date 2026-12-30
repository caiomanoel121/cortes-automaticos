# Interface enxuta e editor completo

Situação: aguardando aprovação do dono. Base: 0.6.0, branch `motor-rust`.

## Por quê

O app funciona, mas mostra opções demais: a tela Criar tem cerca de 40 controles para um caminho que precisa de 3 cliques. O editor tem muita função, porém repetida e espalhada. O público inclui gente que baixa pelo GitHub e nunca editou vídeo. O dono quer "o mais enxuto possível" e, no editor, "as funções que tem no CapCut, bem completo".

Princípio que resolve os dois pedidos: **completo por dentro, enxuto por fora**. Cada função aparece quando o item certo é selecionado ou dentro de "Mais ajustes".

## Metas

- Do link aos cortes sem abrir configuração nenhuma.
- Editor que um iniciante usa sem manual e que cobre a lista de funções abaixo.
- O que aparece na prévia sai igual no MP4.
- Projetos antigos continuam abrindo com o mesmo resultado.

## Fora do escopo

- Biblioteca de músicas, figurinhas e modelos do CapCut. A pessoa importa os próprios arquivos.
- Avatares e geração de vídeo por IA, nuvem, contas e trabalho em equipe.
- Trocar o visual rosa, criar tema claro ou refazer o app em outro framework.

## Seria um fracasso se

- um projeto antigo não abrisse ou mudasse de resultado;
- a prévia mostrasse algo que o MP4 não tem;
- o editor completo voltasse a encher a tela de botões;
- o instalador crescesse por causa de modelos de IA que poucos usam.

## Limites

- Preservar projetos v1, autenticação local, precisão temporal e identidade visual (AGENTS.md).
- Não gerar cortes no PC do dono para testar. Abrir telas para conferir é permitido.
- Nada vai para o GitHub sem aprovação do dono, a cada envio.
- Tudo roda no PC da pessoa. Janela mínima atual: 780 × 640.

## Caminhos considerados

- **A. Reformar o app atual, tela por tela (escolhido).** Reaproveita servidor, exportação e projetos. Em troca, parte do código antigo fica escondida até a limpeza.
- **B. Editor novo ao lado do antigo.** Permite voltar atrás, mas são dois editores para manter e o app fica menos enxuto.
- **C. Refazer a interface do zero.** Código mais limpo, porém mais demorado e arriscado.

O dono escolheu os modelos Criar A e Editor C, viu os três caminhos com a recomendação do A e aprovou a sequência de 6 atualizações com reforma tela por tela.

## Visual

Conjunto único de variáveis CSS, num arquivo novo carregado por último, aplicado uma tela por vez:

| Uso | Valor |
|---|---|
| Fundo, painel, campo | `#130d20`, `#201531`, `#2a1c3d` |
| Linha, borda de controle | `#493556`, `#6d5480` |
| Texto, texto secundário | `#fff7ff`, `#bfb0cf` |
| Ação principal | `#fa609f` com texto `#21122e` |
| Edição e linha do tempo | `#95e4e5` |
| Degradê atual | só no botão "Gerar cortes" |

Segoe UI. Letras de 12, 14, 16, 22 e 28 px. Raios de 8 e 12 px. Três botões: principal, secundário e texto. Área clicável mínima de 28 px no editor e 36 px fora dele. Foco do teclado sempre visível. Ícones em SVG com nome acessível.

As cores e fontes das legendas gravadas no vídeo não mudam. Regras antigas só saem depois que a tela correspondente foi migrada e comparada.

## Atualização 1: Criar e Configurações

**Barra superior**, no lugar da barra lateral atual: Criar, Meus cortes, Configurações. Meus cortes reúne as telas atuais "Cortes" (andamento, revisão e resultados do projeto aberto) e "Projetos salvos" (lista abaixo). O sino e o apoio por Pix continuam, no canto direito e nas Configurações.

**Criar:**

```
            Qual vídeo vamos cortar?
  [ Cole o link do vídeo          Escolher arquivo ]
  [mini]  Câmera em cima, legenda clássica    Mudar
          O app escolhe a quantidade e a duração
  [               Gerar cortes                     ]
  Editar um vídeo sem IA
```

- "Mudar" abre, na mesma tela, formato, canto da câmera (só quando o formato usa câmera), legenda, quantidade, duração, tipo de conteúdo e "Exportar sem revisar", com miniaturas.
- O app lembra as escolhas entre aberturas. Primeiro uso: câmera em cima, canto superior esquerdo, legenda clássica, quantidade e duração automáticas, com revisão.
- Os 6 ajustes de qualidade e os 4 sinais de IA ficam nos padrões atuais e vão para Configurações > Avançado.
- Link inválido, falta de espaço e modelo ausente aparecem junto do campo, com o próximo passo.

**Configurações:** três grupos.

1. **Geral:** pastas, YouTube, atualização, apoio.
2. **Inteligência:** modelo de IA, perfil de desempenho, aprendizado.
3. **Avançado**, fechado por padrão: qualidade, codificação, GPU, memória, threads, contexto, Vulkan, Python, chaves, tokens e diagnóstico. A tela Desempenho vem para cá.

Tudo salva sozinho, com um aviso discreto de "Salvo". Chaves e tokens são a exceção: têm botão próprio, para não gravar valor pela metade. Lixeira, quantidade, legenda e "Abrir pasta" ficam em um lugar só.

**Regra técnica:** os ids lidos por `projectOptions` e pelo pedido de geração continuam existindo; controles saem da vista, não do contrato. Arquivo novo de interface entra em `UI_FILES` (`server.js`, que tem a lista inicial e acréscimos no fim do arquivo) e no pacote.

## Atualização 2: editor reorganizado

```
[Voltar  Nome do projeto            Desfazer Refazer  Exportar]
[Cortes | Texto ] [        Prévia + play        ] [Item clicado]
[Dividir Apagar +Texto +Mídia                Atalhos      Zoom ]
[Vídeo ][Vídeo ][Vídeo ]
[legenda][legenda]   [texto]   [mídia]   [áudio]
```

- Os modos Simples e Profissional deixam de existir; há um editor só.
- **Esquerda:** lista de cortes ou texto. Nesta atualização, o texto serve para navegar e corrigir legenda; apagar o vídeo pelo texto chega na 3.
- **Direita:** muda conforme a seleção (vídeo, legenda, texto, mídia, áudio). Sem seleção, mostra o formato do corte. Mostra poucos controles; o resto fica em "Mais ajustes".
- **Exportar:** um botão, que pergunta "Este corte", "Selecionados" ou "Montagem em um vídeo só".
- **Linha do tempo:** cada corte da lista é um vídeo final. A linha mostra o corte aberto e seus trechos. Uma chave "Este corte / Montagem" mostra todos os cortes selecionados em sequência.
- **Dividir** cria trechos dentro do mesmo corte. Para virar dois vídeos, há "Separar em dois cortes" no menu do trecho, que usa a divisão atual do servidor. "Juntar cortes" fica no menu da lista.
- **Montagem** usa os cortes selecionados, na ordem da lista, como a exportação atual. As faixas da montagem (`globalTracks`) são editadas só nessa visão e continuam em tempo final. Corte já exportado aparece bloqueado.
- Dividir, apagar fechando o espaço, aparar nas bordas, reordenar, encaixe, zoom, copiar e colar, marcadores e seleção múltipla.
- **Desfazer único** para tudo o que muda o corte, com pelo menos 80 passos na sessão, inclusive apagar um corte inteiro. Arrastar conta como um passo. Ele substitui os históricos atuais de cortes (que vive na memória do servidor), faixas, legendas e tempo. Reabrir o projeto começa um histórico vazio, como hoje.
- **Atalhos:** Espaço reproduz, Ctrl+B divide, Q e W apagam à esquerda e à direita do cursor, Delete apaga, Ctrl+Z e Ctrl+Y, Ctrl+C e Ctrl+V, setas andam um quadro, I e O marcam início e fim. Não disparam ao digitar. S continua dividindo.
- **Prévia fiel:** corrigir título (aparece só nos 4 segundos iniciais do MP4), volume acima de 100%, tom de cor e quadrado. O MP4 atual é a referência, para não mudar projetos antigos.
- **Legenda livre** (pedido em 30/12/2026): arrastar a legenda para qualquer lugar da prévia, em todos os formatos, para um corte ou para todos, com o mesmo resultado no MP4.
- **Ver resultado:** os efeitos atuais que o navegador não reproduz ao vivo (ruído, voz, volume igualado, estabilização) são conferidos num trecho de até 10 segundos em baixa resolução, feito com o mesmo grafo da exportação e guardado em pasta temporária. Efeitos novos das outras atualizações usam o mesmo recurso.

## Atualização 3: texto e movimento

- **Texto:** selecionar palavras e apagar remove o trecho do vídeo, com respiro curto nas emendas. O trecho fica riscado e pode voltar. Botão "Remover pausas e repetições", sempre com revisão antes de aplicar. Sem tempo por palavra, a menor unidade é a frase.
- **Transições** entre trechos e entre cortes da montagem: esmaecer, deslizar, zoom e varredura. A duração é limitada pelo menor trecho vizinho.
- **Animações** de entrada, saída e contínua para texto e mídia.
- **Keyframes** de posição, tamanho, giro, opacidade e volume, com quatro curvas: linear, suave no início, no fim e nos dois. Um losango no controle cria o ponto; ele aparece na linha do tempo.

## Atualização 4: velocidade e visual

- Velocidade de 0,25x a 4x (hoje vai de 0,5x a 2x), curvas prontas e editáveis, congelar quadro e vídeo ao contrário. O tom da voz é mantido entre 0,5x e 2x.
- Filtros prontos com intensidade, máscaras (retângulo, círculo, linha, com borda suave) e modos de mistura (normal, multiplicar, tela, sobrepor, somar).
- Reverso limitado a trechos de 30 segundos, pelo uso de memória.

## Atualização 5: áudio e modelos animados

- Gravar narração pelo microfone, com contagem e permissão pedida só nesse momento.
- Separar o áudio do vídeo em faixa própria.
- Baixar a música quando alguém fala, usando os tempos da transcrição.
- Modelos próprios de texto e legenda animada, incluindo palavra destacada. A pessoa pode salvar os seus.

## Atualização 6: melhorar áudio e imagem

Dois botões: **Melhorar áudio** e **Melhorar imagem**. Cada um aplica um conjunto pronto, com antes e depois. Os ajustes finos ficam em "Mais ajustes".

- **Sem modelo extra:** ruído, voz mais clara, volume igualado, equalizador com opções prontas, luz, cor, nitidez, granulado, tremulação de luz, estabilizar.
- **Com modelo ou processamento pesado:** separar voz, reduzir eco, aumentar resolução, remover fundo, câmera lenta suave, retoque leve de pele.

Os modelos são baixados só por quem usa, com tamanho informado antes, conferência por hash e opção de apagar. O app mostra tempo estimado, permite cancelar e guarda o resultado para não refazer. Sem GPU compatível, avisa que será lento e permite seguir.

Antes de planejar esta parte, um teste curto escolhe cada modelo por licença, tamanho, velocidade e qualidade. O que não passar é apresentado ao dono, não retirado em silêncio.

**Estado em 30/12/2026:** limpar voz (DeepFilterNet), remover fundo (MODNet), câmera lenta suave e suavizar pele (filtros do FFmpeg) estão na 0.12.0. Testados e deixados de fora: RIFE, menos fiel que o FFmpeg nas medições; Real-ESRGAN, que deixa o rosto artificial. Separar voz da música em faixas ficou de fora pela licença do modelo; reduzir eco, porque o DeepFilterNet melhorou pouco.

## Dados do projeto

- `version` continua 1. Os campos novos são opcionais e aditivos.
- Um corte pode ganhar `pieces`: lista ordenada de `{id,start,end}` no tempo da fonte, com campos opcionais de velocidade, congelamento, reverso e transição. Sem `pieces`, o corte vale o trecho único `start`–`end`.
- Com `pieces`, `start` e `end` guardam o menor início e o maior fim, para as partes que só leem esses campos.
- `pieces`, sua conversão de tempo e a exportação com vários trechos entram na atualização 2. Os campos opcionais de cada trecho chegam com a função correspondente.
- **Velocidade:** `effects.speed` continua sendo a do corte inteiro (hoje de 0,5x a 2x). A velocidade do trecho multiplica a do corte. O valor final fica entre 0,25x e 4x.
- **Pausas:** `skipPauses` continua funcionando como hoje e age dentro de cada trecho, sem criar `pieces`. "Remover pausas e repetições" (atualização 3) cria `pieces` e desliga `skipPauses` naquele corte, para não cortar duas vezes. Projeto antigo não é convertido sozinho.
- **Faixas:** valem as duas regras atuais. Faixa com `linked` acompanha a fonte: apagar ou mover um trecho leva junto a parte presa a ele. Faixa sem `linked` fica no tempo final e não se move. Texto e mídia novos nascem presos ao vídeo; música e narração nascem soltas.
- Keyframes ficam no item que animam, em tempo relativo ao item.
- Legendas continuam no tempo da fonte. Uma função única converte entre tempo da fonte e tempo final.
- Antes da primeira gravação com campos novos, o app guarda uma cópia do projeto original. A 0.6.0 não entende `pieces`; as notas da versão avisam.
- Clipe já exportado continua protegido: editar abre uma cópia.
- Campos por corte, projeto e faixa que existem hoje são preservados, inclusive os que o editor não reconhece.

## Como as partes se dividem

- **Estado do editor:** dono único do corte aberto, da seleção e do histórico. As telas pedem mudanças a ele, e ele salva sozinho.
- **Tempo:** funções puras de conversão, divisão e remoção, usadas pela tela e pelo servidor.
- **Efeitos:** uma descrição única de cada efeito alimenta a prévia (canvas) e a exportação (FFmpeg).
- **Linha do tempo, inspetor, texto e prévia:** módulos separados, que só conversam pelo estado.

O código atual é ligado por variáveis globais e pela ordem dos scripts. A troca é gradual: o módulo novo assume uma função, os testes passam, a versão antiga sai. Ao fim da atualização 2 não pode haver dois donos do mesmo dado.

## Falhas

- Se salvar falhar, a edição fica na tela, com aviso e nova tentativa.
- Mídia sumida aparece como item vazio com "Localizar arquivo"; a exportação explica o que falta.
- "Ver resultado" que falha não altera o projeto.
- Projeto com efeito desconhecido abre, preserva o dado e avisa.

## Conferência

- `npm test` e `cargo test --manifest-path motor/Cargo.toml` em cada atualização, com testes novos escritos antes do código.
- Projetos de exemplo de versões anteriores: abrir, salvar e comparar os campos.
- Prévia e exportação: vídeo sintético de poucos segundos, quadros comparados em instantes fixos. Roda no GitHub Actions, em fluxo separado do de publicação, e só depois que o dono aprovar o envio da branch. Não usa vídeos do dono.
- Telas abertas em 780 × 640, 1280 × 800 e 1920 × 1080, com teclado e zoom de texto.
- Uma função só é anunciada depois de conferida na prévia e no MP4.

## Entrega

Cada atualização tem plano, commits locais, notas e aprovação próprias, e deixa o app inteiro e utilizável. Numeração prevista: 0.7.0 a 0.12.0. O plano detalhado é escrito uma atualização por vez, começando pela 1.

## Decisões minhas, para o dono conferir

1. Tirar a troca Simples/Profissional e ficar com um editor só.
2. Cada corte é um vídeo; a montagem é uma visão à parte.
3. Projetos salvos dentro de Meus cortes, e Desempenho dentro de Avançado.
4. O MP4 atual é a referência quando prévia e exportação divergem. Por isso o título segue aparecendo só nos 4 primeiros segundos.
5. Limites: reverso de até 30 segundos e velocidade de 0,25x a 4x.
6. Em PC fraco o app avisa que vai demorar, mas não bloqueia.
7. Dividir mantém um vídeo só, como no CapCut. Separar em dois vídeos é outra ação.
8. Ao apagar um trecho, texto e imagem presos a ele somem junto; a música continua.

## A cargo de quem construir

Nomes de arquivos e módulos, desenho dos ícones, detalhes de animação, formato interno do histórico, biblioteca de execução dos modelos de IA e ordem das tarefas dentro de cada atualização.
