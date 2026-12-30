# Atualização 1: Criar e Configurações (0.7.0) — plano de execução

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar cortes com um link e um botão, e Configurações em três grupos que salvam sozinhos, sem mudar o resultado dos cortes.

**Architecture:** Os controles e ids atuais continuam sendo a fonte dos valores; módulos novos os reorganizam na tela. As regras (preferências, resumo, erros, gravação) ficam em funções puras testadas com `node --test`. O visual novo é um CSS carregado por último, limitado às telas migradas.

**Tech Stack:** Electron, JavaScript sem framework, `node:test`. Nenhuma dependência nova.

**Spec:** `docs/superpowers/specs/2026-12-30-interface-e-editor-design.md`, seções "Visual", "Atualização 1", "Falhas" e "Conferência".

## Global Constraints

- Preservar projetos v1, autenticação local, precisão temporal e identidade visual.
- Não gerar cortes no PC do dono. Abrir telas é permitido. Nada vai para o GitHub sem aprovação.
- Os ids lidos por `projectOptions()` e pelo envio de `#create-form` (`app.js`) continuam existindo, uma vez cada.
- Arquivo novo de interface entra em `UI_FILES` (`server.js`), em `build.files` (`package.json`) e no `index.html`.
- Cores: fundo `#130d20`, painel `#201531`, campo `#2a1c3d`, linha `#493556`, borda de controle `#6d5480`, texto `#fff7ff`, texto secundário `#bfb0cf`, ação `#fa609f` com texto `#21122e`, foco e edição `#95e4e5`. Degradê só em "Gerar cortes".
- Segoe UI; letras de 12, 14, 16, 22 e 28 px; raios de 8 e 12 px; área clicável mínima de 36 px fora do editor.
- O editor não muda nesta atualização: nem layout, nem cores, nem os modos Simples e Profissional.
- Textos da interface em português, curtos.
- Commits locais na branch `motor-rust`, com `git -c user.name="Claude" -c user.email="noreply@anthropic.com"` e a linha `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Não incluir arquivos soltos da `.ai`.

## Review Focus

1. Cookie de estilo estragado ou de versão futura: a tela abre com os padrões (tarefa 1).
2. Duração longa (10 min ou mais): o servidor ignora formato, canto e legenda simples; o resumo não pode prometer "Câmera em cima" (tarefa 1).
3. Mudar uma configuração e clicar em Gerar logo em seguida: o valor novo vale para esse vídeo (tarefa 4).
4. Trocar de pasta durante um processamento: o app recusa; o campo volta ao valor salvo e explica (tarefa 4).
5. Carregar valores na tela não pode disparar gravação: `loadAiPerformance` emite `change` por conta própria (tarefa 4).

## Arquivos

| Arquivo | Papel |
|---|---|
| `create-prefs.js` (novo) | Padrões, leitura, gravação e resumo das escolhas; ajuda para erros. Puro. |
| `create-ui.js` (novo) | Monta a tela Criar e exporta `window.cortesSimple`. |
| `auto-save.js` (novo) | Fila de gravação com atraso, sem gravações cruzadas. Puro. |
| `settings-ui.js` (novo) | Agrupa os painéis em Geral, Inteligência e Avançado. |
| `ui-theme.css` (novo) | Variáveis e visual das telas migradas. |
| `scripts/preview-ui.cjs` (novo, fora do pacote) | Serve a interface com dados falsos para conferir telas. |
| `ui-0700.test.js` (novo) | Testes desta atualização. |
| `simple-mode.js` | Perde Criar e Configurações; mantém andamento e Pix. |
| `index.html`, `app.js`, `server.js`, `workspace-layout.js`, `pilot-ui.js`, `clip-checks.js`, `package.json` | Ajustes pontuais. |

---

### Task 1: Preferências de criação

**Files:** Create `create-prefs.js`, `ui-0700.test.js`. Modify `package.json` (`scripts.test`, `build.files`), `server.js` (`UI_FILES`).

**Interfaces — Produces** (UMD: `module.exports` no Node, `window.cortesCreatePrefs` na tela):
- `DEFAULTS = {layout:'split', corner:'tl', captionStyle:'clean', autoExport:false}`
- `parse(cookieText: string) -> typeof DEFAULTS`
- `serialize(prefs) -> string` (cookie `cortesStyle`, um ano, `path=/; SameSite=Strict`)
- `isLong(durationValue: string) -> boolean` (`600`, `1200`, `variable-long`)
- `summary({layout, captionStyle, autoExport, duration, count}) -> {title, detail}`

- [ ] **Step 1: Escrever os testes** (o arquivo começa com `node:test`, `node:assert/strict` e `node:fs`; roda na raiz do projeto)

```js
const p=require('./create-prefs');
test('preferências voltam iguais e cookie ruim usa os padrões',()=>{
  const v={layout:'webcam',corner:'br',captionStyle:'off',autoExport:true};
  assert.deepEqual(p.parse('a=1; '+p.serialize(v).split(';')[0]),v);
  for(const bad of ['','cortesStyle=','cortesStyle=%E0%A4%A','cortesStyle=null','cortesStyle=%7B%22layout%22%3A%22x%22%7D'])
    assert.deepEqual(p.parse(bad),p.DEFAULTS);
});
test('resumo descreve o que o app vai fazer',()=>{
  const base={...p.DEFAULTS,duration:'variable-short',count:'max'};
  assert.deepEqual(p.summary(base),{title:'Câmera em cima, legenda clássica',detail:'O app escolhe a quantidade e a duração'});
  assert.deepEqual(p.summary({...base,layout:'full',captionStyle:'off',count:'5',duration:'60',autoExport:true}),
    {title:'Tela cheia, sem legenda',detail:'5 cortes de 60 segundos, exportados sem revisar'});
  assert.equal(p.summary({...base,count:'1'}).detail,'1 corte, duração automática');
  assert.equal(p.summary({...base,duration:'600'}).title,'Vídeo longo na horizontal');
});
```

- [ ] **Step 2:** `node --test ui-0700.test.js` → falha com "Cannot find module './create-prefs'".
- [ ] **Step 3:** Implementar. Valores aceitos: layout `split|full|webcam`, corner `tl|tr|bl|br`, captionStyle `clean|bold|pink|gold|box|off`. Campo inválido volta ao seu padrão. Durações: `30/45/60/90` "de N segundos"; `variable-custom` "nos limites escolhidos"; `variable-free` "duração livre"; longas "de 10 minutos", "de 20 minutos", "de 10 a 30 minutos".
- [ ] **Step 4:** Incluir o arquivo em `UI_FILES` e `build.files`, e o teste em `scripts.test`. `node --test ui-0700.test.js` → passa.
- [ ] **Step 5:** Commit "Guarda as escolhas da tela Criar".

### Task 2: Tela Criar

**Files:** Create `create-ui.js`, `scripts/preview-ui.cjs`. Modify `simple-mode.js`, `index.html`, `server.js`, `package.json`, `ui-0700.test.js`.

**Interfaces**
- Consumes: `window.cortesCreatePrefs`.
- Produces: `window.cortesSimple.options()` com o mesmo formato de hoje: `{audioFirst:false, simple:{layout,corner,captionStyle,hook:false,cover:false,audioFirst:false,openEditor:true,request:''}}`, em que `off` vai como `clean`. Elementos `#create-summary`, `#create-change` (com `aria-expanded`) e `#create-choices`.
- `create-ui.js` carrega depois de `create-prefs.js` e antes de `workspace-layout.js`.

- [ ] **Step 1: Escrever o teste de estrutura**

```js
const html=fs.readFileSync('index.html','utf8');
test('controles do pedido existem uma vez e os scripts são servidos e empacotados',()=>{
  for(const id of ['video-url','generate','clip-duration','clip-min','clip-max','clip-count','content-profile','burn-on-export','auto-export','whisperx-auto','download-resolution','youtube-session','video-queue'])
    assert.equal(html.split('id="'+id+'"').length-1,1,id);
  const files=require('./package.json').build.files,server=fs.readFileSync('server.js','utf8');
  for(const name of ['create-prefs.js','create-ui.js']){
    assert.ok(html.includes('/'+name)&&files.includes(name)&&server.includes("'"+name+"'"),name);
  }
  assert.ok(html.indexOf('/create-ui.js')<html.indexOf('/workspace-layout.js'));
});
```

- [ ] **Step 2:** Rodar → falha por falta de `/create-ui.js`.
- [ ] **Step 3:** Criar `scripts/preview-ui.cjs`: `node scripts/preview-ui.cjs [porta=4179]`, só em `127.0.0.1`. Serve os arquivos da interface da pasta do projeto, injeta antes do primeiro script um `window.cortesSecure` falso (valores padrão, gravações registradas em `window.__saves`) e responde `/api/*` com dados fixos: sem trabalho ativo, dois projetos salvos. `/api/generate` nunca processa: grava o corpo em `window.__requests` e responde erro 400 "Prévia da interface." Não lê nem grava dados do app.
- [ ] **Step 4:** Mover de `simple-mode.js` para `create-ui.js` a montagem da tela, seguindo o modelo aprovado: título "Qual vídeo vamos cortar?"; caixa única com link, Colar e Escolher arquivo; linha de resumo com miniatura e "Mudar"; "Gerar cortes"; e os links "Editar um vídeo sem IA" (aciona o botão atual) e "Cortar vários vídeos" (abre `#video-queue` na própria tela).
- [ ] **Step 5:** `#create-choices`, fechado ao abrir o app, contém, nesta ordem: Formato (três miniaturas em CSS), Onde a câmera aparece (só em `split` e `webcam`), Legenda, Quantos cortes, Duração com limites, Tipo de conteúdo, "Exportar sem revisar". Com duração longa, esconder Formato, câmera e Legenda e mostrar "Vídeos longos saem na horizontal." Cada escolha é um botão com `aria-pressed`.
- [ ] **Step 6:** Restaurar com `parse(document.cookie)` antes de `app.js` carregar, e gravar a cada escolha. `#burn-on-export` acompanha `captionStyle!=='off'` também na restauração. `cortesCount` e `cortesPref_*` continuam como estão. `.quality-options`, sinais de IA (`.pilot-extra`) e `#download-resolution` saem da tela; ficam em um contêiner oculto até a tarefa 5.
- [ ] **Step 7:** `node --test ui-0700.test.js pilot.test.js workflow.test.js internal-editor.test.js` → passa.
- [ ] **Step 8:** Abrir a prévia no navegador interno. Conferir: resumo muda com as escolhas; recarregar mantém tudo; Gerar envia em `window.__requests` os mesmos campos de antes (comparar com o corpo produzido pelo commit anterior à tarefa, com os padrões): os dois corpos devem ser iguais.
- [ ] **Step 9:** Commit "Simplifica a tela Criar".

### Task 3: Erros junto do campo e falta de espaço

**Files:** Modify `create-prefs.js`, `create-ui.js`, `app.js` (`api`, envio de `#create-form`), `server.js` (`/api/generate`), `clip-checks.js`, `ui-0700.test.js`.

**Interfaces — Produces**
- `clip-checks.js`: `spaceError(freeBytes: number) -> string | null`; abaixo de 2 GiB devolve "Só há N GB livres na pasta de vídeos. Libere espaço ou escolha outra pasta." (N com uma casa e vírgula). Valor não finito devolve `null`.
- `create-prefs.js`: `errorHelp(code?: string) -> {label, target} | null`.
- `api()` passa a lançar `Error` com `code`, vindo de `data.code` ou `'youtube'` quando `data.youtubeLoginRequired`.

- [ ] **Step 1: Testes**

```js
test('pouco espaço é avisado antes de baixar',()=>{
  const {spaceError}=require('./clip-checks');
  assert.equal(spaceError(2*1024**3),null);assert.equal(spaceError(NaN),null);
  assert.equal(spaceError(1.5*1024**3),'Só há 1,5 GB livres na pasta de vídeos. Libere espaço ou escolha outra pasta.');
});
test('erro oferece o próximo passo',()=>{
  assert.deepEqual(p.errorHelp('youtube'),{label:'Entrar no YouTube',target:'youtube-session'});
  assert.deepEqual(p.errorHelp('space'),{label:'Escolher outra pasta',target:'videos-dir'});
  assert.deepEqual(p.errorHelp('ai'),{label:'Configurar a IA',target:'ai-provider'});
  assert.equal(p.errorHelp(),null);
});
```

- [ ] **Step 2:** Rodar → falha.
- [ ] **Step 3:** Implementar as funções. No servidor, antes de iniciar o trabalho, usar `fs.promises.statfs` na pasta de vídeos em uso e responder 409 com `code:'space'`; se `statfs` falhar, seguir normalmente. Respostas de chave, modelo da API ou modelo incompleto levam `code:'ai'`. Modelo ainda não baixado continua sendo preparado pelo app, como hoje.
- [ ] **Step 4:** Criar `#create-error` (`role="alert"`) logo abaixo da caixa do link. Erros do envio de Criar aparecem nele, com o botão de ajuda; o botão usa `cortesLayout.showPage('settings',{target})`, da tarefa 5. Até lá, chama `showPage('settings')`. O texto também vai para `#error` com ele oculto, para o sino continuar registrando: ajustar o observador de `pilot-ui.js` para observar `#create-error` pelo mesmo caminho, sem duplicar.
- [ ] **Step 5:** `node --test ui-0700.test.js audit.test.js workflow.test.js pilot.test.js` → passa. Na prévia, gerar sem link e ver a mensagem no campo com o foco nele.
- [ ] **Step 6:** Commit "Mostra o erro e a saída ao lado do link".

### Task 4: Salvar sozinho

**Files:** Create `auto-save.js`. Modify `app.js`, `maintenance-ui.js`, `index.html`, `server.js`, `package.json`, `ui-0700.test.js`.

**Interfaces — Produces** (UMD, `window.cortesAutoSave`):
`createAutoSave({save: () => Promise, delay = 400, onState: (state: 'saving'|'saved'|'error', error?) => void, setTimer = setTimeout, clearTimer = clearTimeout}) -> {schedule(): void, flush(): Promise<void>}`

- [ ] **Step 1: Testes**

```js
const {createAutoSave}=require('./auto-save');
test('mudanças seguidas viram uma gravação e nunca duas ao mesmo tempo',async()=>{
  let active=0,max=0,runs=0,release;
  const a=createAutoSave({delay:0,onState(){},save:async()=>{runs++;max=Math.max(max,++active);await new Promise(r=>release=r);active--}});
  a.schedule();a.schedule();const first=a.flush();await Promise.resolve();
  a.schedule();const second=a.flush();release();await new Promise(r=>setImmediate(r));release();
  await Promise.all([first,second]);
  assert.deepEqual([runs,max],[2,1]);
});
test('falha avisa, e a próxima gravação tenta de novo',async()=>{
  const states=[];let fail=true;
  const a=createAutoSave({onState:s=>states.push(s),save:async()=>{if(fail)throw Error('x')}});
  a.schedule();await assert.rejects(a.flush(),/x/);fail=false;await a.flush();
  assert.deepEqual(states,['saving','error','saving','saved']);
});
test('sem mudança pendente, flush não grava',async()=>{
  let runs=0;await createAutoSave({onState(){},save:async()=>{runs++}}).flush();assert.equal(runs,0);
});
```

- [ ] **Step 2:** Rodar → falha por módulo ausente.
- [ ] **Step 3:** Implementar. Depois de uma falha, a mudança segue pendente.
- [ ] **Step 4:** Em `app.js`, extrair `saveAiPerformance()` do clique atual e criar duas filas: `videoSave` (com `saveVideoEnhancements`) e `performanceSave`. Registrar `change` apenas nos campos que cada função lê, agendando só se `event.isTrusted` e `field.checkValidity()`. Campo inválido mostra a mensagem do navegador e não grava.
- [ ] **Step 5:** O envio de `#create-form` e o início da fila aguardam `videoSave.flush()` e `performanceSave.flush()` antes do pedido. `cortes:page-change` e `pagehide` também chamam `flush`. O envio mantém a chamada atual a `saveVideoEnhancements()`.
- [ ] **Step 6:** Pastas: gravar logo após a escolha no seletor. Se `storage:save` recusar, chamar `loadStorageSettings()` para voltar ao valor salvo e mostrar o motivo ao lado do campo. O limite de miniaturas salva no `change`. Se `ollamaRestartRequired`, avisar "Reinicie o app para usar a nova pasta de modelos."
- [ ] **Step 7:** Remover `#save-video-enhancements`, `#save-ai-performance`, `#save-storage`, `#settings-shared-actions` (e a linha de `workspace-layout.js` que o mostra) e o botão de `maintenance-ui.js`. Manter os botões de chaves, tokens e `#save-api`. Mostrar o estado em `#settings-saved` (`role="status"`): "Salvando…", "Salvo", "Não foi possível salvar. Tentar de novo" (botão que chama `flush`).
- [ ] **Step 8:** Teste de fiação e execução:

```js
test('configurações não dependem de botões de salvar',()=>{
  const app=fs.readFileSync('app.js','utf8');
  for(const id of ['save-video-enhancements','save-ai-performance','save-storage','settings-shared-actions'])
    assert.ok(!html.includes(id)&&!app.includes('#'+id),id);
  for(const id of ['save-api','save-clipsai-token'])assert.ok(html.includes('id="'+id+'"'),id);
  const submit=app.slice(app.indexOf("$('#create-form').addEventListener"),app.indexOf("api('/api/generate'"));
  assert.match(submit,/videoSave\.flush\(\)/);assert.match(submit,/performanceSave\.flush\(\)/);
});
```

`node --test ui-0700.test.js maintenance.test.js scheduler.test.js ollama-storage.test.js` → passa. Na prévia: abrir Configurações não registra nada em `window.__saves`; mudar um campo registra uma gravação; mudar e gerar em seguida registra a gravação antes do pedido.
- [ ] **Step 9:** Commit "Salva as configurações sozinho".

### Task 5: Configurações em três grupos

**Files:** Create `settings-ui.js`. Modify `index.html`, `simple-mode.js`, `workspace-layout.js`, `pilot-ui.js`, `server.js`, `package.json`, `ui-0700.test.js`.

**Interfaces — Produces**
- `data-settings-section` e `data-settings-panel`: `general`, `ai`, `advanced`.
- `cortesLayout.showPage('settings',{section?, target?, focus?})`: `target` é um id; abre a seção e os `<details>` que o contêm, rola até ele e o foca. `section` antiga é traduzida por `SECTION_ALIAS`: `storage→general`, `cuts→general`, `analysis→ai`, `learning→ai`, `video→advanced`.
- `settings-ui.js` carrega antes de `workspace-layout.js` e só move elementos existentes.

| Grupo | Conteúdo, nesta ordem |
|---|---|
| Geral | `#videos-dir`, `#trash-original`, limite de miniaturas, `#youtube-session`, `#check-app-update`, apoio por Pix |
| Inteligência | `#ai-provider`, `#ai-model`, `#ai-action`, configuração da API, `#performance-profile`, painel de aprendizado inteiro |
| Avançado | Qualidade (`.quality-options`, `.pilot-extra`, `#download-resolution`, `#trim-pauses`, `#recognition-cleanup`), Enquadramento, Processamento (codificador, prioridade, GPU, memória, threads, contexto, triagem), Transcrição (Vulkan, Python, chaves, tokens), Pastas da IA (`#ollama-install-dir`, `#ai-models-dir`), Diagnóstico, botão "Ver desempenho" |

- [ ] **Step 1: Testes**

```js
test('três grupos e endereços antigos continuam levando ao lugar certo',()=>{
  const ids=[...html.matchAll(/data-settings-section="(\w+)"/g)].map(m=>m[1]);
  assert.deepEqual(ids,['general','ai','advanced']);
  const {SECTION_ALIAS}=require('./settings-ui');
  assert.deepEqual(SECTION_ALIAS,{storage:'general',cuts:'general',analysis:'ai',learning:'ai',video:'advanced'});
});
test('cada controle de configuração existe uma vez',()=>{
  for(const id of ['videos-dir','trash-original','ai-provider','ai-model','performance-profile','learn-from-cuts','trim-pauses','recognition-cleanup','framing','pilot-encoder','gpu-mode','context-tokens','python-path','clipsai-token','ollama-install-dir'])
    assert.equal(html.split('id="'+id+'"').length-1,1,id);
  assert.equal(html.includes('create-trash-original'),false);
});
```

- [ ] **Step 2:** Rodar → falha.
- [ ] **Step 3:** Implementar. No Node, `settings-ui.js` só exporta `SECTION_ALIAS`; na tela, expõe o mesmo valor em `window.cortesSettings`. No Avançado, cada assunto é um `<details>` fechado. Remover `#create-trash-original`; `#trash-original` fica como único. "Verificar e reparar modelo" e os demais itens de `diag-ui.js` vão para Diagnóstico; conferir o ponto onde o script se insere.
- [ ] **Step 4:** Trocar os textos que citam caminhos antigos: `git grep -nE "Em Configurações|seção de IA|Perfil das configurações"`, ajustando para o grupo novo.
- [ ] **Step 5:** `node --test ui-0700.test.js pilot.test.js diagnostics.test.js maintenance.test.js lab-host.test.js` → passa. Na prévia, abrir cada `target` da tarefa 3 e ver o campo focado.
- [ ] **Step 6:** Commit "Organiza as Configurações em três grupos".

### Task 6: Barra superior e Meus cortes

**Files:** Modify `index.html`, `workspace-layout.js`, `pilot-ui.js`, `simple-mode.js`, `project-review.js` (só onde a lista de projetos é mostrada), `ui-0700.test.js`.

**Interfaces — Produces**
- Navegação com `data-page` `create`, `review`, `settings`. `showPage('projects')` abre `review` e rola até `#stored-projects`. `showPage('dashboard')` continua abrindo o painel de desempenho e marca Configurações na barra.
- `cortes:page-change` continua com `{page}`, sendo `review` no caso de `projects`.

- [ ] **Step 1: Teste**

```js
test('barra tem três destinos e Meus cortes reúne os projetos',()=>{
  const nav=html.slice(html.indexOf('workspace-nav-items'),html.indexOf('</nav>'));
  assert.deepEqual([...nav.matchAll(/data-page="(\w+)"/g)].map(m=>m[1]),['create','review','settings']);
  const from=html.indexOf('data-page-panel="review"'),list=html.indexOf('id="stored-projects"');
  assert.ok(list>from&&list<html.indexOf('data-page-panel="settings"'));
  assert.equal(html.includes('data-page-panel="projects"'),false);
});
```

- [ ] **Step 2:** Rodar → falha.
- [ ] **Step 3:** Implementar. Em Meus cortes: projeto aberto (andamento, revisão ou resultados) e, abaixo, "Projetos salvos". Sem projeto aberto, a lista vem primeiro. Sem nenhum dos dois, um único aviso: "Seus cortes vão aparecer aqui", com o botão "Criar cortes".
- [ ] **Step 4:** O sino vai para a direita da barra. A troca Simples/Profissional aparece só dentro da revisão, sem o rótulo com versão. "Abrir pasta" fica só em Meus cortes: um botão, `#rail-open-folder`, retirando o segundo. O apoio por Pix fica na barra como ícone com nome acessível e em Geral.
- [ ] **Step 5:** No modo de edição, a barra segue a regra atual de `app-polish.css:34` (some para dar espaço ao editor); conferir que ela volta ao sair.
- [ ] **Step 6:** `node --test ui-0700.test.js project-flow.test.js editor050.test.js editor6.test.js internal-editor.test.js pilot.test.js` → passa. Na prévia: lista vazia, com projetos e volta do desempenho.
- [ ] **Step 7:** Commit "Troca a barra lateral por três destinos".

### Task 7: Visual das telas migradas

**Files:** Create `ui-theme.css`. Modify `index.html` (último CSS), `server.js`, `package.json`, `ui-0700.test.js`.

**Interfaces — Produces:** variáveis `--ui-bg --ui-panel --ui-field --ui-line --ui-control --ui-text --ui-muted --ui-action --ui-on-action --ui-focus`, e as classes `ui-button`, `ui-button-main`, `ui-button-text`.

- [ ] **Step 1: Teste**

```js
test('tema usa as cores aprovadas, com contraste, e não alcança o editor',()=>{
  const css=fs.readFileSync('ui-theme.css','utf8');
  const v=n=>css.match(new RegExp('--ui-'+n+':\\s*(#[0-9a-f]{6})'))[1];
  assert.deepEqual(['bg','panel','field','line','control','text','muted','action','on-action','focus'].map(v),
    ['#130d20','#201531','#2a1c3d','#493556','#6d5480','#fff7ff','#bfb0cf','#fa609f','#21122e','#95e4e5']);
  const lum=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((s,c,i)=>s+c*[.2126,.7152,.0722][i],0);
  const ratio=(a,b)=>{const [x,y]=[lum(v(a)),lum(v(b))].sort((m,n)=>n-m);return (x+.05)/(y+.05)};
  for(const [a,b] of [['text','bg'],['muted','field'],['on-action','action']])assert.ok(ratio(a,b)>=4.5,a+'/'+b);
  assert.doesNotMatch(css,/#draft-review|#clip-timeline|\.editor-/);
  const last=[...html.matchAll(/href="\/([\w-]+\.css)"/g)].at(-1)[1];assert.equal(last,'ui-theme.css');
});
```

- [ ] **Step 2:** Rodar → falha.
- [ ] **Step 3:** Escrever o tema com escopo na barra e nos painéis `create`, `settings`, `dashboard` e na lista de projetos. Botão principal, secundário e texto; foco de 3 px em `--ui-focus`; ícones SVG da barra no próprio `index.html`, com `currentColor`. Respeitar `prefers-reduced-motion`.
- [ ] **Step 4:** Na prévia, comparar antes e depois em 780×640, 1280×800 e 1920×1080: sem rolagem lateral, "Gerar cortes" visível sem rolar com as escolhas fechadas, Tab percorrendo na ordem da tela, texto ampliado a 200% sem corte. Abrir a revisão nos dois modos e confirmar que o editor ficou igual.
- [ ] **Step 5:** `node --test ui-0700.test.js` → passa. Commit "Aplica o visual único em Criar e Configurações".

### Task 8: Fechar a 0.7.0 localmente

**Files:** Modify `package.json`, `package-lock.json`, `pilot.test.js`, `CHANGELOG.md`, `.ai/CURRENT_STATE.md`. Create `release-notes/0.7.0.md`.

- [ ] **Step 1:** Versão `0.7.0` nos quatro lugares (duas vezes no lock) e nas notas, em linguagem simples: o que mudou, onde foi parar cada opção movida.
- [ ] **Step 2:** `npm test` e `cargo test --manifest-path motor/Cargo.toml` → zero falhas. Se `cargo` falhar pelo atalho, usar o executável da pasta `toolchains`.
- [ ] **Step 3:** Abrir a prévia uma última vez e percorrer: Criar, Mudar, erro, cada grupo de Configurações, Meus cortes, Desempenho. Console sem erros.
- [ ] **Step 4:** Procurar sobras: ids citados em `*.js` que não existem mais no `index.html` nem são criados por script.
- [ ] **Step 5:** Commit "Prepara Cortes Automáticos 0.7.0". Não criar tag nem enviar. Mostrar as telas ao dono e pedir aprovação.

## Fica para depois

- Editor, modos Simples/Profissional e cores do editor: atualização 2.
- Remover as regras antigas de CSS: ao fim da atualização 2, quando nenhuma tela depender delas.
- Conferência no app instalado e no GitHub Actions: junto com a publicação, com aprovação do dono.
