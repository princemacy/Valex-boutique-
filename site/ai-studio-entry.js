(() => {
  'use strict';
  const SELECTOR = '[data-va-open-ai-studio]';

  function mount() {
    const quick = document.querySelector('#agentQuick');
    const panel = document.querySelector('#agentShell .agent__panel');
    if (!quick || !panel) return false;
    if (panel.querySelector(SELECTOR)) return true;

    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.vaOpenAiStudio = 'true';
    button.className = 'agent__studio-entry';
    button.setAttribute('aria-label', 'Ouvrir VAlex AI Studio et retrouver les assistants Maky, Vira, Macy, Ulyss et Luma');
    button.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;width:calc(100% - 24px);margin:8px 12px 2px;padding:11px 13px;border:1px solid #ead5c1;border-radius:13px;background:#111;color:#fff;text-align:left;cursor:pointer;flex:0 0 auto;';

    const copy = document.createElement('span');
    copy.style.cssText = 'display:flex;flex-direction:column;gap:3px;min-width:0;';
    const title = document.createElement('strong');
    title.textContent = 'Mes assistants IA et le Studio';
    title.style.cssText = 'font-size:13px;font-weight:700;line-height:1.25;';
    const detail = document.createElement('small');
    detail.textContent = 'Maky · Vira · Macy · Ulyss · Studio Photo Luma';
    detail.style.cssText = 'font-size:10.5px;font-weight:500;line-height:1.3;color:#f3c48f;';
    copy.append(title, detail);

    const arrow = document.createElement('span');
    arrow.textContent = '↗';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.style.cssText = 'font-size:20px;line-height:1;flex:0 0 auto;color:#ff8a35;';
    button.append(copy, arrow);
    button.addEventListener('click', () => {
      if (window.VAlexAgentStudio && typeof window.VAlexAgentStudio.open === 'function') {
        window.VAlexAgentStudio.open();
      } else {
        window.location.assign('/ai-studio');
      }
    });

    // Keep this primary action on its own visible row. The quick actions below
    // are horizontally scrollable, which previously hid the Studio off-screen.
    quick.parentNode.insertBefore(button, quick);
    return true;
  }

  if (mount()) return;
  const observer = new MutationObserver(() => {
    if (mount()) observer.disconnect();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => {
    if (mount()) observer.disconnect();
  }, { once: true });
})();
