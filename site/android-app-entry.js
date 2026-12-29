/* VAlex Android app entry: restore each app's own start screen after login. */
(() => {
  "use strict";

  const entries = Object.freeze({
    valex: "#/",
    ambassador: "#/programme-ambassadeur",
    orders: "#/commandes",
    management: "#/tableau-de-bord",
  });
  const key = "valex.android.app-entry.v1";

  try {
    const queryApp = new URLSearchParams(location.search).get("va_app");
    if (queryApp && Object.prototype.hasOwnProperty.call(entries, queryApp)) {
      localStorage.setItem(key, queryApp);
    }
  } catch (_) {
    // The ordinary website remains usable when storage is unavailable.
  }

  let appName = null;
  try {
    appName = localStorage.getItem(key);
  } catch (_) {
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(entries, appName)) return;

  let redirected = false;
  window.addEventListener("hashchange", () => {
    if (redirected) return;
    const route = String(location.hash || "").split("?")[0].replace(/\/$/, "");
    // Only the authenticated profile route marks a completed login.
    // Never intercept the signed-out profile/login screen.
    if (route !== "#/profil/me") return;

    redirected = true;
    const target = entries[appName];
    try { localStorage.removeItem(key); } catch (_) {}
    if (String(location.hash || "").split("?")[0] !== target) {
      location.hash = target;
    }
  });
})();
