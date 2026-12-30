# Atualização 3: texto e movimento (0.9.0)

> Execução direta nesta sessão, com superpowers:executing-plans. O dono pediu "faça todas atualizações que conseguir"; não há aprovação separada deste plano.

**Goal:** apagar vídeo pelo texto, transições, animações e keyframes, com a prévia igual ao MP4.
**Spec:** `docs/superpowers/specs/2026-12-30-interface-e-editor-design.md` (Atualização 3, Dados do projeto).

## Global Constraints
- `version` 1; campos novos opcionais; projeto antigo gera os mesmos comandos do FFmpeg.
- Nenhuma dependência nova. Cor só por `--ui-*`. Texto para quem nunca editou vídeo.
- Uma descrição única de cada movimento alimenta a prévia e o FFmpeg.

## Decisões
- **Tempo do keyframe:** texto e imagem, segundos desde o início do item (aparar o início desloca os pontos); faixa, tempo da mídia (aparar não muda nada); vídeo do corte, tempo da gravação.
- **Transição não muda a duração.** O último quadro do trecho anterior fica por cima do começo do próximo. Legenda, faixas e texto não saem do lugar. Fica em `piece.transition = {type,seconds}` (entrada do trecho) e, na montagem, em `clip.transition`.
- **Sem tempo por palavra**, a unidade é a frase.
- **Pausas e repetições** viram `pieces` e `clip.ownPauses = true`, que desliga `skipPauses` só nesse corte.

## Review Focus
1. Apagar palavra na emenda entre dois trechos ou repetida em dois trechos.
2. Trazer de volta uma palavra do começo do corte, quando `clip.start` já mudou.
3. Keyframe em item dividido, aparado ou colado.
4. Transição maior que o trecho vizinho, ou trecho anterior apagado.
5. Velocidade do corte com animação e keyframe.

## Tarefas
### Task 1: `motion.js` e exportação
Produz `motion.nodes(item,kind,length)` → `{x,y,scale,rotate,opacity,volume}`; cada um é `{s,f}` (texto do FFmpeg e função). `setKey(item,prop,t,v,ease)`, `removeKey`, `shift(item,delta)`, `isMoving(item)`, `normalize(item)`. Teste: `f(u)` igual ao valor de `s` avaliado; quadros reais do FFmpeg no lugar previsto, para texto, imagem e faixa.
### Task 2: Movimento na prévia e no inspetor
Losango ao lado de cada controle, curva, animação de entrada, saída e contínua; pontos na linha do tempo.
### Task 3: `text-cut.js` e painel Texto
`tokens(cues,words)`, `cut(clip,tokens,ids)`, `restore(clip,tokens,ids,bounds)`, `isOut(clip,token)`, `suggest(tokens)` (pausas de 0,8 s ou mais e repetições), revisão antes de aplicar.
### Task 4: Transições
`piece.transition`, `clip.transition`; tipos `fade`, `slide`, `zoom`, `wipe`; limite de metade do menor vizinho.
### Task 5: Fechar 0.9.0
