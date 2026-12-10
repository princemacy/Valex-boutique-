// VAlex QG module: MFA-gated access, security log, and AI security case review.
(() => {
  "use strict";
  const STAFF = new Set(["owner", "admin", "developer", "moderator", "secretary"]);
  const ADMIN = new Set(["owner", "admin"]);
  const ROLE_LABELS = {
    owner: "Propriétaire", admin: "Administrateur", developer: "Développeur",
    moderator: "Modérateur", secretary: "Secrétaire"
  };
  const client = () => {
    if (!window.sb) throw new Error("Connexion VAlex indisponible.");
    return window.sb;
  };
  const fail = (error) => String(error?.message || error || "Erreur inconnue");

  async function currentAal() {
    try {
      const { data, error } = await client().rpc("current_aal");
      if (!error && (data === "aal1" || data === "aal2")) return data;
    } catch (_) {}
    try {
      const { data, error } = await client().auth.mfa.getAuthenticatorAssuranceLevel();
      if (!error && data?.currentLevel) return data.currentLevel;
    } catch (_) {}
    return null;
  }

  async function loadAccess() {
    const sb = client();
    let role = null;
    let aal = await currentAal();
    try {
      const { data, error } = await sb.rpc("current_staff_role");
      if (!error && typeof data === "string") role = data;
    } catch (_) {}
    if (!role) {
      try {
        const { data, error } = await sb.rpc("is_admin");
        if (!error && data === true) role = "admin";
      } catch (_) {}
    }
    const isStaff = STAFF.has(role);
    const isAdmin = ADMIN.has(role);
    let access;
    if (!isStaff) {
      access = { ok: false, title: "Accès refusé", message: "Cette zone est réservée à l'équipe VAlex.", reason: "role_required" };
    } else if (!isAdmin) {
      access = { ok: false, title: "Accès administrateur requis", message: "Votre rôle permet certaines fonctions d'équipe, mais pas l'administration du QG.", reason: "admin_required" };
    } else if (aal !== "aal2") {
      access = { ok: false, title: "Double vérification requise", message: "Confirmez votre session avec votre application d'authentification pour ouvrir le QG.", reason: "mfa_required" };
    } else {
      const { data, error } = await sb.rpc("is_admin");
      access = !error && data === true
        ? { ok: true, title: "Accès confirmé", message: "Session administrateur vérifiée avec double authentification.", reason: null }
        : { ok: false, title: "Vérification refusée", message: "Le serveur n'a pas confirmé les droits administrateur.", reason: "server_denied" };
    }
    return { isStaff, role, roleLabel: ROLE_LABELS[role] || "Équipe", aal, access };
  }

  const aalLabel = (aal) => aal === "aal2" ? "Double vérification active" : aal === "aal1" ? "Session simple" : "Non vérifiée";
  const ROLE_ASSIGNMENT_NOTICE = "Les rôles sont attribués par le propriétaire. Le QG ne permet pas de modifier les rôles depuis cet écran.";

  async function enrollmentState() {
    const sb = client();
    const [aal, factorsResult] = await Promise.all([
      currentAal(),
      sb.auth.mfa.listFactors()
    ]);
    if (factorsResult.error) throw factorsResult.error;
    const factors = (factorsResult.data?.totp || []).map((factor) => ({
      id: factor.id,
      friendlyName: factor.friendly_name || factor.friendlyName || "Application d'authentification",
      status: factor.status
    }));
    return {
      aal,
      factors,
      step: {
        message: aal === "aal2"
          ? "Votre session dispose de la double vérification."
          : "Ajoutez ou vérifiez une application d'authentification pour accéder aux fonctions sensibles du QG."
      }
    };
  }

  async function unenroll(id) {
    const { error } = await client().auth.mfa.unenroll({ factorId: id });
    if (error) throw error;
  }

  function normalizeTotpCode(value) {
    return String(value || "").replace(/\D/g, "").slice(0, 6);
  }

  async function challenge(factorId) {
    const { data, error } = await client().auth.mfa.challenge({ factorId });
    if (error) throw error;
    if (!data?.id) throw new Error("Défi MFA introuvable.");
    return data.id;
  }

  async function verify({ factorId, challengeId, code }) {
    const { data, error } = await client().auth.mfa.verify({ factorId, challengeId, code: normalizeTotpCode(code) });
    if (error) throw error;
    return data;
  }

  async function startEnrollment(friendlyName) {
    const { data, error } = await client().auth.mfa.enroll({ factorType: "totp", friendlyName });
    if (error) throw error;
    const qr = String(data?.totp?.qr_code || "");
    const qrSvg = /^data:image\/(svg\+xml|png);/i.test(qr)
      ? '<img alt="QR code de double vérification" src="' + qr.replace(/"/g, "&quot;") + '">'
      : "";
    return { factorId: data.id, secret: data?.totp?.secret || "", qrSvg };
  }

  async function loadStaff() {
    const { data, error } = await client().rpc("admin_list_users2");
    if (error) return [];
    return (Array.isArray(data) ? data : [])
      .filter((user) => STAFF.has(String(user.role || "")))
      .map((user) => ({
        name: [user.first_name, user.last_name].filter(Boolean).join(" ").trim() || user.email || "Compte",
        roleLabel: ROLE_LABELS[user.role] || String(user.role || "Équipe"),
        blocked: Boolean(user.is_blocked)
      }));
  }

  const EVENT_LABELS = {
    security_threshold_suspension: "Suspension temporaire déclenchée par la sécurité IA",
    security_assessment_recorded: "Évaluation de sécurité enregistrée",
    role_mismatch_blocked: "Accès refusé : rôle de conversation incorrect",
    assistant_history_persist_failed: "Historique IA non enregistré",
    request_failed: "Échec d'une requête IA",
    request_completed: "Requête IA terminée",
    security_assessment_persist_failed: "Évaluation de sécurité non enregistrée"
  };
  async function loadEvents({ limit = 100 } = {}) {
    const size = Math.min(Math.max(Number(limit) || 100, 1), 200);
    const { data, error } = await client().from("ai_guard_events")
      .select("id,created_at,event_code,severity,task,user_id,conversation_id,detail,metadata")
      .order("created_at", { ascending: false }).limit(size);
    if (error) return [];
    return (data || []).map((event) => {
      const severity = ["critical","high","medium","low","info"].includes(event.severity) ? event.severity : "info";
      const meta = event.metadata && typeof event.metadata === "object" ? event.metadata : {};
      return {
        label: EVENT_LABELS[event.event_code] || String(event.event_code || "Événement de sécurité"),
        severity: ["high","medium"].includes(severity) ? "warning" : severity,
        severityLabel: ({critical:"Critique",high:"Élevée",medium:"Moyenne",low:"Faible",info:"Information"})[severity],
        targetType: event.task || "",
        targetId: event.conversation_id || event.user_id || "",
        detail: { message: event.detail || "", ...meta },
        createdAt: event.created_at,
        type: event.event_code || ""
      };
    });
  }

  function filterEvents(events, { severity = "", search = "" } = {}) {
    const needle = String(search || "").trim().toLowerCase();
    return (events || []).filter((event) => {
      if (severity && event.severity !== severity) return false;
      if (!needle) return true;
      return [event.label,event.type,event.targetType,event.targetId,JSON.stringify(event.detail || {})]
        .join(" ").toLowerCase().includes(needle);
    });
  }

  window.VAlexQG = {
    loadAccess, aalLabel, ROLE_ASSIGNMENT_NOTICE, enrollmentState, unenroll,
    normalizeTotpCode, challenge, verify, startEnrollment, loadStaff, loadEvents, filterEvents
  };

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[ch]);
  let reviewLoading = false;
  let panelAttaching = false;

  async function loadSecurityCases(panel) {
    if (reviewLoading || !panel?.isConnected) return;
    reviewLoading = true;
    panel.innerHTML = '<div class="card__b"><p class="t-small">Chargement des dossiers de sécurité…</p></div>';
    try {
      const { data, error } = await client().rpc("admin_ai_security_review_queue", { p_limit: 50 });
      if (error) throw error;
      const cases = Array.isArray(data?.cases) ? data.cases : [];
      if (!cases.length) {
        panel.innerHTML = '<div class="card__h">🛡️ <h3>Vérifications de sécurité IA</h3><span class="badge badge--live" style="margin-left:auto">À jour</span></div><div class="card__b"><p class="t-small">Aucun dossier en attente de vérification.</p></div>';
        return;
      }
      panel.innerHTML =
        '<div class="card__h">🛡️ <h3>Vérifications de sécurité IA</h3><span class="badge badge--warn" style="margin-left:auto">' + cases.length + ' en attente</span><button class="btn btn--ghost btn--sm" id="qgAiRefresh">Actualiser</button></div>' +
        '<div class="card__b"><p class="t-small">Une note de 2/10 ou moins déclenche une suspension temporaire. Seul un administrateur MFA peut rétablir ou bannir le compte après examen.</p>' +
        '<div class="qglist">' + cases.map((item) => {
          const username = [item.first_name,item.last_name].filter(Boolean).join(" ").trim() || item.username || "Compte";
          const evidence = Array.isArray(item.evidence) ? item.evidence : [];
          const protectedAdmin = ["admin","owner"].includes(String(item.role || ""));
          return '<article class="qgrow" style="display:block;padding:14px 0;border-bottom:1px solid var(--line)">' +
            '<div class="qgrow__l"><span><b>' + escapeHtml(username) + '</b><em>' + escapeHtml(item.role || "Utilisateur") + ' · ' + escapeHtml(new Date(item.created_at).toLocaleString("fr-HT")) + '</em></span>' +
            '<span class="badge badge--out">' + escapeHtml(Number(item.score).toFixed(2)) + '/10</span></div>' +
            '<p class="t-small">Confiance : ' + escapeHtml(item.confidence || "non précisée") + (item.account_blocked ? ' · Compte suspendu' : ' · Compte non bloqué') + '</p>' +
            '<p style="margin:10px 0 6px">' + escapeHtml(item.rationale || "Aucune justification fournie.") + '</p>' +
            (evidence.length ? '<ul>' + evidence.map((entry) => '<li>' + escapeHtml(entry) + '</li>').join("") + '</ul>' : '') +
            (item.previously_blocked ? '<p class="t-small">Attention : ce compte était déjà suspendu avant ce dossier. Le rétablir ici ne supprimera pas cette suspension antérieure.</p>' : '') +
            '<div class="qgacts" style="margin-top:10px">' +
            '<button class="btn btn--pri btn--sm" data-ai-review="' + escapeHtml(item.id) + '" data-ai-decision="reinstate">Rétablir</button>' +
            (protectedAdmin ? '' : '<button class="btn btn--ghost btn--sm" data-ai-review="' + escapeHtml(item.id) + '" data-ai-decision="ban">Bannir</button>') +
            '</div></article>';
        }).join("") + '</div></div>';
      const refresh = panel.querySelector("#qgAiRefresh");
      if (refresh) refresh.addEventListener("click", () => { void loadSecurityCases(panel); });
      panel.querySelectorAll("[data-ai-review]").forEach((button) => {
        button.addEventListener("click", async () => {
          const decision = button.getAttribute("data-ai-decision");
          const title = decision === "ban" ? "Bannir définitivement ce compte ?" : "Rétablir ce compte ?";
          if (!window.confirm(title + " Cette décision sera inscrite dans le journal administratif.")) return;
          const note = window.prompt("Motif de la décision (au moins 5 caractères) :");
          if (!note || note.trim().length < 5) {
            window.alert("Un motif d'au moins 5 caractères est obligatoire.");
            return;
          }
          button.disabled = true;
          try {
            const { error } = await client().rpc("admin_review_ai_security_assessment", {
              p_assessment: button.getAttribute("data-ai-review"),
              p_decision: decision,
              p_note: note.trim()
            });
            if (error) throw error;
            window.alert(decision === "ban" ? "Compte banni et décision journalisée." : "Décision de rétablissement enregistrée.");
            await loadSecurityCases(panel);
          } catch (error) {
            button.disabled = false;
            window.alert("Décision refusée : " + fail(error));
          }
        });
      });
    } catch (error) {
      panel.innerHTML = '<div class="card__h">🛡️ <h3>Vérifications de sécurité IA</h3></div><div class="card__b"><p class="t-small">Lecture impossible : ' + escapeHtml(fail(error)) + '</p></div>';
    } finally {
      reviewLoading = false;
    }
  }

  async function attachSecurityPanel() {
    if (window.location.hash !== "#/qg" || panelAttaching) return;
    const body = document.getElementById("qgbody");
    if (!body || document.getElementById("qg-ai-security")) return;
    const anchor = document.getElementById("qgstaff") || document.getElementById("qgevents");
    if (!anchor) return;
    panelAttaching = true;
    try {
      const state = await loadAccess();
      if (!state.access.ok || document.getElementById("qg-ai-security")) return;
      const panel = document.createElement("section");
      panel.className = "card enter";
      panel.id = "qg-ai-security";
      anchor.insertAdjacentElement("afterend", panel);
      await loadSecurityCases(panel);
    } catch (_) {
    } finally {
      panelAttaching = false;
    }
  }

  const observer = new MutationObserver(() => { void attachSecurityPanel(); });
  const startObserver = () => {
    if (document.body) observer.observe(document.body, { childList: true, subtree: true });
    void attachSecurityPanel();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  else startObserver();
  window.addEventListener("hashchange", () => { setTimeout(() => { void attachSecurityPanel(); }, 50); });
})();
