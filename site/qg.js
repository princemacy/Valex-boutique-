// VAlex QG: lecture du rôle staff, MFA TOTP et journal de sécurité.
// Toutes les décisions d'accès restent vérifiées par les RPC/RLS côté serveur.
const STAFF_ROLES = new Set(["owner", "admin", "moderator", "secretary", "developer"]);
const ROLE_LABELS = Object.freeze({
  owner: "Propriétaire",
  admin: "Administrateur",
  moderator: "Modérateur",
  secretary: "Secrétariat",
  developer: "Développeur",
});

function client() {
  if (typeof window === "undefined" || !window.sb) {
    throw new Error("Le service VAlex n'est pas encore prêt.");
  }
  return window.sb;
}

function requireResult(result, fallback) {
  if (result?.error) throw new Error(result.error.message || fallback);
  return result?.data;
}

function aalLabel(aal) {
  if (aal === "aal2") return "Renforcée · AAL2";
  if (aal === "aal1") return "Standard · AAL1";
  return "Non vérifiée";
}

async function loadAccess() {
  const sb = client();
  const [{ data: roleData, error: roleError }, { data: aalData, error: aalError }] =
    await Promise.all([
      sb.rpc("current_staff_role"),
      sb.rpc("current_aal"),
    ]);
  const role = !roleError && typeof roleData === "string" ? roleData : null;
  let aal = !aalError && (aalData === "aal1" || aalData === "aal2") ? aalData : null;

  if (!aal) {
    try {
      const { data, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (!error && data) aal = data.currentLevel || null;
    } catch (_) {}
  }

  const isStaff = STAFF_ROLES.has(role);
  let access;
  if (!isStaff) {
    access = {
      ok: false,
      reason: "not_staff",
      title: "Accès réservé",
      message: "Le quartier général est réservé aux membres autorisés de l'équipe VAlex.",
    };
  } else if (aal !== "aal2") {
    access = {
      ok: false,
      reason: "mfa_required",
      title: "Double vérification requise",
      message: "Activez ou confirmez votre application d'authentification pour accéder aux outils du QG.",
    };
  } else {
    access = {
      ok: true,
      reason: null,
      title: "Accès confirmé",
      message: "Votre rôle et votre double vérification ont été validés par le serveur.",
    };
  }

  return {
    isStaff,
    role,
    roleLabel: ROLE_LABELS[role] || "Équipe",
    aal,
    access,
  };
}

async function enrollmentState() {
  const auth = client().auth;
  if (!auth?.mfa?.listFactors || !auth?.mfa?.getAuthenticatorAssuranceLevel) {
    throw new Error("La double vérification n'est pas disponible dans ce navigateur.");
  }
  const [factorsResult, aalResult] = await Promise.all([
    auth.mfa.listFactors(),
    auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  const factorsData = requireResult(factorsResult, "Lecture des facteurs MFA impossible.");
  const aalData = requireResult(aalResult, "Lecture du niveau MFA impossible.");
  const factors = Array.isArray(factorsData?.totp) ? factorsData.totp : [];
  const aal = aalData?.currentLevel || "aal1";
  return {
    aal,
    factors: factors.map((factor) => ({
      id: factor.id,
      status: factor.status,
      friendlyName: factor.friendly_name || factor.friendlyName || "Application d'authentification",
    })),
    step: {
      message: aal === "aal2"
        ? "Cette session a confirmé la double vérification."
        : "Ajoutez une application d'authentification puis confirmez un code à six chiffres.",
    },
  };
}

async function startEnrollment(friendlyName = "VAlex QG") {
  const { data, error } = await client().auth.mfa.enroll({
    factorType: "totp",
    friendlyName,
  });
  if (error) throw new Error(error.message || "Enrôlement MFA impossible.");
  const qr = String(data?.totp?.qr_code || "");
  const safeQr = qr.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "%3C").replace(/>/g, "%3E");
  return {
    factorId: data?.id,
    secret: data?.totp?.secret || "",
    qrSvg: safeQr ? '<img alt="QR code VAlex" src="' + safeQr + '" style="display:block;max-width:220px;width:100%;height:auto;margin:auto">' : "",
  };
}

async function challenge(factorId) {
  const { data, error } = await client().auth.mfa.challenge({ factorId });
  if (error) throw new Error(error.message || "Création du défi MFA impossible.");
  if (!data?.id) throw new Error("Défi MFA introuvable.");
  return data.id;
}

async function verify({ factorId, challengeId, code }) {
  const clean = normalizeTotpCode(code);
  if (clean.length !== 6) throw new Error("Entrez le code à six chiffres.");
  const { error } = await client().auth.mfa.verify({
    factorId,
    challengeId,
    code: clean,
  });
  if (error) throw new Error(error.message || "Code MFA refusé.");
  return true;
}

async function unenroll(factorId) {
  const { error } = await client().auth.mfa.unenroll({ factorId });
  if (error) throw new Error(error.message || "Retrait du facteur MFA impossible.");
  return true;
}

function normalizeTotpCode(value) {
  return String(value ?? "").replace(/\D/g, "").slice(0, 6);
}

async function loadStaff() {
  const { data, error } = await client().rpc("staff_list");
  if (error || !Array.isArray(data)) return [];
  return data.map((member) => ({
    id: member.user_id,
    name: member.display_name || "Compte sans nom",
    role: member.staff_role,
    roleLabel: ROLE_LABELS[member.staff_role] || member.staff_role || "Équipe",
    blocked: member.active === false,
    mfaConfirmedAt: member.mfa_confirmed_at || null,
    createdAt: member.created_at || null,
  }));
}

const EVENT_LABELS = Object.freeze({
  login_failed: "Échec de connexion",
  order_otp_failed: "Échec du code de réception",
  withdrawal_decision: "Décision de retrait",
  auth_rate_limited: "Limite de connexion atteinte",
  role_changed: "Changement de rôle",
  staff_access_denied: "Accès équipe refusé",
});

async function loadEvents({ limit = 100 } = {}) {
  const size = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 200) : 100;
  const { data, error } = await client()
    .from("security_events")
    .select("id,actor_id,event_type,severity,target_type,target_id,detail,created_at")
    .order("created_at", { ascending: false })
    .limit(size);
  if (error || !Array.isArray(data)) return [];
  return data.map((event) => ({
    id: event.id,
    type: event.event_type || "event",
    label: EVENT_LABELS[event.event_type] || String(event.event_type || "Événement").replace(/_/g, " "),
    severity: ["critical", "warning", "info"].includes(event.severity) ? event.severity : "info",
    severityLabel: event.severity === "critical" ? "Critique" : event.severity === "warning" ? "Avertissement" : "Information",
    targetType: event.target_type || "",
    targetId: event.target_id || "",
    detail: event.detail && typeof event.detail === "object" && !Array.isArray(event.detail) ? event.detail : {},
    createdAt: event.created_at || null,
  }));
}

function filterEvents(events, { severity = "", search = "" } = {}) {
  const q = String(search || "").trim().toLowerCase();
  return (Array.isArray(events) ? events : []).filter((event) => {
    if (severity && event.severity !== severity) return false;
    if (!q) return true;
    const haystack = [
      event.label, event.type, event.targetType, event.targetId,
      JSON.stringify(event.detail || {}),
    ].join(" ").toLowerCase();
    return haystack.includes(q);
  });
}

const api = {
  ROLE_ASSIGNMENT_NOTICE: "Les rôles sont attribués et révoqués côté serveur. Aucun changement de rôle n'est effectué depuis cet écran.",
  aalLabel,
  loadAccess,
  enrollmentState,
  startEnrollment,
  challenge,
  verify,
  unenroll,
  normalizeTotpCode,
  loadStaff,
  loadEvents,
  filterEvents,
};

if (typeof window !== "undefined") {
  window.VAlexQG = api;
}

export { api as VAlexQG };
export default api;
