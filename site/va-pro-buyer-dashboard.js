/* Entrées du tableau de bord IA Acheteur et de VAlex Pro dans le compte. */
(() => {
  'use strict';
  const icon = (path, width = 1.7) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + width +
    '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';

  function loadBuyerAIDashboard() {
    if (window.VAlexBuyerAIDashboard || window.__vaBuyerAIDashboardLoading) return;
    window.__vaBuyerAIDashboardLoading = true;
    import("./ai-buyer-dashboard.js").catch(() => {
      window.__vaBuyerAIDashboardLoading = false;
    });
  }

  function addBuyerProEntry() {
    const route = (location.hash || '').slice(2).split(/[/?]/)[0];
    if (route !== 'compte') return;
    const assistant = document.querySelector('#view .lcard a.lrow[href="#/assistant"]');
    if (!assistant) return;
    const card = assistant.closest('.lcard');
    if (!card) return;

    let anchor = assistant;
    if (!card.querySelector('a.lrow[href="#/ia-acheteur"]')) {
      const dashboard = document.createElement('a');
      dashboard.className = 'lrow';
      dashboard.href = '#/ia-acheteur';
      dashboard.setAttribute('aria-label', 'Tableau de bord de l’IA Acheteur');
      dashboard.innerHTML =
        icon('<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>') +
        '<span>Mon IA Acheteur<em>Crédits, historique et réglages disponibles</em></span>' +
        icon('<path d="m9 18 6-6-6-6"/>', 2);
      anchor.insertAdjacentElement('afterend', dashboard);
      anchor = dashboard;
    }

    if (!card.querySelector('a.lrow[href="#/abonnement"]')) {
      const entry = document.createElement('a');
      entry.className = 'lrow';
      entry.href = '#/abonnement';
      entry.setAttribute('aria-label', 'VAlex Pro : Pro acheteur et Pro vendeur');
      entry.innerHTML =
        icon('<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.9L12 3Z"/>', 1.6) +
        '<span>VAlex Pro<em>Pro acheteur et Pro vendeur</em></span>' +
        icon('<path d="m9 18 6-6-6-6"/>', 2);
      anchor.insertAdjacentElement('afterend', entry);
    }
  }
  function observe() {
    const route = (location.hash || '').slice(2).split(/[/?]/)[0];
    if (route === 'ia-acheteur') loadBuyerAIDashboard();
    addBuyerProEntry();
    const view = document.getElementById('view');
    if (view && !view.__vaBuyerProObserver) {
      view.__vaBuyerProObserver = new MutationObserver(addBuyerProEntry);
      view.__vaBuyerProObserver.observe(view, { childList: true, subtree: true });
    }
  }
  window.addEventListener('hashchange', observe);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', observe, { once: true });
  else observe();
})();
