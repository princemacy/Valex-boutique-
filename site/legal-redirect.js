/* Redirections des anciennes pages intégrées vers les pages officielles hébergées sur les sous-domaines VAlex. */
(() => {
  "use strict";
  const destinations = {
    "a-propos": "https://apropos.valexboutique.store/",
    "apropos": "https://apropos.valexboutique.store/",
    "about": "https://apropos.valexboutique.store/",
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
    "legal/livreurs": "https://vendeurs.valexboutique.store/",
    "cookies": "https://cookies.valexboutique.store/",
    "achats": "https://achats.valexboutique.store/",
    "achats-retours": "https://achats.valexboutique.store/",
    "securite": "https://securite.valexboutique.store/",
    "aide": "https://aide.valexboutique.store/"
  };
  function run() {
    if (location.hostname !== "valexboutique.store" && location.hostname !== "www.valexboutique.store") return;
    const path = String(location.pathname || "").replace(/\/+$/, "").toLowerCase();
    const pathKey = path.replace(/^\/+/, "");
    const pathTarget = destinations[pathKey];
    if (pathTarget) {
      location.replace(pathTarget);
      return;
    }
    if (path === "/a-propos.html") {
      location.replace("https://apropos.valexboutique.store/");
      return;
    }
    const key = decodeURIComponent(String(location.hash || "").replace(/^#\/?/, "").split(/[?]/)[0]).replace(/\/+$/, "").toLowerCase();
    const target = destinations[key];
    if (target) location.replace(target);
  }
  window.addEventListener("hashchange", run);
  run();
})();