/* Firebase Analytics VAlex — facultatif, sans collecte avant consentement.
   Les événements n'incluent ni identifiants de compte, ni e-mail, ni URL complète,
   ni termes de recherche, ni données de commande, ni contenu des messages. */
import {
  buildClientAnalyticsContext,
  referrerHost,
  routeNameFromHash,
  routeNameFromHref
} from "./analytics-core.mjs";

(() => {
  'use strict';
  const CONSENT_KEY = 'valex.analytics.consent.v1';
  let analytics = null;
  let logEvent = null;
  let setConsent = null;
  let setAnalyticsCollectionEnabled = null;
  let initPromise = null;
  let stopPageTracking = null;

  const DENIED = { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
  const GRANTED = { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };

  function readChoice() {
    try { return localStorage.getItem(CONSENT_KEY); } catch (_) { return null; }
  }

  function saveChoice(value) {
    try { localStorage.setItem(CONSENT_KEY, value); } catch (_) {}
  }

  function safeAnalyticsLocation(screen) {
    const origin = location.origin || 'https://valexboutique.store';
    return origin + '/analytics/' + encodeURIComponent(String(screen || 'other'));
  }

  function currentClientContext() {
    const uaData = navigator.userAgentData || null;
    return buildClientAnalyticsContext({
      userAgent: navigator.userAgent || '',
      platform: uaData && uaData.platform ? uaData.platform : (navigator.platform || ''),
      mobile: uaData && typeof uaData.mobile === 'boolean' ? uaData.mobile : null,
      width: window.innerWidth || 0,
      language: navigator.language || ''
    });
  }

  function stopNavigationTracking() {
    if (typeof stopPageTracking === 'function') {
      stopPageTracking();
      stopPageTracking = null;
    }
  }

  function startNavigationTracking() {
    if (!analytics || !logEvent || stopPageTracking) return;

    let activeScreen = null;
    let visibleElapsed = 0;
    let visibleSince = null;
    const now = () => (window.performance && typeof performance.now === 'function' ? performance.now() : Date.now());

    function pauseVisibleTimer() {
      if (visibleSince !== null) {
        visibleElapsed += Math.max(0, now() - visibleSince);
        visibleSince = null;
      }
    }

    function resumeVisibleTimer() {
      if (activeScreen && document.visibilityState === 'visible' && visibleSince === null) {
        visibleSince = now();
      }
    }

    function beginPage() {
      activeScreen = routeNameFromHash(location.hash);
      visibleElapsed = 0;
      visibleSince = document.visibilityState === 'visible' ? now() : null;
      logEvent(analytics, 'screen_view', {
        screen_name: activeScreen,
        page_title: 'VAlex Boutique',
        ...currentClientContext(),
        source_domain: referrerHost(document.referrer, location.hostname),
        page_location: safeAnalyticsLocation(activeScreen),
        page_referrer: '',
        analytics_version: 'v2'
      });
    }

    function flushPage(reason) {
      if (!activeScreen) return;
      pauseVisibleTimer();
      const screen = activeScreen;
      const duration = Math.min(7200000, Math.round(visibleElapsed));
      if (duration >= 1000) {
        logEvent(analytics, 'page_engagement', {
          screen_name: screen,
          engagement_time_msec: duration,
          exit_reason: reason,
          page_location: safeAnalyticsLocation(screen),
          page_referrer: '',
          analytics_version: 'v2'
        });
      }
      activeScreen = null;
      visibleElapsed = 0;
      visibleSince = null;
    }

    function onRouteChange() {
      flushPage('route_change');
      beginPage();
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'hidden') pauseVisibleTimer();
      else resumeVisibleTimer();
    }

    function onPageHide() {
      flushPage('page_exit');
    }

    function onPageShow() {
      if (!activeScreen) beginPage();
    }

    function onInternalNavigation(event) {
      const target = event.target;
      const link = target && typeof target.closest === 'function' ? target.closest('a[href^="#/"]') : null;
      if (!link) return;
      const destination = routeNameFromHref(link.getAttribute('href'));
      logEvent(analytics, 'navigation_select', {
        screen_name: activeScreen || routeNameFromHash(location.hash),
        destination_screen: destination,
        page_location: safeAnalyticsLocation(activeScreen || routeNameFromHash(location.hash)),
        page_referrer: '',
        analytics_version: 'v2'
      });
    }

    function onSearchSubmit(event) {
      const form = event.target;
      if (!form || typeof form.querySelector !== 'function') return;
      const field = form.querySelector('input[type="search"], input[name="q"], input[name="search"], [data-va-search]');
      if (!field) return;
      const queryLength = String(field.value || '').trim().length;
      if (!queryLength) return;
      logEvent(analytics, 'search', {
        screen_name: activeScreen || routeNameFromHash(location.hash),
        search_term_length: Math.min(100, queryLength),
        page_location: safeAnalyticsLocation(activeScreen || routeNameFromHash(location.hash)),
        page_referrer: '',
        analytics_version: 'v2'
      });
    }

    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('click', onInternalNavigation, true);
    document.addEventListener('submit', onSearchSubmit, true);
    beginPage();

    stopPageTracking = () => {
      window.removeEventListener('hashchange', onRouteChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('click', onInternalNavigation, true);
      document.removeEventListener('submit', onSearchSubmit, true);
      activeScreen = null;
      visibleElapsed = 0;
      visibleSince = null;
    };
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
          send_page_view: false,
          page_location: (location.origin || 'https://valexboutique.store') + '/',
          page_referrer: '',
          allow_google_signals: false,
          allow_ad_personalization_signals: false
        }});
        setAnalyticsCollectionEnabled(analytics, true);
        startNavigationTracking();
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
      if (accepted) startNavigationTracking();
      else stopNavigationTracking();
    } else if (accepted) {
      startCollection();
    }
    renderBanner(false);
  }

  function renderBanner(open) {
    const old = document.getElementById('va-analytics-consent');
    if (old) old.remove();
    const banner = document.createElement('section');
    banner.id = 'va-analytics-consent';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Préférences de confidentialité');
    banner.innerHTML = '<div class="va-ac-copy"><strong>Confidentialité</strong><span>Mesure d’audience Firebase Analytics facultative. Aucun suivi avant votre choix. Pas de publicité personnalisée.</span></div><div class="va-ac-actions"><button type="button" data-choice="accepted">Autoriser la mesure</button><button type="button" data-choice="rejected">Refuser</button></div>';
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

  window.VAlexAnalytics = {
    openSettings: () => renderBanner(true),
    setConsent: (accepted) => applyChoice(accepted ? 'accepted' : 'rejected'),
    status: () => readChoice() || 'not-set'
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installUI, { once: true });
  else installUI();
  if (readChoice() === 'accepted') startCollection();
})();
