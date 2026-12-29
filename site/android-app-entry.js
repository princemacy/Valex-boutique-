/* VAlex installed-app entry: keep each PWA on its own start screen after login. */
(() => {
  "use strict";

  const entries = Object.freeze({
    valex: "#/",
    ambassador: "#/programme-ambassadeur",
    orders: "#/commandes",
    management: "#/tableau-de-bord",
  });
  const key = "valex.installed-app-entry.v1";
  const currentRoute = () => String(location.hash || "").split("?")[0].replace(/\/$/, "");
  const clearPending = () => {
    try { sessionStorage.removeItem(key); } catch (_) {}
  };

  try {
    const queryApp = new URLSearchParams(location.search).get("va_app");
    if (queryApp && Object.prototype.hasOwnProperty.call(entries, queryApp)) {
      sessionStorage.setItem(key, queryApp);
    }
  } catch (_) {
    // The ordinary website remains usable when storage is unavailable.
  }

  let appName = null;
  try {
    appName = sessionStorage.getItem(key);
  } catch (_) {
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(entries, appName)) return;

  let authenticatedLogin = false;
  let profileRequested = false;
  let redirected = false;

  const restoreStartScreen = () => {
    if (!authenticatedLogin || !profileRequested || redirected) return;
    redirected = true;
    const target = entries[appName];
    clearPending();
    if (String(location.hash || "").split("?")[0] !== target) {
      location.hash = target;
    }
  };

  window.addEventListener("hashchange", () => {
    if (currentRoute() !== "#/profil/me") return;
    profileRequested = true;
    restoreStartScreen();
  });

  // A returning session must not leave a stale redirect that hijacks a later
  // manual visit to the profile. Only a real SIGNED_IN event after a signed-out
  // start authorizes the one-time post-login return to this app's start screen.
  window.addEventListener("load", () => {
    const auth = window.sb && window.sb.auth;
    if (!auth || typeof auth.getSession !== "function" || typeof auth.onAuthStateChange !== "function") return;

    Promise.resolve(auth.getSession()).then(({ data, error }) => {
      if (error) return;
      if (data && data.session) {
        clearPending();
        return;
      }

      auth.onAuthStateChange((event, session) => {
        if (event !== "SIGNED_IN" || !session) return;
        authenticatedLogin = true;
        if (currentRoute() === "#/profil/me") profileRequested = true;
        restoreStartScreen();
      });
    }).catch(() => {
      // Authentication failures must never block the normal VAlex application.
    });
  });
})();
