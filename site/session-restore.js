/* VAlex : reprise là où l'on s'est arrêté, et brouillons gardés dans ce téléphone.
   Aucun mot de passe, code ni donnée de carte n'est enregistré ici. */
(function () {
  "use strict";
  var PREFIX = "valex-resume-v1:";
  var ROUTE_KEY = PREFIX + "route";
  var TTL = 7 * 24 * 60 * 60 * 1000;
  var SKIP = /^#\/(?:reinitialiser-mot-de-passe|securite-compte|paiement-retour|paiement-annule|merci|payer|invitation)/;

  function load(key) {
    try {
      var item = JSON.parse(localStorage.getItem(PREFIX + key) || "null");
      if (!item) return null;
      if (!(Date.now() - item.at < TTL)) { localStorage.removeItem(PREFIX + key); return null; }
      return item.data;
    } catch (_) { return null; }
  }
  function save(key, data) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), data: data })); } catch (_) {}
  }
  function clear(key) {
    try { localStorage.removeItem(PREFIX + key); } catch (_) {}
  }

  function notice(onErase) {
    var old = document.getElementById("vxDraftNotice");
    if (old) old.remove();
    var box = document.createElement("div");
    box.id = "vxDraftNotice";
    box.setAttribute("role", "status");
    box.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(78px + env(safe-area-inset-bottom,0px));max-width:440px;margin:auto;z-index:2147483000;display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:12px;background:#151515;color:#fff;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.25)";
    var text = document.createElement("span");
    text.textContent = "Brouillon restauré";
    text.style.flex = "1";
    function button(label, color, action) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.style.cssText = "border:0;background:transparent;color:" + color + ";font:inherit;font-weight:700;padding:6px";
      b.onclick = function () { box.remove(); if (action) action(); };
      return b;
    }
    box.append(text, button("Effacer", "#ff8a3d", onErase), button("OK", "#fff"));
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 9000);
  }

  window.VAlexResume = { load: load, save: save, clear: clear, notice: notice };

  /* --- Dernière page et position --- */
  var saved = load("route");
  var atRoot = location.pathname === "/" && !location.search && (!location.hash || location.hash === "#" );
  if (atRoot && saved && saved.hash && saved.hash !== "#/" && !SKIP.test(saved.hash)) {
    /* L'accueil reste derrière : le bouton retour ne fait pas sortir du site. */
    history.replaceState(null, "", "/#/");
    history.pushState(null, "", "/" + saved.hash);
  }

  /* Onglet choisi dans les catégories et la messagerie : sinon perdu à la fermeture. */
  var TABS = ["valex_cat", "valex_caud", "valex_inb"];
  if (saved && saved.tabs) TABS.forEach(function (k) {
    try { if (saved.tabs[k] && !sessionStorage.getItem(k)) sessionStorage.setItem(k, saved.tabs[k]); } catch (_) {}
  });

  var restoring = !!(saved && (saved.y > 0 || saved.c > 0) && saved.hash === location.hash);
  var timer = 0;
  function remember() {
    if (restoring || location.pathname !== "/") return;
    var hash = location.hash || "#/";
    if (SKIP.test(hash)) return;
    var tabs = {};
    TABS.forEach(function (k) { try { tabs[k] = sessionStorage.getItem(k); } catch (_) {} });
    var pane = document.getElementById("cmain");
    save("route", { hash: hash, y: Math.round(window.scrollY || 0), c: pane ? Math.round(pane.scrollTop) : 0, tabs: tabs });
  }
  function later() { clearTimeout(timer); timer = setTimeout(remember, 250); }
  addEventListener("hashchange", function () { restoring = false; remember(); });
  /* capture : la liste des catégories défile dans son propre cadre. */
  document.addEventListener("scroll", later, { capture: true, passive: true });
  document.addEventListener("click", later, true);
  addEventListener("pagehide", remember);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") remember(); });

  if (restoring) {
    /* La page se dessine en plusieurs fois : on replace la position pendant 6 s,
       et on s'arrête dès que la personne touche l'écran. */
    var started = Date.now();
    var stop = function () { restoring = false; };
    ["touchstart", "wheel", "mousedown", "keydown"].forEach(function (name) {
      addEventListener(name, stop, { once: true, passive: true });
    });
    var tick = setInterval(function () {
      if (!restoring || Date.now() - started > 6000) { clearInterval(tick); restoring = false; return; }
      if (saved.y > 0 && document.documentElement.scrollHeight >= saved.y + innerHeight && Math.abs(scrollY - saved.y) > 2) scrollTo(0, saved.y);
      var pane = document.getElementById("cmain");
      if (pane && saved.c > 0 && Math.abs(pane.scrollTop - saved.c) > 2) pane.scrollTop = saved.c;
    }, 200);
  }
})();
