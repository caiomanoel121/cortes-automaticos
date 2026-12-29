# Editor interno de cortes e IA — plano de implementação

**Objetivo** — Editar e exportar no Cortes Automáticos sem abrir janela externa, instalar o Concat, baixar MSI ou exigir IA para operações manuais. Manter o editor com a identidade visual do app. A proposta é para a série 0.5.0 de testes, sem publicação.

## Ordem de entrega

Conservar a RC3 como referência e testar em cópias. Antes de integrar o editor, concluir ou documentar como bloqueadas as verificações anteriores de instalação em pasta alternativa, retomada do Ollama, atualização com projeto em andamento, recuperação, NVIDIA e lives reais. A edição multifaixa anterior passa a ser implementada nas etapas abaixo, evitando dois editores. Não substituir a versão estável. Manter o protótipo separado até a integração.

## Base técnica e diagnóstico

O Concat é referência funcional. Implementar comandos próprios em JavaScript no renderer do Electron, persistência no servidor local e renderização no FFmpeg. Aproveitar a revisão, as legendas e as ferramentas de IA já existentes. Não copiar o código AGPL, hospedar uma janela de outro programa ou iniciar o Concat em segundo plano.

Referências consultadas no commit 81012e14545df3854928043e831df9d190dc02ff do [Concat](https://github.com/jub0t/Concat/tree/81012e14545df3854928043e831df9d190dc02ff), especialmente src/crates/concat-doc/src/commands/clips.rs para divisão e duplicação e src/crates/concat-core/src/timeline.rs para o modelo temporal.

Hoje prepareConcat em project-review.js exporta antes de editar. Em app.js, concatAfterExport aciona o botão de resultados. electron-main.js baixa o MSI e tenta encaixar uma janela externa. Remover apenas o botão deixaria outros caminhos ativos.

## 1. Unificar a entrada no editor

- [ ] Criar editor-entry.test.js com casos de vídeo local sem IA, revisão, cartão ativo, resultados, histórico concluído e exportação automática. Simular o Concat ausente, rede indisponível e clique duplo. Falhar se editar renderizar o arquivo ou chamar um processo externo.
- [ ] Em index.html, app.js e project-review.js, substituir os rótulos e chamadas por abrirEditor({projectId,clipId,sourceId}). Pausar players, salvar edições pendentes, abrir a área de revisão em modo edit e manter o corte ativo. Se o salvamento falhar, preservar o rascunho e explicar como tentar novamente.
- [ ] Em server.js, reaproveitar /api/projects/editor. Para edição manual, criar um projeto a partir da fonte local validada com ffprobe, sem transcrever. Para projetos concluídos, criar uma revisão editável sem sobrescrever o original. Se faltar a mídia, oferecer relocalização ou edição de uma cópia do MP4 disponível e explicar a perda de camadas.
- [ ] Em app.js, separar exportação automática e abertura do editor. Remover os estados concatAfterExport e concatBatchId. Exportar termina em Resultados. Gerar mais cortes retorna à mesma linha do tempo.
- [ ] Após cobertura dos caminhos, retirar openConcat, onConcatMore, download do MSI e encaixe de janela de preload.js e electron-main.js, remover ConcatHost.cs e concat-project.js do pacote e ajustar package.json. Preservar os projetos externos existentes e as operações concat do FFmpeg.

**Aceite** — Em máquina sem Concat, com a rede desligada, abrir um MP4 local, alterar o corte, salvar, reabrir e exportar. Confirmar ausência de concat.exe, MSI, renderização prévia e chamadas ao Ollama no modo manual.

## 2. Montar a área de trabalho

- [ ] Em index.html, editor-layout.js, clip-editor.js e clip-editor.css, usar uma prévia central com controles, lista de cortes à esquerda, ferramentas à direita e linha do tempo embaixo. No Simples, recolher os painéis avançados. No Profissional, exibir trilhas e propriedades. Preservar posição, seleção e histórico ao alternar.
- [ ] Criar timeline-model.js e timeline-model.test.js. Representar cada trecho por ID estável, fonte, entrada, saída, posição e velocidade. Separar tempo da fonte e tempo de reprodução. Validar limites, mídias parciais, taxas de quadros diferentes e ausência de áudio. Salvar versão do formato e migrar em cópia.
- [ ] Oferecer trilhas de vídeo, áudio, legenda e sobreposição. Começar com dividir, aparar, mover, duplicar, juntar, excluir fechando a lacuna, zoom, forma de onda e encaixe nas bordas da fala. Distinguir a montagem única da exportação individual de cortes.
- [ ] Integrar o protótipo de deslocamento de 1 s, ajuste à fala com margem de 150 ms e histórico de tempos. Ampliar desfazer/refazer para áudio, legendas, IA e operações estruturais. Não interceptar atalhos de quem estiver digitando. Salvar rascunho atomicamente e restaurar após interrupção.

**Aceite** — Dividir no cursor, remover o meio e desfazer recupera os tempos e as legendas. Mudar de modo e reabrir preserva a montagem. Validar 1280×720, 1366×768, 1920×1080 e escala de 125%.

## 3. Ferramentas essenciais e IA opcional

- [ ] Em clip-editor.js e clip-effects.js, priorizar reenquadramento 9:16, 1:1 e 16:9, posição, zoom, webcam, volume, silenciar, fades, velocidade, texto e imagem. Deixar efeitos avançados e voz sintética fora da primeira entrega.
- [ ] Em project-review.js e server.js, oferecer transcrição sob demanda, legenda editável e seleção por frase. Mostrar sugestões de remoção de silêncio com duração economizada e permitir ouvir antes de aplicar. Preservar respirações, finais de palavras e a duração fixa ou avisar quando incompatível.
- [ ] Ligar gerar mais cortes, sugerir gancho, título, descrição e capa ao corte ativo. Mostrar a proposta antes de alterar a montagem. Ignorar respostas atrasadas de outra revisão. Conservar edições manuais e versões de capas. Enviar cortes incertos para revisão.
- [ ] Exercitar perda de conexão, modelo ausente, vídeo sem fala, falta de memória e cancelamento. Nenhuma falha de IA pode impedir o uso manual.

## 4. Exportação e validação

- [ ] Criar timeline-render.js para transformar o mesmo modelo temporal da prévia em instruções para FFmpeg. Testar sincronismo após velocidade, remoção de pausas, gancho e edição de legendas. Garantir que títulos e overlays não sejam aplicados duas vezes.
- [ ] Exportar selecionado, lote ou montagem para arquivo temporário. Verificar com ffprobe antes de finalizar. Em falha ou cancelamento, preservar a última exportação e o projeto. Confirmar fallback para CPU e limites dos modos de desempenho.
- [ ] Registrar testes novos em package.json e executar npm test. Testar os seis caminhos de abertura no Electron empacotado, com fontes reais curtas e uma live longa. Comparar quadros e áudio nos pontos de corte com tolerância de um quadro. Medir memória e CPU do aplicativo e dependências.
- [ ] Gerar instalador independente em pasta nova com npm run dist:win, verificar arquivos empacotados, testar sem Concat em Windows limpo e entregar relatório com limitações. Publicar somente após aprovação de Caio.

## Estado desta etapa

Plano e protótipo isolado. A RC3 entregue ainda possui o fluxo antigo. Os controles experimentais são locais ao corte e à sessão. Não há migração de projetos .concat nem novo instalador nesta etapa.
