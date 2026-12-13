// VAlex - logique pure du QG securite (p45) : roles, double verification, journal.
// Lecture seule. Aucune attribution de role, aucune decision financiere.
// Le serveur reste seul juge des droits (RLS, is_admin, current_aal).

export const STAFF_ROLES = Object.freeze(["owner", "admin", "secretary", "moderator"]);

export const ROLE_LABELS = Object.freeze({
  owner: "Propriétaire",
  admin: "Administrateur",
  secretary: "Secrétariat",
  moderator: "Modérateur",
});

export const ROLE_ASSIGNMENT_NOTICE =
  "Les rôles sont attribués uniquement par le serveur. Cette page ne permet d'en créer, d'en modifier ni d'en retirer aucun.";

export const SEVERITY_LABELS = Object.freeze({
  critical: "Critique",
  warning: "Avertissement",
  info: "Information",
});

export const EVENT_LABELS = Object.freeze({
  withdrawal_decision: "Décision sur un retrait",
  login_failed: "Échec de connexion",
  mfa_enrolled: "Double vérification activée",
  mfa_removed: "Double vérification retirée",
  role_changed: "Rôle modifié",
});

export function roleLabel(role) {
  return ROLE_LABELS[role] || "";
}

export function isStaffRole(role) {
  return STAFF_ROLES.includes(role);
}

export function aalLabel(aal) {
  if (aal === "aal2") return "Renforcée (double vérification)";
  if (aal === "aal1") return "Simple (mot de passe)";
  return "Inconnue";
}

export function normalizeTotpCode(value) {
  return String(value ?? "").replace(/\D+/g, "").slice(0, 6);
}

export function validateTotpCode(value) {
  const code = normalizeTotpCode(value);
  return code.length === 6
    ? { ok: true, code }
    : { ok: false, error: "Saisissez les 6 chiffres affichés par votre application." };
}

export function assessQgAccess({ role, aal } = {}) {
  if (!isStaffRole(role)) {
    return {
      ok: false,
      reason: "not_staff",
      title: "Accès réservé à l'équipe",
      message: "Votre compte n'a pas de rôle d'équipe. Aucune donnée du QG n'est affichée.",
    };
  }
  if (aal !== "aal2") {
    return {
      ok: false,
      reason: "mfa_required",
      title: "Double vérification requise",
      message:
        "Confirmez un code à 6 chiffres de votre application d'authentification pour ouvrir le QG.",
    };
  }
  return {
    ok: true,
    reason: "ready",
    title: "QG accessible",
    message: "Session renforcée. Les droits réels sont contrôlés par le serveur à chaque action.",
  };
}

export function explainMfaStep({ aal, factors } = {}) {
  const verified = (factors || []).filter((f) => f.status === "verified");
  if (aal === "aal2") return { message: "Cette session est confirmée par la double vérification." };
  if (verified.length) {
    return { message: "Saisissez le code à 6 chiffres de votre application pour renforcer cette session." };
  }
  return { message: "Aucun moyen de vérification. Ajoutez une application d'authentification." };
}

export function mfaErrorMessage(error) {
  const text = String((error && (error.message || error.code)) || "").toLowerCase();
  if (text.includes("invalid") || text.includes("incorrect") || text.includes("mfa_verification_failed")) {
    return "Code refusé. Vérifiez l'heure de votre téléphone puis réessayez.";
  }
  if (text.includes("rate") || text.includes("too many") || text.includes("429")) {
    return "Trop d'essais. Patientez une minute avant de réessayer.";
  }
  if (text.includes("expired")) return "Le défi a expiré. Recommencez.";
  return "Vérification impossible pour le moment. Réessayez.";
}

// L'URL data: du QR vient de Supabase Auth. On ne l'injecte jamais telle quelle
// dans du HTML : seule une image SVG encodee est acceptee, dans une balise <img>.
export function qrImageHtml(dataUrl) {
  const raw = String(dataUrl || "").trim();
  if (!/^data:image\/svg\+xml/i.test(raw)) return "";
  const comma = raw.indexOf(",");
  if (comma < 0) return "";
  const head = raw.slice(0, comma + 1);
  let body = raw.slice(comma + 1);
  if (!/;base64/i.test(head)) {
    try {
      body = decodeURIComponent(body);
    } catch (_) {
      /* deja decode */
    }
    body = encodeURIComponent(body);
  }
  const src = head.replace(/;utf-8/i, "") + body;
  return `<img src="${src.replace(/"/g, "%22").replace(/</g, "%3C")}" alt="Code QR de double vérification">`;
}

function humanize(type) {
  const t = String(type || "").replace(/_/g, " ").trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Évènement";
}

function cleanText(value, max) {
  return String(value ?? "").replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function normalizeSeverity(value) {
  const v = String(value || "").toLowerCase();
  if (v === "critical" || v === "high" || v === "error") return "critical";
  if (v === "warning" || v === "warn" || v === "medium") return "warning";
  return "info";
}

const SECRET_KEY_RE = /(token|secret|password|passcode|key|authorization|cookie|otp|code)/i;

export function normalizeEvent(row) {
  if (!row || typeof row !== "object") return null;
  const type = cleanText(row.event_type ?? row.type ?? row.kind ?? "", 80);
  if (!type) return null;
  const severity = normalizeSeverity(row.severity);
  const rawDetail = row.detail ?? row.metadata ?? {};
  const detail = {};
  if (rawDetail && typeof rawDetail === "object" && !Array.isArray(rawDetail)) {
    for (const [k, v] of Object.entries(rawDetail).slice(0, 8)) {
      if (SECRET_KEY_RE.test(k)) continue;
      if (v === null || typeof v === "object") continue;
      detail[cleanText(k, 40)] = cleanText(v, 120);
    }
  }
  return {
    id: row.id ?? null,
    type,
    label: EVENT_LABELS[type] || humanize(type),
    severity,
    severityLabel: SEVERITY_LABELS[severity],
    targetType: cleanText(row.target_type ?? "", 60),
    targetId: cleanText(row.target_id ?? "", 80),
    detail,
    createdAt: row.created_at || null,
  };
}

export function normalizeEvents(rows) {
  return (Array.isArray(rows) ? rows : []).map(normalizeEvent).filter(Boolean);
}

export function filterEvents(events, { severity = "", search = "" } = {}) {
  const needle = String(search || "").trim().toLowerCase();
  return (events || []).filter((e) => {
    if (severity && e.severity !== severity) return false;
    if (!needle) return true;
    const hay = [e.label, e.type, e.targetType, e.targetId, ...Object.values(e.detail || {})]
      .join(" ")
      .toLowerCase();
    return hay.includes(needle);
  });
}

export function normalizeStaff(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r && isStaffRole(r.staff_role ?? r.role))
    .map((r) => {
      const role = r.staff_role ?? r.role;
      const name = r.display_name ?? `${r.first_name || ""} ${r.last_name || ""}`;
      return {
        id: r.user_id ?? r.id ?? null,
        role,
        roleLabel: roleLabel(role),
        name: cleanText(name, 80),
        blocked: r.active === false || r.is_blocked === true,
        mfaConfirmedAt: r.mfa_confirmed_at || null,
      };
    });
}
