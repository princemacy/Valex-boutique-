/* VAlex Lite Engine — progressive delivery and data-saving behavior.
 * This layer never rewrites storage URLs or weakens private-media rules.
 */
(() => {
  'use strict';

  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const constrained = () => Boolean(
    (connection && connection.saveData) ||
    (connection && /^(slow-2g|2g)$/.test(connection.effectiveType || ''))
  );

  const api = {
    version: '1.0.0',
    get dataSaver() { return constrained(); },
    get networkType() { return connection && connection.effectiveType || 'unknown'; },
    get shouldAutoplayVideo() { return !constrained(); },
    refresh() {
      document.documentElement.toggleAttribute('data-valex-data-saver', constrained());
      document.dispatchEvent(new CustomEvent('valex:lite-change', {
        detail: { dataSaver: constrained(), networkType: this.networkType }
      }));
      if (constrained()) {
        document.querySelectorAll('video').forEach(video => {
          try { video.pause(); } catch (_) {}
          video.preload = 'none';
          video.autoplay = false;
        });
      }
    }
  };

  window.VAlexLite = api;

  function optimize(root) {
    if (!root) return;
    const images = [];
    if (root instanceof HTMLImageElement) images.push(root);
    if (root.querySelectorAll) images.push(...root.querySelectorAll('img'));

    images.forEach(img => {
      if (!img.hasAttribute('decoding')) img.decoding = 'async';
      const rect = img.getBoundingClientRect();
      const inFirstViewport = rect.width > 0 && rect.top < innerHeight * 1.25 && rect.bottom > 0;
      if (!img.hasAttribute('loading') && !inFirstViewport) img.loading = 'lazy';
      if (img.loading === 'lazy' && !img.hasAttribute('fetchpriority')) img.fetchPriority = 'low';
      if (!img.hasAttribute('alt')) img.alt = '';
    });

    const videos = [];
    if (root instanceof HTMLVideoElement) videos.push(root);
    if (root.querySelectorAll) videos.push(...root.querySelectorAll('video'));
    videos.forEach(video => {
      if (!video.hasAttribute('preload')) video.preload = 'none';
      if (constrained()) {
        video.autoplay = false;
        try { video.pause(); } catch (_) {}
      }
    });
  }

  optimize(document);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      record.addedNodes.forEach(node => {
        if (node.nodeType === 1) optimize(node);
      });
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  if (connection && connection.addEventListener) {
    connection.addEventListener('change', () => api.refresh());
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) document.querySelectorAll('video').forEach(v => {
      try { v.pause(); } catch (_) {}
    });
  });
  api.refresh();
})();
