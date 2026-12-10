(() => {
  'use strict';
  const SELECTOR = '[data-va-open-ai-studio]';

  function mount() {
    const quick = document.querySelector('#agentQuick');
    if (!quick) return false;
    if (quick.querySelector(SELECTOR)) return true;

    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.vaOpenAiStudio = 'true';
    button.textContent = 'Ouvrir VAlex AI Studio';
    button.setAttribute('aria-label', 'Ouvrir VAlex AI Studio');
    button.addEventListener('click', () => {
      if (window.VAlexAgentStudio && typeof window.VAlexAgentStudio.open === 'function') {
        window.VAlexAgentStudio.open();
      } else {
        window.location.assign('/ai-studio');
      }
    });
    quick.appendChild(button);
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
