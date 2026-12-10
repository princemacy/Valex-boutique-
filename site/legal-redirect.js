/* Redirections des anciennes pages juridiques intégrées vers les textes officiels hébergés sur les sous-domaines VAlex. */
(() => {
  "use strict";
  const destinations = {
    "conditions": "https://conditions.valexboutique.store/",
    "cond": "https://conditions.valexboutique.store/",
    "legal/conditions": "https://conditions.valexboutique.store/",
    "confidentialite": "https://confidentialite.valexboutique.store/",
    "conf": "https://confidentialite.valexboutique.store/",
    "legal/confidentialite": "https://confidentialite.valexboutique.store/",
    "vendeurs": "https://vendeurs.valexboutique.store/",
    "legal/vendeurs": "https://vendeurs.valexboutique.store/",
    "retours": "https://achats.valexboutique.store/",
    "legal/retours": "https://achats.valexboutique.store/",
    "interdits": "https://securite.valexboutique.store/",
    "legal/interdits": "https://securite.valexboutique.store/",
    "livreurs": "https://vendeurs.valexboutique.store/",
    "legal/livreurs": "https://vendeurs.valexboutique.store/"
  };
  function run() {
    if (location.hostname !== "valexboutique.store" && location.hostname !== "www.valexboutique.store") return;
    const key = decodeURIComponent(String(location.hash || "").replace(/^#\/?/, "").split(/[?]/)[0]).replace(/\/+$/, "").toLowerCase();
    const target = destinations[key];
    if (target) location.replace(target);
  }
  window.addEventListener("hashchange", run);
  run();
})();