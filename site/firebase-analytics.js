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
    boutique: 'shop', produit: 'product', compte: 'account', panier: 'cart',
    commandes: 'orders', portefeuille: 'wallet', abonnement: 'subscription',
    partenaire: 'partner', assistant: 'assistant', favoris: 'favorites'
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
  function pageEvent() {
    if (!analytics || !logEvent) return;
    logEvent(analytics, 'screen_view', { screen_name: routeName(), page_title: 'VAlex Boutique' });
  }
  async function startCollection() {
    if (initPromise) return initPromise;
    initPromise = (async () => {
      try {
        const res = await fetch('/api/firebase-config', { credentials: 'same-origin', cache: 'no-store' });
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
        window.addEventListener('hashchange', pageEvent);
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
    if (analytics && setAnalyticsCollectionEnabled && setConsent) {
      setConsent(accepted ? GRANTED : DENIED);
      setAnalyticsCollectionEnabled(analytics, accepted);
      if (accepted) pageEvent();
    } else if (accepted) {
      startCollection();
    }
    renderBanner(false);
  }
  function removeConsentBanners() {
    // Remove every duplicate, not only the first matching ID. This also
    // cleans up banners left by an earlier script instance or stale DOM.
    document.querySelectorAll('[id="va-analytics-consent"]').forEach(node => node.remove());
  }
  function renderBanner(open) {
    removeConsentBanners();
    if (!open) return;
    const banner = document.createElement('section');
    banner.id = 'va-analytics-consent';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Préférences de confidentialité');
    banner.innerHTML = '<div class="va-ac-copy"><strong>Confidentialité</strong><span>Mesure d’audience Firebase Analytics facultative. Aucun suivi avant votre choix. Pas de publicité personnalisée.</span></div><div class="va-ac-actions"><button type="button" data-choice="accepted">Autoriser la mesure</button><button type="button" data-choice="rejected">Refuser</button></div>';
    document.body.appendChild(banner);
    banner.querySelectorAll('[data-choice]').forEach(btn => btn.addEventListener('click', () => applyChoice(btn.dataset.choice)));
  }
  function installUI() {
    if (!document.getElementById('va-analytics-consent-style')) {
      const style = document.createElement('style');
      style.id = 'va-analytics-consent-style';
      style.textContent = '#va-analytics-consent{position:fixed;z-index:10050;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom,0px) + 12px);max-width:680px;margin:auto;display:flex;gap:16px;align-items:center;justify-content:space-between;padding:16px;background:#fff;color:#171717;border:1px solid #ddd;border-radius:16px;box-shadow:0 12px 36px #0002;font:14px/1.45 system-ui}#va-analytics-consent .va-ac-copy{display:grid;gap:4px;max-width:42ch}#va-analytics-consent .va-ac-actions{display:flex;gap:8px;flex-wrap:wrap}#va-analytics-consent button{border:1px solid #d8d8d8;border-radius:999px;padding:9px 13px;background:#fff;color:#171717;font:600 12px system-ui;cursor:pointer}#va-analytics-consent button[data-choice=accepted]{background:#111;color:#fff;border-color:#111}@media(max-width:560px){#va-analytics-consent{display:grid;gap:10px;padding:13px}#va-analytics-consent .va-ac-actions{display:grid;grid-template-columns:1fr 1fr}#va-analytics-consent button{min-height:42px}}';
      document.head.appendChild(style);
    }
    if (readChoice()) renderBanner(false);
    else renderBanner(true);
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

  window.VAlexAnalytics = {
    openSettings: () => renderBanner(true),
    setConsent: (accepted) => applyChoice(accepted ? 'accepted' : 'rejected'),
    status: () => readChoice() || 'not-set'
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installUI, { once: true });
  else installUI();
  if (readChoice() === 'accepted') startCollection();
})();
