/* Firebase Analytics VAlex — collecte limitée, désactivée tant que consentement absent.
   Ne transmet ni identifiants, ni e-mail, ni URL/hash complet, ni données de commande. */
(() => {
  'use strict';
  const CONSENT_KEY = 'valex.analytics.consent.v1';
  let analytics = null;
  let logEvent = null;
  let setConsent = null;
  let setAnalyticsCollectionEnabled = null;
  let initPromise = null;
  const DENIED = { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
  const GRANTED = { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
  const routeLabels = {
    '': 'home', accueil: 'home', catalogue: 'catalogue', recherche: 'search',
    boutique: 'shop', boutiques: 'shop', b: 'shop', produit: 'product', produits: 'product', p: 'product',
    compte: 'account', panier: 'cart', commandes: 'orders', portefeuille: 'wallet', abonnement: 'subscription',
    partenaire: 'partner', assistant: 'assistant', favoris: 'favorites', videos: 'video', decouvrir: 'discover',
    // Mêmes noms que trace.js : sans eux, la commande et le paiement étaient comptés comme « autre ».
    rayon: 'catalogue', categories: 'catalogue', explorer: 'discover', commander: 'checkout',
    paiement: 'payment', payer: 'payment', merci: 'order_done', commande: 'order_view', 'mes-commandes': 'orders',
    messages: 'messages', 'devenir-vendeur': 'become_seller', assistance: 'support', aide: 'help',
    adresses: 'addresses', 'tableau-de-bord': 'seller_dashboard', 'ma-boutique': 'seller_dashboard'
  };
  function readChoice() {
    try { return localStorage.getItem(CONSENT_KEY); } catch (_) { return null; }
  }
  function saveChoice(value) {
    try { localStorage.setItem(CONSENT_KEY, value); } catch (_) {}
  }
  function routeName() {
    const raw = (location.hash || '#/').replace(/^#\/?/, '').split(/[/?]/)[0].toLowerCase();
    return routeLabels[raw] || 'other';
  }
  let lastRecordedRoute = '';
  let pendingVisitRetry = false;
  let visitClientRetryCount = 0;
  function sessionVisitorId() {
    try {
      const key = 'valex.analytics.session.v1';
      let value = sessionStorage.getItem(key);
      if (!value) {
        const random = window.crypto && typeof window.crypto.randomUUID === 'function'
          ? window.crypto.randomUUID()
          : Math.random().toString(36).slice(2) + Date.now().toString(36);
        value = 's_' + random;
        sessionStorage.setItem(key, value);
      }
      return value.slice(0, 64);
    } catch (_) { return null; }
  }
  function cleanCampaignValue(value) {
    const text = String(value || '').trim();
    if (!text || text.length > 120 || /@|(?:\+?\d[\d .()-]{7,}\d)/.test(text)) return null;
    return text.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) || null;
  }
  function routeContext() {
    const rawHash = (location.hash || '#/').replace(/^#\/?/, '');
    const [path, hashQuery = ''] = rawHash.split('?');
    const parts = path.split('/').filter(Boolean);
    const route = routeName();
    const item = parts.length > 1 && /^[A-Za-z0-9_-]{1,80}$/.test(parts[1]) ? parts[1] : null;
    const query = new URLSearchParams(hashQuery || location.search || '');
    return { route, item_id: item, search: cleanCampaignValue(query.get('q')) };
  }
  function detectDevice(ua, hints) {
    const model = String(hints.model || (ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\)|;)/) || [])[1] || '').trim();
    let brand = /iPhone/.test(ua) ? 'Apple' : /iPad/.test(ua) ? 'Apple' :
      /^(SM-|GT-|Galaxy)/i.test(model) ? 'Samsung' :
      /redmi|poco|^mi |^M2\d|^2[1-5]\d{5}/i.test(model) ? 'Xiaomi' :
      /tecno/i.test(model) ? 'Tecno' : /infinix/i.test(model) ? 'Infinix' :
      /itel/i.test(model) ? 'Itel' : /pixel/i.test(model) ? 'Google' :
      /moto/i.test(model) ? 'Motorola' : /huawei/i.test(model) ? 'Huawei' :
      /^CPH/i.test(model) ? 'Oppo' : /^RMX/i.test(model) ? 'Realme' :
      /vivo/i.test(model) ? 'Vivo' : null;
    const platform = String(hints.platform || '');
    const os = /Android/i.test(platform + ' ' + ua) ? 'Android' :
      /iPhone|iPad|iPod/i.test(ua) ? 'iOS' :
      /Windows/i.test(platform + ' ' + ua) ? 'Windows' :
      /Mac/i.test(platform + ' ' + ua) ? 'macOS' :
      /Linux/i.test(platform + ' ' + ua) ? 'Linux' : platform || null;
    const brands = Array.isArray(hints.brands) ? hints.brands : [];
    const hintedBrowser = brands.find(x => x && x.brand && !/not.?a.?brand|chromium/i.test(x.brand));
    const browser = /FBAN|FBAV/.test(ua) ? 'Facebook' :
      /Instagram/.test(ua) ? 'Instagram' :
      /TikTok|musical_ly|BytedanceWebview/i.test(ua) ? 'TikTok' :
      /WhatsApp/.test(ua) ? 'WhatsApp' :
      /SamsungBrowser/.test(ua) ? 'Samsung Internet' :
      /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' :
      /Firefox|FxiOS/.test(ua) ? 'Firefox' :
      /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' :
      (hintedBrowser && hintedBrowser.brand) || null;
    const browserVersionMatch = ua.match(/(?:Chrome|CriOS|Edg|Firefox|Version)\/([0-9.]+)/);
    const browserVersion = (browserVersionMatch && browserVersionMatch[1]) ||
      (hintedBrowser && hintedBrowser.version) || null;
    const tablet = /iPad|Tablet|SM-T|Tab\b/i.test(ua + ' ' + model);
    const mobile = Boolean(hints.mobile) || /Mobile|iPhone|Android/i.test(ua);
    return {
      device_type: tablet ? 'tablet' : mobile ? 'mobile' : 'desktop',
      device_brand: brand,
      device_model: model && model !== 'K' ? model.slice(0, 60) : null,
      os,
      browser,
      browser_version: browserVersion ? String(browserVersion).slice(0, 24) : null,
      platform_version: hints.platformVersion ? String(hints.platformVersion).slice(0, 24) : null
    };
  }
  async function visitAttribution() {
    const params = new URLSearchParams(location.search || '');
    let referrerHost = null;
    try {
      if (document.referrer) {
        const host = new URL(document.referrer).hostname.toLowerCase();
        if (host && host !== location.hostname.toLowerCase()) referrerHost = host.slice(0, 120);
      }
    } catch (_) {}
    const utm = {
      utm_source: cleanCampaignValue(params.get('utm_source')),
      utm_medium: cleanCampaignValue(params.get('utm_medium')),
      utm_campaign: cleanCampaignValue(params.get('utm_campaign')),
      utm_content: cleanCampaignValue(params.get('utm_content')),
      utm_term: cleanCampaignValue(params.get('utm_term'))
    };
    let hints = {};
    try {
      if (navigator.userAgentData && typeof navigator.userAgentData.getHighEntropyValues === 'function') {
        hints = await navigator.userAgentData.getHighEntropyValues([
          'model','platform','platformVersion','fullVersionList'
        ]);
        if (Array.isArray(hints.fullVersionList) && hints.fullVersionList.length) {
          const preferred = hints.fullVersionList.find(x => x && !/not.?a.?brand|chromium/i.test(x.brand));
          if (preferred) hints.brands = [preferred];
        }
      }
    } catch (_) {}
    const ua = String(navigator.userAgent || '');
    const device = detectDevice(ua, hints);
    const context = routeContext();
    return {
      source: utm.utm_source || referrerHost || 'direct',
      referrer_host: referrerHost,
      ...utm,
      ...device,
      item_id: context.item_id,
      search: context.search,
      screen: (screen.width && screen.height) ? screen.width + 'x' + screen.height : null,
      lang: navigator.language || null,
      net: navigator.connection && navigator.connection.effectiveType || null,
      mode: window.matchMedia && window.matchMedia('(display-mode: standalone)').matches ? 'installee' : 'navigateur',
      timezone: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (_) { return null; } })()
    };
  }
  async function recordFirstPartyVisit() {
    if (readChoice() !== 'accepted') return;
    const context = routeContext();
    const route = context.route;
    const signature = [route, context.item_id || '', context.search || ''].join('|');
    if (signature === lastRecordedRoute) return;
    const client = window.sb;
    if (!client || typeof client.rpc !== 'function') {
      if (!pendingVisitRetry && visitClientRetryCount < 10) {
        pendingVisitRetry = true;
        visitClientRetryCount++;
        setTimeout(() => { pendingVisitRetry = false; recordFirstPartyVisit(); }, 400);
      }
      return;
    }
    visitClientRetryCount = 0;
    const visitor = sessionVisitorId();
    if (!visitor) return;
    lastRecordedRoute = signature;
    try {
      const attribution = await visitAttribution();
      const { error } = await client.rpc('record_activity_attributed', {
        p_kind: 'visit',
        p_ref: route,
        p_visitor: visitor,
        p_attribution: attribution
      });
      if (error) {
        console.warn('[VAlex Analytics] visite non enregistrée', error.code || 'erreur RPC');
        if (lastRecordedRoute === signature) lastRecordedRoute = '';
      }
    } catch (_) {
      console.warn('[VAlex Analytics] échec de collecte de visite');
      if (lastRecordedRoute === signature) lastRecordedRoute = '';
    }
  }
  function pageEvent() {
    recordFirstPartyVisit();
    if (!analytics || !logEvent) return;
    const route = routeName();
    logEvent(analytics, 'screen_view', { screen_name: route, page_title: 'VAlex Boutique' });
  }
  async function startCollection() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try {
        const res = await fetch('/api/firebase-config', { credentials: 'same-origin', cache: 'no-store' });
        if (res.status === 204) return null;
        if (!res.ok) throw new Error('Firebase config HTTP ' + res.status);
        const cfg = await res.json();
        if (!cfg || cfg.projectId !== 'valex-57ae7' || cfg.measurementId !== 'G-E5BSP4FWDZ') throw new Error('Firebase config validation failed');
        const appSdk = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js');
        const analyticsSdk = await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js');
        const app = appSdk.initializeApp(cfg);
        setConsent = analyticsSdk.setConsent;
        logEvent = analyticsSdk.logEvent;
        setAnalyticsCollectionEnabled = analyticsSdk.setAnalyticsCollectionEnabled;
        setConsent(GRANTED);
        analytics = analyticsSdk.initializeAnalytics(app, { config: {
          send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false
        }});
        setAnalyticsCollectionEnabled(analytics, true);
        pageEvent();
      } catch (err) {
        initPromise = null;
        console.warn('[VAlex Analytics] initialisation différée/indisponible', err && err.message ? err.message : '');
      }
    })();
    return initPromise;
  }
  function applyChoice(value) {
    const accepted = value === 'accepted';
    saveChoice(accepted ? 'accepted' : 'rejected');
    try { window.dispatchEvent(new CustomEvent('valex:analytics-consent-change', { detail: { accepted } })); } catch (_) {}
    if (!accepted) {
      lastRecordedRoute = '';
      try { sessionStorage.removeItem('valex.analytics.session.v1'); } catch (_) {}
    } else {
      recordFirstPartyVisit();
    }
    if (analytics && setAnalyticsCollectionEnabled && setConsent) {
      setConsent(accepted ? GRANTED : DENIED);
      setAnalyticsCollectionEnabled(analytics, accepted);
      if (accepted) pageEvent();
    } else if (accepted) {
      startCollection();
    }
    renderBanner(false);
  }
  function renderBanner(open) {
    let old = document.getElementById('va-analytics-consent');
    if (old) old.remove();
    const banner = document.createElement('section');
    banner.id = 'va-analytics-consent';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Préférences de confidentialité');
    banner.innerHTML = '<div class="va-ac-copy"><strong>Confidentialité</strong><span>Pour la sécurité, votre adresse IP et votre pays sont notés. Avec votre accord, nous mesurons aussi votre parcours, votre appareil et votre ville approximative. Pas de publicité personnalisée.</span></div><div class="va-ac-actions"><button type="button" data-choice="accepted">Autoriser la mesure</button><button type="button" data-choice="rejected">Refuser</button></div>';
    document.body.appendChild(banner);
    banner.querySelectorAll('[data-choice]').forEach(btn => btn.addEventListener('click', () => applyChoice(btn.dataset.choice)));
    if (!open) banner.remove();
  }
  function installUI() {
    if (!document.getElementById('va-analytics-consent-style')) {
      const style = document.createElement('style');
      style.id = 'va-analytics-consent-style';
      style.textContent = '#va-analytics-consent{position:fixed;z-index:10050;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);max-width:680px;margin:auto;display:flex;gap:16px;align-items:center;justify-content:space-between;padding:16px;background:#fff;color:#171717;border:1px solid #ddd;border-radius:16px;box-shadow:0 12px 36px #0002;font:14px/1.45 system-ui}#va-analytics-consent .va-ac-copy{display:grid;gap:4px;max-width:42ch}#va-analytics-consent .va-ac-actions{display:flex;gap:8px;flex-wrap:wrap}#va-analytics-consent button{border:1px solid #d8d8d8;border-radius:999px;padding:9px 13px;background:#fff;color:#171717;font:600 12px system-ui;cursor:pointer}#va-analytics-consent button[data-choice=accepted]{background:#111;color:#fff;border-color:#111}@media(max-width:560px){#va-analytics-consent{display:grid;gap:10px;padding:13px}#va-analytics-consent .va-ac-actions{display:grid;grid-template-columns:1fr 1fr}#va-analytics-consent button{min-height:42px}}';
      document.head.appendChild(style);
    }
    if (!readChoice()) renderBanner(true);
    syncPrivacyPreferencesEntry();
    window.addEventListener('hashchange', syncPrivacyPreferencesEntry);
    const privacyObserver = new MutationObserver(syncPrivacyPreferencesEntry);
    privacyObserver.observe(document.getElementById('view') || document.body, { childList: true, subtree: true });
  }
  function syncPrivacyPreferencesEntry() {
    const hash = String(location.hash || '').toLowerCase();
    if (!hash.startsWith('#/confidentialite') && !hash.startsWith('#/legal/confidentialite')) return;
    const view = document.getElementById('view');
    if (!view || view.querySelector('[data-va-analytics-settings]')) return;
    const box = document.createElement('section');
    box.className = 'va-analytics-preferences';
    box.style.cssText = 'display:grid;gap:9px;margin:18px 0;padding:14px;border:1px solid #ddd;border-radius:14px;background:#fff;color:#171717;font:14px/1.5 system-ui';
    const copy = document.createElement('p');
    copy.textContent = 'Vous pouvez modifier à tout moment votre choix concernant la mesure d’audience facultative.';
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.vaAnalyticsSettings = 'true';
    button.textContent = 'Modifier mes préférences de confidentialité';
    button.style.cssText = 'min-height:42px;padding:10px 14px;border:0;border-radius:999px;background:#111;color:#fff;font:600 13px system-ui;cursor:pointer';
    button.addEventListener('click', () => renderBanner(true));
    box.append(copy, button);
    view.appendChild(box);
  }

  window.addEventListener('hashchange', pageEvent);
  window.VAlexAnalytics = {
    openSettings: () => renderBanner(true),
    setConsent: (accepted) => applyChoice(accepted ? 'accepted' : 'rejected'),
    status: () => readChoice() || 'not-set'
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installUI, { once: true });
  else installUI();
  if (readChoice() === 'accepted') {
    recordFirstPartyVisit();
    startCollection();
  }
})();
