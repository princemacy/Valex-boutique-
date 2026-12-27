'use strict';
const SB = 'https://amigpgmtbyfobbcjlave.supabase.co', KEY = 'sb_publishable_OVLKYU3-9c-t_3UwY92UzQ_kxd1Z63Q';
const $ = (s) => document.querySelector(s);
// Tout ce qui vient des visiteurs est échappé avant affichage.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const NAMES = { home: 'Accueil', product: 'Fiche produit', catalogue: 'Catalogue', search: 'Recherche', discover: 'Explorer', shop: 'Boutique',
  cart: 'Panier', checkout: 'Commande', payment: 'Paiement', order_done: 'Merci (commandé)', account: 'Compte', messages: 'Messages', video: 'Vidéos',
  favorites: 'Favoris', become_seller: 'Devenir vendeur', assistant: 'Assistant', support: 'Assistance', help: 'Aide', orders: 'Mes commandes',
  order_view: 'Suivi commande', addresses: 'Adresses', wallet: 'Portefeuille', seller_dashboard: 'Espace vendeur', page_404: 'Page 404', other: 'Page inconnue' };
const name = (r) => NAMES[r] || r || '?';
const PB = { dead: 'Bouton sans effet (probable)', rage: 'Clics d’énervement', error: 'Erreur du site', api_error: 'Erreur du serveur', notfound: 'Page 404' };
const dur = (s) => s >= 60 ? Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s' : Math.round(s || 0) + ' s';
const hm = (d) => new Date(d).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const channel = (p) => ['TikTok', 'WhatsApp', 'Facebook', 'Instagram'].includes(p.browser) ? 'Dans l’appli ' + p.browser : p.mode === 'installee' ? 'Appli VAlex installée' : 'Navigateur ' + (p.browser || '?');
// L'intention se déduit des actes, pas de l'appareil. C'est une estimation.
function intent(p) {
  const r = p.routes || [];
  if (p.step === 5) return ['Acheteur', 'ok', 'a terminé une commande'];
  if (p.step === 4) return ['Voulait payer', 'hot', 'a ouvert la commande sans finir'];
  if (p.step === 3) return ['Hésite à acheter', 'hot', 'a ouvert le panier'];
  if (r.includes('become_seller')) return ['Veut vendre', 'ok', 'a ouvert « Devenir vendeur »'];
  if (r.includes('seller_dashboard')) return ['Vendeur', 'ok', 'gère sa boutique'];
  if (r.includes('support') || r.includes('help')) return ['A un problème', 'hot', 'a cherché de l’aide'];
  if (p.search) return ['Cherche « ' + p.search + ' »', '', 'a utilisé la recherche'];
  if (p.step === 2) return ['Compare des produits', '', 'a regardé des fiches'];
  if (r.includes('video')) return ['Découvre', '', 'regarde les vidéos'];
  if (p.pages <= 1 && p.seconds < 10) return ['Reparti aussitôt', 'hot', 'moins de 10 secondes'];
  return ['Visite simple', '', 'pas encore de signe clair'];
}
function report(d) {
  const f = d.funnel, out = [];
  if (!d.visitors) return ['Pas encore assez de visites pour faire un rapport.'];
  const steps = [['venus → produit', f.visit, f.product, 'Mets les produits les plus demandés tout en haut de l’accueil.'],
    ['produit → panier', f.product, f.cart, 'Vérifie photos, prix et frais de livraison sur les fiches.'],
    ['panier → commande', f.cart, f.payment, 'Raccourcis le panier et affiche le total avec la livraison.'],
    ['commande → achat', f.payment, f.order, 'Teste toi-même le paiement sur un petit téléphone.']]
    .filter((s) => s[1] > 0).sort((a, b) => a[2] / a[1] - b[2] / b[1]);
  if (steps[0]) out.push(`Plus grosse perte : ${steps[0][0]} (${steps[0][1] - steps[0][2]} personnes). ${steps[0][3]}`);
  const pb = d.problems[0];
  if (pb) out.push(`À réparer d’abord : ${PB[pb.event]} sur ${name(pb.route)}${pb.detail ? ' (« ' + pb.detail + ' »)' : ''}, ${pb.n} fois.`);
  const best = [...d.sources].sort((a, b) => b.orders - a.orders || b.n - a.n)[0];
  if (best) out.push(`Meilleure provenance : ${best.name}, ${best.n} visiteurs et ${best.orders} commandes.`);
  const exit = [...d.pages].sort((a, b) => b.exits - a.exits)[0];
  if (exit) out.push(`Page où l’on part le plus : ${name(exit.name)} (${exit.exits} départs).`);
  return out;
}
function demo() {
  const now = Date.now(), at = (m) => new Date(now - m * 60000).toISOString();
  const person = (id, nm, brand, model, os, browser, city, source, step, routes, pages, seconds, clicks, problems, extra) => ({ visitor_id: id, name: nm, brand, model, os, browser, city, region: '', country: 'HT', source, step, routes, pages, seconds, clicks, problems,
    last_seen: at(3), screen: '384x854', lang: 'fr-FR', net: '3g', mode: 'navigateur', returning: false, landing: 'home', exit: routes.at(-1), ...extra });
  return { online: 7, visitors: 214, no_consent_hits: 63, funnel: { visit: 214, product: 128, cart: 41, payment: 19, order: 6 },
    sources: [{ name: 'tiktok', n: 92, orders: 1 }, { name: 'whatsapp', n: 57, orders: 4 }, { name: 'direct', n: 38, orders: 1 }, { name: 'facebook.com', n: 18, orders: 0 }, { name: 'google.com', n: 9, orders: 0 }],
    pages: [['home', 214, 18, 62, 40, 1], ['product', 128, 41, 55, 33, 3], ['search', 66, 22, 40, 9, 0], ['video', 58, 95, 0, 14, 2], ['cart', 41, 37, 80, 22, 9], ['checkout', 19, 71, 60, 11, 6], ['page_404', 4, 2, 0, 3, 4]]
      .map(([name, views, seconds, scroll, exits, problems]) => ({ name, views, seconds, scroll, exits, problems })),
    problems: [{ event: 'dead', route: 'cart', detail: 'Commander', n: 9, people: 6, last_seen: at(12) }, { event: 'api_error', route: 'checkout', detail: '500 /rest/v1/rpc/place_order', n: 4, people: 3, last_seen: at(50) },
      { event: 'notfound', route: 'page_404', detail: '/promo-noel', n: 4, people: 4, last_seen: at(90) }, { event: 'rage', route: 'product', detail: 'Ajouter', n: 3, people: 2, last_seen: at(31) }],
    bots: [{ actor: 'search_bot', name: 'Google', n: 34 }, { actor: 'ai', name: 'ChatGPT (OpenAI)', n: 12 }, { actor: 'preview', name: 'Aperçu de lien', n: 8 }, { actor: 'ai', name: 'Claude (Anthropic)', n: 3 }, { actor: 'suspect', name: 'Signature vide ou anormale', n: 2 }],
    people: [person('a', 'Anonyme', 'Samsung', 'SM-A155F', 'Android', 'TikTok', 'Cap-Haïtien', 'tiktok', 3, ['home', 'search', 'product', 'cart'], 4, 312, 11, 2, { search: 'biberon' }),
      person('b', 'Nadia (exemple)', 'Apple iPhone', null, 'iOS', 'Safari', 'Port-au-Prince', 'whatsapp', 5, ['home', 'product', 'cart', 'checkout', 'order_done'], 7, 486, 19, 0, { returning: true, net: '4g' }),
      person('c', 'Anonyme', null, null, 'Linux', 'Firefox', 'Montréal', 'google.com', 1, ['home'], 1, 4, 0, 0, { country: 'CA', screen: '1920x1080' }),
      person('d', 'Anonyme', 'Tecno', 'TECNO KI5', 'Android', 'Chrome', 'Limbé', 'direct', 2, ['video', 'product'], 3, 145, 6, 1, { mode: 'installee', returning: true })] };
}
const demoPath = (p) => p.routes.flatMap((r, i) => [{ created_at: new Date(Date.now() - (p.routes.length - i) * 60000).toISOString(), event: 'page', route: r, search: r === 'search' ? p.search : null, ip: '190.115.0.0' },
  { created_at: new Date(Date.now() - (p.routes.length - i) * 60000 + 30000).toISOString(), event: 'leave', route: r, duration_ms: Math.round(p.seconds / p.routes.length * 1000), scroll: 50, ip: '190.115.0.0' },
  ...(r === 'cart' && p.problems ? [{ created_at: new Date().toISOString(), event: 'dead', route: r, detail: 'Commander', ip: '190.115.0.0' }] : [])]);

let DATA, tab = 'home', days = 1, live = false, aiText = '';
function token() { try { return JSON.parse(localStorage.getItem('sb-amigpgmtbyfobbcjlave-auth-token')).access_token; } catch (_) { return null; } }
async function call(path, body) {
  const r = await fetch(SB + path, { method: 'POST', headers: { apikey: KEY, authorization: 'Bearer ' + token(), 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || 'Erreur ' + r.status);
  return r.json();
}
const range = () => ({ p_since: new Date(days === 1 ? new Date().setHours(0, 0, 0, 0) : Date.now() - days * 864e5).toISOString(), p_until: new Date(Date.now() + 60000).toISOString() });
async function load() {
  live = location.protocol === 'https:' && !window.VALEX_DEMO;
  aiText = '';
  try {
    if (live && !token()) throw new Error('Connecte-toi d’abord au QG sur ce téléphone, puis reviens ici.');
    DATA = live ? await call('/rest/v1/rpc/admin_qg_trace', range()) : demo();
    render();
  } catch (e) { $('#view').innerHTML = `<div class="card">${esc(e.message)}</div>`; }
}
const bar = (label, value, max, note = '') => `<div class="row"><div><span>${esc(label)} <small>${esc(note)}</small></span><b>${esc(value)}</b></div><div class="bar"><i data-w="${max ? Math.min(100, value / max * 100) : 0}"></i></div></div>`;
const tile = (v, l) => `<div class="tile"><b>${esc(v)}</b><small>${esc(l)}</small></div>`;
const VIEWS = {
  home: () => { const f = DATA.funnel, steps = [['Sont venus', f.visit], ['Ont vu un produit', f.product], ['Ont ouvert le panier', f.cart], ['Ont ouvert la commande', f.payment], ['Ont commandé', f.order]];
    return `<div class="tiles">${tile(DATA.online, 'en ligne')}${tile(DATA.visitors, 'visiteurs suivis')}${tile(f.order, 'ont commandé')}${tile(DATA.no_consent_hits, 'visites sans accord')}</div>
    <h2>Le chemin d’achat</h2><div class="card">${steps.map(([l, v], i) => bar(l, v, f.visit, i && steps[i - 1][1] ? '−' + (steps[i - 1][1] - v) : '')).join('')}</div>
    <h2>D’où ils viennent</h2><div class="card">${DATA.sources.map((s) => bar(s.name, s.n, DATA.sources[0].n, s.orders + ' cmd')).join('')}</div>
    <h2>Robots et IA</h2><div class="card">${DATA.bots.map((b) => bar(b.name, b.n, DATA.bots[0].n, { ai: 'IA', search_bot: 'moteur', preview: 'aperçu', bot: 'robot', suspect: 'suspect' }[b.actor])).join('') || 'Aucun.'}</div>`; },
  people: () => `<h2>Personnes</h2><div class="card">${DATA.people.map((p, i) => { const [label, cls] = intent(p); return `<button class="p" data-i="${i}"><span class="ic">${esc((p.country || '?'))}</span><span class="grow"><b>${esc(p.name)}</b><br><small>${esc([p.brand || p.os, p.city, p.source].filter(Boolean).join(' · '))}<br>${esc(dur(p.seconds))} · ${esc(p.pages)} pages${p.problems ? ' · ⚠ ' + esc(p.problems) : ''}</small></span><span class="tag ${cls}">${esc(label)}</span></button>`; }).join('') || 'Personne pour le moment.'}</div>`,
  pages: () => { const max = Math.max(1, ...DATA.pages.map((p) => p.views));
    return `<h2>Pages les plus vues</h2><div class="card">${DATA.pages.map((p) => bar(name(p.name), p.views, max) + `<p class="meta">${esc(dur(p.seconds))} en moyenne · lue à ${esc(p.scroll)} % · ${esc(p.exits)} départs${p.problems ? ` · <em>${esc(p.problems)} problèmes</em>` : ''}</p>`).join('')}</div>`; },
  problems: () => `<h2>Ce qui est cassé</h2>${DATA.problems.map((x) => `<div class="card pb"><span class="tag hot">${esc(PB[x.event] || x.event)}</span><b>${esc(name(x.route))}</b><p>${esc(x.detail)}</p><small>${esc(x.n)} fois · ${esc(x.people)} personnes · dernière à ${esc(hm(x.last_seen))}</small></div>`).join('') || '<div class="card">Rien de cassé sur la période.</div>'}`,
  ai: () => `<h2>Rapport</h2><div class="card report">${report(DATA).map((t) => `<p>${esc(t)}</p>`).join('')}</div>
    <button class="go" id="ask">Demander l’analyse de l’IA</button>${aiText ? `<div class="card report">${esc(aiText).replace(/\n/g, '<br>')}</div>` : ''}`,
};
function render() {
  $('#mode').textContent = live ? 'Données réelles' : 'Démo : données inventées';
  $('#view').innerHTML = `<div class="in">${VIEWS[tab]()}</div>`;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.t === tab));
  setTimeout(() => document.querySelectorAll('.bar i').forEach((i) => { i.style.width = i.dataset.w + '%'; }), 30);
}
async function open(p) {
  const rows = live ? await call('/rest/v1/rpc/admin_qg_trace_person', { p_visitor: p.visitor_id }) : demoPath(p);
  const [label, , why] = intent(p), ip = [...rows].reverse().find((r) => r.ip)?.ip;
  const info = [['Intention probable', label + ' : ' + why], ['Venu de', p.source], ['Campagne', p.campaign], ['Arrivé par', channel(p)], ['Appareil', [p.brand, p.model].filter(Boolean).join(' ') || 'Ordinateur ou inconnu'],
    ['Système', p.os], ['Écran', p.screen], ['Langue', p.lang], ['Réseau', p.net], ['Lieu (environ)', [p.city, p.region, p.country].filter(Boolean).join(', ')], ['Adresse IP', ip || 'effacée'],
    ['Déjà venu', p.returning ? 'oui' : 'non'], ['Première page', name(p.landing)], ['Dernière page', name(p.exit)], ['Temps total', dur(p.seconds)], ['Clics', p.clicks]];
  const line = (r) => r.event === 'leave' ? `<small>reste ${esc(dur((r.duration_ms || 0) / 1000))}, descend à ${esc(r.scroll)} %</small>`
    : `${esc(hm(r.created_at))} · <b>${esc(r.event === 'page' ? name(r.route) : r.event === 'click' ? 'Appuie sur « ' + r.detail + ' »' : PB[r.event] + ' : ' + (r.detail || ''))}</b>${r.search ? ' « ' + esc(r.search) + ' »' : ''}${r.item && r.event === 'page' ? ' <small>' + esc(r.item) + '</small>' : ''}`;
  $('#d').innerHTML = `<button class="x">Fermer</button><h2>${esc(p.name)}</h2><dl>${info.filter((i) => i[1] !== null && i[1] !== undefined && i[1] !== '').map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl><h2>Son parcours</h2><ol>${rows.map((r) => `<li class="${PB[r.event] ? 'bad' : r.event}">${line(r)}</li>`).join('')}</ol>`;
  $('#d').showModal(); requestAnimationFrame(() => requestAnimationFrame(() => $('#d').classList.add('on')));
}
const close = () => { $('#d').classList.remove('on'); setTimeout(() => $('#d').close(), 300); };
document.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (e.target === $('#d') || t?.className === 'x') return close();
  if (!t) return;
  if (t.dataset.t) { tab = t.dataset.t; render(); scrollTo(0, 0); }
  if (t.dataset.d) { days = +t.dataset.d; document.querySelectorAll('[data-d]').forEach((b) => b.classList.toggle('on', b === t)); load(); }
  if (t.dataset.i) open(DATA.people[t.dataset.i]).catch((err) => alert(err.message));
  if (t.id === 'ask') {
    if (!live) { aiText = 'Dans la démo, l’IA n’est pas appelée. Sur le site, elle lira les chiffres (sans noms ni adresses IP) et te dira quoi réparer en premier.'; return render(); }
    t.textContent = 'Analyse en cours…'; t.disabled = true;
    try { aiText = (await call('/functions/v1/valex-qg-report', range())).text; } catch (err) { aiText = err.message; }
    render();
  }
});
load();
