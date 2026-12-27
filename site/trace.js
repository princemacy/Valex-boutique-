/* VAlex — signale chaque page au serveur. Sans accord : aucune donnée de parcours. */
(() => {
  'use strict';
  const ROUTES = { '': 'home', accueil: 'home', produit: 'product', produits: 'catalogue', rayon: 'catalogue', categories: 'catalogue',
    recherche: 'search', explorer: 'discover', boutique: 'shop', boutiques: 'shop', panier: 'cart', commander: 'checkout', commande: 'order_view',
    paiement: 'payment', payer: 'payment', compte: 'account', messages: 'messages', videos: 'video', favoris: 'favorites',
    'devenir-vendeur': 'become_seller', merci: 'order_done', assistant: 'assistant', assistance: 'support', aide: 'help' };
  let last = '';
  const store = (s, k) => { try { return s.getItem(k); } catch (_) { return null; } };
  function visitor() {
    let v = store(sessionStorage, 'valex.analytics.session.v1');
    if (!v) { v = 's_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
      try { sessionStorage.setItem('valex.analytics.session.v1', v); } catch (_) {} }
    return v.slice(0, 64);
  }
  async function send(forced) {
    const [path, query] = (location.hash || '#/').replace(/^#\/?/, '').split('?');
    const [head, arg] = path.split('/');
    if (head === 'qg') return;
    const consent = store(localStorage, 'valex.analytics.consent.v1') === 'accepted';
    const route = forced || ROUTES[head.toLowerCase()] || 'other';
    const key = consent ? route + '/' + (arg || '') + '?' + (query || '') : 'minimum';
    if (key === last) return;
    last = key;
    const body = { consent };
    const headers = { 'content-type': 'application/json' };
    if (consent) {
      const q = new URLSearchParams(location.search), h = new URLSearchParams(query || '');
      let ref = null;
      try { const u = new URL(document.referrer); if (u.hostname !== location.hostname) ref = u.hostname; } catch (_) {}
      Object.assign(body, { visitor: visitor(), route, item: arg || null, search: route === 'search' ? h.get('q') : null,
        source: q.get('utm_source') || ref || 'direct', campaign: q.get('utm_campaign') });
      try { body.model = (await navigator.userAgentData.getHighEntropyValues(['model'])).model; } catch (_) {}
      try { const s = await window.sb.auth.getSession(); if (s.data.session) headers.authorization = 'Bearer ' + s.data.session.access_token; } catch (_) {}
    }
    fetch('/api/t', { method: 'POST', headers, body: JSON.stringify(body), keepalive: true }).catch(() => {});
  }
  window.valexTrace = send; // valexTrace('order_done') après une commande réussie
  addEventListener('hashchange', () => send());
  setTimeout(send, 2500);
})();
