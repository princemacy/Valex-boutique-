(() => {
  "use strict";
  const ENDPOINT = "https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-unsubscribe?t=";
  const token = new URLSearchParams(location.search).get("t") || "";
  const valid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token);
  const T = {
    ht: {
      ask: ["Ou pa vle resevwa nouvèl VAlex ankò ?", "N ap sispann voye nouvèl ak pwomosyon ba ou. W ap toujou resevwa imèl sou kòmand ou, lajan ou ak sekirite kont ou.", "Sispann resevwa nouvèl yo"],
      out: ["Se fèt.", "Ou p ap resevwa nouvèl ak pwomosyon VAlex ankò. Imèl sou kòmand ou ak sekirite kont ou ap kontinye.", "Mwen chanje lide, reabòne m"],
      back: ["Ou abòne ankò.", "W ap resevwa nouvèl VAlex pa imèl.", "Dezabòne m"],
      link: ["Lyen sa a pa bon.", "Louvri lyen ki nan dènye imèl VAlex la, oswa reponn imèl la ak mo STOP.", ""],
      fail: ["Sa pa mache.", "Chwa ou a pa anrejistre. Tcheke koneksyon ou, epi eseye ankò.", "Eseye ankò"],
      wait: "Tann yon ti moman…", home: "Ale sou VAlex Boutique", other: "Français",
    },
    fr: {
      ask: ["Ne plus recevoir les nouvelles de VAlex ?", "Vous ne recevrez plus nos nouveautés ni nos offres. Les emails sur vos commandes, votre argent et la sécurité de votre compte continueront.", "Me désabonner"],
      out: ["C’est fait.", "Vous ne recevrez plus les nouveautés ni les offres de VAlex. Les emails sur vos commandes et la sécurité de votre compte continuent.", "J’ai changé d’avis, me réabonner"],
      back: ["Vous êtes réabonné.", "Vous recevrez les nouvelles de VAlex par email.", "Me désabonner"],
      link: ["Ce lien n’est pas valable.", "Ouvrez le lien du dernier email de VAlex, ou répondez à cet email avec le mot STOP.", ""],
      fail: ["Ça n’a pas marché.", "Votre choix n’est pas enregistré. Vérifiez votre connexion, puis réessayez.", "Réessayer"],
      wait: "Un instant…", home: "Aller sur VAlex Boutique", other: "Kreyòl",
    },
  };
  const $ = (id) => document.getElementById(id);
  let lang = "ht";
  try { if (localStorage.getItem("va_language") === "fr") lang = "fr"; } catch (_) { /* stockage bloqué */ }
  let state = valid ? "ask" : "link";
  let wanted = false;

  function show() {
    const t = T[lang];
    document.documentElement.lang = lang;
    $("title").textContent = t[state][0];
    $("text").textContent = t[state][1];
    $("action").textContent = t[state][2];
    $("action").hidden = !t[state][2];
    $("home").textContent = t.home;
    $("lang").textContent = t.other;
  }

  $("lang").addEventListener("click", () => { lang = lang === "ht" ? "fr" : "ht"; show(); });
  $("action").addEventListener("click", async () => {
    if (state !== "fail") wanted = state === "out";
    const button = $("action");
    button.disabled = true;
    $("lang").disabled = true;
    button.textContent = T[lang].wait;
    try {
      const res = await fetch(ENDPOINT + token, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscribed: wanted }),
      });
      const data = await res.json().catch(() => ({}));
      state = res.ok && data.ok === true ? (wanted ? "back" : "out") : (res.status === 404 || res.status === 400 ? "link" : "fail");
    } catch (_) {
      state = "fail";
    }
    button.disabled = false;
    $("lang").disabled = false;
    show();
  });
  show();
})();
