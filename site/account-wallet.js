/* VAlex buyer wallet: keep the main SPA alive while the dedicated wallet is open. */
(() => {
  "use strict";
  const OVERLAY_ID = "valex-buyer-wallet-overlay";
  let overlay = null;
  let frame = null;
  let previousOverflow = "";
  let loadTimer = null;
  let recovery = null;

  function routeInfo() {
    const hash = String(location.hash || "#/").replace(/^#\/?/, "");
    const route = hash.split(/[/?]/)[0].toLowerCase();
    const match = hash.match(/[?&]payment=([^&]+)/i);
    return { route, payment: match ? decodeURIComponent(match[1]) : "" };
  }

  function closeWallet() {
    if (!overlay) return;
    if (loadTimer) clearTimeout(loadTimer);
    loadTimer = null;
    if (recovery) recovery.remove();
    recovery = null;
    overlay.remove();
    overlay = null;
    frame = null;
    document.body.style.overflow = previousOverflow;
  }

  function openBuyerWallet() {
    if (location.pathname.endsWith("/buyer-wallet.html") || overlay) return;
    const info = routeInfo();
    overlay = document.createElement("section");
    overlay.id = OVERLAY_ID;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", "Mon portefeuille VAlex");
    overlay.style.cssText = "position:fixed;inset:0;z-index:2147483000;width:100%;height:100vh;height:100dvh;overflow:hidden;background:#fff";

    frame = document.createElement("iframe");
    frame.title = "Mon portefeuille VAlex";
    frame.src = "/buyer-wallet.html?embed=1&v=20261217-account-number-random1" +
      (info.payment ? "&payment=" + encodeURIComponent(info.payment) : "");
    frame.setAttribute("allow", "clipboard-read; clipboard-write");
    frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fff";
    overlay.appendChild(frame);

    recovery = document.createElement("div");
    recovery.hidden = true;
    recovery.style.display = "none";
    recovery.setAttribute("role", "alert");
    recovery.style.cssText = "position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;background:#fff;color:#171717;text-align:center;font:600 16px/1.5 system-ui";
    const recoveryText = document.createElement("p");
    recoveryText.textContent = "Le portefeuille met trop de temps à s’ouvrir. Votre solde n’a pas été modifié. Vous pouvez réessayer ou ouvrir sa page séparément.";
    recoveryText.style.maxWidth = "420px";
    recovery.appendChild(recoveryText);
    const actions = document.createElement("div");
    actions.style.cssText = "display:flex;flex-wrap:wrap;justify-content:center;gap:10px";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "Réessayer";
    retry.style.cssText = "min-height:48px;padding:0 20px;border:0;border-radius:12px;background:#C84600;color:#fff;font-weight:800";
    retry.addEventListener("click", () => { recovery.hidden = true; recovery.style.display = "none"; frame.src = frame.src; armLoadRecovery(); });
    const direct = document.createElement("button");
    direct.type = "button";
    direct.textContent = "Ouvrir la page du portefeuille";
    direct.style.cssText = "min-height:48px;padding:0 20px;border:1px solid #ddd;border-radius:12px;background:#fff;color:#171717;font-weight:800";
    direct.addEventListener("click", () => { location.href = frame.src; });
    actions.append(retry, direct);
    recovery.appendChild(actions);
    overlay.appendChild(recovery);

    function armLoadRecovery() {
      if (loadTimer) clearTimeout(loadTimer);
      loadTimer = setTimeout(() => { if (overlay && frame && recovery) { recovery.hidden = false; recovery.style.display = "flex"; } }, 12000);
    }
    frame.addEventListener("load", () => { armLoadRecovery(); });
    frame.addEventListener("error", () => { if (loadTimer) clearTimeout(loadTimer); loadTimer = null; if (recovery) { recovery.hidden = false; recovery.style.display = "flex"; } });
    armLoadRecovery();

    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.appendChild(overlay);
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== location.origin || !frame || event.source !== frame.contentWindow) return;
    if (!event.data) return;
    if (event.data.type === "VALEX_WALLET_READY") {
      if (loadTimer) clearTimeout(loadTimer);
      loadTimer = null;
      if (recovery) {
        recovery.hidden = true;
        recovery.style.display = "none";
      }
      return;
    }
    if (event.data.type !== "VALEX_WALLET_CLOSE") return;
    closeWallet();
    if (routeInfo().route === "portefeuille") location.hash = "#/compte";
  });

  function syncRoute() {
    if (routeInfo().route === "portefeuille") openBuyerWallet();
    else closeWallet();
  }

  window.addEventListener("hashchange", syncRoute);
  window.VAlexBuyerWallet = { render: openBuyerWallet };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncRoute, { once: true });
  } else {
    syncRoute();
  }
})();
