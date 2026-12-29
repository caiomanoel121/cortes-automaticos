(() => {
  'use strict';

  function mount() {
    const nav = document.querySelector('.workspace-nav-items');
    if (!nav || typeof window.labCall !== 'function' || document.getElementById('lab-diag')) return;

    function add(parent, tag, text = '', className = '') {
      const node = document.createElement(tag);
      node.textContent = text;
      node.className = className;
      if (tag === 'button') node.type = 'button';
      parent.append(node);
      return node;
    }

    const open = add(nav, 'button');
    open.setAttribute('aria-haspopup', 'dialog');
    open.setAttribute('aria-controls', 'lab-diag');
    add(open, 'span', '◈', 'nav-glyph').setAttribute('aria-hidden', 'true');
    add(open, 'span', 'Diagnóstico');
    const badge = add(open, 'small', '', 'diag-percent');
    const panel = add(document.body, 'dialog');
    panel.id = 'lab-diag';
    panel.setAttribute('aria-labelledby', 'diag-title');
    const header = add(panel, 'div', '', 'diag-row');
    add(header, 'h2', 'Diagnóstico e desempenho').id = 'diag-title';
    const close = add(header, 'button', 'Fechar', 'secondary');
    const summary = add(panel, 'div', '', 'diag-summary');
    const status = add(summary, 'strong');
    status.setAttribute('role', 'status');
    const meter = add(summary, 'progress');
    meter.max = 100;
    meter.setAttribute('aria-label', 'Progresso do diagnóstico');
    const advice = add(summary, 'p');
    const active = add(summary, 'p');
    const hardware = add(panel, 'div', '', 'diag-grid');
    add(panel, 'h3', 'Testes locais');
    const results = add(panel, 'div');
    const actions = add(panel, 'div', '', 'diag-row');
    const date = add(actions, 'small');
    const run = add(actions, 'button', 'Refazer testes', 'primary');

    function render(data) {
      const running = data.phase === 'running';
      const percent = Math.max(0, Math.min(100, Math.round(data.percent) || 0));
      badge.hidden = meter.hidden = !running;
      badge.textContent = percent + '%';
      meter.value = percent;
      open.title = data.step || 'Diagnóstico e desempenho';
      status.textContent = running ? (data.step || 'Testando') + ' · ' + badge.textContent
        : data.phase === 'done' ? 'Diagnóstico concluído'
        : data.phase === 'error' ? data.step || 'Falha no diagnóstico'
        : 'Pronto para testar';
      summary.classList.toggle('diag-warning', data.phase === 'error');
      advice.textContent = data.recommendation || '';
      active.textContent = data.active ? 'Em uso · ' + data.active : '';
      run.disabled = running;
      run.textContent = running ? 'Testando…' : data.phase === 'idle' ? 'Iniciar testes' : 'Refazer testes';
      const time = new Date(data.updatedAt);
      date.textContent = data.updatedAt && Number.isFinite(time.getTime())
        ? 'Atualizado em ' + time.toLocaleString('pt-BR') : '';

      hardware.replaceChildren();
      const hw = data.hardware || {};
      function card(label, value, parts = []) {
        const box = add(hardware, 'div');
        add(box, 'small', label);
        add(box, 'strong', value || 'Não identificado');
        add(box, 'small', parts.filter(Boolean).join(' · '));
      }
      card('CPU', hw.cpu, [hw.cores && hw.cores + ' núcleos', hw.threads && hw.threads + ' threads',hw.copyMBs && hw.copyMBs+' MiB/s de cópia']);
      card('Memória RAM', hw.ramGB && hw.ramGB + ' GB');
      if (!hw.gpus?.length) card('GPU', 'Sem dados');
      for (const gpu of hw.gpus || []) {
        card('GPU', gpu.name || gpu.vendor, [gpu.vramGB && gpu.vramGB + ' GB de VRAM',
          Number.isFinite(gpu.freeGB)&&gpu.freeGB+' GiB livres na medição', gpu.driver && 'Driver ' + gpu.driver]);
      }

      results.replaceChildren();
      if (!data.tests?.length) add(results, 'p', running ? 'Aguardando resultados…' : 'Sem resultados disponíveis.');
      for (const test of data.tests || []) {
        const row = add(results, 'div', '', 'diag-test');
        const line = add(row, 'div', '', 'diag-row');
        add(line, 'strong', test.name);
        const label = test.status === 'ok' ? 'Passou' : test.status === 'failed' ? 'Falhou' : 'Ignorado';
        const elapsed = Number.isFinite(test.ms) ? ' · ' + test.ms.toLocaleString('pt-BR') + ' ms' : '';
        const result = add(line, 'span', label + elapsed);
        result.dataset.status = test.status;
        if (test.detail) add(row, 'small', test.detail);
      }
    }

    let timer;
    let busy = false;
    async function refresh(method = 'diagnostics') {
      if (busy) return;
      clearTimeout(timer);
      busy = true;
      run.disabled = true;
      if (method === 'benchmark') status.textContent = 'Iniciando testes…';
      try {
        const data = await window.labCall(method, []);
        render(data);
        if (data.phase === 'running' || panel.open) timer = setTimeout(refresh, data.phase==='running'?1000:4000);
      } catch {
        render({phase: 'error', step: 'Não foi possível consultar o diagnóstico.',
          recommendation: 'Tente novamente ou reabra o painel para consultar os resultados.'});
      } finally {
        busy = false;
      }
    }

    open.onclick = () => {
      panel.showModal();
      refresh();
    };
    close.onclick = () => panel.close();
    run.onclick = () => refresh('benchmark');
    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
