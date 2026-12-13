// VAlex - QG securite cote navigateur (p45) : acces, double verification, equipe, journal.
//
// Lecture seule pour les roles et le journal. La double verification utilise
// Supabase Auth MFA (TOTP). Aucun role n'est attribue ici, aucune cle n'est
// stockee, aucune session n'est creee en dehors de Supabase Auth.
import {
  ROLE_ASSIGNMENT_NOTICE,
  ROLE_LABELS,
  aalLabel,
  assessQgAccess,
  explainMfaStep,
  filterEvents,
  isStaffRole,
  mfaErrorMessage,
  normalizeEvents,
  normalizeStaff,
  normalizeTotpCode,
  qrImageHtml,
  roleLabel,
  validateTotpCode,
} from "./qg-core.mjs";

function client() {
  if (typeof window === "undefined" || !window.sb) throw new Error("client_indisponible");
  return window.sb;
}

function mfa() {
  const auth = client().auth;
  if (!auth || !auth.mfa) throw new Error("Double vérification indisponible dans ce navigateur.");
  return auth.mfa;
}

async function rpcValue(name) {
  try {
    const { data, error } = await client().rpc(name);
    return error ? null : data;
  } catch (_) {
    return null;
  }
}

async function currentAal() {
  const fromDb = await rpcValue("current_aal");
  if (fromDb === "aal1" || fromDb === "aal2") return fromDb;
  try {
    const { data, error } = await mfa().getAuthenticatorAssuranceLevel();
    if (!error && data) return data.currentLevel === "aal2" ? "aal2" : "aal1";
  } catch (_) {
    /* inconnu */
  }
  return null;
}

async function currentRole() {
  const role = await rpcValue("current_staff_role");
  if (typeof role === "string" && isStaffRole(role)) return role;
  if ((await rpcValue("is_owner")) === true) return "owner";
  if ((await rpcValue("is_admin")) === true) return "admin";
  return null;
}

export async function loadAccess() {
  const [role, aal] = await Promise.all([currentRole(), currentAal()]);
  return {
    role,
    roleLabel: roleLabel(role),
    aal,
    isStaff: isStaffRole(role),
    access: assessQgAccess({ role, aal }),
  };
}

export async function enrollmentState() {
  const { data, error } = await mfa().listFactors();
  if (error) throw new Error("lecture_impossible");
  const factors = (data && data.totp ? data.totp : []).map((f) => ({
    id: f.id,
    friendlyName: f.friendly_name || "",
    status: f.status,
  }));
  const aal = await currentAal();
  return { aal, factors, step: explainMfaStep({ aal, factors }) };
}

export async function startEnrollment(friendlyName = "VAlex QG") {
  // Un facteur jamais verifie bloque un nouvel enrolement : on le retire d'abord.
  try {
    const { data } = await mfa().listFactors();
    for (const f of (data && data.all) || []) {
      if (f.factor_type === "totp" && f.status === "unverified") await mfa().unenroll({ factorId: f.id });
    }
  } catch (_) {
    /* l'enrolement signalera l'erreur utile */
  }
  const { data, error } = await mfa().enroll({
    factorType: "totp",
    friendlyName: `${friendlyName} ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error || !data) throw new Error(mfaErrorMessage(error));
  return {
    factorId: data.id,
    qrSvg: qrImageHtml(data.totp && data.totp.qr_code),
    secret: (data.totp && data.totp.secret) || "",
  };
}

export async function challenge(factorId) {
  const { data, error } = await mfa().challenge({ factorId });
  if (error || !data) throw new Error(mfaErrorMessage(error));
  return data.id;
}

export async function verify({ factorId, challengeId, code } = {}) {
  const check = validateTotpCode(code);
  if (!check.ok) throw new Error(check.error);
  const { error } = await mfa().verify({ factorId, challengeId, code: check.code });
  if (error) throw new Error(mfaErrorMessage(error));
  // Recharge la session pour que le jeton porte aal2.
  try {
    await client().auth.refreshSession();
  } catch (_) {
    /* le jeton se renouvellera seul */
  }
  return true;
}

export async function unenroll(factorId) {
  const { error } = await mfa().unenroll({ factorId });
  if (error) throw new Error("Retrait impossible pour le moment.");
  return true;
}

export async function loadStaff() {
  // Le registre réel est privé.staff_accounts. La RPC staff_list() applique
  // déjà is_admin() côté serveur (rôle admin/owner + AAL2). Ne jamais lire
  // directement public.staff_directory : cette table n'a pas de RLS.
  const { data, error } = await client().rpc("staff_list");
  if (error) return [];
  return normalizeStaff(data);
}

export async function loadEvents({ limit = 100 } = {}) {
  const size = Math.max(1, Math.min(200, Number(limit) || 100));
  const { data, error } = await client()
    .from("security_events")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(size);
  if (error) return [];
  return normalizeEvents(data);
}

const api = Object.freeze({
  ROLE: ROLE_LABELS,
  ROLE_ASSIGNMENT_NOTICE,
  aalLabel,
  loadAccess,
  enrollmentState,
  startEnrollment,
  challenge,
  verify,
  unenroll,
  loadStaff,
  loadEvents,
  filterEvents,
  normalizeTotpCode,
});

if (typeof window !== "undefined") {
  window.VAlexQG = api;

  // Sous-domaine QG : ouvrir directement le QG, et y revenir apres la connexion.
  try {
    if (/^qg\./i.test(location.hostname)) {
      const hash = location.hash.replace(/^#\/?/, "").split("?")[0];
      if (!hash || hash === "accueil") {
        history.replaceState(null, "", location.pathname + location.search + "#/qg");
        window.dispatchEvent(new HashChangeEvent("hashchange"));
      }
      if (hash === "qg" || !hash) sessionStorage.setItem("va_qg_return", "1");
      const sb = window.sb;
      if (sb && sb.auth && typeof sb.auth.onAuthStateChange === "function") {
        sb.auth.onAuthStateChange((event) => {
          if (event === "SIGNED_IN" && sessionStorage.getItem("va_qg_return") === "1") {
            sessionStorage.removeItem("va_qg_return");
            if (location.hash.replace(/^#\/?/, "").split("?")[0] !== "qg") location.hash = "#/qg";
          }
        });
      }
    }
  } catch (_) {
    /* stockage ou historique indisponible : le lien #/qg reste utilisable */
  }
}
