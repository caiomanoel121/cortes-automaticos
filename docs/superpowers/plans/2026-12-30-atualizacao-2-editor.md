# Atualização 2: editor reorganizado (0.8.0) — plano de execução

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans ou superpowers:subagent-driven-development, tarefa por tarefa. Os passos usam `- [ ]`.

**Goal:** Um editor só, organizado como o CapCut, em que dá para dividir, apagar, aparar e reordenar trechos dentro do mesmo corte, com um desfazer único e a prévia igual ao MP4.

**Architecture:** A exportação já recebe `keep`, uma lista `{start,end,outputStart}` relativa ao início do corte. Os trechos novos (`pieces`) viram essa mesma lista por funções puras usadas na tela e no servidor. Um módulo de estado passa a ser o dono do corte aberto, da seleção e do histórico; os módulos atuais migram para ele um por vez.

**Tech Stack:** Electron, JavaScript sem framework, `node:test`, FFmpeg. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-30-interface-e-editor-design.md`, seções "Atualização 2", "Dados do projeto", "Como as partes se dividem", "Falhas" e "Conferência".

## Global Constraints

- Preservar projetos v1, autenticação local, precisão temporal e identidade visual. `version` continua 1.
- Projeto sem `pieces` exporta com exatamente os mesmos argumentos do FFmpeg de hoje.
- Não gerar cortes no PC do dono. Abrir telas é permitido. Nada vai para o GitHub sem aprovação.
- Corte já exportado é protegido: editar abre uma cópia.
- Campos por corte, projeto e faixa que o editor não reconhece são preservados.
- Cores: as variáveis `--ui-*` de `ui-theme.css`; edição e linha do tempo em `#95e4e5`. Letras de 12, 14, 16, 22 e 28 px. Área clicável mínima de 28 px no editor. Foco visível.
- Cores e fontes das legendas gravadas no vídeo não mudam.
- Arquivo novo de interface entra em `UI_FILES` (`server.js`), `build.files` (`package.json`) e `index.html`.
- Textos em português, curtos. Commits locais na `motor-rust`, no padrão da atualização 1.

## Review Focus

1. Corte com abertura (o gancho toca primeiro): ao editar trechos, a ordem da abertura não pode se perder (tarefas 1 e 4).
2. Trechos fora de ordem ou repetidos: o FFmpeg não pode guardar minutos de quadros na memória, e a legenda precisa aparecer nas duas vezes (tarefa 3).
3. "Pular pausas" com trechos já cortados: um trecho apagado não pode voltar quando o vídeo fica menor que a duração mínima (tarefa 3).
4. Desfazer depois de apagar um corte inteiro, com edições nos outros cortes no meio (tarefa 2).
5. Salvar falha no meio de um arraste, ou a pessoa troca de projeto com gravação pendente (tarefa 2).

## Arquivos

| Arquivo | Papel |
|---|---|
| `clip-time.js` (novo) | Trechos e tempo: conversão, dividir, apagar, aparar, mover. Puro, tela e servidor. |
| `editor-store.js` (novo) | Dono do corte, seleção, histórico e gravação. Sem DOM. |
| `editor-timeline.js` (novo) | Linha do tempo: vídeo, legenda, texto, mídia e áudio. |
| `editor-inspector.js` (novo) | Painel da direita conforme a seleção. |
| `editor-keys.js` (novo) | Tabela de atalhos e a janela "Atalhos". |
| `editor-theme.css` (novo) | Visual do editor, carregado depois de `ui-theme.css`. |
| `clip-editor.js`, `project-review.js`, `tracks-ui.js`, `captions5.js`, `studio5.js`, `editor-layout.js` | Perdem histórico, linha do tempo e abas; ficam com prévia, legendas e mídia. |
| `project-store.js`, `server.js`, `tracks5.js`, `clip-render-effects.js` | Gravação e exportação com trechos, estados restauráveis, "Ver resultado". |
| `editor8.test.js`, `test-fixtures/projetos/` (novos) | Testes e projetos de exemplo sintéticos. |

---

### Task 1: Trechos e tempo

**Files:** Create `clip-time.js`, `editor8.test.js`. Modify `server.js`, `package.json`, `index.html`.

**Interfaces — Produces** (UMD, `window.cortesTime`). Tempos em segundos da fonte, arredondados a 0,001. Um trecho tem no mínimo 0,1 s; um corte, 1 s; até 200 trechos.
- `pieces(clip) -> [{id,start,end}]`: `clip.pieces`; ou a ordem da abertura, se `openingRanges(clip)` existir; ou um trecho `start`–`end` com id `'0'`.
- `openingRanges(clip) -> [{start,end}] | null`: regra atual de `draftOpening` e de `pilot.ranges(c,c.teaser)`, sem abertura quando `manualBounds` ou `faceTrack`.
- `withPieces(clip,list) -> clip`: devolve cópia com `pieces`, `start` = menor início, `end` = maior fim, `manualBounds:true`. Um trecho só remove `pieces`.
- `normalize(value) -> list | undefined`: valida, mantém campos desconhecidos de cada trecho, lança `Error('Os trechos deste corte estão inválidos.')`.
- `keep(clip,kept=null) -> [{start,end,outputStart}]`, relativo a `clip.start`, na ordem de saída. `kept` é a lista de faixas **mantidas** que `keepOutsideSilences` devolve, cruzada com cada trecho; `null` mantém tudo.
- `duration(clip,kept)`; `toOutput(clip,time,kept) -> number[]` (um valor por aparição); `toSource(clip,output,kept) -> {time,pieceId}`. Os três são antes de `effects.speed`; quem mostra tempo final divide pela velocidade.
- `split(clip,pieceId,time,newId)`, `remove(clip,ids)`, `trim(clip,pieceId,edge,time,bounds)`, `move(clip,pieceId,index)`, `cutLeft(clip,pieceId,time)`, `cutRight(clip,pieceId,time)`, `insert(clip,index,pieces,newIds)`. Todas devolvem um corte novo e lançam mensagem em português quando sobraria menos de 1 s.

- [ ] **Step 1: Testes** em `editor8.test.js`, incluído na lista de `scripts.test` do `package.json`

```js
const T=require('./clip-time'),c={id:1,start:10,end:40};
test('sem trechos, o corte vale o intervalo inteiro',()=>{
  assert.deepEqual(T.keep(c),[{start:0,end:30,outputStart:0}]);
  assert.deepEqual(T.toOutput(c,25),[15]);
});
test('dividir não muda o vídeo; apagar fecha o espaço',()=>{
  const s=T.split(c,'0',20,'b');
  assert.equal(T.duration(s),30);assert.equal(s.start,10);assert.equal(s.end,40);
  const r=T.remove(T.split(s,'b',30,'c'),['b']);
  assert.deepEqual(T.keep(r),[{start:0,end:10,outputStart:0},{start:20,end:30,outputStart:10}]);
  assert.deepEqual(T.toOutput(r,25),[]);assert.deepEqual(T.toSource(r,12),{time:32,pieceId:'c'});
});
test('trecho repetido aparece duas vezes e a ordem de saída manda',()=>{
  const s={...c,pieces:[{id:'b',start:30,end:40},{id:'a',start:10,end:20},{id:'b2',start:30,end:40}]};
  assert.deepEqual(T.toOutput(s,35),[5,25]);
  assert.deepEqual(T.keep(s).map(r=>r.outputStart),[0,10,20]);
});
test('pausas agem dentro de cada trecho e não trazem de volta o que foi apagado',()=>{
  const s={...c,pieces:[{id:'a',start:10,end:20},{id:'b',start:30,end:40}]};
  assert.deepEqual(T.keep(s,[{start:0,end:5},{start:8,end:30}]),
    [{start:0,end:5,outputStart:0},{start:8,end:10,outputStart:5},{start:20,end:30,outputStart:7}]);
});
test('abertura com gancho vira a ordem inicial dos trechos',()=>{
  const s={...c,teaser:{start:25,end:30}};
  assert.deepEqual(T.pieces(s).map(p=>[p.start,p.end]),[[25,30],[10,25],[30,40]]);
  assert.equal(T.openingRanges({...s,manualBounds:true}),null);
});
test('não deixa sobrar menos de um segundo e preserva campos desconhecidos',()=>{
  assert.throws(()=>T.remove(c,['0']),/um segundo/);
  assert.equal(T.normalize([{id:'a',start:1,end:3,futuro:7}])[0].futuro,7);
  for(const bad of [[],[{id:'a',start:3,end:1}],[{id:'a',start:NaN,end:2}],Array(201).fill({id:'a',start:0,end:1})])assert.throws(()=>T.normalize(bad),/inválidos/);
});
```

Antes de escrever o teste da abertura, conferir em `pilot.js` e em `project-review.js:11` as condições exatas do `teaser` e usar um exemplo que as satisfaça.

- [ ] **Step 2:** `node --test editor8.test.js` → falha por módulo ausente.
- [ ] **Step 3:** Implementar. `toOutput` e `toSource` partem de `keep`, nunca de contas próprias.
- [ ] **Step 4:** Rodar → passa. Commit "Cria as funções de trechos e tempo".

### Task 2: Estado, histórico e gravação

**Files:** Create `editor-store.js`. Modify `project-review.js`, `tracks-ui.js`, `captions5.js`, `server.js`, `project-store.js`, `editor6.test.js`, `editor8.test.js`, `index.html`, `package.json`.

**Interfaces — Consumes:** `clip-time.js`. **Produces** (UMD, `window.cortesStore`):
- `createStore({save,structural,delay=1250,limit=80,setTimer,clearTimer}) -> store`
- `store.open(project)`: zera histórico e seleção.
- `store.project`, `store.clip`, `store.selection` (`{kind:'clip'|'piece'|'caption'|'overlay'|'track',ids:[]}`), `store.scope` (`'clip'|'montage'`), `store.saveState` (`saved|saving|error`).
- `store.edit(label,change,{group}={})`: `change(rascunho)` recebe uma cópia do corte e do projeto; mesmo `group` em sequência é um passo só. Recusa corte exportado com "Abra uma cópia para editar este corte."
- `store.begin(label)`, `store.preview(change)`, `store.end()`, `store.cancel()`: arraste, um passo só; `cancel` volta ao começo.
- `store.structural(action,fields)`: dividir em dois, juntar, apagar corte, mover, duplicar e adicionar; espera a gravação pendente e entra no mesmo histórico.
- `store.undo()`, `store.redo()`, `store.canUndo`, `store.canRedo`, `store.flush()`, `store.subscribe(fn)`.

No servidor, cada operação estrutural devolve `cutState:{before,after}`: ids de estados guardados em `previous.cutStates` (até 80 na memória). A ação nova `restore-cuts` recebe `{id,state}`, devolve a lista de cortes daquele estado e recusa corte exportado. Ela substitui `undo-cut` e `redo-cut`. Depois de restaurar, o cliente grava os campos do próprio histórico por cima. `/api/projects/save` passa a aceitar `pieces` por corte.

- [ ] **Step 1: Testes**

```js
test('um desfazer só para vídeo, legenda e faixa, com arraste valendo um passo');
// edit(trecho) → edit(legenda) → begin/preview×20/end(faixa): 3 passos; 3 undo voltam ao original; 3 redo refazem
test('o histórico guarda 80 passos e uma edição nova apaga o refazer');
test('apagar corte, editar outro e desfazer duas vezes devolve os dois como estavam');
test('falha ao salvar mantém a edição, avisa e tente de novo grava o último valor');
test('trocar de projeto grava o anterior antes e nunca mistura os dois');
test('corte exportado não muda');
test('projetos de exemplo de versões antigas abrem, salvam e mantêm os campos'); // test-fixtures/projetos/*.json
test('a primeira gravação com pieces guarda uma cópia do projeto original'); // <projeto>.antes-0.8.json, uma vez só
```

Cada teste usa `save` e `structural` falsos que registram as chamadas. Os projetos de exemplo são sintéticos: um da 0.4 sem `effects`, um da 0.5 com faixas `linked` e soltas, um da 0.6 com `globalTracks`, `teaser` e um campo desconhecido em cada nível.

- [ ] **Step 2:** Rodar → falha.
- [ ] **Step 3:** Implementar o módulo e as mudanças do servidor.
- [ ] **Step 4:** Ligar os donos atuais ao estado, um commit para cada: tempo (`trimHistory`), faixas (`history` de `tracks-ui.js`), legendas (`histories` de `captions5.js`), cortes (`undo-cut`/`redo-cut`) e gravação (`queueEditorSave`/`flushEditorSave` viram chamadas ao estado, com o mesmo nome).
- [ ] **Step 5:** `git grep -nE "trimHistory|studioActions|undo-cut|histories|new WeakMap" -- project-review.js tracks-ui.js captions5.js server.js` → não mostra histórico antigo.
- [ ] **Step 6:** `npm test` → passa.

### Task 3: Exportação com trechos

**Files:** Modify `server.js` (`segmentVideo`, exportação ~2215, `exportDraftCaptions`, `exportFilter`, `concatSourceFilter`, `preview-ranges`, `editorial`/validações que leem `start` e `end`), `tracks5.js`, `clip-render-effects.js`, `studio-cover.js`, `editor8.test.js`.

**Interfaces — Consumes:** `clip-time.keep`. **Produces**
- `exportKeep(clip,trimmed,{minimum,fixed}) -> keep`: com `pieces`, é sempre `keep(clip,trimmed)`, nunca volta ao corte inteiro; sem `pieces`, regra atual.
- `sourceRuns(keep) -> [{start,end,ranges}]`: sequências em ordem crescente e sem repetição. Uma sequência só mantém o grafo atual com `[0:v]`. Mais de uma usa uma entrada `-ss/-t` por sequência. Acima de 8, gera partes intermediárias, como `timeline-render.assemble`.
- `exportDraftCaptions` devolve as legendas em ordem de saída, repetindo a fala em cada aparição.

- [ ] **Step 1: Testes**

```js
// Cada teste abaixo compara a lista exata de trechos, tempos ou argumentos, não só a existência deles.
test('projeto sem trechos gera os mesmos argumentos do FFmpeg'); // compara com argumentos gravados da 0.7.0 antes da mudança, em test-fixtures/ffmpeg-070.json
test('dois trechos em ordem usam uma entrada; fora de ordem usam uma por sequência');
test('vinte sequências nunca abrem mais de oito entradas por vez');
test('com trechos, pausas curtas não trazem de volta a parte apagada');
test('legenda de trecho repetido sai duas vezes, em ordem e no tempo certo');
test('faixa presa acompanha o trecho; faixa solta fica no tempo final'); // tracks5.segments
test('rosto acompanhado, texto e título usam o tempo certo depois de reordenar');
```

- [ ] **Step 2:** Gravar `ffmpeg-070.json` **antes** de mudar o código, com um `runVideo` falso, nos casos: vertical, horizontal, com efeitos, com pausas e com abertura.
- [ ] **Step 3:** Rodar → falha. **Step 4:** Implementar. **Step 5:** `npm test` → passa.
- [ ] **Step 6:** Commit "Exporta cortes com vários trechos".

### Task 4: Prévia tocando os trechos

**Files:** Modify `project-review.js` (`startDraftPlayback`, `playDraftRange`, `draftTime`), `studio5.js` (`ranges`), `tracks-ui.js` (`toOutput`, `timing`), `clip-editor.js` (`seekAt`, `updateTimeline`), `editor8.test.js`.

**Interfaces — Produces:** `store.playhead` em tempo final do corte; `seekOutput(output)`. A barra da prévia e o relógio mostram tempo final.

- [ ] **Step 1: Testes** com um vídeo falso (`currentTime`, `play`, `pause`): toca três trechos fora de ordem e para no fim; pular para um ponto de trecho repetido abre a aparição certa; pausar no meio e continuar não repete; velocidade 2x mantém as fronteiras; "Assistir montagem" passa ao corte seguinte.
- [ ] **Step 2:** Rodar → falha. **Step 3:** Implementar; `draftRemaining` e o `toOutput` de `tracks-ui.js` deixam de existir, tudo sai de `clip-time`.
- [ ] **Step 4:** `npm test` → passa. Commit "Toca os trechos na prévia".

### Task 5: Tela do editor

**Files:** Create `editor-inspector.js`, `editor-theme.css`. Modify `index.html`, `editor-layout.js`, `clip-editor.js`, `pilot-ui.js`, `server.js`, `package.json`, `scripts/preview-ui.cjs`, `editor8.test.js`.

```
[Voltar  Nome do projeto      Salvo  Desfazer Refazer  Exportar]
[Cortes | Texto ] [        Prévia + play        ] [Item clicado]
[Dividir Apagar +Texto +Mídia                Atalhos      Zoom ]
[ linha do tempo                                               ]
```

**Interfaces — Produces:** `INSPECTOR`, tabela pura `tipo de seleção → {title,main:[ids],more:[ids]}`, usada pela tela e pelo teste. Os controles atuais mantêm id e função; só mudam de lugar.

| Seleção | À vista | Em "Mais ajustes" |
|---|---|---|
| Nada | formato, quadrado, posições da câmera, fundo | título do vídeo, copiar enquadramento, achar câmera |
| Trecho de vídeo | volume, velocidade, seguir quem fala | cor, giro, zoom, transição, estabilizar, ruído e voz, resolução |
| Legenda | texto, estilo, posição, gravar no MP4 | corrigir palavras, aprender, comparar transcrição, WhisperX |
| Texto | texto, estilo, cor, tamanho | início e fim, movimento, ordem, opacidade |
| Mídia ou áudio | volume ou tamanho, trocar arquivo | posição, prender ao vídeo, silenciar, ocultar, travar |

- [ ] **Step 1: Testes:** todo controle de edição atual aparece uma vez no HTML e em exatamente um lugar do `INSPECTOR`; no máximo 5 em `main`; não existem `data-editor-tab`, `[data-draft-quick-only]` nem `[data-draft-editor-only]`; existe um só botão de exportar; o tema usa só variáveis `--ui-*` e as cores aprovadas.
- [ ] **Step 2:** Rodar → falha. **Step 3:** Implementar. A revisão rápida e o editor viram a mesma tela: abrir um projeto em revisão abre o editor, e `cortesMode`, `pro050` e `leaveEditor` saem. Transcrição, checagem, motivo do corte e comparação ficam na aba "Texto". A preview ganha um projeto falso com 3 cortes, legendas, texto e uma faixa, sem vídeo real.
- [ ] **Step 4:** "Exportar" abre "Este corte", "Selecionados (N)" e "Montagem em um vídeo só", com a opção de legenda. Reaproveita `soloId`, `export` e `montage`.
- [ ] **Step 5:** Prévia em 780×640, 1280×800 e 1920×1080: a prévia e a linha do tempo aparecem sem rolar; nada corta com o texto em 200%.
- [ ] **Step 6:** `npm test` → passa. Commit "Organiza o editor em uma tela só".

### Task 6: Linha do tempo do corte

**Files:** Create `editor-timeline.js`. Modify `clip-editor.js` e `tracks-ui.js` (perdem o desenho das faixas), `index.html`, `editor-theme.css`, `editor8.test.js`.

**Interfaces — Consumes:** `store`, `clip-time`. **Produces** (funções puras exportadas): `layout(project,clip,scope) -> [{lane,kind,id,left,width,label,locked}]` em segundos finais; `snap(time,points,distance) -> {time,point|null}`, com distância de 8 px convertida pelo zoom; `select(selection,item,{ctrl,shift})`.

- [ ] **Step 1: Testes:** faixas na ordem vídeo, legenda, texto, mídia, áudio, sem faixas vazias; texto preso a um trecho repetido aparece duas vezes; encaixe em bordas, cursor e marcadores, e nenhum encaixe com a tecla Alt; Ctrl soma e Shift pega o intervalo; bloco menor que 28 px continua clicável.
- [ ] **Step 2:** Rodar → falha. **Step 3:** Implementar arrastar para mover e reordenar, aparar pelas bordas, zoom (Ctrl+roda, em volta do cursor), marcadores (`clip.markers`, `{id,time,label}` em tempo de fonte) e a onda do áudio atual. Arrastar usa `begin/preview/end`; Esc chama `cancel`.
- [ ] **Step 4:** Itens da linha do tempo são botões com nome acessível ("Trecho 2, de 0:05 a 0:12"); setas movem o foco.
- [ ] **Step 5:** `npm test` → passa. Commit "Cria a linha do tempo com trechos".

### Task 7: Operações e atalhos

**Files:** Create `editor-keys.js`. Modify `editor-timeline.js`, `clip-editor.js` e `tracks-ui.js` (perdem os `keydown`), `editor8.test.js`.

**Interfaces — Produces:** `KEYS`, tabela pura `{combo,action,label}`; `actionFor(event) -> action|null`.

| Tecla | Ação |
|---|---|
| Espaço | Reproduzir ou pausar |
| Ctrl+B, S | Dividir no cursor o item selecionado, ou o trecho de vídeo |
| Q, W | Apagar à esquerda ou à direita do cursor |
| Delete, Backspace | Apagar a seleção |
| Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z | Desfazer e refazer |
| Ctrl+C, Ctrl+V | Copiar e colar no cursor |
| Setas | Um quadro (30 por segundo quando a taxa é desconhecida); com Shift, 1 segundo |
| I, O | Marcar início e fim |
| M | Marcador |

- [ ] **Step 1: Testes:** cada linha da tabela; nenhum atalho age em campo de texto, lista ou janela aberta; Espaço em um botão com foco continua acionando o botão; colar em outro corte da mesma fonte funciona, e fora do vídeo disponível explica o motivo; colar cria ids novos; apagar vários itens é um passo só.
- [ ] **Step 2:** Rodar → falha. **Step 3:** Implementar. Menu do trecho: Dividir, Copiar, Apagar, "Separar em dois cortes" (só na fronteira ou no cursor; usa `split` do servidor, distribuindo `pieces` entre os dois). Menu da lista: Duplicar, Mover, Juntar cortes, Apagar corte. `joinSelections` passa a unir `pieces`. Texto e mídia novos nascem com `linked:true`; música e narração, com `linked:false`; itens antigos não mudam. Testar os dois casos.
- [ ] **Step 4:** Botão "Atalhos" abre a lista feita de `KEYS`. `npm test` → passa. Commit "Adiciona as operações e os atalhos do editor".

### Task 8: Visão Montagem

**Files:** Modify `editor-timeline.js`, `editor-store.js`, `tracks-ui.js`, `project-review.js` (sai `drawAssembly`), `index.html`, `editor8.test.js`.

- [ ] **Step 1: Testes:** `layout(...,'montage')` põe os cortes selecionados em sequência, com a duração final de cada um; `globalTracks` só aparece e só é editável nessa visão; corte exportado aparece com `locked:true` e não aceita mover; reordenar muda a ordem da lista por `move-cut`; duplo clique em um corte volta para "Este corte".
- [ ] **Step 2:** Rodar → falha. **Step 3:** Implementar a chave "Este corte / Montagem". **Step 4:** `npm test` → passa. Commit "Mostra a montagem na linha do tempo".

### Task 9: Prévia fiel e Ver resultado

**Files:** Modify `clip-editor.js` (`paint`, `applyPreviewAudio`), `clip-effects.js`, `studio5.js`, `server.js`, `editor-inspector.js`, `editor8.test.js`.

**Interfaces — Produces**
- `clip-effects.tintPixels(data,tint)`: mesma conta de `colorbalance` nos tons médios; substitui `sepia` e `hue-rotate` da prévia.
- `clip-effects.titleVisible(output) -> output < 4`, com o `toOutput` antes da velocidade: o MP4 aplica o título antes de acelerar, então em 2x ele dura 2 s na tela.
- Volume acima de 100% por `GainNode`, até o limite atual do efeito, com o mesmo contexto de áudio de `tracks-ui.js`.
- `POST /api/projects/preview-result {id,clipId,at}` → `{file,start,seconds}`: até 10 s em volta do cursor, lado menor de 360 px, `renderClip` com o mesmo grafo, em `WORK/previa-<id>`. Uma por vez; um pedido novo cancela o anterior. A pasta some ao fechar o projeto e ao iniciar o app. Não grava nada no projeto e recusa durante um processamento.

- [ ] **Step 1: Testes:** título some em 4 s; ganho 1,5 chega ao `GainNode`; `tintPixels` em cinza, pele e branco dentro de 3 níveis dos valores gravados do FFmpeg (gravar os valores com um quadro sintético de 16×16, sem vídeo do dono); quadrado usa a mesma área da exportação; "Ver resultado" usa os mesmos filtros da exportação, tira só a escala final, respeita os 10 s e não muda o arquivo do projeto quando falha.
- [ ] **Step 2:** Rodar → falha. **Step 3:** Implementar. O botão "Ver resultado" aparece quando há ruído, voz, volume igualado ou estabilização, com "Estes efeitos aparecem no resultado".
- [ ] **Step 4:** Mídia sumida: item com "Localizar arquivo", que troca o arquivo do item e mantém os ajustes; exportar com item sumido diz o nome dele. Efeito desconhecido: aviso "Este projeto usa um efeito que esta versão não conhece. Ele foi mantido."
- [ ] **Step 5:** `npm test` → passa. Commit "Deixa a prévia igual ao vídeo final".

### Task 10: Legenda em qualquer lugar

Pedido do dono em 30/12/2026: escolher onde a legenda fica e movê-la livremente no editor.

**Files:** Modify `editor-layout.js`, `clip-editor.js`, `captions5.js`, `captions-render.js`, `subtitle-highlight.js`, `server.js` (`subtitleFilter` e gravação), `editor-inspector.js`, `editor8.test.js`.

**Interfaces — Produces**
- `clip.captionPos:{x,y}`, opcional, centro do texto em fração do quadro: `x` de 0,2 a 0,8 e `y` de 0,05 a 0,95. Vale em vertical, horizontal, quadrado e com rosto acompanhado. Sem o campo, a exportação fica como hoje.
- `editor-layout.captionPlace(pos) -> {x,y,width}`: `width = 2*min(x,1-x)`, para o texto quebrar a linha antes de sair do quadro. A prévia e o MP4 usam a mesma função.
- Legenda personalizada ganha `x` opcional (padrão 50), ao lado do `y` atual.

- [ ] **Step 1: Testes:** sem `captionPos` o filtro sai idêntico ao de hoje nos quatro estilos; com ele, o ASS/SRT leva a posição e as margens de `captionPlace`, inclusive no estilo destacado; valores fora da faixa são ajustados; arrastar é um passo do desfazer; "Aplicar a todos os cortes" muda só os cortes não exportados e também é um passo; posições prontas (Em cima, Meio, Embaixo) e "Voltar ao padrão".
- [ ] **Step 2:** Rodar → falha. **Step 3:** Implementar. Arrastar direto sobre a legenda na prévia, com encaixe no centro e nas margens (Alt desliga), setas movem 1% e Shift+setas 5%. Numa legenda personalizada selecionada, a escolha é "Só esta" ou "Todas".
- [ ] **Step 4:** `npm test` → passa. Commit "Permite mover a legenda livremente".

### Task 11: Limpeza e fechamento da 0.8.0

**Files:** Modify os arquivos do editor, `workspace.css`, `clip-editor.css`, `studio.css`, `studio5.css`, `tracks-ui.css`, `captions5.css`, `package.json`, `package-lock.json`, `pilot.test.js`, `CHANGELOG.md`, `.ai/CURRENT_STATE.md`. Create `release-notes/0.8.0.md`, `.github/workflows/conferir-video.yml`, `scripts/conferir-video.cjs`.

- [ ] **Step 1:** Apagar funções e regras de CSS do editor que nada mais usa. Para cada dado (cortes, trechos, faixas, legendas, seleção, histórico), conferir com `git grep` que só `editor-store.js` o altera.
- [ ] **Step 2:** `conferir-video.cjs`: cria com FFmpeg um vídeo de 6 s com número do quadro e um tom por segundo, exporta com 3 trechos fora de ordem e compara quadros em instantes fixos com a prévia. O fluxo do GitHub só roda à mão (`workflow_dispatch`), separado de `release.yml`, e só depois de o dono aprovar o envio da branch.
- [ ] **Step 3:** Versão 0.8.0 nos quatro lugares e notas em linguagem simples, com o aviso: a 0.7.0 não entende cortes com vários trechos; o app guarda uma cópia do projeto antes da primeira mudança.
- [ ] **Step 4:** `npm test` e `cargo test --manifest-path motor/Cargo.toml` → zero falhas.
- [ ] **Step 5:** Prévia completa: abrir, dividir, apagar, reordenar, legenda, texto, faixa, montagem, desfazer tudo, exportar (só a janela), sair. Console sem erros.
- [ ] **Step 6:** Commit "Prepara Cortes Automáticos 0.8.0". Sem tag nem envio. Mostrar as telas ao dono.

## Fica para depois

- Apagar vídeo pelo texto, remover pausas e repetições, keyframes e animações: atualização 3.
- Velocidade, congelamento, reverso e transição por trecho: atualização 4.
- Conferência no app instalado e no GitHub Actions: junto com a publicação, com aprovação do dono.
