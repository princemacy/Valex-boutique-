/* VAlex buyer wallet: keep the main SPA alive while the dedicated wallet is open. */
(() => {
  "use strict";
  const OVERLAY_ID = "valex-buyer-wallet-overlay";
  let overlay = null;
  let frame = null;
  let previousOverflow = "";

  function routeInfo() {
    const hash = String(location.hash || "#/").replace(/^#\/?/, "");
    const route = hash.split(/[/?]/)[0].toLowerCase();
    const match = hash.match(/[?&]payment=([^&]+)/i);
    return { route, payment: match ? decodeURIComponent(match[1]) : "" };
  }

  function closeWallet() {
    if (!overlay) return;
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
    frame.src = "/buyer-wallet.html?embed=1" +
      (info.payment ? "&payment=" + encodeURIComponent(info.payment) : "");
    frame.setAttribute("allow", "clipboard-read; clipboard-write");
    frame.style.cssText = "display:block;width:100%;height:100%;border:0;background:#fff";
    overlay.appendChild(frame);

    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.body.appendChild(overlay);
  }

  window.addEventListener("message", (event) => {
    if (event.origin !== location.origin || !frame || event.source !== frame.contentWindow) return;
    if (!event.data || event.data.type !== "VALEX_WALLET_CLOSE") return;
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
