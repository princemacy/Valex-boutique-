import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Chat V2 est raccordé sans écraser les conversations boutique historiques", () => {
  const html = read("site/index.html");
  assert.match(html, /import\('\/chat-v2\.js\?v=20261224-chat-v2b'\)/);
  assert.match(html, /const _valexLegacyInbox=V\.inbox;/);
  assert.match(html, /target==='nouveau'\|\|target==='ajouter'\)return V\.chatV2AddContact\(\)/);
  assert.match(html, /target==='boutique'\)return V\.newMessage\(\)/);
  assert.match(html, /target==='parametres'\)return V\.chatV2Privacy\(\)/);
  assert.match(html, /target\.indexOf\('v2-'\)===0\)return V\.chatV2\(target\.slice\(3\)\)/);
  assert.match(html, /return _valexLegacyInbox\.call\(this,id\)/);
  assert.match(html, /V\.chat=async function\(cid\)/);
});

test("deux comptes vendeurs propriétaires de boutiques peuvent se trouver et échanger dans les deux sens", () => {
  const fixture = read("scripts/chat-v2-migration-fixture.sql");
  const smoke = read("scripts/chat-v2-migration-smoke.sql");
  const migration = read("supabase/migrations/20261224041108_chat_v2_contacts_privacy_first.sql");
  assert.match(fixture, /CREATE TABLE public\.shops/);
  assert.match(smoke, /DO \$seller_seller\$/);
  assert.match(smoke, /chat_search_contacts\('sellerbeta'\)/);
  assert.match(smoke, /chat_start_direct\('77777777-7777-4777-8777-777777777777'\)/);
  assert.match(smoke, /Les messages doivent être autorisés dans les deux sens entre deux vendeurs/);
  const start = migration.indexOf("create or replace function public.chat_start_direct(other uuid)");
  const finish = migration.indexOf("$function$;", start);
  assert.ok(start >= 0 && finish > start, "chat_start_direct doit être défini dans la migration");
  const directFunction = migration.slice(start, finish);
  assert.doesNotMatch(directFunction, /profiles\s+where[^;]*role\s*=/i,
    "l'ouverture d'un fil direct ne doit pas distinguer les comptes selon leur rôle");
});

test("la migration Chat V2 reste additive et protège la découverte des contacts", () => {
  const migration = read("supabase/migrations/20261224041108_chat_v2_contacts_privacy_first.sql");
  assert.match(migration, /add column if not exists show_in_directory boolean not null default true/i);
  assert.match(migration, /add column if not exists client_msg_id uuid/i);
  assert.match(migration, /create unique index if not exists chat_messages_client_msg_id_uidx/i);
  assert.match(migration, /create or replace function public\.chat_search_contacts\(q text\)/i);
  assert.equal((migration.match(/like n\.term_like/g) || []).length, 4);
  assert.match(migration, /escape E'\\\\'/i);
  assert.match(migration, /revoke all on function public\.chat_enforce_first_contact_limit\(\) from public, anon, authenticated/i);
  const smoke = read("scripts/chat-v2-migration-smoke.sql");
  assert.match(smoke, /chat_search_contacts\('%%'\)/);
  assert.match(smoke, /chat_search_contacts\('__'\)/);
  assert.match(migration, /and coalesce\(cp\.show_in_directory, true\)/i);
  assert.match(migration, /and not public\.chat_is_blocked_between\(auth\.uid\(\), p\.id\)/i);
  assert.match(migration, /phone itself is never returned/i);
  assert.match(migration, /revoke all on function public\.chat_search_contacts\(text\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.chat_search_contacts\(text\) to authenticated, service_role/i);
  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\(k, 0\)\)/i);
  assert.doesNotMatch(migration, /\b(drop|truncate|delete)\s+(table|from)\b/i);
});

test("les règles du premier message, les blocages et les accusés sont appliqués côté serveur", () => {
  const migration = read("supabase/migrations/20261224041108_chat_v2_contacts_privacy_first.sql");
  assert.match(migration, /create or replace function public\.chat_enforce_first_contact_limit\(\)/i);
  assert.match(migration, /create trigger zz_chat_enforce_first_contact_limit/i);
  assert.match(migration, /create or replace function public\.chat_mark_delivered_until/i);
  assert.match(migration, /create or replace function public\.chat_mark_read_until/i);
  assert.match(migration, /create or replace function public\.chat_is_blocked_in_thread/i);
  assert.match(migration, /revoke all on function public\.chat_is_blocked_in_thread\(uuid, uuid\) from public, anon/i);
  assert.match(migration, /pg_catalog, public, auth, private, pg_temp/i);
});

test("les erreurs de présence ne peuvent plus interrompre le chargement initial ou le composeur", () => {
  const module = read("site/chat-v2.js");
  assert.match(module, /function fireAndForget\(operation, label\)/);
  assert.match(module, /fireAndForget\(\(\) => ctx\.sb\.rpc\("chat_touch_presence"\)/);
  assert.doesNotMatch(module, /ctx\.sb\.rpc\("chat_touch_presence"\)\.catch/);
  assert.match(module, /let initialLoading = false/);
  assert.match(module, /Promise\.race\([\s\S]{0,260}Le serveur met trop de temps à charger les messages/);
  assert.match(module, /vchat2RetryLoad/);
  assert.match(module, /vchat2-load-error/);
  assert.match(module, /vchat2RetryLoad/);
  assert.match(module, /vchat2-send-icon/);
  assert.doesNotMatch(module, /id="vchat2Send"[^\n]*ctx\.ico\("share"/);
});

test("le composeur mobile reste dans le visual viewport, au-dessus du clavier", () => {
  const css = read("site/account-messaging.css");
  const viewport = read("site/chat-viewport.js");
  assert.match(css, /body\.inchat \.main\{[\s\S]{0,160}height:0;[\s\S]{0,100}padding:0!important/);
  assert.match(css, /body\.inchat #view\{[\s\S]{0,160}height:0/);
  assert.match(css, /body\.inchat \.vchat2-message-list\{[\s\S]{0,160}height:0/);
  assert.match(css, /body\.inchat \.vchat2-composer \.vchat2-send/);
  assert.match(viewport, /visualViewport/);
  assert.match(viewport, /--va-chat-height/);
  assert.match(viewport, /va-chat-keyboard-open/);
});

test("le module garde les envois idempotents et utilise le stockage privé chat-media", () => {
  const module = read("site/chat-v2.js");
  assert.match(module, /client_msg_id/);
  assert.match(module, /const legacyDraftKey = "valex_draft_" \+ threadId/);
  assert.match(module, /async function supportsClientMessageId\(\)/);
  assert.match(module, /PGRST204/);
  assert.match(module, /if \(clientMessageId\) row\.client_msg_id = clientMessageId/);
  assert.match(module, /if \(!clientMessageId\) throw inserted\.error/);
  assert.match(module, /let messageCursorRpcsAvailable = true/);
  assert.match(module, /if \(missingRpc\)[\s\S]{0,280}messageCursorRpcsAvailable = false/);
  assert.match(module, /async function search\(currentRequest\)/);
  assert.match(module, /valex_chat_v2_pending_/);
  assert.match(module, /storage\.from\("chat-media"\)\.upload/);
  assert.match(module, /const bucket = message\.attachment_bucket \|\| "chat-media";[\s\S]*?storage\.from\(bucket\)\.createSignedUrl/);
  assert.match(module, /chat_mark_read_until/);
  assert.match(module, /chat_mark_delivered_until/);
  assert.match(module, /sessionStorage\.setItem\("valex_inb", "notif"\)[\s\S]*?ctx\.go\("#\/messages"\)/);
  assert.match(module, /window\.removeEventListener\("hashchange", cleanup\)/);
});

test("la PWA précache les fichiers Chat V2 avec un cache invalidé et synchronisé au Worker", () => {
  const sw = read("site/sw.js");
  const html = read("site/index.html");
  const worker = read("site/_worker.js");
  assert.match(sw, /valex-static-v97/);
  assert.match(sw, /account-messaging\.css\?v=20261224-chat-v2b/);
  assert.match(sw, /chat-v2\.js\?v=20261224-chat-v2b/);
  assert.match(worker, /valex-static-v97/);
  assert.match(worker, /account-messaging\.css\?v=20261224-chat-v2b/);
  assert.match(worker, /chat-v2\.js\?v=20261224-chat-v2b/);
});


test("les identifiants retournés par open_conversation et seller_open_conversation ouvrent Chat V2", () => {
  const html = read("site/index.html");
  const routeCount = html.split("go('#/messages/v2-'+cid);").length - 1;
  assert.equal(routeCount, 4, "les quatre parcours vendeur/acheteur doivent ouvrir les identifiants chat_threads dans Chat V2");
  assert.match(html, /if\(error\|\|!c\)\{[\s\S]{0,360}V\.chatV2\(cid\)/);
});
