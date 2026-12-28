import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("l’option Inviter une personne crée un lien et prépare le partage WhatsApp", () => {
  const module = read("site/chat-v2.js");
  const start = module.indexOf("export async function addContact(ctx)");
  const end = module.indexOf("const PENDING_CHAT_INVITE_KEY", start);
  assert.ok(start >= 0 && end > start, "le parcours Ajouter un contact doit contenir son bouton d’invitation");
  const addContact = module.slice(start, end);
  assert.match(addContact, /id="vchat2InvitePerson"/);
  assert.doesNotMatch(addContact, /Vous souhaitez écrire à une boutique/);
  assert.match(addContact, /ctx\.sb\.rpc\("chat_invite_create"\)/);
  assert.match(addContact, /https:\/\/wa\.me\/\?text=/);
  assert.match(addContact, /Ouvrir WhatsApp/);
  assert.match(addContact, /Copier le lien/);
  assert.match(addContact, /valable sept jours/);
  assert.match(addContact, /window\.open\("about:blank", "_blank"\)/);
});

test("la page d’invitation présente l’invitant et exige une acceptation authentifiée", () => {
  const module = read("site/chat-v2.js");
  assert.match(module, /export async function renderInvitation\(ctx, token\)/);
  assert.match(module, /export async function acceptPendingInvitation\(ctx, token\)/);
  assert.match(module, /ctx\.sb\.rpc\("chat_invite_preview"/);
  assert.match(module, /ctx\.sb\.rpc\("chat_invite_accept"/);
  assert.match(module, /Créer un compte ou se connecter/);
  assert.match(module, /Accepter et discuter/);
  assert.match(module, /valex_chat_invite_pending_v1/);
  assert.match(module, /#\/messages\/v2-/);
});

test("le routeur public conserve l’invitation pendant l’inscription puis reprend le chat", () => {
  const html = read("site/index.html");
  assert.match(html, /"profil", "invitation", "devenir-vendeur"/);
  assert.match(html, /invitation\|defis-influenceur/);
  assert.match(html, /'invitation':\(\)=>V\.chatV2Invitation\(a\)/);
  assert.match(html, /V\.chatV2Invitation=async function\(token\)/);
  assert.match(html, /async function resumePendingChatInvitation\(\)/);
  assert.match(html, /if\(await resumePendingChatInvitation\(\)\)return/);
});

test("la migration protège les invitations et ne conserve que l’empreinte du jeton", () => {
  const migration = read("supabase/migrations/20261225014243_chat_shareable_invitations.sql");
  assert.match(migration, /create table if not exists public\.chat_invites/i);
  assert.match(migration, /alter table public\.chat_invites enable row level security/i);
  assert.match(migration, /revoke all on table public\.chat_invites from public, anon, authenticated, service_role/i);
  assert.match(migration, /extensions\.gen_random_bytes\(32\)/i);
  assert.match(migration, /extensions\.digest\(convert_to\(v_token, 'UTF8'\), 'sha256'\)/i);
  assert.match(migration, /interval '7 days'/i);
  assert.match(migration, />= 20/i);
  assert.match(migration, /for update/i);
  assert.match(migration, /chat_is_blocked_between\(v_invite\.inviter_id, v_invitee\)/i);
  assert.match(migration, /grant execute on function public\.chat_invite_preview\(text\) to anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.chat_invite_accept\(text\) to authenticated/i);
});

test("les tests PostgreSQL couvrent usage unique, expiration, blocages et droits RPC", () => {
  const smoke = read("scripts/chat-invite-migration-smoke.sql");
  const workflow = read(".github/workflows/chat-v2-migration.yml");
  assert.match(smoke, /déjà accepté/i);
  const migration = read("supabase/migrations/20261225014243_chat_shareable_invitations.sql");
  assert.match(migration, /Cette invitation a déjà été utilisée/i);
  assert.match(smoke, /expiré/i);
  assert.match(smoke, /blocage existant/i);
  assert.match(smoke, /has_table_privilege/);
  assert.match(smoke, /chat_invite_preview/);
  assert.match(workflow, /20261225014243_chat_shareable_invitations\.sql/);
  assert.match(workflow, /chat-invite-migration-smoke\.sql/);
  assert.match(workflow, /Apply shareable invitation migration/);
});

test("le Worker et le service worker servent les nouvelles ressources sans cache ancien", () => {
  const html = read("site/index.html");
  const worker = read("site/_worker.js");
  const sw = read("site/sw.js");
  for (const source of [html, worker, sw]) {
    assert.match(source, /account-messaging\.css\?v=20261227-message-actions1/);
    assert.match(source, /chat-v2\.js\?v=20261227-message-actions1/);
  }
  assert.match(worker, /valex-static-v116/);
  assert.match(sw, /valex-static-v116/);
});
