(() => {
  'use strict';

  const pages = [...document.querySelectorAll('[data-page-panel]')];
  const pageButtons = [...document.querySelectorAll('[data-page]')];
  const settingsPanels = [...document.querySelectorAll('[data-settings-panel]')];
  const settingsButtons = [...document.querySelectorAll('[data-settings-section]')];
  let currentPage = 'create';
  let pageChosen = false;
  let currentSettings = 'general';
  let projectOpen = false, hasProjects = false;

  function showSettings(name) {
    const section = window.cortesSettings.SECTION_ALIAS[name] || name;
    if (!settingsPanels.some(panel => panel.dataset.settingsPanel === section)) return;
    currentSettings = section;
    for (const panel of settingsPanels) panel.hidden = panel.dataset.settingsPanel !== section;
    for (const button of settingsButtons) {
      if (button.dataset.settingsSection === section) button.setAttribute('aria-current','true');
      else button.removeAttribute('aria-current');
    }
  }

  // Abre a seção e os blocos que contêm o campo, rola até ele e coloca o foco.
  function reveal(id) {
    const field = document.getElementById(id);
    if (!field) return false;
    for (let node = field; node; node = node.parentElement) if (node.tagName === 'DETAILS') node.open = true;
    const control = field.matches('input,select,button') ? field : field.querySelector('summary,input,select,button') || field;
    field.scrollIntoView({block:'center'});
    control.focus({preventScroll:true});
    return true;
  }

  function showPage(name,{section,target: fieldId,focus = false,automatic = false} = {}) {
    const page = name === 'projects' ? 'review' : name;
    const target = pages.find(panel => panel.dataset.pagePanel === page);
    if (!target) return;
    if (!automatic) pageChosen = true;
    const home = fieldId && document.getElementById(fieldId)?.closest('[data-settings-panel]');
    if (page === 'settings') showSettings(home?.dataset.settingsPanel || section || currentSettings);
    const changed = page !== currentPage;
    currentPage = page;
    for (const panel of pages) panel.hidden = panel !== target;
    for (const button of pageButtons) {
      if (button.dataset.page === (page === 'dashboard' ? 'settings' : page)) button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    }
    if (changed) {
      window.scrollTo(0,0);
      window.dispatchEvent(new CustomEvent('cortes:page-change',{detail:{page}}));
    }
    if (home && reveal(fieldId)) return;
    if (name === 'projects') document.getElementById('stored-projects').scrollIntoView({block:'start'});
    if (focus) target.querySelector('h1')?.focus({preventScroll:true});
  }

  function paintEmpty() { document.getElementById('review-empty').hidden = projectOpen || hasProjects; }

  function setReviewAvailable(visible) {
    projectOpen = visible;
    paintEmpty();
    document.getElementById('review-indicator').hidden = !visible;
  }

  function setProjectsAvailable(visible) {
    hasProjects = visible;
    paintEmpty();
  }

  for (const button of pageButtons) button.addEventListener('click',async () => {
    // Meus cortes sempre mostra a lista. O projeto aberto fica salvo.
    if (button.dataset.page === 'review') await window.cortesReview?.leave();
    showPage(button.dataset.page,{focus:true});
  });
  for (const button of document.querySelectorAll('[data-go-page]')) {
    button.addEventListener('click',() => showPage(button.dataset.goPage,{section:button.dataset.goSection,focus:true}));
  }
  for (const button of settingsButtons) button.addEventListener('click',() => showSettings(button.dataset.settingsSection));

  window.cortesLayout = {
    showPage,setReviewAvailable,setProjectsAvailable,
    restoreJob(job) {
      if (!pageChosen && !['error','cancelled'].includes(job.phase)) showPage('review',{automatic:true});
    }
  };
})();
