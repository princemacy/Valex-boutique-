/* VAlex loading animations — transforme les spinners de boutons en sac animé. */
(() => {
  "use strict";
  const HANDLE = "M404 262V192C412 105 466 54 540 54C614 54 666 108 678 200L681 262";
  const BODY = "M310 212C298 225 292 250 280 300L232 560Q222 610 262 640C320 665 640 620 750 590Q808 575 801 525L763 258Q755 215 710 211L398 198Q330 192 310 212Z";
  const CHECK = "M375 312L540 548L705 312";
  const common = 'fill="none" stroke="#F2AB07" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"';
  function svg(mode) {
    let content = "";
    if (mode === "draw") {
      content = [HANDLE, BODY, CHECK].map(d =>
        '<path class="fond" d="' + d + '" pathLength="1" ' + common + '/>' +
        '<path class="trace" d="' + d + '" pathLength="1" ' + common + '/>'
      ).join("");
    } else if (mode === "fill") {
      content =
        '<circle class="parcel parcel-1" cx="540" cy="40" r="34" fill="#171614"/>' +
        '<rect class="parcel parcel-2" x="508" y="8" width="64" height="64" rx="12" fill="#F2AB07"/>' +
        '<path class="parcel parcel-3" d="M540 2L580 72H500Z" fill="#171614"/>' +
        '<g class="bag"><path d="' + BODY + '" fill="#FFFCF7"/>' +
        '<path d="' + HANDLE + '" ' + common + '/><path d="' + BODY + '" ' + common + '/>' +
        '<path d="' + CHECK + '" ' + common + '/></g>';
    } else {
      content = '<g class="bag"><path d="' + HANDLE + '" ' + common + '/>' +
        '<path d="' + BODY + '" ' + common + '/><path d="' + CHECK + '" ' + common + '/></g>';
    }
    const svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svgEl.setAttribute("viewBox", "180 -60 660 750");
    svgEl.setAttribute("role", "img");
    svgEl.setAttribute("aria-label", mode === "fill" ? "Traitement de la commande" : "Chargement VAlex");
    svgEl.innerHTML = content;
    return svgEl;
  }
  function mark(mode) {
    const wrap = document.createElement("span");
    wrap.className = "va-loading-mark va-loading-mark--" + mode;
    wrap.setAttribute("aria-hidden", "true");
    wrap.appendChild(svg(mode));
    return wrap;
  }
  function enhance(button) {
    if (!(button instanceof HTMLButtonElement)) return;
    const explicitMode = ["swing", "draw", "fill"].includes(button.dataset.vaAnimation) ? button.dataset.vaAnimation : null;
    const isOrder = button.id === "kobara-place" && /préparation du paiement/i.test(button.textContent || "") || explicitMode === "fill" && button.disabled;
    const spinner = button.querySelector(".spin");
    if (!isOrder && !spinner && !explicitMode) {
      if (!button.disabled) { delete button.dataset.vaLoading; button.classList.remove("va-is-loading"); }
      return;
    }
    if (button.dataset.vaLoading === "1") return;
    const label = isOrder ? "Préparation du paiement…" :
      (button.textContent || "").replace(/\s+/g, " ").trim() || "Chargement…";
    const isLogin = button.id === "liGo" || button.id === "gIn" || button.dataset.vaAnimation === "draw" || /connexion|sign in|log in/i.test(label);
    const mode = isOrder ? "fill" : explicitMode || (isLogin ? "draw" : "swing");
    button.dataset.vaLoading = "1";
    button.classList.add("va-is-loading");
    button.replaceChildren(mark(mode));
    const text = document.createElement("span");
    text.textContent = label;
    button.appendChild(text);
  }
  function scan(root) {
    if (root instanceof HTMLButtonElement) enhance(root);
    if (root && root.querySelectorAll) root.querySelectorAll("button").forEach(enhance);
  }

  function replaceBootSplash() {
    const boot = document.getElementById("boot");
    if (!boot) return;
    // start() replaces the original HTML with its own .splash wordmark.
    // Replace that late-created content too, so the old gold logo cannot reappear.
    const splash = document.createElement("div");
    splash.className = "va-initial-loading";
    splash.appendChild(mark("draw"));
    const label = document.createElement("span");
    label.className = "va-initial-loading__label";
    label.textContent = "Chargement de votre espace…";
    splash.appendChild(label);
    boot.replaceChildren(splash);
  }

  function createPageLoader() {
    let loader = document.getElementById("vaPageLoader");
    if (loader) return loader;
    loader = document.createElement("div");
    loader.id = "vaPageLoader";
    loader.className = "va-page-loader";
    loader.hidden = true;
    loader.setAttribute("role", "status");
    loader.setAttribute("aria-live", "polite");
    loader.setAttribute("aria-label", "Chargement de la page");
    const icon = mark("draw");
    icon.classList.add("va-page-loader__mark");
    loader.appendChild(icon);
    const label = document.createElement("span");
    label.className = "va-page-loader__label";
    label.textContent = "Chargement…";
    loader.appendChild(label);
    document.body.appendChild(loader);
    return loader;
  }

  let pageLoaderTimer = 0;
  let pageLoaderFailsafe = 0;
  let pageLoaderToken = 0;
  let pageLoaderObserver = null;
  function disconnectPageLoaderObserver() {
    if (!pageLoaderObserver) return;
    pageLoaderObserver.disconnect();
    pageLoaderObserver = null;
  }
  function hidePageLoader(token) {
    if (token !== pageLoaderToken) return;
    window.clearTimeout(pageLoaderTimer);
    window.clearTimeout(pageLoaderFailsafe);
    disconnectPageLoaderObserver();
    const loader = document.getElementById("vaPageLoader");
    if (!loader) return;
    loader.classList.remove("is-visible");
    window.setTimeout(() => {
      if (token === pageLoaderToken) loader.hidden = true;
    }, 180);
  }
  function showPageLoader() {
    const token = ++pageLoaderToken;
    const loader = createPageLoader();
    window.clearTimeout(pageLoaderTimer);
    window.clearTimeout(pageLoaderFailsafe);
    loader.hidden = false;
    requestAnimationFrame(() => {
      if (token === pageLoaderToken) loader.classList.add("is-visible");
    });
    // A broken third-party section must never leave the overlay stuck forever.
    pageLoaderFailsafe = window.setTimeout(() => hidePageLoader(token), 12000);
    const view = document.getElementById("view");
    disconnectPageLoaderObserver();
    if (view) {
      let sawViewChange = false;
      pageLoaderObserver = new MutationObserver((records) => {
        if (token !== pageLoaderToken || !view.children.length) return;
        if (records.some(record => record.type === "childList")) sawViewChange = true;
        if (!sawViewChange) return;
        const pending = view.querySelector(".sk, .spin, [aria-busy='true']");
        if (pending) {
          window.clearTimeout(pageLoaderTimer);
          return;
        }
        window.clearTimeout(pageLoaderTimer);
        pageLoaderTimer = window.setTimeout(() => hidePageLoader(token), 220);
      });
      pageLoaderObserver.observe(view, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["class", "aria-busy", "hidden"]
      });
      // External section modules can render outside #view; retain a bounded fallback.
      pageLoaderTimer = window.setTimeout(() => {
        if (token === pageLoaderToken && !sawViewChange) hidePageLoader(token);
      }, 4000);
    } else {
      pageLoaderTimer = window.setTimeout(() => hidePageLoader(token), 500);
    }
    return token;
  }

  function isOverlayRoute(hash) {
    const route = String(hash || "").replace(/^#\/?/, "").split(/[/?]/, 1)[0].toLowerCase();
    return route === "assistant" || route === "portefeuille";
  }
  function handleHashChange() {
    if (isOverlayRoute(location.hash)) {
      hidePageLoader(pageLoaderToken);
      return;
    }
    showPageLoader();
  }

  window.VAlexLoading = {
    show(mode) {
      const loader = createPageLoader();
      const chosen = ["swing", "draw", "fill"].includes(mode) ? mode : "draw";
      const current = loader.querySelector(".va-loading-mark");
      if (current) current.replaceWith(mark(chosen));
      const token = ++pageLoaderToken;
      window.clearTimeout(pageLoaderTimer);
      window.clearTimeout(pageLoaderFailsafe);
      loader.hidden = false;
      requestAnimationFrame(() => { if (token === pageLoaderToken) loader.classList.add("is-visible"); });
      pageLoaderFailsafe = window.setTimeout(() => hidePageLoader(token), 12000);
      return token;
    },
    hide() { hidePageLoader(pageLoaderToken); }
  };

  replaceBootSplash();
  window.addEventListener("hashchange", handleHashChange, true);
  const initialHash = location.hash;
  if (initialHash && initialHash !== "#" && !isOverlayRoute(initialHash)) showPageLoader();
  replaceBootSplash();
  scan(document);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "childList") {
        if (record.target instanceof HTMLButtonElement) enhance(record.target);
        record.addedNodes.forEach(node => {
          if (node.nodeType === 1) scan(node);
        });
      }
    }
  });
  observer.observe(document.documentElement, {subtree:true, childList:true});
  const googlePendingStates = new WeakMap();
  function restoreGoogleButton(button) {
    const state = googlePendingStates.get(button);
    if (!state) return;
    window.clearTimeout(state.timer);
    googlePendingStates.delete(button);
    if (!button.isConnected || button.dataset.vaGooglePending !== "1") return;
    button.innerHTML = state.original;
    delete button.dataset.vaGooglePending;
    delete button.dataset.vaLoading;
    button.classList.remove("va-is-loading");
  }
  function resetGoogleButtonOnReturn() {
    if (document.visibilityState && document.visibilityState !== "visible") return;
    const button = document.querySelector("#gIn[data-vaGooglePending='1']");
    const state = button && googlePendingStates.get(button);
    if (state && state.leftPage) restoreGoogleButton(button);
  }
  window.addEventListener("blur", () => {
    const button = document.querySelector("#gIn[data-vaGooglePending='1']");
    const state = button && googlePendingStates.get(button);
    if (state) state.leftPage = true;
  });
  window.addEventListener("focus", resetGoogleButtonOnReturn);
  document.addEventListener("visibilitychange", resetGoogleButtonOnReturn);

  document.addEventListener("click", event => {
    const button = event.target.closest && event.target.closest("#gIn");
    if (!button || button.disabled || button.dataset.vaGooglePending === "1") return;
    const state = { original: button.innerHTML, leftPage: false, timer: 0 };
    googlePendingStates.set(button, state);
    button.dataset.vaLoading = "1";
    button.dataset.vaGooglePending = "1";
    button.classList.add("va-is-loading");
    button.replaceChildren(mark("draw"));
    const text = document.createElement("span");
    text.textContent = "Connexion à Google…";
    button.appendChild(text);
    state.timer = window.setTimeout(() => restoreGoogleButton(button), 10000);
  }, true);
})();
