# Cortes Automáticos 0.5.0 • Estúdio

## Objetivo e escolha

Caio escolheu C, Estúdio, para editar cortes com várias fontes sem perder de vista a lista, a imagem ou as propriedades. A opção A deixava mais espaço para o vídeo com comandos inferiores, mas cobria parte da prévia ao ajustar. B liberava a prévia recolhendo a lista. C usa mais largura e permite conferir a seleção e os ajustes ao mesmo tempo. A inspiração é a simplicidade de uso de editores móveis e a identidade visual já presente no aplicativo.

O layout foi escolhido. As regras abaixo são propostas para aprovação.

## Fluxo

No Profissional, a barra superior reúne nome, desfazer, refazer e ações de exportação. Abaixo, ícones com texto para Editar, Áudio, Legendas, Camadas e IA. Cortes à esquerda, monitor central grande com reprodução, painel contextual à direita e timeline em toda a largura inferior. No Simples, manter o acesso rápido à revisão com controles extras recolhíveis. Alternar preserva edições e cursor. Em telas estreitas, permitir recolher painéis e priorizar prévia e timeline, sem esconder a exportação.

Ao abrir uma mídia local, editar sem depender da IA. Gerar sugestões, títulos, descrição e capas continua opcional. Novas sugestões não alteram edições aceitas. Preservar o histórico de capas e os alertas de revisão.

## Montagem e sincronização

A sequência principal segue a ordem dos cortes incluídos. Cada corte pode ter vídeo adicional, webcam, locução, música local, textos, imagens e legendas. Faixas independentes podem também atravessar cortes no tempo da montagem, por exemplo uma narração contínua. Ao inserir, escolher escopo Corte ou Montagem, com Corte como padrão. Faixas locais acompanham o corte reordenado. Faixas da montagem mantêm seus tempos absolutos. Sinalizar conteúdo fora dos limites e guardar as sobras sem apagar a mídia.

Arrastar, aparar, dividir, duplicar, excluir, bloquear, ocultar vídeo, silenciar e ajustar volume por faixa. Imagem e som entram vinculados e podem ser separados. Exibir o desvio após desvincular. Mover ou apagar um item preserva as outras faixas. Fechar lacunas em conjunto exige ação explícita. A ordem vertical determina quais vídeos aparecem por cima. Misturar sons simultâneos com proteção contra saturação. Mostrar forma de onda, zoom, encaixe em bordas e cursor. Desfazer e refazer alterações de montagem, incluindo exclusão e texto, durante a sessão.

### Regras propostas após revisão

- Aparar ou excluir um corte principal fecha a sequência principal, como na RC4. As faixas globais ficam no mesmo instante. Excluir uma camada deixa o espaço livre nessa faixa.
- Legendas da fala, webcam sincronizada e áudio vinculado seguem o conteúdo original quando a velocidade muda ou uma pausa é removida. Ao antecipar o gancho, deslocar esses itens junto com a fala, sem repetir a cena. Locução, trilha e elementos soltos mantêm o tempo relativo ao começo do corte. Permitir vincular ou desvincular.
- Permitir tela dividida, webcam acima do jogo como na referência e janela sobreposta. Arrastar e redimensionar cada camada na prévia, com controles de posição e recorte no painel.

## Legendas

Clicar na frase sobre o vídeo ou no bloco da timeline pausa e abre a edição contextual. Permitir criar uma legenda sem transcrição, corrigir palavras e tempos, repartir frases e ajustar fonte, tamanho, cor, contorno, fundo e posição. Mostrar mudanças imediatamente. Aplicar estilo à frase por padrão, com opção explícita para todas no corte. Preservar correções ao gerar de novo, pedindo confirmação antes de substituir. Diferenciar visualizar, gravar no MP4 e salvar SRT. O SRT guarda texto e tempos, sem promessa de estilos visuais.

## Prévia, exportação e segurança dos projetos

Prévia contínua e renderização usam o mesmo mapa de tempo para velocidade, pausas removidas, ganchos e sobreposições. Exportar só este usa as faixas locais mesmo se o corte estiver desmarcado, preservando a seleção. Exportar seleção gera arquivos individuais. Montagem inclui também as faixas globais. Exibir esse escopo antes de exportar. Manter opção de montagem e individuais. Proporções 9:16, 16:9 e 1:1, com ajuste ao quadro e sem esticar.

Usar Electron, servidor local e FFmpeg existentes. Referenciar arquivos locais escolhidos, salvar automaticamente com escrita atômica e migrar projetos antigos em cópias. Se faltar uma fonte, indicar a faixa afetada e permitir relocalizar. Impedir exportação incompleta silenciosa. Nunca apagar originais. Deixar ao implementador os módulos, formato interno versionado, atalhos, cache e limites de prévia adaptados ao computador. Não abrir Concat, enviar mídia a serviços externos, mudar a versão estável nem publicar no GitHub.

## Critérios de teste e entrega

- Editar dois vídeos e dois áudios de origens diferentes. Conferir sobreposição, deslocamento, lacunas, silêncio, mudança de velocidade, legenda e sincronismo na prévia e no MP4 com tolerância de um quadro em testes controlados.
- Testar um único corte, um desmarcado entre vários, lote, montagem, cancelamento, fonte ausente e recuperação de rascunho. Conferir migração da RC4 sem alterar o projeto original.
- Validar o layout a partir de 1280 × 720 e escala de 125%, atalhos fora de campos de texto, modos Simples e Profissional, desempenho e proteção de memória.
- Repetir a auditoria da RC4, incluindo recuperação e modelos. Registrar à parte o que depender de outra máquina, GPU, live ou interrupção de rede indisponível. Entregar instalador de teste local e relatório, preservando RC4 e 0.4.21. A aprovação deste desenho não autoriza publicação.

