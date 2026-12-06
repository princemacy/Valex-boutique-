/* VAlex Pro — accès dans le tableau de bord acheteur.
   Le lien mène à la section Pro existante (#/abonnement). */
(() => {
  'use strict';
  const icon = (path, width = 1.7) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + width +
    '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';

  function addBuyerProEntry() {
    const route = (location.hash || '').replace(/^#\\/?/, '').split(/[/?]/)[0];
    if (route !== 'compte') return;

    const assistant = document.querySelector('#view .lcard a.lrow[href="#/assistant"]');
    if (!assistant) return;
    const card = assistant.closest('.lcard');
    if (!card || card.querySelector('a.lrow[href="#/abonnement"]')) return;

    const entry = document.createElement('a');
    entry.className = 'lrow';
    entry.href = '#/abonnement';
    entry.setAttribute('aria-label', 'VAlex Pro : Pro acheteur et Pro vendeur');
    entry.innerHTML =
      icon('<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.9L12 3Z"/>', 1.6) +
      '<span>VAlex Pro<em>Pro acheteur et Pro vendeur</em></span>' +
      icon('<path d="m9 18 6-6-6-6"/>', 2);
    assistant.insertAdjacentElement('afterend', entry);
  }

  const observe = () => {
    addBuyerProEntry();
    const view = document.getElementById('view');
    if (view && !view.__vaBuyerProObserver) {
      view.__vaBuyerProObserver = new MutationObserver(addBuyerProEntry);
      view.__vaBuyerProObserver.observe(view, { childList: true, subtree: true });
    }
  };

  window.addEventListener('hashchange', observe);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observe, { once: true });
  } else {
    observe();
  }
})();
