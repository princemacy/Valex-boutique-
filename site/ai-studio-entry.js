(() => {
  'use strict';
  const ID = 'valex-ai-studio-entry';
  function mount() {
    if (document.getElementById(ID) || !document.body) return;
    const link = document.createElement('a');
    link.id = ID;
    link.href = '/ai-studio';
    link.setAttribute('aria-label', 'Ouvrir VAlex AI Studio');
    link.title = 'Ouvrir VAlex AI Studio';
    link.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z"/><path d="m19 15 .9 3.1L23 19l-3.1.9L19 23l-.9-3.1L15 19l3.1-.9L19 15Z"/></svg><span>VAlex AI Studio</span>';
    link.style.cssText = 'position:fixed;z-index:10020;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 88px);display:flex;align-items:center;gap:9px;min-height:44px;padding:10px 15px;border:1px solid rgba(199,154,54,.65);border-radius:999px;background:#101a30;color:#fff;text-decoration:none;font:600 13px/1.2 system-ui,-apple-system,sans-serif;box-shadow:0 8px 26px rgba(10,18,35,.24);transition:transform .2s ease,box-shadow .2s ease';
    const style = document.createElement('style');
    style.textContent = '#'+ID+' svg{width:18px;height:18px;fill:#d9b45b;flex:0 0 auto}#'+ID+':hover{transform:translateY(-2px);box-shadow:0 12px 30px rgba(10,18,35,.3)}#'+ID+':focus-visible{outline:3px solid #d9b45b;outline-offset:3px}@media(prefers-reduced-motion:reduce){#'+ID+'{transition:none}}';
    document.head.appendChild(style);
    document.body.appendChild(link);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
