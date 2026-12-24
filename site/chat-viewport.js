/* Keep the private conversation pinned to Android's visible viewport when Gboard opens. */
(() => {
  const root = document.documentElement;
  let active = false;
  let viewport = null;
  const sync = () => {
    if (!document.body || !document.body.classList.contains("inchat")) return;
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    const offsetTop = vv ? vv.offsetTop : 0;
    root.style.setProperty("--va-chat-height", Math.max(240, Math.round(height)) + "px");
    root.style.setProperty("--va-chat-offset-top", Math.max(0, Math.round(offsetTop)) + "px");
  };
  const stop = () => {
    if (!active) return;
    active = false;
    if (viewport) {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
    }
    window.removeEventListener("resize", sync);
    window.removeEventListener("orientationchange", sync);
    root.style.removeProperty("--va-chat-height");
    root.style.removeProperty("--va-chat-offset-top");
    viewport = null;
  };
  const start = () => {
    if (active || !document.body || !document.body.classList.contains("inchat")) return;
    active = true;
    viewport = window.visualViewport || null;
    sync();
    if (viewport) {
      viewport.addEventListener("resize", sync);
      viewport.addEventListener("scroll", sync);
    }
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    requestAnimationFrame(sync);
    setTimeout(sync, 180);
    setTimeout(sync, 420);
  };
  const watch = new MutationObserver(() => {
    if (document.body.classList.contains("inchat")) start();
    else stop();
  });
  /* Certains téléphones donnent la hauteur finale après l'animation du clavier : on recalcule. */
  const refit = () => [100, 350, 700].forEach(delay => setTimeout(sync, delay));
  document.addEventListener("focusin", refit);
  document.addEventListener("focusout", refit);
  /* À chaque changement de page, on sort du mode conversation (en phase de capture, donc avant
     le rendu) : la nouvelle vue le réactive elle-même si c'est une conversation. */
  window.addEventListener("hashchange", () => {
    if (document.body) document.body.classList.remove("inchat");
  }, true);
  const ready = () => {
    watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    start();
  };
  if (document.body) ready();
  else document.addEventListener("DOMContentLoaded", ready, { once: true });
})();
