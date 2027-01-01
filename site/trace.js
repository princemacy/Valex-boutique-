/* VAlex — suivi des pages, du temps passé et des pannes. Sans accord : ni identité ni parcours. */
(() => {
  'use strict';
  const ROUTES = { '': 'home', accueil: 'home', produit: 'product', produits: 'catalogue', rayon: 'catalogue', categories: 'catalogue',
    recherche: 'search', explorer: 'discover', boutique: 'shop', boutiques: 'shop', panier: 'cart', commander: 'checkout', commande: 'order_view',
    'mes-commandes': 'orders', commandes: 'orders', paiement: 'payment', payer: 'payment', merci: 'order_done', compte: 'account',
    messages: 'messages', videos: 'video', favoris: 'favorites', 'devenir-vendeur': 'become_seller', assistant: 'assistant',
    assistance: 'support', aide: 'help', adresses: 'addresses', portefeuille: 'wallet', 'tableau-de-bord': 'seller_dashboard', 'ma-boutique': 'seller_dashboard' };
  const get = (s, k) => { try { return s.getItem(k); } catch (_) { return null; } };
  const set = (s, k, v) => { try { s.setItem(k, v); } catch (_) {} };
  const consent = () => get(localStorage, 'valex.analytics.consent.v1') === 'accepted';
  const rawFetch = window.fetch.bind(window);
  let current = null, seen = 0, since = 0, scroll = 0, clicks = 0, problems = 0, token = null, model = null;
  let returning = get(sessionStorage, 'valex.ret');
  // Temps avant que le plus gros élément de la première page s'affiche.
  let loadMs = null, loadSent = false, blankTimer = null;
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) loadMs = Math.round(e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch (_) {}
  // Page blanche : rien de lisible et aucune image dix secondes après l'ouverture.
  function watchBlank() {
    clearTimeout(blankTimer);
    const started = current && current.key;
    blankTimer = setTimeout(() => {
      const view = document.getElementById('view');
      if (!view || document.hidden || !current || current.key !== started) return;
      if (view.innerText.trim().length >= 15 || view.querySelector('img,video,canvas,input,iframe')) return;
      if (document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]')) return;
      problem('blank', 'Rien ne s’affiche après 10 secondes');
    }, 10000);
  }
  const here = () => {
    const [path, query] = (location.hash || '#/').replace(/^#\/?/, '').split('?');
    const [head, arg] = path.split('/');
    return { head: head.toLowerCase(), arg: arg || null, query: query || '', route: ROUTES[head.toLowerCase()] || 'other' };
  };
  function visitor() {
    let v = get(sessionStorage, 'valex.analytics.session.v1');
    if (!v) { v = 's_' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)); set(sessionStorage, 'valex.analytics.session.v1', v); }
    return v.slice(0, 64);
  }
  function send(event, extra) {
    const p = current || here();
    if (p.head === 'qg' || location.pathname.startsWith('/qg')) return;
    const ok = consent();
    const body = { consent: ok, event, ...extra };
    const headers = { 'content-type': 'application/json' };
    if (ok) {
      if (returning === null) { returning = get(localStorage, 'valex.seen') ? '1' : '0'; set(sessionStorage, 'valex.ret', returning); set(localStorage, 'valex.seen', '1'); }
      const q = new URLSearchParams(location.search);
      let ref = null;
      try { const u = new URL(document.referrer); if (u.hostname !== location.hostname) ref = u.hostname; } catch (_) {}
      Object.assign(body, { visitor: visitor(), route: p.route, item: p.arg, model,
        source: q.get('utm_source') || ref || 'direct', referrer_host: ref,
        utm_source: q.get('utm_source'), utm_medium: q.get('utm_medium'),
        utm_campaign: q.get('utm_campaign'), utm_content: q.get('utm_content'), utm_term: q.get('utm_term'),
        search: p.route === 'search' ? new URLSearchParams(p.query).get('q') : null,
        screen: screen.width + 'x' + screen.height, lang: navigator.language,
        net: navigator.connection && navigator.connection.effectiveType,
        mode: matchMedia('(display-mode: standalone)').matches ? 'installee' : 'navigateur', returning: returning === '1' });
      if (token) headers.authorization = 'Bearer ' + token;
    } else if (['error', 'api_error', 'blank'].includes(event)) body.route = p.route;
    else if (event !== 'page') return;
    rawFetch('/api/t', { method: 'POST', headers, body: JSON.stringify(body), keepalive: true,
      credentials: 'same-origin', mode: 'same-origin' }).catch(() => {});
  }
  function leave() {
    if (!current || !since) return;
    const ms = Date.now() - since; since = 0;
    if (ms <= 500) return;
    const extra = { duration_ms: ms, scroll };
    if (!loadSent && loadMs !== null) { extra.load_ms = loadMs; loadSent = consent(); }
    send('leave', extra);
  }
  let minimumSent = false;
  async function page(force = false) {
    const next = here();
    const key = next.head + '/' + next.arg;
    if (current && current.key === key && since) {
      if (!force) return;
      // The first page may have been anonymous/minimal before consent. Start a
      // fresh consented measurement at the acceptance moment, not before it.
      since = Date.now(); scroll = 0; clicks = 0; problems = 0;
    } else {
      leave();
      current = { ...next, key }; since = Date.now(); scroll = 0; clicks = 0; problems = 0;
    }
    watchBlank();
    if (!consent()) { if (!minimumSent) { minimumSent = true; send('page'); } return; }
    try { model = (await navigator.userAgentData.getHighEntropyValues(['model'])).model; } catch (_) {}
    try { const s = await window.sb.auth.getSession(); token = s.data.session && s.data.session.access_token; } catch (_) {}
    send('page', { search: next.route === 'search' ? new URLSearchParams(next.query).get('q') : null,
      detail: next.route === 'other' ? next.head : null });
  }
  function problem(event, detail) { if (problems++ < 15) send(event, { detail: String(detail).slice(0, 200) }); }

  // Boutons : clics, clics sans effet (probables) et clics répétés d'énervement.
  let changed = 0, last = null, repeats = 0;
  new MutationObserver(() => { changed++; }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button,a,[role="button"],[onclick]');
    if (!b) return;
    // Pages privées : jamais le texte affiché (messages, adresses, soldes).
    const hidden = ['messages', 'account', 'addresses', 'wallet', 'orders', 'order_view', 'seller_dashboard'].includes((current || here()).route);
    const label = (b.getAttribute('aria-label') || (hidden ? '' : b.textContent) || b.id || b.tagName).replace(/\s+/g, ' ').trim().slice(0, 40);
    const now = Date.now();
    repeats = last && last.b === b && now - last.at < 700 ? repeats + 1 : 1; last = { b, at: now };
    if (repeats === 3) problem('rage', label);
    if (clicks++ < 30) send('click', { detail: label });
    const before = changed, hash = location.hash;
    let left = false; const mark = () => { left = true; }; addEventListener('blur', mark, { once: true });
    setTimeout(() => {
      removeEventListener('blur', mark);
      if (!left && changed === before && location.hash === hash && !b.disabled && !b.matches('a[href^="http"],a[href^="tel"],a[href^="mailto"]')) problem('dead', label);
    }, 2500);
  }, true);
  addEventListener('error', (e) => {
    const el = e.target;
    if (el && el !== window && (el.src || el.href)) problem('error', 'Fichier introuvable : ' + String(el.src || el.href).split('?')[0].split('/').pop());
    else if (e.message && e.message !== 'Script error.') problem('error', e.message);
  }, true);
  addEventListener('unhandledrejection', (e) => problem('error', (e.reason && e.reason.message) || e.reason));
  window.fetch = async (input, init) => {
    const res = await rawFetch(input, init);
    try {
      const u = new URL(input.url || input, location.href);
      if (res.status >= 400 && res.status !== 401 && u.pathname !== '/api/t') problem('api_error', res.status + ' ' + u.pathname);
    } catch (_) {}
    return res;
  };
  addEventListener('scroll', () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    if (h > 0) scroll = Math.max(scroll, Math.min(100, Math.round(scrollY / h * 100)));
  }, { passive: true });
  addEventListener('hashchange', () => page());
  addEventListener('valex:analytics-consent-change', (event) => {
    if (event && event.detail && event.detail.accepted === true) {
      minimumSent = true;
      page(true);
    } else {
      // A revoked consent stops identity/path collection immediately.
      token = null;
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); else if (current) since = Date.now(); });
  setTimeout(page, 2500);
})();
