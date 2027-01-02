# 0.14.3

- **Seus vídeos protegidos**: na 0.14.2, apagar um projeto junto com os arquivos podia apagar o vídeo de outro projeto com o mesmo título. Agora o app só apaga o que aquele projeto gravou, e o vídeo vai para a Lixeira.
- **Título que não se perde**: o que você digita enquanto o app procura outro corte continua lá, e o arquivo sai sempre com o título que estava na tela.
- **Botão +**: procura mais um corte sem sair da tela de escolha.
- **Placa de vídeo reconhecida**: se a leitura do PC falhar, o app procura a placa de outro jeito em vez de dizer que ela não existe.
- **Abrir logo de cara**: "Ver cortes" não falha mais nos primeiros segundos, enquanto a IA ainda está ligando.
- **Erro que explica**: se faltar espaço no disco ou o vídeo estiver aberto em outro programa, o app diz isso.
- **Telas**: avisos antigos somem ao trocar de corte, o andamento continua andando com outra janela na frente, e os campos do serviço online ficaram alinhados.

# 0.14.2

- **Nome do arquivo igual ao título**: o vídeo sai com o título que você escreveu, com acentos e espaços. Só ficam de fora os sinais que o Windows não aceita, como `?` e `"`. Se o nome já existir, o novo ganha "(2)".
- **Pasta mais limpa**: o arquivo de legenda não aparece mais ao lado de cada vídeo. O app guarda numa pasta escondida, e você continua podendo editar a legenda.
- **Aviso corrigido**: "Exportação cancelada" não fica mais na tela quando você exporta de novo.
- Os cortes já exportados continuam com o nome antigo.

# 0.14.1

- **Cortes mais longos e completos**: os cortes saíam com 20 a 30 segundos mesmo quando você pedia mais. Agora a duração pedida é respeitada.
- **Menos cortes bons perdidos**: a IA dos PCs com placa pequena reprovava trechos bons. Ela recebeu uma instrução mais clara.
- **Escolha mais rápida**: a IA não é mais carregada de novo no meio da análise.
- **Ajudar a corrigir erros**: os botões para salvar, relatar, ver e apagar agora aparecem. Na 0.14.0 a opção ligava, mas não guardava nada. Ligue de novo depois de atualizar.
- **Conferir os arquivos**: o texto não sai mais grudado.

# 0.14.0

- **Cortes escolhidos pela transcrição**: o app acha os momentos pelo que foi dito, pelas pausas e pela energia do áudio. A IA do PC só aprova ou reprova. Vídeos longos ficam bem mais rápidos.
- **Modo Desempenho** usa o processador inteiro e a placa de vídeo.
- **Ajudar a corrigir erros** (Configurações, Diagnóstico): se você ligar, o app guarda neste PC o que aconteceu nos últimos 20 vídeos. Você vê tudo, salva em arquivo, relata no GitHub ou apaga. Vem desligado e nada é enviado sozinho.
- **PCs com placa pequena**: o app vê o que cabe no PC e pergunta como transcrever, com o tempo estimado de cada opção. A opção rápida agora usa um modelo melhor, no mesmo tempo.
- **Tempo restante** calculado por etapa, com "trecho 3 de 8", e aprende o ritmo do seu PC.
- **Análise longa** não é mais interrompida em 5 minutos, nem aparece como falha de internet. O que já foi feito fica guardado.
- **Webcam**: o app procura a câmera no canto escolhido e recorta do tamanho certo.
- **Twitch e Kick** baixam em até oito partes ao mesmo tempo. Na Kick, a transcrição começa antes de o vídeo terminar de baixar.
- **Editor**: a linha do tempo pode ser arrastada em qualquer ponto.

# 0.13.1

## Correção

- A barra de tarefas mostra a logo nova. O Windows guardava a figura antiga do programa.

# 0.13.0

## Interface nova

- **Criar, Meus cortes, Editor e Configurações** redesenhados: capas grandes, cores fortes e textos simples.
- **Escolher os cortes**: cada corte aparece grande e tocando, com título e descrição editáveis. Exporte, edite, troque a capa ou descarte, com opção de desfazer. Funciona também pelo teclado.
- **Editor no menu do alto**: continue um projeto ou abra um vídeo do PC sem usar IA.
- **Meus cortes** mostra quantos cortes já foram exportados e avisa quando o vídeo original mudou de pasta.
- Durante a espera, o app diz quanto falta. Se algo falhar, aparece uma frase simples e o botão "Tentar de novo".

## Legendas, capa e texto

- **Seis estilos novos com animação**: Pulo, Karaokê, Marca-texto, Grito, Neon e Carimbo. A prévia usa as mesmas medidas do vídeo final.
- **Trocar capa** refeito: escolha a imagem, aproxime, arraste e use um dos três estilos de texto. A capa sai na mesma pasta do vídeo.
- **Gerar outra descrição** com as falas do próprio corte.

## Enviar

- YouTube, Instagram e TikTok: o app abre a página de envio e a pasta com o vídeo já selecionado. "Copiar título" e "Copiar descrição" completam o resto.

## Cortes melhores

- Escolha dos momentos, começo e fim, títulos e descrições mais fiéis ao que foi dito.

## Mais rápido

- Vídeos do YouTube: o áudio chega primeiro e a transcrição começa enquanto o vídeo ainda baixa.
- A transcrição ficou mais rápida e parou de repetir frases inteiras.
- Em PCs sem placa de vídeo, silêncios longos não gastam mais tempo de transcrição.
- A placa de vídeo agora monta os cortes em todos os perfis, e o app exporta dois cortes por vez quando o PC aguenta.
- Em PCs nos quais a IA completa não cabe na placa, o modo Normal usa a leve.
- Os arquivos de transcrição não são mais conferidos por inteiro a cada abertura do app.
- Nova escolha em Configurações: transcrição "Mais precisa" ou "Mais rápida".

## Configurações

- Um assunto por vez, com ícones e as opções à vista em vez de listas.
- "Onde treinar" agora continua escolhido ao reabrir o app.

## Correções

- Vídeo com fala corrida, sem pausas, não perde mais todos os cortes.
- Toda instalação marca o tempo de cada palavra, o que melhora o começo e o fim dos cortes.
- Com pouca memória, o app usa uma IA mais leve em vez de parar com erro. Quem quiser pode escolher a mais forte, com um aviso.
- Fila de vídeos, componentes do pacote e gravação bloqueada por outro programa.

# 0.12.1

## Correção
- O instalador baixado do GitHub não trazia a transcrição pelo processador. Em computadores sem placa de vídeo compatível, gerar cortes falhava. Agora ela vem junto.

# 0.12.0

## Editor novo

- **Jeito de app de celular**: prévia grande, linha do tempo com o cursor parado no meio e ferramentas em ícones no rodapé. Toque em um item para ver as ferramentas dele; os ajustes sobem em um painel.
- **Quadros do vídeo na linha do tempo**, para achar o ponto certo sem precisar tocar.
- **Cortes** e **Falas** ficam em uma gaveta, no botão "Cortes" do topo e em "Falas" no rodapé.
- **Quadrado (1:1)** entrou na lista de formatos.
- Os avisos mostram só o que precisa de atenção. A nota da análise continua em "Falas".
- Corrigido: um tempo inválido em "Começo" ou "Fim" travava o editor. Agora o tempo anterior volta sozinho.
- Quando o YouTube pede login, o app usa sozinho a sessão que você já salvou. Sem sessão, o botão do erro abre o login direto.
- **Limpar notificações**: uma por uma ou todas de uma vez, com opção de desfazer.

## Melhorar áudio e imagem

- **Melhorar áudio**: um botão liga redução de ruído, voz mais clara e volume igualado.
- **Limpeza de voz mais forte**: "Reduzir ruído" usa um modelo local que separa a voz do ruído e da música de fundo. Funciona sem internet e sem placa de vídeo. "Melhorar áudio" usa o mesmo modelo de forma mais leve, para não apagar o som do jogo.
- **Melhorar imagem**: um botão ajusta luz, contraste, cor e nitidez. Seus ajustes manuais continuam como estavam.
- **Ver antes / Ver depois** no "Ver resultado", no mesmo ponto do vídeo.
- **Equalizador** com opções prontas: voz nítida, voz encorpada, mais grave, mais agudo e som de telefone.
- Novos ajustes: tom frio ou quente, nitidez, granulado e redução de luz piscando.

- **Remover fundo**: recorta a pessoa e coloca atrás dela um desfoque, uma cor ou uma imagem sua. Funciona sem internet, com ou sem placa de vídeo, e mostra quanto tempo leva neste PC. Feito para pessoas; não funciona com a tela dividida.
- **Cortes horizontais**: ao gerar, escolha "Horizontal" para cortes curtos em 16:9, com a legenda que quiser.
- **Câmera lenta suave**: cria quadros novos nos trechos lentos.
- **Suavizar pele**: retoque com intensidade, em "Melhorar".

Nitidez, granulado, luz piscando, fundo, câmera lenta suave, pele e as melhorias de som aparecem em "Ver resultado", não na prévia ao vivo.

## Antes de voltar para uma versão antiga
A 0.11.0 e as anteriores ignoram estes ajustes.

Projetos, chaves e pastas são mantidos.

# 0.11.0

## Áudio e modelos animados

### Áudio
- **Gravar narração** pelo microfone, com contagem de três segundos. O vídeo toca mudo enquanto você fala. O microfone só é pedido quando você toca no botão.
- **Separar o som do vídeo** em uma faixa própria.
- **Abaixar na fala**: a música diminui quando alguém fala no vídeo ou na narração, e volta depois.

### Legendas e textos
- **Cor na palavra falada** e entrada animada (Aparecer ou Crescer) nas legendas.
- **Meus modelos**: salve o visual de uma legenda ou de um texto e use em outros cortes e projetos. O modelo guarda só o visual, nunca o que está escrito.

### Correções da 0.10.0
- Trecho com curva ao contrário voltava com erro ao exportar.
- "Separar em dois vídeos" mantém velocidade, curva, reverso e quadro parado.
- Música e faixas vão até o fim em cortes em câmera lenta.
- Legendas não somem nem repetem dentro de uma curva.
- Dividir um quadro parado divide o tempo dele. Aumentá-lo no fim do vídeo não impede mais de salvar.
- "Ver resultado" funciona em quadro parado longo e em curva curta.
- Vídeo preso à fala acompanha o reverso e o quadro parado, sem som nesses trechos.

## Antes de voltar para uma versão antiga
A 0.10.0 e as anteriores ignoram "Abaixar na fala" e a animação das legendas.

Projetos, chaves e pastas são mantidos.

# 0.10.0

## Velocidade e visual

### Ritmo de cada trecho
- Velocidade própria por trecho, de 0,25× a 4×, sem mudar o tom da voz.
- **Curvas** prontas (Montagem, Destaque, Bala, Começo rápido, Fim rápido) com cinco pontos para ajustar.
- **Congelar no cursor** para a imagem pelo tempo que você escolher.
- **Ao contrário** em trechos de até 30 segundos.
- Texto, legenda, transições e faixas acompanham o ritmo.

### Visual
- Doze filtros, com **intensidade**.
- **Máscaras** (retângulo, círculo e linha, com borda suave) para imagens, formas e vídeos por cima.
- **Mistura**: Multiplicar, Tela, Sobrepor e Somar.

### Correções
- Em 720p e 4K, um vídeo por cima saía no tamanho e no lugar errados.
- Cortes horizontais sem ajustes abriam com erro na 0.9.0.
- Trazer uma palavra de volta e tirar uma transição agora ficam gravados.
- Cortes com cerca de cem trechos e título animado voltaram a exportar.
- "Há" não é mais sugerido como hesitação.

## Antes de voltar para uma versão antiga
A 0.9.0 e as anteriores não entendem ritmo por trecho, máscara nem mistura. O app guarda uma cópia do projeto antes da primeira mudança desse tipo.

Projetos, chaves e pastas são mantidos.

# 0.9.0

## Texto e movimento

### Apagar vídeo pelo texto
- Na aba **Texto**, selecione palavras do que é dito e use **Apagar do vídeo**: o trecho sai do corte. **Trazer de volta** desfaz.
- **Remover pausas e repetições** mostra uma lista de silêncios, palavras repetidas e hesitações para você revisar antes de aplicar.
- Se a legenda só tem tempo por frase, a seleção é por frase. **Refazer tempos com Large-v3** libera palavra por palavra.

### Movimento
- Textos, imagens, vídeos por cima e o próprio vídeo aceitam pontos ◆ de posição, tamanho, giro, opacidade e volume. O app faz o caminho entre um ponto e outro.
- Animações prontas de entrada, saída e repetição.

### Transições
- Dissolver, Deslizar, Zoom e Varrer entre trechos e entre cortes da montagem. A duração do vídeo não muda.

### Correções
- Uma imagem por cima do vídeo sumia no arquivo final quando os trechos estavam fora de ordem.
- Marcadores da linha do tempo agora ficam gravados no projeto.

## Antes de voltar para uma versão antiga
A 0.8.0 e as anteriores não entendem movimento nem transições. O app guarda uma cópia do projeto antes da primeira mudança desse tipo.

Projetos, chaves e pastas são mantidos.

# 0.8.0

## Editor novo

### Uma tela só
- Cortes e texto à esquerda, vídeo no meio, ajustes à direita e linha do tempo embaixo. A direita mostra só o que combina com o item selecionado; o resto fica em **Mais ajustes**.
- O corte é salvo sozinho.

### Linha do tempo
- **Dividir** separa o corte em trechos. Dá para aparar, apagar, repetir e trocar a ordem deles, e o vídeo continua um só.
- **Separar em dois cortes** e **Juntar cortes** continuam no menu.
- **Montagem** mostra os cortes selecionados em sequência.
- **Desfazer** vale para tudo que muda o corte, até apagar um corte inteiro.
- Atalhos: Espaço toca, S ou Ctrl+B divide, Q e W apagam antes e depois do cursor, Delete apaga, setas andam um quadro, Ctrl+Z e Ctrl+Y desfazem e refazem.

### Legenda
- Arraste a legenda para qualquer lugar do vídeo, em um corte ou em todos.

### Prévia
- Cor, brilho, título de abertura e volume acima de 100% ficam como no vídeo final.
- **Ver resultado** monta até 10 segundos com todos os efeitos, inclusive ruído, voz e estabilização, sem exportar o corte.

## Antes de voltar para uma versão antiga
A 0.7.0 e as anteriores não entendem cortes com vários trechos. O app guarda uma cópia do projeto antes da primeira mudança desse tipo.

Projetos, chaves e pastas são mantidos.

# 0.7.0

## Mais simples de usar

### Criar
- A tela inicial agora é só o link e o botão **Gerar cortes**. Formato, legenda, qualidade e quantidade ficam em **Mudar**, e o app lembra das suas escolhas.
- Os erros aparecem ao lado do link, com um botão que leva direto à solução.
- O app avisa antes de começar quando falta espaço no disco.
- A fila de vídeos usa o mesmo formato, câmera e legenda da tela Criar.

### Inteligência
- O app escolhe sozinho duas IAs conforme a memória e a placa de vídeo do computador, uma para o modo **Normal** e outra para o **Máxima**.
- Se faltar memória na hora, usa uma IA mais leve já instalada e avisa.
- **Ao atualizar, a escolha volta para o automático.** Para usar um modelo específico, abra Configurações, Avançado, Modelo e pastas da IA.

### Configurações
- São três grupos: **Geral**, **Inteligência** e **Avançado**.
- As mudanças são salvas na hora. Chaves e tokens continuam com botão de salvar.

### Visual
- A barra tem três botões: Criar, Meus cortes e Configurações. **Meus cortes** reúne o projeto aberto e os projetos salvos.
- A troca Simples/Profissional saiu. **Abrir editor** abre o editor completo, e **Voltar aos cortes** fecha.
- Logo e ícone novos.

### Para onde foi cada opção
- Pasta dos vídeos, login do YouTube, miniaturas e atualização: **Geral**.
- Aprendizado e uso do computador: **Inteligência**.
- Qualidade, enquadramento, processamento, transcrição, pastas da IA, diagnóstico e desempenho: **Avançado**.

Projetos, chaves e pastas são mantidos.

# 0.6.0

## Motor novo, cortes mais consistentes e legendas no tempo da voz

### Cortes
- O modo **Normal** agora analisa a fala completa. Os picos de áudio ajudam na escolha, sem descartar trechos.
- O novo modo **Máxima** revisa também o contexto antes e depois de cada candidato. Pode levar mais tempo.
- Analisar o mesmo vídeo com as mesmas opções na IA local repete a mesma sugestão.
- Quando a IA local responde com falas que não existem, o aplicativo refaz o pedido uma vez em vez de parar.

### Legendas
- As palavras acompanham a voz e respeitam as pausas, mesmo sem o Stable-ts. Se ele estiver instalado, continua fazendo o ajuste fino.

### Desempenho
- A transcrição, a limpeza do texto e o tempo das legendas usam um motor novo em Rust, com volta automática ao modo anterior em caso de falha.
- O Whisper usa a placa de vídeo quando ela é compatível e volta para a CPU se ela falhar.
- Carregar o Whisper não fica mais lento quando o Windows libera a memória de cache.
- Uma transcrição já feita é reaproveitada ao analisar o mesmo vídeo de novo.

### Novidades
- **Diagnóstico** mostra o que o computador suporta e testa a GPU, o Whisper e a IA local.
- O aplicativo sugere a IA local adequada ao computador. O **Qwen 3.5 9B** é o novo recomendado.
- O corte vertical pode seguir quem está falando, sem internet. Em caso de dúvida, marque o rosto manualmente.

### Ao atualizar da 0.5.0
- Projetos, ajustes, chaves e o modelo de IA que você já usa são mantidos.
- O uso da GPU pelo Whisper é ativado uma vez, exceto se você escolheu usar só a CPU. Dá para desligar em Configurações.
- Na primeira abertura, o diagnóstico roda em segundo plano e para quando você inicia um trabalho.

### Limitações conhecidas
- Os testes foram feitos em um computador com placa AMD. Ainda não houve teste em placas NVIDIA e Intel.
- O maior ensaio do motor foi com um vídeo de 30 min.

### Instalação no Windows x64

Use **CortesAutomaticos-Setup-0.6.0.exe** ou a atualização do próprio aplicativo. O Ollama e os modelos de IA continuam fora do instalador. Esta versão não tem assinatura digital, e o Windows pode mostrar um aviso.

# 0.5.0

## Estúdio integrado e cortes guiados pelo áudio

- Alterne entre os modos Simples e Profissional sem fechar o projeto. Edite vídeo, áudio e legendas em faixas independentes dentro do aplicativo.
- Exporte um único corte sem mudar a seleção dos demais. Revise ganchos, gere mais cortes e compare versões de capas.
- A seleção usa a transcrição e os picos de áudio. Quando há trechos suficientes, o Whisper prioriza essas janelas. Para analisar toda a fala, desligue Picos de áudio. O acompanhamento de rosto fica no editor.
- Acompanhe o trecho atual e o progresso da transcrição. Corrigimos o cálculo por lote que podia parecer parado perto de 70%. Se a GPU parar de responder, o aplicativo tenta a CPU.
- Consulte avisos no sino. Em caso de falha, escolha **Abrir pasta de logs** e envie o arquivo cortes.log com o horário do problema. O envio é manual.

### Instalação no Windows x64

Use **CortesAutomaticos-Setup-0.5.0.exe** ou a atualização do aplicativo estável. A edição de testes continua separada. O Ollama e os modelos de IA continuam externos ao instalador. Esta versão não tem assinatura digital.

# Patch Notes — Cortes Automáticos

## v0.4.15

### Novidades e melhorias
- **Modo rápido (áudio primeiro + ganchos no áudio):**
  - Em links do YouTube/Twitch, o app baixa **somente o áudio** primeiro (`ba/b`), analisa picos de energia/reações (gritos, sustos, risadas e heatmap quando disponível) via `audio-hooks.js`, transcreve **apenas as janelas candidatas** e baixa em HD **somente os trechos escolhidos** (`yt-dlp --download-sections`), reduzindo drasticamente o tempo de espera em lives longas.
  - Janelas de gancho agora são estritamente disjuntas (sem sobreposição), evitando palavras duplicadas nas legendas.
- **Editor de vídeo embutido restaurado na revisão:**
  - Nova opção **Abrir no editor antes de exportar** (ligada por padrão) para revisar, cortar e ajustar legendas/enquadramento antes da exportação final.
- **Gancho no topo corrigido:**
  - Opção **Gancho no topo** desativada por padrão; quando ativada, o título de gancho é exibido apenas nos primeiros **4 segundos** em vez de ficar travado durante todo o corte.
- **Exclusão de projetos aprimorada:**
  - Caixa de confirmação ao apagar um projeto agora permite **excluir também os arquivos gerados** (vídeo baixado, áudio, trechos seletivos, cortes `.mp4`, legendas `.srt` e capas `.jpg`) e marcar **Não exibir esta caixa de diálogo novamente**.
- **Apoiar o projeto (Pix):**
  - Adicionado botão **Apoiar projeto (Pix)** no app com QR Code e Pix Copia e Cola, além da seção de apoio no `README.md`.

## Prévia local do motor
Leitura PCM em Rust, cobertura integral da fala, revisão contextual opcional e cache de codificador. Sem publicação.
