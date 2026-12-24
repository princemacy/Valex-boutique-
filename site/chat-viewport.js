/* Keep VAlex Chat V2 inside the visible Android/iOS viewport.
   visualViewport.height excludes the on-screen keyboard, so the composer
   remains attached to the keyboard's upper edge instead of the page height. */
(() => {
  const root = document.documentElement;
  let active = false;
  let viewport = null;
  let focusTimer = null;

  const sync = () => {
    if (!document.body || !document.body.classList.contains("inchat")) return;
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    const offsetTop = vv ? vv.offsetTop : 0;
    const safeHeight = Math.max(240, Math.round(height));
    const safeTop = Math.max(0, Math.round(offsetTop));
    root.style.setProperty("--va-chat-height", safeHeight + "px");
    root.style.setProperty("--va-chat-offset-top", safeTop + "px");
    root.style.setProperty("--va-chat-viewport-bottom", (safeTop + safeHeight) + "px");
    document.body.classList.toggle("va-chat-keyboard-open", safeHeight < window.innerHeight - 100);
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
    document.removeEventListener("focusin", onFocus);
    document.removeEventListener("focusout", onBlur);
    clearTimeout(focusTimer);
    root.style.removeProperty("--va-chat-height");
    root.style.removeProperty("--va-chat-offset-top");
    root.style.removeProperty("--va-chat-viewport-bottom");
    if (document.body) document.body.classList.remove("va-chat-keyboard-open");
    viewport = null;
  };

  const onFocus = (event) => {
    if (event.target && event.target.matches("#vchat2Input, .vchat2-composer textarea")) {
      sync();
      requestAnimationFrame(sync);
      setTimeout(sync, 120);
      setTimeout(sync, 320);
    }
  };
  const onBlur = () => {
    clearTimeout(focusTimer);
    focusTimer = setTimeout(sync, 180);
  };

  const start = () => {
    if (active || !document.body || !document.body.classList.contains("inchat")) return;
    active = true;
    viewport = window.visualViewport || null;
    sync();
    if (viewport) {
      viewport.addEventListener("resize", sync, { passive: true });
      viewport.addEventListener("scroll", sync, { passive: true });
    }
    window.addEventListener("resize", sync, { passive: true });
    window.addEventListener("orientationchange", sync);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onBlur);
    requestAnimationFrame(sync);
    setTimeout(sync, 180);
    setTimeout(sync, 420);
  };

  const watch = new MutationObserver(() => {
    if (document.body.classList.contains("inchat")) start();
    else stop();
  });
  const ready = () => {
    watch.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    start();
  };
  if (document.body) ready();
  else document.addEventListener("DOMContentLoaded", ready, { once: true });
})();