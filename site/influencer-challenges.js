/* VAlex — Défis d'influenceur
 * Frontend intégré au routeur VAlex et connecté aux RPC/tables existants.
 * Aucune simulation, aucun mouvement financier côté navigateur.
 * TikTok OAuth et vérification automatique des vues restent explicitement indisponibles
 * tant que le callback OAuth et le vérificateur serveur ne sont pas déployés.
 */
(() => {
  "use strict";

  const DB = () => window.sb || null;
  const ROOT = () => document.getElementById("view");
  const BASE = "#/defis-influenceur";
  const ROUTE_RE = /^#\/defis-influenceur(?:[/?]|$)/i;
  const state = {
    user: null, shops: [], eligibleShops: [], products: [], isAdmin: false, adminQueue: [],
    challenges: [], ownChallenges: [], openChallenges: [],
    myParticipations: [], sellerParticipations: [], participations: [],
    publicShops: {}, publicProducts: {}, renderSeq: 0
  };

  const css = [
    ".vxch{--vx-ink:#171717;--vx-muted:#77736b;--vx-line:#ece8df;--vx-soft:#faf8f4;--vx-gold:#b8892b;--vx-gold-soft:#f7efdD;max-width:1120px;margin:0 auto;padding:18px 14px 46px;color:var(--vx-ink);font:inherit;font-size:14px;line-height:1.55}",
    ".vxch *{box-sizing:border-box}.vxch a{color:inherit;text-decoration:none}.vxch button,.vxch input,.vxch textarea,.vxch select{font:inherit}",
    ".vxch-hero{position:relative;overflow:hidden;padding:24px;border-radius:22px;background:#171717;color:#fff;display:flex;justify-content:space-between;gap:18px;align-items:flex-end}",
    ".vxch-hero:after{content:'';position:absolute;width:220px;height:220px;border:1px solid rgba(255,255,255,.08);border-radius:50%;right:-72px;top:-118px;pointer-events:none}",
    ".vxch-eyebrow{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#d6b56e;font-weight:800}.vxch-hero h1{margin:5px 0 7px;font-size:clamp(24px,4vw,34px);line-height:1.12;letter-spacing:-.04em;color:#fff}.vxch-hero p{max-width:620px;margin:0;color:#d1cec7;font-size:13px}",
    ".vxch-hero-actions{display:flex;gap:8px;flex-wrap:wrap;position:relative;z-index:1}.vxch-nav{display:flex;gap:6px;overflow:auto;padding:12px 0 4px;margin-bottom:8px;scrollbar-width:none}.vxch-nav::-webkit-scrollbar{display:none}",
    ".vxch-nav a{white-space:nowrap;border:1px solid var(--vx-line);border-radius:999px;padding:8px 13px;color:var(--vx-muted);font-size:12px;font-weight:700;background:#fff}.vxch-nav a.on{background:#171717;border-color:#171717;color:#fff}",
    ".vxch-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:42px;padding:10px 14px;border:1px solid var(--vx-line);border-radius:11px;background:#fff;color:#171717;font-weight:750;font-size:12px;cursor:pointer;text-align:center}.vxch-btn:disabled{opacity:.45;cursor:not-allowed}.vxch-btn.primary{background:#171717;border-color:#171717;color:#fff}.vxch-btn.gold{background:var(--vx-gold);border-color:var(--vx-gold);color:#fff}.vxch-btn.soft{background:var(--vx-soft)}.vxch-btn.danger{color:#9a3429;border-color:#edd6d1;background:#fff9f8}",
    ".vxch-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.vxch-card{min-width:0;border:1px solid var(--vx-line);border-radius:16px;background:#fff;padding:16px;margin:12px 0;box-shadow:0 8px 24px -24px rgba(0,0,0,.35)}.vxch-card h2{font-size:16px;line-height:1.3;margin:0 0 8px;color:#171717}.vxch-card h3{font-size:14px;line-height:1.35;margin:0;color:#171717}",
    ".vxch-muted{color:var(--vx-muted);font-size:12px;line-height:1.55;margin:4px 0}.vxch-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.vxch-stat{border:1px solid var(--vx-line);border-radius:14px;padding:13px;background:#fff;min-width:0}.vxch-stat span{display:block;color:var(--vx-muted);font-size:11px}.vxch-stat strong{display:block;font-size:22px;letter-spacing:-.03em;margin-top:4px;overflow-wrap:anywhere}",
    ".vxch-layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(260px,.85fr);gap:12px;align-items:start}.vxch-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.vxch-item{border:1px solid var(--vx-line);border-radius:15px;padding:14px;min-width:0;background:#fff}.vxch-item-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.vxch-item p{margin:8px 0;color:#5e5a53;font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}",
    ".vxch-meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:10px}.vxch-chip{display:inline-flex;align-items:center;border-radius:999px;padding:5px 9px;background:var(--vx-soft);color:#615c53;font-size:11px;font-weight:700}.vxch-chip.gold{background:var(--vx-gold-soft);color:#805c19}.vxch-status{display:inline-flex;border-radius:999px;padding:5px 9px;background:#f1f1ef;color:#59564f;font-size:10px;font-weight:800;white-space:nowrap}.vxch-status.ok{background:#edf5ed;color:#31633a}.vxch-status.warn{background:#fff4df;color:#8b641e}.vxch-status.bad{background:#fff0ed;color:#9a3429}",
    ".vxch-note{border:1px solid #eadfc7;background:#fcf8ee;color:#55472b;border-radius:13px;padding:12px 14px;font-size:12px;line-height:1.55;margin:12px 0}.vxch-note strong{display:block;margin-bottom:3px}.vxch-note.error{border-color:#efd5d0;background:#fff5f3;color:#8d3028}.vxch-empty{border:1px dashed #ddd7ca;border-radius:14px;padding:24px 16px;text-align:center;color:var(--vx-muted);font-size:12px}.vxch-empty strong{display:block;color:#292722;font-size:14px;margin-bottom:4px}",
    ".vxch-field{margin:11px 0}.vxch-field label{display:block;margin:0 0 5px;font-size:12px;font-weight:800;color:#39362f}.vxch-field input,.vxch-field select,.vxch-field textarea{width:100%;min-height:43px;border:1px solid #ddd8ce;border-radius:10px;padding:10px 11px;background:#fff;color:#171717;outline:none}.vxch-field textarea{min-height:105px;resize:vertical}.vxch-field input:focus,.vxch-field select:focus,.vxch-field textarea:focus{border-color:var(--vx-gold);box-shadow:0 0 0 3px rgba(184,137,43,.12)}.vxch-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}.vxch-hint{font-size:11px;color:var(--vx-muted);margin-top:4px}.vxch-estimate{background:var(--vx-soft);border-radius:12px;padding:12px;margin:12px 0}.vxch-estimate-row{display:flex;justify-content:space-between;gap:12px;padding:4px 0;font-size:12px}.vxch-estimate-row strong{font-variant-numeric:tabular-nums}",
    ".vxch-progress{height:6px;background:#efede8;border-radius:9px;overflow:hidden;margin-top:9px}.vxch-progress i{display:block;height:100%;background:var(--vx-gold);border-radius:9px}.vxch-kv{display:grid;grid-template-columns:1fr auto;gap:8px 12px;font-size:12px}.vxch-kv span:nth-child(odd){color:var(--vx-muted)}.vxch-divider{height:1px;background:var(--vx-line);margin:13px 0}.vxch-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.vxch-checkbox{display:flex;gap:9px;align-items:flex-start;font-size:12px;color:#514c43;margin:12px 0}.vxch-checkbox input{margin-top:3px;accent-color:var(--vx-gold)}",
    ".vxch-toast{position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:9999;max-width:92vw;background:#171717;color:#fff;border-radius:12px;padding:11px 16px;font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,.2)}.vxch-toast.error{background:#8f3028}",
    ".vxch-skeleton{height:14px;width:45%;border-radius:8px;background:linear-gradient(90deg,#f0eee9,#faf9f6,#f0eee9);background-size:200% 100%;animation:vxch-shimmer 1.2s linear infinite}@keyframes vxch-shimmer{to{background-position:-200% 0}}",
    "@media(max-width:760px){.vxch{padding:12px 11px 34px}.vxch-hero{padding:19px;display:block}.vxch-hero-actions{margin-top:14px}.vxch-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.vxch-layout{grid-template-columns:1fr}.vxch-list{grid-template-columns:1fr}.vxch-card{padding:14px}.vxch-stat strong{font-size:20px}}",
    "@media(max-width:420px){.vxch-form-grid{grid-template-columns:1fr}.vxch-hero h1{font-size:25px}.vxch-btn{min-height:44px}.vxch-item-head{display:block}.vxch-item-head .vxch-status{margin-top:7px}}",
    "@media(prefers-reduced-motion:reduce){.vxch-skeleton{animation:none}}"
  ].join("");

  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined && text !== null) n.textContent = String(text);
    if (cls) n.className = cls;
    return n;
  };
  const add = (parent, child) => { parent.appendChild(child); return child; };
  const money = cents => {
    const amount = Number(cents || 0) / 100;
    try { return new Intl.NumberFormat("fr-HT", { style: "currency", currency: "HTG", maximumFractionDigits: 2 }).format(amount); }
    catch (_) { return amount.toLocaleString("fr-HT", { maximumFractionDigits: 2 }) + " HTG"; }
  };
  const date = value => value ? new Date(value).toLocaleDateString("fr-HT", { day: "2-digit", month: "short", year: "numeric" }) : "—";
  const dateTimeLocal = value => {
    const d = new Date(value);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };
  const statusLabel = value => ({
    draft: "Brouillon", open: "Ouvert", closed: "Terminé", cancelled: "Annulé",
    accepted: "Participation acceptée", submitted: "Vidéo soumise", verified: "Vues vérifiées",
    rejected: "Refusée", paid: "Payée", expired: "Expirée", disputed: "À vérifier"
  }[value] || value || "Inconnu");
  const statusClass = value => value === "paid" || value === "verified" || value === "closed" ? "ok" :
    value === "disputed" || value === "expired" || value === "rejected" || value === "cancelled" ? "bad" :
    value === "open" || value === "submitted" ? "warn" : "";
  function note(parent, title, body, isError) {
    const n = add(parent, el("div", null, "vxch-note" + (isError ? " error" : "")));
    if (title) add(n, el("strong", title));
    if (body) add(n, el("span", body));
    return n;
  }
  function card(parent, title, subtitle) {
    const n = add(parent, el("section", null, "vxch-card"));
    add(n, el("h2", title));
    if (subtitle) add(n, el("p", subtitle, "vxch-muted"));
    return n;
  }
  function button(parent, label, handler, variant) {
    const b = add(parent, el("button", label, "vxch-btn" + (variant ? " " + variant : "")));
    b.type = "button";
    if (handler) b.addEventListener("click", handler);
    return b;
  }
  function anchor(parent, label, href, cls) {
    const a = add(parent, el("a", label, cls || "vxch-btn"));
    a.href = href;
    return a;
  }
  function empty(parent, title, message) {
    const n = add(parent, el("div", null, "vxch-empty"));
    add(n, el("strong", title));
    add(n, el("span", message));
    return n;
  }
  function toast(message, isError) {
    const old = document.querySelector(".vxch-toast");
    if (old) old.remove();
    const n = add(document.body, el("div", message, "vxch-toast" + (isError ? " error" : "")));
    setTimeout(() => n.remove(), 3600);
  }
  function readRoute() {
    const path = (location.hash || "").replace(/^#\/?/, "").split("?")[0].split("/");
    return { page: path[1] || "overview", id: path[2] || "" };
  }
  function isChallengeRoute() { return ROUTE_RE.test(location.hash || ""); }
  function go(page, id) {
    location.hash = BASE + (page && page !== "overview" ? "/" + page : "") + (id ? "/" + encodeURIComponent(id) : "");
  }
  function formatError(error) {
    return String(error && (error.message || error.details || error.hint) || error || "Une erreur inconnue est survenue.").slice(0, 260);
  }
  function productName(challenge) {
    const p = challenge && challenge.product_id ? state.publicProducts[challenge.product_id] : null;
    return p && p.title ? p.title : (challenge && challenge.product_id ? "Produit lié à la campagne" : "Campagne sans produit lié");
  }
  function shopName(challenge) {
    const s = challenge && state.publicShops[challenge.shop_id];
    return s && s.name ? s.name : "Boutique VAlex";
  }
  function challengeById(id) { return state.challenges.find(c => c.id === id) || null; }
  function myParticipation(challengeId) { return state.myParticipations.find(p => p.challenge_id === challengeId) || null; }

  async function loadData(client, user) {
    const [sh, pp, cc] = await Promise.all([
      client.from("shops").select("id,name,status,is_active,is_demo,logo_url").eq("owner_id", user.id).limit(30),
       client.from("challenge_participations").select("id,challenge_id,creator_id,status,reserved_cents,video_url,paid_partnership_confirmed,views_latest,views_checked_at,review_note,created_at,paid_at").eq("creator_id", user.id).order("created_at", { ascending: false }).limit(80),
      client.from("influencer_challenges").select("id,shop_id,seller_id,title,brief,product_id,reward_cents,max_creators,min_views,target_views,min_days_public,deadline_at,fee_bps,reserved_cents,paid_cents,status,published_at,created_at").or("status.eq.open,seller_id.eq." + user.id).order("created_at", { ascending: false }).limit(100)
    ]);
    if (sh.error) throw sh.error;
    if (pp.error) throw pp.error;
    if (cc.error) throw cc.error;

    state.shops = sh.data || [];
    state.eligibleShops = state.shops.filter(x=>x.status==="approved"&&x.is_active&&!x.is_demo);
    const adminQueue = await client.rpc("admin_challenge_queue");
    state.isAdmin = !adminQueue.error;
    state.adminQueue = adminQueue.error ? [] : (adminQueue.data || []);
    state.myParticipations = pp.data || [];
    state.challenges = cc.data || [];
    state.ownChallenges = state.challenges.filter(c => c.seller_id === user.id);
    state.openChallenges = state.challenges.filter(c => c.status === "open" && c.seller_id !== user.id && new Date(c.deadline_at).getTime() > Date.now());

    const ownedIds = state.ownChallenges.map(c => c.id);
    state.sellerParticipations = [];
    if (ownedIds.length) {
      const sp = await client.from("challenge_participations")
        .select("id,challenge_id,creator_id,status,video_url,views_latest,views_checked_at,review_note,created_at,paid_at")
        .in("challenge_id", ownedIds).order("created_at", { ascending: false }).limit(200);
      if (sp.error) throw sp.error;
      state.sellerParticipations = sp.data || [];
    }
    const combined = new Map();
    state.myParticipations.concat(state.sellerParticipations).forEach(p => combined.set(p.id, p));
    state.participations = Array.from(combined.values());

    const shopIds = Array.from(new Set(state.challenges.map(c => c.shop_id).concat(state.shops.map(s => s.id))));
    state.publicShops = {};
    if (shopIds.length) {
      const publicShopRows = await client.from("shops").select("id,name,logo_url").in("id", shopIds).limit(100);
      if (!publicShopRows.error) (publicShopRows.data || []).forEach(s => { state.publicShops[s.id] = s; });
    }

    state.products = [];
    if (state.eligibleShops.length) {
      const pr = await client.from("products").select("id,title,shop_id")
        .in("shop_id", state.eligibleShops.map(x => x.id))
        .eq("is_demo",false).eq("status","published")
        .order("created_at", { ascending: false }).limit(150);
      if (pr.error) throw pr.error;
      state.products = pr.data || [];
    }

    state.publicProducts = {};
    const productIds = Array.from(new Set(state.challenges.map(c => c.product_id).filter(Boolean)));
    if (productIds.length) {
      const catalog = await client.from("catalog_products").select("id,title,cover_path,shop_name,shop_logo")
        .in("id", productIds).limit(100);
      if (!catalog.error) (catalog.data || []).forEach(p => { state.publicProducts[p.id] = p; });
    }
  }

  function renderShell(host, pageKey) {
    const shell = add(host, el("section", null, "vxch"));
    const hero = add(shell, el("header", null, "vxch-hero"));
    const copy = add(hero, el("div"));
    add(copy, el("div", "VALEX · CRÉATEURS & BOUTIQUES", "vxch-eyebrow"));
    add(copy, el("h1", "Défis d’influenceur"));
    add(copy, el("p", "Des campagnes rémunérées, des participations suivies et des règles financières contrôlées par VAlex."));
    const actions = add(hero, el("div", null, "vxch-hero-actions"));
    anchor(actions, "Découvrir les défis", BASE + "/decouvrir", "vxch-btn gold");
    if (state.eligibleShops.length) anchor(actions, "Créer un défi", BASE + "/creer", "vxch-btn");
    const nav = add(shell, el("nav", null, "vxch-nav"));
    const tabs = [
      ["overview", "Vue d’ensemble", true],
      ["campagnes", "Mes campagnes", state.shops.length > 0],
      ["creer", "Créer un défi", state.eligibleShops.length > 0],
      ["decouvrir", "Découvrir", true],
      ["participations", "Mes participations", true],
      ["administration", "Administration", state.isAdmin]
    ];
    tabs.filter(x => x[2]).forEach(t => {
      const a = add(nav, el("a", t[1], pageKey === t[0] ? "on" : ""));
      a.href = t[0] === "overview" ? BASE : BASE + "/" + t[0];
      if (pageKey === t[0]) a.setAttribute("aria-current", "page");
    });
    return shell;
  }

  function renderLogin(host) {
    const shell = add(host, el("section", null, "vxch"));
    const panel = card(shell, "Connectez-vous à VAlex", "Votre espace Défis d’influenceur utilise votre compte VAlex existant.");
    note(panel, "Connexion nécessaire", "Connectez-vous pour consulter vos campagnes, participer à un défi ou suivre vos rémunérations.");
    anchor(panel, "Se connecter", "#/compte", "vxch-btn primary");
  }

  function renderTikTokNotice(parent) {
    note(parent, "Vérification manuelle par VAlex", "Aucune connexion TikTok automatique n’est requise pour candidater. Après la soumission du lien public, l’administration vérifie manuellement le compte, la vidéo, les vues et la durée de visibilité avant toute rémunération.");
  }

  function renderStats(parent) {
    const submitted = state.myParticipations.filter(p => ["submitted", "verified"].includes(p.status)).length;
    const stats = add(parent, el("div", null, "vxch-grid"));
    const items = [
      ["Mes campagnes", state.ownChallenges.length],
      ["Défis ouverts", state.openChallenges.length],
      ["Mes participations", state.myParticipations.length],
      ["Vidéos soumises", submitted]
    ];
    items.forEach(x => {
      const s = add(stats, el("div", null, "vxch-stat"));
      add(s, el("span", x[0]));
      add(s, el("strong", x[1]));
    });
  }

  function campaignItem(parent, c, options) {
    const item = add(parent, el("article", null, "vxch-item"));
    const top = add(item, el("div", null, "vxch-item-head"));
    const titleWrap = add(top, el("div"));
    add(titleWrap, el("h3", c.title));
    add(titleWrap, el("div", shopName(c), "vxch-muted"));
    add(top, el("span", statusLabel(c.status), "vxch-status " + statusClass(c.status)));
    add(item, el("p", c.brief, ""));
    const meta = add(item, el("div", null, "vxch-meta"));
    add(meta, el("span", money(c.reward_cents) + " / créateur", "vxch-chip gold"));
    add(meta, el("span", String(c.max_creators) + " créateur(s) max.", "vxch-chip"));
    add(meta, el("span", Number(c.target_views || 0).toLocaleString("fr-HT") + " vues cible", "vxch-chip"));
    add(meta, el("span", "Échéance " + date(c.deadline_at), "vxch-chip"));
    const product = productName(c);
    if (product) add(item, el("div", product, "vxch-muted"));
    const actions = add(item, el("div", null, "vxch-actions"));
    button(actions, "Voir les détails", () => go("detail", c.id), "soft");
    if (options && options.owner && c.status === "draft") {
      button(actions, "Publier et réserver", () => publishChallenge(c.id), "gold");
    }
    if (options && options.owner && c.status === "open") {
      button(actions, "Clôturer", () => closeChallenge(c.id), "soft");
    }
    if (options && options.creator && c.status === "open") {
      const joined = myParticipation(c.id);
      if (joined) add(actions, el("span", statusLabel(joined.status), "vxch-status " + statusClass(joined.status)));
      else {
        button(actions, "Participer", () => applyChallenge(c.id), "primary");
      }
    }
    return item;
  }

  function renderOverview(page) {
    renderStats(page);
    if (state.shops.length && !state.eligibleShops.length) {
      note(page, "Boutique non éligible pour le moment", "La création d'un défi exige une boutique VAlex approuvée, active et non démo.", true);
    }
    renderTikTokNotice(page);
    const layout = add(page, el("div", null, "vxch-layout"));
    const left = add(layout, el("div"));
    const right = add(layout, el("div"));
    const own = card(left, "Mes campagnes", "Les brouillons ne réservent aucun fonds. La réservation intervient uniquement à la publication.");
    if (state.ownChallenges.length) {
      const list = add(own, el("div", null, "vxch-list"));
      state.ownChallenges.slice(0, 4).forEach(c => campaignItem(list, c, { owner: true }));
      button(own, "Voir toutes mes campagnes", () => go("campagnes"), "soft");
    } else {
      empty(own, "Aucune campagne créée", state.eligibleShops.length ? "Créez votre première campagne pour promouvoir un produit VAlex." : "Une boutique approuvée et active est nécessaire pour créer un défi.");
      if (state.eligibleShops.length) button(own, "Créer un défi", () => go("creer"), "gold");
    }
    const discover = card(right, "Trouver une mission", "Parcourez les campagnes ouvertes et candidatez. La vérification du compte TikTok et des résultats est effectuée manuellement par l’administration VAlex.");
    add(discover, el("div", "Campagnes ouvertes disponibles : " + state.openChallenges.length, "vxch-muted"));
    button(discover, "Découvrir les défis", () => go("decouvrir"), "primary");
    const parts = card(right, "Mes participations", "Suivez vos soumissions et les statuts retournés par VAlex.");
    add(parts, el("div", "Participations enregistrées : " + state.myParticipations.length, "vxch-muted"));
    button(parts, "Consulter mes participations", () => go("participations"), "soft");
    const wallet = card(right, "Portefeuille VAlex", "Les récompenses confirmées sont créditées dans le portefeuille VAlex existant. Aucun portefeuille parallèle n'est créé.");
    anchor(wallet, "Ouvrir mon portefeuille", "#/portefeuille", "vxch-btn gold");
  }

  function renderCampaigns(page) {
    const own = state.ownChallenges;
    if (!state.shops.length) {
      empty(page, "Aucune boutique associée", "Vous devez disposer d'une boutique VAlex pour gérer des campagnes.");
      anchor(page, "Découvrir VAlex vendeur", "#/devenir-vendeur", "vxch-btn primary");
      return;
    }
    if (!own.length) {
      empty(page, "Aucune campagne", "Vos brouillons et campagnes publiées apparaîtront ici.");
      if (state.eligibleShops.length) button(page, "Créer un défi", () => go("creer"), "gold");
      return;
    }
    const filters = add(page, el("div", null, "vxch-meta"));
    const statuses = ["Toutes", "draft", "open", "closed", "cancelled"];
    let active = "Toutes";
    const list = add(page, el("div", null, "vxch-list"));
    const paint = () => {
      list.replaceChildren();
      const rows = active === "Toutes" ? own : own.filter(c => c.status === active);
      if (!rows.length) empty(list, "Aucun résultat", "Aucune campagne ne correspond à ce filtre.");
      rows.forEach(c => campaignItem(list, c, { owner: true }));
    };
    statuses.forEach(s => {
      const b = button(filters, s === "Toutes" ? s : statusLabel(s), () => {
        active = s;
        filters.querySelectorAll("button").forEach(x => x.classList.remove("gold"));
        b.classList.add("gold");
        paint();
      }, s === active ? "gold" : "soft");
    });
    paint();
  }

  function renderDiscover(page) {
    renderTikTokNotice(page);
    add(page, el("p", "Les participations sont enregistrées par VAlex. Les places disponibles sont contrôlées au moment de la candidature.", "vxch-muted"));
    if (!state.openChallenges.length) {
      empty(page, "Aucun défi ouvert", "De nouvelles campagnes apparaîtront ici lorsqu'une boutique les publiera.");
      return;
    }
    const list = add(page, el("div", null, "vxch-list"));
    state.openChallenges.forEach(c => campaignItem(list, c, { creator: true }));
  }

  async function publishChallenge(id) {
    const client = DB();
    if (!client) return toast("Connexion Supabase indisponible.", true);
    if (!confirm("Publier ce défi ? VAlex réservera le budget disponible sur votre portefeuille.")) return;
    try {
      const { data, error } = await client.rpc("challenge_publish", { p_challenge: id });
      if (error) throw error;
      const reserved = data && typeof data === "object" ? data.reserved_cents : null;
      toast(reserved != null ? "Défi publié. Budget réservé : " + money(reserved) : "Défi publié par VAlex.");
      await render();
    } catch (e) { toast("Publication impossible : " + formatError(e), true); }
  }

  async function closeChallenge(id) {
    const client = DB();
    if (!client) return toast("Connexion Supabase indisponible.", true);
    if (!confirm("Clôturer ce défi ? VAlex libérera le budget non utilisé si aucune participation n'est encore en cours de vérification.")) return;
    try {
      const { data, error } = await client.rpc("challenge_close", { p_challenge: id });
      if (error) throw error;
      toast("Défi clôturé. Montant libéré : " + money(data || 0));
      await render();
    } catch (e) { toast("Clôture impossible : " + formatError(e), true); }
  }

  async function applyChallenge(id) {
    const client = DB();
    try {
      const { error } = await client.rpc("challenge_apply", { p_challenge: id });
      if (error) throw error;
      toast("Participation enregistrée. VAlex a confirmé votre place.");
      await render();
    } catch (e) { toast("Participation impossible : " + formatError(e), true); }
  }

  function renderCreate(page) {
    const panel = card(page, "Créer un défi", "Créez d'abord un brouillon. Le budget sera réservé uniquement lorsque vous publierez la campagne.");
    if (!state.eligibleShops.length) {
      empty(panel, "Aucune boutique éligible", "Une boutique doit vous appartenir, être approuvée, active et non démo.");
      if (state.shops.length) add(panel, el("p", "Vérifiez le statut de votre boutique dans votre espace vendeur.", "vxch-muted"));
      else anchor(panel, "Créer ma boutique", "#/devenir-vendeur", "vxch-btn primary");
    } else {
      const form = add(panel, el("form"));
      const grid = add(form, el("div", null, "vxch-form-grid"));
      const field = (parent, labelText, id, type, value, required) => {
        const wrap = add(parent, el("div", null, "vxch-field"));
        add(wrap, el("label", labelText));
        const input = add(wrap, el("input"));
        input.id = id;
        input.type = type;
        input.value = value == null ? "" : String(value);
        input.required = required !== false;
        input.setAttribute("aria-label", labelText);
        return input;
      };
      const shopWrap = add(grid, el("div", null, "vxch-field"));
      add(shopWrap, el("label", "Boutique"));
      const shop = add(shopWrap, el("select"));
      shop.required = true;
      state.eligibleShops.forEach(s => {
        const opt = add(shop, el("option", s.name));
        opt.value = s.id;
      });
      const title = field(grid, "Nom de la campagne", "vxch-title", "text", "", true);
      title.minLength = 5; title.maxLength = 120; title.placeholder = "Ex. Lancement de notre nouvelle collection";
      const reward = field(grid, "Récompense par créateur (HTG)", "vxch-reward", "number", "500", true);
      reward.min = "500"; reward.step = "0.01";
      const count = field(grid, "Nombre maximal de créateurs", "vxch-count", "number", "1", true);
      count.min = "1"; count.max = "20"; count.step = "1";
      const minViews = field(grid, "Vues minimales", "vxch-min-views", "number", "1000", true);
      minViews.min = "0"; minViews.step = "1";
      const targetViews = field(grid, "Objectif de vues", "vxch-target-views", "number", "5000", true);
      targetViews.min = "0"; targetViews.step = "1";
      const deadline = field(grid, "Date limite de candidature", "vxch-deadline", "datetime-local", dateTimeLocal(Date.now() + 7 * 86400000), true);
      deadline.min = dateTimeLocal(Date.now() + 3 * 86400000);
      const productWrap = add(grid, el("div", null, "vxch-field"));
      add(productWrap, el("label", "Produit de votre boutique (facultatif)"));
      const product = add(productWrap, el("select"));
      const products = state.products;
      const loadShopProducts = () => {
        product.replaceChildren();
        const none = add(product, el("option", "Campagne sans produit lié"));
        none.value = "";
        products.filter(x=>x.shop_id===shop.value).forEach(x => {
          const opt = add(product, el("option", x.title));
          opt.value = x.id;
        });
      };
      shop.addEventListener("change", loadShopProducts);
      loadShopProducts();
      const briefWrap = add(form, el("div", null, "vxch-field"));
      add(briefWrap, el("label", "Brief et consignes de création"));
      const brief = add(briefWrap, el("textarea"));
      brief.required = true; brief.minLength = 20; brief.maxLength = 4000;
      brief.placeholder = "Décrivez le produit, le message à communiquer, les éléments obligatoires et les règles de publication.";
      const estimate = add(form, el("div", null, "vxch-estimate"));
      const updateEstimate = () => {
        const amount = Math.max(0, Math.round(Number(reward.value || 0) * 100));
        const creators = Math.max(1, Math.min(20, Number(count.value || 1)));
        const fee = Math.floor(amount * 1000 / 10000);
        estimate.replaceChildren();
        const rows = [
          ["Récompense par créateur", money(amount)],
          ["Frais VAlex (10 %)", money(fee)],
          ["Réservation estimée pour " + creators + " créateur(s)", money((amount + fee) * creators)]
        ];
        rows.forEach((r, i) => {
          const row = add(estimate, el("div", null, "vxch-estimate-row"));
          add(row, el("span", r[0]));
          add(row, el("strong", r[1]));
          if (i === 2) row.style.borderTop = "1px solid #e4ddce";
        });
        add(estimate, el("p", "Estimation indicative. Le montant exact et la réservation sont calculés et confirmés par le serveur lors de la publication.", "vxch-hint"));
      };
      [reward, count].forEach(x => x.addEventListener("input", updateEstimate));
      updateEstimate();
      note(form, "Règles de la campagne", "Minimum actuel : 500 HTG par créateur, maximum 20 créateurs. La vidéo doit rester publique pendant la durée définie par VAlex (7 jours par défaut) et respecter les conditions de la campagne.");
      const actions = add(form, el("div", null, "vxch-actions"));
      const submit = add(actions, el("button", "Enregistrer le brouillon", "vxch-btn primary"));
      submit.type = "submit";
      form.onsubmit=async e=>{
        e.preventDefault();
        submit.disabled = true;
        try {
          const rewardCents = Math.round(Number(reward.value) * 100);
          const max = Number(count.value);
          const minV = Number(minViews.value);
          const targetV = Number(targetViews.value);
          const dt = new Date(deadline.value);
          if (title.value.trim().length < 5 || title.value.trim().length > 120) throw new Error("Le titre doit contenir entre 5 et 120 caractères.");
          if (brief.value.trim().length < 20 || brief.value.trim().length > 4000) throw new Error("Le brief doit contenir entre 20 et 4 000 caractères.");
          if (!Number.isSafeInteger(rewardCents) || rewardCents < 50000) throw new Error("La récompense minimale est de 500 HTG par créateur.");
          if (!Number.isInteger(max) || max < 1 || max > 20) throw new Error("Choisissez entre 1 et 20 créateurs.");
          if (!Number.isInteger(minV) || minV < 0 || !Number.isInteger(targetV) || targetV < minV) throw new Error("Vérifiez les objectifs de vues.");
          if (!Number.isFinite(dt.getTime()) || dt.getTime() < Date.now() + 3 * 86400000) throw new Error("La date limite doit être dans au moins 3 jours.");
          const { error } = await DB().rpc("challenge_create", {
            p_shop: shop.value, p_title: title.value.trim(), p_brief: brief.value.trim(),
            p_reward_cents: rewardCents, p_max_creators: max, p_min_views: minV,
            p_target_views: targetV, p_deadline: dt.toISOString(), p_product: product.value || null
          });
          if (error) throw error;
          toast("Brouillon créé. Aucun fonds n'a encore été réservé.");
          await render();
          go("campagnes");
        } catch (err) {
          toast("Création impossible : " + formatError(err), true);
          submit.disabled = false;
        }
      };
    }
    const list=card(page,"Défis ouverts","Les campagnes actuellement ouvertes restent accessibles aux créateurs éligibles.");
    if (state.openChallenges.length) {
      const items = add(list, el("div", null, "vxch-list"));
      state.openChallenges.slice(0, 4).forEach(c => campaignItem(items, c, { creator: true }));
    } else empty(list, "Aucun défi ouvert", "Les nouvelles campagnes publiées apparaîtront ici.");
  }

  function renderDetail(page, id) {
    const c = challengeById(id);
    if (!c) {
      empty(page, "Défi introuvable", "Ce défi n'est pas visible avec les autorisations de votre compte ou il n'est plus disponible.");
      button(page, "Retour aux défis", () => go("decouvrir"), "soft");
      return;
    }
    const own = c.seller_id === state.user.id;
    const panel = card(page, c.title, shopName(c) + " · " + productName(c));
    add(panel, el("p", c.brief));
    const kv = add(panel, el("div", null, "vxch-kv"));
    [
      ["Récompense par créateur", money(c.reward_cents)],
      ["Frais VAlex", (Number(c.fee_bps || 0) / 100).toFixed(1) + " %"],
      ["Nombre maximal de créateurs", c.max_creators],
      ["Vues minimales", Number(c.min_views || 0).toLocaleString("fr-HT")],
      ["Objectif de vues", Number(c.target_views || 0).toLocaleString("fr-HT")],
      ["Durée publique minimale", Number(c.min_days_public || 7) + " jours"],
      ["Date limite", date(c.deadline_at)],
      ["Statut", statusLabel(c.status)]
    ].forEach(r => { add(kv, el("span", r[0])); add(kv, el("strong", r[1])); });
    if (own) {
      const stats = state.sellerParticipations.filter(p => p.challenge_id === c.id);
      const counts = {};
      stats.forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; });
      note(panel, "Participations enregistrées", stats.length + " participation(s). Les profils et identifiants TikTok des créateurs ne sont pas exposés par les autorisations de lecture actuelles.");
      Object.keys(counts).forEach(k => add(panel, el("span", statusLabel(k) + " : " + counts[k], "vxch-chip")));
      if (c.status === "draft") button(panel, "Publier et réserver le budget", () => publishChallenge(c.id), "gold");
      if (c.status === "open") button(panel, "Clôturer le défi", () => closeChallenge(c.id), "soft");
      add(panel, el("p", "Budget réservé : " + money(c.reserved_cents) + " · Montant payé : " + money(c.paid_cents), "vxch-muted"));
    } else {
      const joined = myParticipation(c.id);
      if (joined) note(panel, "Votre participation", statusLabel(joined.status) + ". Consultez « Mes participations » pour suivre votre vidéo.");
      else if (c.status === "open" && new Date(c.deadline_at).getTime() > Date.now()) {
        renderTikTokNotice(panel);
        button(panel, "Participer à ce défi", () => applyChallenge(c.id), "gold");
      }
    }
    button(page, "Retour", () => go(own ? "campagnes" : "decouvrir"), "soft");
  }

  async function submitVideo(participation, url, paidPartnership, submitButton) {
    if (!/^https:\/\/(www\.|vm\.)?tiktok\.com\/.+\/video\/[0-9]{10,25}/i.test(url)) {
      toast("Collez l'URL d'une vidéo TikTok publique contenant /video/ID.", true);
      return;
    }
    if (!paidPartnership) {
      toast("Confirmez la déclaration de partenariat rémunéré sur TikTok.", true);
      return;
    }
    submitButton.disabled = true;
    try {
      const { error } = await DB().rpc("challenge_submit", {
        p_participation: participation.id, p_video_url: url, p_paid_partnership: true
      });
      if (error) throw error;
      toast("Lien vidéo soumis à VAlex.");
      await render();
    } catch (e) {
      toast("Soumission impossible : " + formatError(e), true);
      submitButton.disabled = false;
    }
  }

  function participationItem(parent, p) {
    const c = challengeById(p.challenge_id);
    const item = add(parent, el("article", null, "vxch-item"));
    const title = c ? c.title : "Défi #" + String(p.challenge_id).slice(0, 8);
    add(item, el("h3", title));
    add(item, el("div", c ? shopName(c) : "Les détails de cette campagne ne sont plus exposés à votre compte.", "vxch-muted"));
    add(item, el("div", statusLabel(p.status), "vxch-status " + statusClass(p.status)));
    if (p.video_url) {
      const a = add(item, el("a", "Ouvrir la vidéo soumise", "vxch-btn soft"));
      a.href = p.video_url; a.target = "_blank"; a.rel = "noopener noreferrer";
    }
    if (p.review_note) add(item, el("p", p.review_note, "vxch-muted"));
    if (p.views_checked_at) add(item, el("p", "Dernier contrôle enregistré : " + date(p.views_checked_at) + " · vues : " + Number(p.views_latest || 0).toLocaleString("fr-HT"), "vxch-muted"));
    if ((p.status === "accepted" || p.status === "submitted") && c) {
      const form = add(item, el("form"));
      const wrap = add(form, el("div", null, "vxch-field"));
      add(wrap, el("label", "Lien de votre vidéo TikTok"));
      const url = add(wrap, el("input"));
      url.type = "url"; url.required = true; url.placeholder = "https://www.tiktok.com/@compte/video/...";
      const label = add(form, el("label", null, "vxch-checkbox"));
      const check = add(label, el("input")); check.type = "checkbox"; check.required = true;
      add(label, el("span", "Je confirme avoir activé la déclaration de partenariat rémunéré sur TikTok."));
      const submit = add(form, el("button", "Soumettre ma vidéo", "vxch-btn gold"));
      submit.type = "submit";
      form.addEventListener("submit", e => {
        e.preventDefault();
        submitVideo(p, url.value.trim(), check.checked, submit);
      });
    }
    if (p.status === "submitted" || p.status === "verified") {
      note(item, "Contrôle manuel VAlex", "Votre vidéo est dans la file de vérification de l’administration. Le paiement ne sera déclenché qu’après validation des critères et de la durée de visibilité.", false);
    }
    if (p.status === "paid") anchor(item, "Consulter mon portefeuille", "#/portefeuille", "vxch-btn gold");
    return item;
  }

  function renderParticipations(page) {
    const panel = card(page, "Mes participations", "Vos candidatures et soumissions réelles, lues depuis VAlex.");
    if (!state.myParticipations.length) {
      empty(panel, "Aucune participation", "Lorsque vous rejoindrez un défi, son suivi apparaîtra ici.");
      button(panel, "Découvrir les défis", () => go("decouvrir"), "gold");
      return;
    }
    const list = add(panel, el("div", null, "vxch-list"));
    state.myParticipations.forEach(p => participationItem(list, p));
    const wallet = card(page, "Récompenses", "Les montants payés sont crédités dans le portefeuille VAlex après confirmation serveur.");
    anchor(wallet, "Ouvrir mon portefeuille", "#/portefeuille", "vxch-btn gold");
  }


  function renderAdmin(page) {
    const panel = card(page, "Contrôle manuel des participations", "Chaque décision est journalisée. La rémunération est exécutée par le registre financier VAlex après les vérifications requises.");
    note(panel, "Procédure obligatoire", "Ouvrez le lien TikTok, vérifiez que la vidéo est publique, que le compte correspond au créateur, notez les vues visibles et contrôlez la date de publication. La première validation lance la période minimale de visibilité ; une nouvelle vérification après cette période peut déclencher le paiement.");
    if (!state.adminQueue.length) { empty(panel, "Aucune vidéo à contrôler", "Les soumissions en attente apparaîtront ici."); return; }
    state.adminQueue.forEach(p => {
      const item = add(panel, el("article", null, "vxch-item"));
      add(item, el("h3", p.challenge_title || "Défi VAlex"));
      add(item, el("div", (p.creator_name || "Créateur") + (p.creator_username ? " · @" + p.creator_username : ""), "vxch-muted"));
      add(item, el("div", statusLabel(p.status) + " · soumis le " + date(p.created_at), "vxch-status " + statusClass(p.status)));
      if (p.video_url) { const a = add(item, el("a", "Ouvrir la vidéo TikTok", "vxch-btn soft")); a.href=p.video_url; a.target="_blank"; a.rel="noopener noreferrer"; }
      add(item, el("p", "Objectif : " + Number(p.target_views||0).toLocaleString("fr-HT") + " vues · maintien public : " + Number(p.min_days_public||0) + " jours · vues précédentes : " + Number(p.views_latest||0).toLocaleString("fr-HT"), "vxch-muted"));
      if (p.review_note) add(item, el("p", "Note précédente : " + p.review_note, "vxch-muted"));
      button(item, "Refuser cette participation", async () => {
        const reason = prompt("Motif précis du refus (5 à 500 caractères) :");
        if (reason === null) return;
        if (reason.trim().length < 5) return toast("Le motif doit contenir au moins 5 caractères.", true);
        if (!confirm("Confirmer le refus définitif de cette participation ? Aucun paiement ne sera effectué.")) return;
        try {
          const { error } = await DB().rpc("admin_challenge_reject", { p_participation: p.participation_id, p_note: reason.trim() });
          if (error) throw error;
          toast("Participation refusée et décision journalisée.");
          await render();
        } catch (err) { toast("Refus non enregistré : " + formatError(err), true); }
      }, "danger");
      const form=add(item,el("form")), grid=add(form,el("div",null,"vxch-form-grid"));
      const field=(parent,labelText,type,value)=>{const w=add(parent,el("div",null,"vxch-field"));add(w,el("label",labelText));const x=add(w,el("input"));x.type=type;x.value=value==null?"":String(value);if(type==="number"){x.min="0";x.step="1";x.required=true;}return x;};
      const views=field(grid,"Nombre de vues constaté","number",p.views_latest||"");
      const published=field(grid,"Date de publication","datetime-local",p.video_published_at?dateTimeLocal(p.video_published_at):"");
      published.required=true;
      const pubLabel=add(form,el("label",null,"vxch-checkbox")), isPublic=add(pubLabel,el("input"));isPublic.type="checkbox";add(pubLabel,el("span","La vidéo est publique et accessible sans restriction."));
      const ownerLabel=add(form,el("label",null,"vxch-checkbox")), owner=add(ownerLabel,el("input"));owner.type="checkbox";add(ownerLabel,el("span","J’ai vérifié que le compte et la vidéo appartiennent bien au créateur candidat."));
      const noteWrap=add(form,el("div",null,"vxch-field"));add(noteWrap,el("label","Note d’administration (facultative)"));const noteInput=add(noteWrap,el("textarea"));noteInput.maxLength=500;noteInput.placeholder="Éléments contrôlés, motif de réserve ou précision…";
      const submit=add(form,el("button","Enregistrer le contrôle","vxch-btn gold"));submit.type="submit";
      form.addEventListener("submit",async e=>{e.preventDefault();const count=Number(views.value);if(!Number.isSafeInteger(count)||count<0)return toast("Nombre de vues invalide.",true);if(!published.value)return toast("Renseignez la date de publication vérifiée.",true);if(!owner.checked&&!confirm("La propriété du compte n’est pas confirmée. La participation sera placée en litige et aucun paiement ne sera effectué. Continuer ?"))return;submit.disabled=true;
        try{const {data,error}=await DB().rpc("admin_challenge_review",{p_participation:p.participation_id,p_views:count,p_is_public:isPublic.checked,p_published_at:published.value?new Date(published.value).toISOString():null,p_owner_matches:owner.checked,p_note:noteInput.value.trim()||null});if(error)throw error;toast("Contrôle enregistré : "+((data&&data.status)||"ok"));await render();}
        catch(err){toast("Contrôle non enregistré : "+formatError(err),true);submit.disabled=false;}
      });
    });
  }

  async function render() {
    const host = ROOT();
    if (!host) return;
    const seq = ++state.renderSeq;
    host.replaceChildren();
    const client = DB();
    if (!client) {
      const shell = add(host, el("section", null, "vxch"));
      note(shell, "Connexion indisponible", "Le client VAlex n'est pas prêt. Actualisez la page et réessayez.", true);
      return;
    }
    const loading = add(host, el("section", null, "vxch"));
    const hero = add(loading, el("div", null, "vxch-hero"));
    const heroCopy = add(hero, el("div"));
    add(heroCopy, el("div", "VALEX · CRÉATEURS & BOUTIQUES", "vxch-eyebrow"));
    add(heroCopy, el("h1", "Défis d’influenceur"));
    add(heroCopy, el("div", null, "vxch-skeleton"));
    try {
      const { data, error } = await client.auth.getUser();
      if (error) throw error;
      const user = data && data.user;
      if (seq !== state.renderSeq || !isChallengeRoute()) return;
      if (!user) {
        host.replaceChildren();
        renderLogin(host);
        return;
      }
      state.user = user;
      await loadData(client, user);
      if (seq !== state.renderSeq || !isChallengeRoute()) return;
      host.replaceChildren();
      const route = readRoute();
      const shell = renderShell(host, route.page);
      const page = add(shell, el("div", null, "vxch-content"));
      document.title = "Défis d’influenceur | VAlex Boutique";
      if (route.page === "overview") renderOverview(page);
      else if (route.page === "campagnes") renderCampaigns(page);
      else if (route.page === "creer") renderCreate(page);
      else if (route.page === "decouvrir") renderDiscover(page);
      else if (route.page === "participations") renderParticipations(page);
      else if (route.page === "administration" && state.isAdmin) renderAdmin(page);
      else if (route.page === "administration") empty(page, "Accès réservé", "Cette section est réservée aux administrateurs VAlex avec vérification MFA.");
      else if (route.page === "detail") renderDetail(page, route.id);
      else {
        empty(page, "Page introuvable", "Cette page des Défis d’influenceur n'existe pas.");
        button(page, "Retour au tableau de bord", () => go("overview"), "primary");
      }
    } catch (e) {
      if (seq !== state.renderSeq || !isChallengeRoute()) return;
      host.replaceChildren();
      const shell = add(host, el("section", null, "vxch"));
      note(shell, "Chargement impossible", formatError(e), true);
      button(shell, "Réessayer", () => render(), "primary");
    }
  }

  function accountLink() {
    const root = ROOT();
    const menu = root && root.querySelector(".lcard");
    if (!menu || menu.querySelector('a[href="' + BASE + '"]')) return;
    const a = el("a", null, "lrow");
    a.href = BASE;
    add(a, el("span", "◆", "valex-program-icon"));
    const text = add(a, el("span", null));
    add(text, el("strong", "Défis d’influenceur"));
    add(text, el("em", "Campagnes, participations et récompenses"));
    add(a, el("span", "›"));
    menu.appendChild(a);
  }

  function protectMainRouter() {
    /* Le routeur principal utilise V.home comme fallback pour toute route inconnue.
       On neutralise uniquement ce fallback sur les routes de ce module. */
    try {
      if (typeof V !== "undefined" && V && typeof V.home === "function" && !V.__vxChallengeHomeGuard) {
        const originalHome = V.home;
        V.home = function () {
          if (isChallengeRoute()) return Promise.resolve();
          return originalHome.apply(this, arguments);
        };
        V.__vxChallengeHomeGuard = true;
      }
    } catch (_) {}
  }

  if (!document.getElementById("vxch-style")) {
    const style = document.createElement("style");
    style.id = "vxch-style";
    style.textContent = css;
    document.head.appendChild(style);
  }
  protectMainRouter();
  window.addEventListener("hashchange", () => {
    if (isChallengeRoute()) render();
    else if ((location.hash || "").startsWith("#/compte")) setTimeout(accountLink, 180);
  });
  const root = ROOT();
  if (root) new MutationObserver(() => {
    if ((location.hash || "").startsWith("#/compte")) accountLink();
  }).observe(root, { childList: true, subtree: true });
  if (isChallengeRoute()) render();
  else if ((location.hash || "").startsWith("#/compte")) setTimeout(accountLink, 300);
})();