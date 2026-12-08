// VAlex QG — centre de commandement transversal.
// Les indicateurs et états sensibles proviennent exclusivement des RPC admin
// existants. Les files de travail ne remontent que des nombres, jamais le contenu
// des dossiers. Aucune action financière n'est déclenchée depuis ce tableau.
const STAFF = ["owner", "admin", "developer", "moderator", "secretary"];
const ADMIN = ["owner", "admin"];

const MODULES = [
  { label: "Finances & grand livre", desc: "Comptes, soldes, réserves et écritures", href: "#/finances", roles: ADMIN, tag: "Finance" },
  { label: "Remboursements", desc: "Demandes, décisions et justificatifs", href: "#/remboursements", roles: ADMIN, tag: "Paiements" },
  { label: "Litiges", desc: "Prise en charge et décisions documentées", href: "#/litiges", roles: ["owner", "admin", "moderator", "secretary"], tag: "Opérations" },
  { label: "Modération des médias", desc: "Photos, vidéos et documents", href: "#/moderation", roles: ["owner", "admin", "moderator"], tag: "Modération" },
  { label: "Campagnes publicitaires", desc: "Validation des campagnes payées", href: "#/publicites-equipe", roles: ["owner", "admin", "moderator"], tag: "Publicité" },
  { label: "Assistance de l'équipe", desc: "Tickets, affectations et réponses", href: "#/assistance-equipe", roles: ["owner", "admin", "moderator", "secretary"], tag: "Support" },
];

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}
function fmtInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(n) : "—";
}
function fmtGds(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n / 100) + " GDS";
}
function fmtBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return "—";
  const units = ["o", "Ko", "Mo", "Go", "To"];
  let size = n, i = 0;
  while (size >= 1024 && i < units.length - 1) { size /= 1024; i++; }
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(size) + " " + units[i];
}
function dateLabel(value) {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—";
}
function rpc(name, args = {}) {
  if (!window.sb || typeof window.sb.rpc !== "function") return Promise.resolve({ ok: false, error: "Session indisponible" });
  return window.sb.rpc(name, args).then(({ data, error }) => error ? ({ ok: false, error }) : ({ ok: true, data })).catch(error => ({ ok: false, error }));
}
function cardMetric(label, value, note = "") {
  return '<article class="qgd-metric"><span class="qgd-kicker">' + esc(label) + '</span><strong>' + esc(value) + '</strong>' + (note ? '<small>' + esc(note) + '</small>' : '') + '</article>';
}
function statusLabel(value) {
  const v = String(value || "").toLowerCase();
  if (["ok", "up", "available", "active", "operational", "healthy", "enabled"].includes(v)) return "Opérationnel";
  if (["maintenance", "paused", "degraded", "warning", "limited"].includes(v)) return "À surveiller";
  if (["down", "offline", "disabled", "unavailable", "error"].includes(v)) return "Indisponible";
  return value ? String(value) : "État inconnu";
}
function statusTone(value) {
  const v = String(value || "").toLowerCase();
  if (["ok", "up", "available", "active", "operational", "healthy", "enabled"].includes(v)) return "good";
  if (["down", "offline", "disabled", "unavailable", "error"].includes(v)) return "bad";
  return "warn";
}
function moduleCards(role) {
  return MODULES.filter(m => m.roles.includes(role)).map(m =>
    '<a class="qgd-module" href="' + esc(m.href) + '">' +
      '<span class="qgd-module__tag">' + esc(m.tag) + '</span>' +
      '<strong>' + esc(m.label) + '</strong><span>' + esc(m.desc) + '</span>' +
      '<b>Ouvrir <i aria-hidden="true">↗</i></b></a>'
  ).join("");
}
async function queueCounts(role) {
  const jobs = [
    { global: "VAlexDisputes", method: "loadQueue", opts: { limit: 100 }, label: "Litiges", href: "#/litiges", roles: ["owner", "admin", "moderator", "secretary"] },
    { global: "VAlexModeration", method: "loadQueue", opts: { limit: 100 }, label: "Médias à examiner", href: "#/moderation", roles: ["owner", "admin", "moderator"] },
    { global: "VAlexAdModeration", method: "loadQueue", opts: { limit: 100 }, label: "Campagnes à examiner", href: "#/publicites-equipe", roles: ["owner", "admin", "moderator"] },
    { global: "VAlexSupportStaff", method: "loadTickets", opts: { status: "open", limit: 100 }, label: "Tickets ouverts", href: "#/assistance-equipe", roles: ["owner", "admin", "moderator", "secretary"] },
  ].filter(x => x.roles.includes(role));
  return Promise.all(jobs.map(async job => {
    try {
      const api = window[job.global];
      if (!api || typeof api[job.method] !== "function" || typeof api.loadAccess !== "function") {
        return { ...job, count: null };
      }
      const gate = await api.loadAccess();
      // These modules return [] on query errors; verify their own MFA/role gate first
      // so a denied query is never displayed as a genuine zero-item queue.
      if (!gate || !gate.access || gate.access.ok !== true) return { ...job, count: null };
      const rows = await api[job.method](job.opts);
      return { ...job, count: Array.isArray(rows) ? rows.length : null, capped: Array.isArray(rows) && rows.length >= 100 };
    } catch (_) {
      return { ...job, count: null };
    }
  }));
}
function renderQueues(rows) {
  if (!rows.length) return '<p class="qgd-muted">Aucune file opérationnelle n’est attribuée à ce rôle.</p>';
  return '<div class="qgd-queues">' + rows.map(row =>
    '<a class="qgd-queue" href="' + esc(row.href) + '"><span><b>' + esc(row.label) + '</b><small>' +
      (row.count === null ? "Comptage non disponible ou accès refusé" : row.count === 0 ? "Aucun élément en attente" : row.capped ? "Au moins 100 · lecture plafonnée" : "Dossiers chargés") +
    '</small></span><strong>' + (row.count === null ? "—" : esc(row.capped ? "100+" : fmtInt(row.count))) + '</strong></a>'
  ).join("") + '</div>';
}
async function paintSnapshot(root, role) {
  const refresh = root.querySelector("[data-qgd-refresh]");
  if (refresh) { refresh.disabled = true; refresh.textContent = "Actualisation…"; }
  const metrics = root.querySelector("[data-qgd-metrics]");
  const activity = root.querySelector("[data-qgd-activity]");
  const queues = root.querySelector("[data-qgd-queues]");
  const system = root.querySelector("[data-qgd-system]");
  const isAdmin = ADMIN.includes(role);

  const [stats, serviceStatus, storage, alerts, queueRows] = await Promise.all([
    isAdmin ? rpc("admin_stats", { p_days: 30 }) : Promise.resolve({ ok: false }),
    isAdmin ? rpc("admin_service_status") : Promise.resolve({ ok: false }),
    isAdmin ? rpc("admin_storage_state") : Promise.resolve({ ok: false }),
    isAdmin && window.sb ? window.sb.from("monitor_alerts")
      .select("check_key,severity,title,status,last_seen,occurrences")
      .neq("status", "resolved").order("last_seen", { ascending: false }).limit(6)
      .then(({ data, error }) => error ? ({ ok: false, error }) : ({ ok: true, data: data || [] }))
      .catch(error => ({ ok: false, error })) : Promise.resolve({ ok: false }),
    queueCounts(role),
  ]);

  if (isAdmin && stats.ok && stats.data) {
    const s = stats.data, t = s.totals || {}, f = s.funnel || {};
    metrics.innerHTML = [
      cardMetric("Comptes", fmtInt(t.accounts)),
      cardMetric("Boutiques approuvées", fmtInt(t.shops)),
      cardMetric("Produits publiés", fmtInt(t.products)),
      cardMetric("Commandes", fmtInt(t.orders)),
      cardMetric("Abonnements Pro vendeurs", fmtInt(t.pro_shops)),
      cardMetric("Abonnements Pro acheteurs", fmtInt(t.pro_buyers)),
      cardMetric("Demandes Pro en attente", fmtInt(t.pending_pro)),
    ].join("");
    const series = Array.isArray(s.series) ? s.series : [];
    const volume = series.reduce((sum, day) => sum + (Number(day.r) || 0), 0);
    activity.innerHTML = [
      cardMetric("Visiteurs · 30 jours", fmtInt(f.visitors)),
      cardMetric("Nouveaux comptes", fmtInt(f.accounts)),
      cardMetric("Acheteurs actifs", fmtInt(f.buyers)),
      cardMetric("Nouvelles boutiques", fmtInt(f.sellers)),
      cardMetric("Commandes livrées", fmtInt(f.delivered)),
      cardMetric("Volume des commandes", fmtGds(volume), "Montant des commandes non annulées, pas le revenu net VAlex"),
    ].join("");
  } else if (isAdmin) {
    metrics.innerHTML = '<p class="qgd-muted qgd-wide">Les indicateurs administratifs ne sont pas disponibles pour le moment. Aucune valeur fictive n’est affichée.</p>';
    activity.innerHTML = "";
  } else {
    metrics.innerHTML = '<p class="qgd-muted qgd-wide">Les indicateurs financiers et globaux sont réservés aux rôles propriétaire et administrateur. Vos files opérationnelles restent accessibles selon votre rôle.</p>';
    activity.innerHTML = "";
  }

  queues.innerHTML = renderQueues(queueRows);

  if (isAdmin) {
    const serviceRows = serviceStatus.ok && Array.isArray(serviceStatus.data) ? serviceStatus.data : null;
    const alertRows = alerts.ok && Array.isArray(alerts.data) ? alerts.data : null;
    const storageData = storage.ok && storage.data ? storage.data : null;
    const serviceHtml = serviceRows
      ? (serviceRows.length ? serviceRows.map(row =>
          '<div class="qgd-system-row"><span>' + esc(row.service) + '</span><b class="qgd-state qgd-state--' + statusTone(row.status) + '">' + esc(statusLabel(row.status)) + '</b></div>'
        ).join("") : '<p class="qgd-muted">Aucun service enregistré.</p>')
      : '<p class="qgd-muted">État des services non disponible.</p>';
    const alertHtml = alertRows
      ? (alertRows.length ? alertRows.map(row =>
          '<div class="qgd-system-row"><span><b>' + esc(row.title) + '</b><small>' + esc(row.check_key) + ' · ' + esc(dateLabel(row.last_seen)) + '</small></span><b class="qgd-state qgd-state--' + statusTone(row.severity) + '">' + esc(row.severity) + '</b></div>'
        ).join("") : '<p class="qgd-muted">Aucune alerte active signalée.</p>')
      : '<p class="qgd-muted">Journal de surveillance non disponible.</p>';
    const storageHtml = storageData
      ? '<div class="qgd-storage"><b>' + esc(fmtBytes(storageData.utilise_octets)) + ' utilisés</b><span>' +
          esc(fmtBytes(storageData.limite_octets)) + ' autorisés · ' + esc(String(storageData.pourcent ?? "—")) + ' %</span>' +
          '<div class="qgd-meter"><i style="width:' + Math.max(0, Math.min(100, Number(storageData.pourcent) || 0)) + '%"></i></div></div>'
      : '<p class="qgd-muted">Mesure du stockage non disponible.</p>';
    system.innerHTML =
      '<div class="qgd-system-grid"><section><h4>Services</h4>' + serviceHtml + '</section>' +
      '<section><h4>Stockage</h4>' + storageHtml + '</section>' +
      '<section class="qgd-system-alerts"><h4>Surveillance</h4>' + alertHtml + '</section></div>';
  } else {
    system.innerHTML = '<p class="qgd-muted">Le centre de supervision technique et les paramètres globaux sont réservés au propriétaire et à l’administrateur.</p>';
  }

  if (refresh) { refresh.disabled = false; refresh.textContent = "Actualiser les données"; }
  const stamp = root.querySelector("[data-qgd-updated]");
  if (stamp) stamp.textContent = "Dernière lecture : " + dateLabel(new Date().toISOString());
}

async function mount(body) {
  if (!body || body.dataset.qgdMount || !body.querySelector("#qgevents")) return;
  const Q = window.VAlexQG;
  if (!Q || typeof Q.loadAccess !== "function") return;
  body.dataset.qgdMount = "loading";
  let access;
  try { access = await Q.loadAccess(); }
  catch (_) { body.dataset.qgdMount = "error"; return; }
  if (!access || !access.access || !access.access.ok || !STAFF.includes(access.role)) {
    body.dataset.qgdMount = "blocked";
    return;
  }

  const role = access.role;
  const root = document.createElement("section");
  root.className = "qgd";
  root.id = "qg-command-center";
  root.innerHTML =
    '<header class="qgd-hero"><div><span class="qgd-eyebrow">VALEX · CENTRE DE COMMANDEMENT</span>' +
      '<h2>Vue générale</h2><p>Pilotez les opérations, surveillez la plateforme et accédez aux outils correspondant à votre rôle.</p></div>' +
      '<div class="qgd-hero__meta"><b>' + esc(access.roleLabel || role) + '</b><span>Double vérification : ' + esc(Q.aalLabel(access.aal)) + '</span>' +
      '<button type="button" class="qgd-refresh" data-qgd-refresh>Actualiser les données</button></div></header>' +
    '<section class="qgd-section"><div class="qgd-heading"><div><h3>Indicateurs de la plateforme</h3><p>Données réelles lues depuis le serveur · période d’activité : 30 jours</p></div><span data-qgd-updated></span></div>' +
      '<div class="qgd-metrics" data-qgd-metrics><p class="qgd-muted">Lecture des indicateurs…</p></div>' +
      '<div class="qgd-metrics qgd-activity" data-qgd-activity></div></section>' +
    '<section class="qgd-section"><div class="qgd-heading"><div><h3>Files opérationnelles</h3><p>Comptage des dossiers accessibles à votre rôle, sans exposer le contenu privé.</p></div></div>' +
      '<div data-qgd-queues><p class="qgd-muted">Lecture des files…</p></div></section>' +
    '<section class="qgd-section"><div class="qgd-heading"><div><h3>Modules de gestion</h3><p>Chaque module conserve ses propres contrôles d’accès et validations serveur.</p></div></div>' +
      '<div class="qgd-modules">' + moduleCards(role) + '</div></section>' +
    '<section class="qgd-section"><div class="qgd-heading"><div><h3>État du système</h3><p>Disponibilité des services, capacité de stockage et alertes.</p></div></div>' +
      '<div data-qgd-system><p class="qgd-muted">Lecture de l’état du système…</p></div></section>' +
    '<section class="qgd-section qgd-security"><div class="qgd-heading"><div><h3>Sécurité et équipe</h3><p>Accédez aux contrôles de session, à l’annuaire d’équipe et au journal de sécurité.</p></div></div>' +
      '<div class="qgd-security-links"><button type="button" data-qgd-scroll="#qgmfa">Double vérification</button>' +
      '<button type="button" data-qgd-scroll="#qgstaff">Annuaire de l’équipe</button>' +
      '<button type="button" data-qgd-scroll="#qgevents">Journal de sécurité</button></div></section>';

  body.insertBefore(root, body.firstChild);
  root.querySelector("[data-qgd-refresh]")?.addEventListener("click", () => paintSnapshot(root, role));
  root.querySelectorAll("[data-qgd-scroll]").forEach(button => button.addEventListener("click", () => {
    document.querySelector(button.getAttribute("data-qgd-scroll"))?.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  await paintSnapshot(root, role);
}

function watch() {
  if (location.hash.split("?")[0] !== "#/qg") return;
  const body = document.getElementById("qgbody");
  if (body && body.querySelector("#qgevents")) mount(body);
}
function install() {
  if (!document.querySelector('link[data-qgd-styles]')) {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = "/qg-dashboard.css?v=20261208-qg-hub";
    stylesheet.dataset.qgdStyles = "true";
    document.head.appendChild(stylesheet);
  }
  const view = document.getElementById("view") || document.body;
  if ("MutationObserver" in window) {
    const observer = new MutationObserver(watch);
    observer.observe(view, { childList: true, subtree: true });
  }
  window.addEventListener("hashchange", () => setTimeout(watch, 0));
  watch();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install, { once: true });
else install();
