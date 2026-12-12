// VAlex — API du programme vendeur/partenaire existant.
// Les contrôles d'identité, de propriété, d'état et de permissions restent dans Supabase.
const PERMISSIONS = Object.freeze([
  "products.read", "products.create", "products.update", "products.delete",
  "media.manage", "metrics.views", "orders.read", "orders.customer_name",
  "shop.content.update"
]);
function client() {
  if (typeof window === "undefined" || !window.sb) throw new Error("Connexion VAlex indisponible.");
  return window.sb;
}
function checked(result) {
  if (result?.error) throw result.error;
  return result?.data;
}
async function rpc(name, args = {}) {
  const { data, error } = await client().rpc(name, args);
  if (error) throw error;
  return data;
}
async function rows(query) {
  const { data, error } = await query;
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}
async function invokeMailer(body) {
  const { data, error } = await client().functions.invoke("valex-influencer-mailer", { body });
  if (error) throw error;
  if (!data || data.ok !== true) throw new Error(data?.error || "Le service email n’a pas confirmé l’envoi.");
  return data;
}
function cleanEmail(value) {
  const email = String(value || "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error("Adresse email invalide.");
  return email;
}
export async function currentUser() {
  const { data, error } = await client().auth.getUser();
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email || null, confirmed: Boolean(data.user.email_confirmed_at) };
}
export async function loadDashboard() { return await rpc("seller_partner_dashboard_summary"); }
export async function loadOwnedShops() {
  const user = await currentUser();
  if (!user) throw new Error("Connectez-vous à VAlex.");
  return rows(client().from("shops").select("id,name,status").eq("owner_id", user.id).order("name", { ascending: true }).limit(100));
}
export async function loadInvitations() {
  return rows(client().from("seller_partner_invitations")
    .select("id,shop_id,invited_email,status,expires_at,created_at,email_status,email_message_id,email_sent_at,email_delivered_at,email_last_event_at,email_error,shops(name)")
    .order("created_at", { ascending: false }).limit(100));
}
export async function loadAccompaniedShops() {
  const data = await rows(client().from("seller_partner_agreements")
    .select("id,shop_id,seller_id,partner_id,status,permissions,commission_rate_bps,term_days,contract_version,starts_at,ends_at,created_at,revoked_at,revocation_reason,shops(name)")
    .order("created_at", { ascending: false }).limit(100));
  return data.map(row => ({ ...row, shop_name: row.shops?.name || "Boutique", shops: undefined }));
}
export async function loadMerchantDelegations() {
  const user = await currentUser();
  if (!user) throw new Error("Connectez-vous à VAlex.");
  return (await loadAccompaniedShops()).filter(row => row.seller_id === user.id);
}
export async function loadRenewalRequests() {
  const data = await rows(client().from("seller_partner_renewal_requests")
    .select("id,agreement_id,shop_id,seller_id,partner_id,requested_by,status,expires_at,decided_at,created_at,shops(name)")
    .order("created_at", { ascending: false }).limit(100));
  return data.map(row => ({ ...row, shop_name: row.shops?.name || "Boutique", shops: undefined }));
}
export async function loadCommissionHistory(side = "partner") {
  const data = await rpc("seller_partner_commission_history", { p_side: side, p_limit: 100 });\n  return Array.isArray(data) ? data : [];
}
export async function sendInvitation(email, shopId) {
  const clean = cleanEmail(email);
  if (!/^[0-9a-f-]{36}$/i.test(String(shopId || ""))) throw new Error("Sélectionnez une boutique valide.");
  const created = await rpc("seller_partner_invite_create", { p_shop_id: shopId, p_email: clean });
  if (!created?.invitation_id || !created?.token) throw new Error("Le serveur n’a pas créé une invitation vérifiable.");
  const sent = await invokeMailer({ action: "invite_partner", invitation_id: created.invitation_id, token: created.token });
  return { ok: true, invitation_id: created.invitation_id, expires_at: created.expires_at, email_status: sent.email_status || "accepted_by_provider" };
}
export async function resendInvitation(invitation) {
  if (!invitation?.shop_id || !invitation?.invited_email) throw new Error("Données d’invitation insuffisantes pour le renvoi.");
  return sendInvitation(invitation.invited_email, invitation.shop_id);
}
export async function cancelInvitation(id) {
  if (!id) throw new Error("Invitation invalide.");
  const ok = await rpc("seller_partner_invitation_cancel", { p_invitation_id: id });
  if (ok !== true) throw new Error("Le serveur n’a pas annulé cette invitation. Vérifiez son statut et vos droits.");
  return { ok: true };
}
export async function checkInvitationEmailStatus(id) {
  if (!id) throw new Error("Invitation invalide.");
  return invokeMailer({ action: "check_partner_email_status", invitation_id: id });
}
export async function acceptInvitation(token) {
  const value = String(token || "").trim();
  if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error("Lien d’invitation invalide.");
  return rpc("seller_partner_invitation_decide", { p_token: value, p_accept: true, p_permissions: [] });
}
export async function declineInvitation(token) {
  const value = String(token || "").trim();
  if (!/^[0-9a-f]{64}$/i.test(value)) throw new Error("Lien d’invitation invalide.");
  return rpc("seller_partner_invitation_decide", { p_token: value, p_accept: false, p_permissions: [] });
}
export async function updateShopPermissions(agreementId, permissions) {
  if (!Array.isArray(permissions) || permissions.some(p => !PERMISSIONS.includes(p))) throw new Error("Liste de permissions invalide.");
  return rpc("seller_partner_permissions_set", { p_agreement_id: agreementId, p_permissions: permissions });
}
export async function revokeShopDelegation(agreementId, confirmation, reason = "Révocation demandée par le propriétaire") {
  if (!agreementId || confirmation !== true) throw new Error("Confirmation de révocation requise.");
  const result = await rpc("seller_partner_revoke", { p_agreement_id: agreementId, p_reason: String(reason).slice(0, 500) });
  if (result !== true) throw new Error("La révocation n’a pas été confirmée par le serveur.");
  return { ok: true };
}
export async function suspendAgreement(agreementId, reason) {
  if (!agreementId || String(reason || "").trim().length < 5) throw new Error("Une raison de suspension d’au moins 5 caractères est requise.");
  const result = await rpc("seller_partner_suspend", { p_agreement_id: agreementId, p_reason: String(reason).trim().slice(0, 500) });
  if (result !== true) throw new Error("La suspension n’a pas été confirmée par le serveur.");
  return { ok: true };
}
export async function resumeAgreement(agreementId) {
  const result = await rpc("seller_partner_resume", { p_agreement_id: agreementId });
  if (result !== true) throw new Error("La reprise n’a pas été confirmée par le serveur.");
  return { ok: true };
}
export async function requestRenewal(agreementId) {
  if (!agreementId) throw new Error("Contrat invalide.");
  return rpc("seller_partner_renewal_request", { p_agreement_id: agreementId });
}
export async function decideRenewal(requestId, accept) {
  if (!requestId || typeof accept !== "boolean") throw new Error("Décision de renouvellement invalide.");
  return rpc("seller_partner_renewal_decide", { p_request_id: requestId, p_accept: accept });
}
export const PARTNER_PERMISSIONS = PERMISSIONS;

export async function cancelRenewal(requestId) {
  if (!requestId) throw new Error("Demande de renouvellement invalide.");
  const result = await rpc("seller_partner_renewal_cancel", { p_request_id: requestId });
  if (result !== true) throw new Error("L’annulation du renouvellement n’a pas été confirmée.");
  return { ok: true };
}
