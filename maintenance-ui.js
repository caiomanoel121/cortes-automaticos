(() => {
  'use strict';
  const panel = document.querySelector('#settings-diagnostics');
  if (!panel || !window.cortesSecure?.maintenance) return;
  const section = document.createElement('details');
  section.className = 'storage-settings';
  section.innerHTML = `<summary>Componentes do app</summary>
    <div class="storage-fields">
      <div class="storage-row" id="maintenance-results"></div>
      <button type="button" class="secondary" id="maintenance-check">Verificar integridade (SHA-256)</button>
      <small>O reparo cria uma nova pasta com uma cópia verificada do pacote local. Reserve 450 MiB. As cópias anteriores são preservadas. Feche e abra o Cortes para aplicar a mudança.</small>
      <button type="button" class="ai-action" id="maintenance-repair">Reparar em outra pasta…</button>
      <button type="button" class="secondary" id="maintenance-restore">Voltar aos componentes do pacote</button>
      <small role="status"></small>
    </div>`;
  panel.append(section);
  const thumbnails = document.createElement('details');
  thumbnails.className = 'settings-group';
  document.getElementById('thumbnail-slot').append(thumbnails);
  thumbnails.innerHTML = `<summary>Espaço das miniaturas</summary>
      <div class="storage-row">
        <label for="thumbnail-limit">Limite total das miniaturas de revisão (MiB)</label>
        <input id="thumbnail-limit" type="number" min="1" max="10240" step="1" placeholder="Sem limite total">
        <small>Ao mudar o limite e ao iniciar o app, as miniaturas mais antigas serão removidas até atingir o limite. Deixe em branco para desativar. As miniaturas são recriadas durante a revisão. Vídeos, cortes e modelos são preservados.</small>
      </div>
      <button type="button" class="secondary" id="maintenance-clear">Limpar miniaturas</button>
      <small role="status"></small>`;
  const results = section.querySelector('#maintenance-results');
  const notices = [section, thumbnails].map(box => box.querySelector('[role="status"]'));
  const say = text => { for (const notice of notices) notice.textContent = text; };
  const input = thumbnails.querySelector('input');
  const controls = [...section.querySelectorAll('button'), ...thumbnails.querySelectorAll('input, button')];
  const size = bytes => {
    const index = Math.min(4, Math.floor(Math.log2(Math.max(1,bytes)) / 10));
    return (bytes / 1024 ** index).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) +
      ' ' + ['B','KiB','MiB','GiB','TiB'][index];
  };
  function line(tag, text) {
    const item = document.createElement(tag);
    item.textContent = text;
    item.style.overflowWrap = 'anywhere';
    results.append(item);
  }
  async function run(action) {
    if (action === 'save' && !input.reportValidity()) return;
    if (action === 'clear' && !window.confirm('Remover todas as miniaturas de revisão armazenadas no disco?')) return;
    controls.forEach(item => item.disabled = true);
    say(action === 'repair' ? 'Preparando e verificando a cópia…' : 'Verificando…');
    try {
      const result = await window.cortesSecure.maintenance(action, { limit: input.value === '' ? null : input.valueAsNumber });
      input.value = result.limit ?? '';
      results.replaceChildren();
      line('b', 'Cortes Automáticos ' + result.version);
      line('small', result.cpu + ' · ' + result.threads + ' processadores lógicos');
      line('small', 'RAM disponível: ' + size(result.available) + ' de ' + size(result.memory));
      for (const { label, directory, free } of result.folders) {
        line('b', label + ' · ' + (free === null ? 'Verifique a pasta e as permissões' : size(free) + ' livres'));
        line('small', directory);
      }
      line('b', 'Componentes em uso');
      line('small', result.toolsDirectory);
      line('small', result.missing.length ? 'Ausentes ou divergentes: ' + result.missing.join(', ') + '. Use Reparar ou reinstale o pacote se a origem estiver danificada.' : 'SHA-256 confirmado para FFmpeg, FFprobe, Whisper, yt-dlp, Node e arquivos auxiliares.');
      if (result.invalidSelection) line('b', 'Cópia selecionada indisponível ou alterada. Use Reparar ou volte ao pacote.');
      else if (result.selected !== result.toolsDirectory) line('b', 'Após reiniciar: ' + result.selected);
      line('b', 'Miniaturas em disco: ' + size(result.bytes));
      if (action === 'repair' || action === 'restore') {
        say(result.canceled ? 'Seleção cancelada.' : 'Componentes verificados. Feche e abra o Cortes para aplicar.');
        return;
      }
      say(action === 'check' ? 'Verificação concluída.' :
        (action === 'save' ? 'Limite salvo. ' : '') + size(result.removed) + ' removidos.' +
        (result.skipped ? ' Arquivos ignorados: ' + result.skipped : ''));
    } catch (error) { say(error.message); }
    finally { controls.forEach(item => item.disabled = false); }
  }
  input.addEventListener('change', () => run('save'));
  for (const box of [section, thumbnails]) box.addEventListener('toggle', () => { if (box.open && !input.disabled) run('check'); });
  for (const action of ['check','clear','repair','restore']) {
    document.getElementById('maintenance-' + action).onclick = () => run(action);
  }
})();

