import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Chat V2 est raccordé sans écraser les conversations boutique historiques", () => {
  const html = read("site/index.html");
  assert.match(html, /import\('\/chat-v2\.js\?v=20261229-optimistic-send1'\)/);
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

test("la boîte de réception Chat V2 ne rebascule pas vers l'ancien écran et charge ses données", () => {
  const module = read("site/chat-v2.js");
  const presenceCall = 'fireAndForget(() => ctx.sb.rpc("chat_touch_presence"), "mise à jour de présence")';
  assert.equal(module.split(presenceCall).length - 1, 2,
    "les deux contrôles de présence doivent protéger aussi les exceptions synchrones");
  assert.ok(!module.includes('ctx.sb.rpc("chat_touch_presence").catch'));

  const start = module.indexOf("async function loadData(signal, requestId)");
  const end = module.indexOf("function getRows()", start);
  assert.ok(start >= 0 && end > start, "chargement de la boîte de réception trouvé");
  const loader = module.slice(start, end);
  assert.ok(loader.includes('const inboxQuery = withAbortSignal(ctx.sb.rpc("chat_inbox"), signal);'));
  assert.ok(loader.includes("await Promise.all([inboxQuery, legacyRequest])"));
  assert.ok(loader.includes("requestId !== inboxRequest"));
  assert.ok(!loader.includes("const inboxRequest"));

  assert.ok(!module.includes("await loadData();"),
    "les actualisations temps réel doivent passer par refreshInbox avec un signal et un identifiant");
  assert.ok(module.includes("await refreshInbox();"));
});

test("l’onglet Notifications fonctionne sans nouvelle navigation et reste accessible pendant le chargement", () => {
  const module = read("site/chat-v2.js");
  const button = module.indexOf('const notificationsButton = document.getElementById("vchat2ShowNotifications")');
  const firstLoad = module.indexOf("await refreshInbox();", button);
  assert.ok(button >= 0 && firstLoad > button,
    "l'écouteur Notifications doit être installé avant la première requête");
  const handler = module.slice(button, firstLoad);
  assert.ok(handler.includes('sessionStorage.setItem("valex_inb", "notif")'));
  assert.ok(handler.includes("cleanup()"));
  assert.ok(handler.includes("ctx.V.inbox()"));
  assert.ok(!handler.includes('ctx.go("#/messages")'),
    "l'URL déjà active ne doit pas être réaffectée comme mécanisme de navigation");
  assert.ok(module.includes('window.addEventListener("hashchange", cleanup)'));
  assert.ok(module.includes('window.removeEventListener("hashchange", cleanup)'));
  assert.ok(module.includes("inboxController.abort()"));
});

test("les conversations boutique historiques sont normalisées et les erreurs de lecture partielle sont visibles", () => {
  const module = read("site/chat-v2.js");
  const start = module.indexOf("async function loadData(signal, requestId)");
  const end = module.indexOf("function getRows()", start);
  assert.ok(start >= 0 && end > start);
  const loader = module.slice(start, end);
  assert.ok(loader.includes("if (legacyResult.error) warnings.push("));
  assert.ok(loader.includes("if (shopResult.error) warnings.push("));
  assert.ok(loader.includes("const legacyRows = !legacyResult.error"));
  assert.ok(loader.includes("legacy = oldRows;"));
  assert.ok(loader.includes('failed = warnings.join(" ")'));
  assert.ok(!loader.includes("legacy = Array.isArray(legacyResult.data)"));
  const rowsStart = module.indexOf("function getRows()");
  const rowsEnd = module.indexOf("function rowHtml(", rowsStart);
  assert.ok(rowsStart >= 0 && rowsEnd > rowsStart);
  assert.ok(module.slice(rowsStart, rowsEnd).includes("return v2Rows.concat(legacy)"));
});

test("les erreurs de présence et d’accusés ne bloquent pas le fil ni le composeur", () => {
  const module = read("site/chat-v2.js");
  assert.match(module, /function fireAndForget\(operation, label\)/);
  assert.match(module, /try \{[\s\S]{0,220}await ctx\.sb\.rpc\("chat_last_seen"/);
  assert.match(module, /async function refreshReceipts\(\)[\s\S]{0,700}catch/);
  assert.match(module, /vchat2-send-icon/);
  assert.doesNotMatch(module, /id="vchat2Send"[^\n]*ctx\.ico\("share"/);
  assert.match(module, /withAbortSignal\(messageQuery, controller\.signal\)/);
  assert.match(module, /Le chargement des messages a dépassé 12 secondes/);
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
  assert.match(module, /let localReadConfirmationAvailable = deviceRegistrationAvailable/);
  assert.match(module, /if \(code === "PGRST202" \|\| code === "42883"/);
  assert.match(module, /async function search\(currentRequest\)/);
  assert.match(module, /valex_chat_v2_pending_/);
  assert.match(module, /storage\.from\("chat-media"\)\.upload/);
  assert.match(module, /const bucket = message\.attachment_bucket \|\| "chat-media";[\s\S]*?storage\.from\(bucket\)\.createSignedUrl/);
  assert.match(module, /chat_confirm_local_read/);
  assert.match(module, /persistRowsLocally/);
  assert.match(module, /loadCachedMessages/);
  assert.match(module, /localMediaUrl/);
  assert.match(module, /navigator\.storage\.persist/);
  assert.match(module, /createObjectURL/);
  assert.ok(module.includes('sessionStorage.setItem("valex_inb", "notif")'));
  assert.ok(module.includes("ctx.V.inbox()"));
  assert.ok(module.includes("ctx.V.inbox()"));
  assert.match(module, /window\.removeEventListener\("hashchange", cleanup\)/);
});

test("la PWA précache les fichiers Chat V2 avec un cache invalidé et synchronisé au Worker", () => {
  const sw = read("site/sw.js");
  const worker = read("site/_worker.js");
  assert.match(sw, /valex-static-v121/);
  assert.match(sw, /account-messaging\.css\?v=20261227-message-actions1/);
  assert.match(sw, /chat-v2\.js\?v=20261229-optimistic-send1/);
  assert.match(sw, /"\/device-id\.mjs"/);
  assert.match(sw, /chat-viewport\.js\?v=20261224-chat-keyboard2/);
  assert.match(worker, /valex-static-v121/);
  assert.match(worker, /account-messaging\.css\?v=20261227-message-actions1/);
  assert.match(worker, /chat-v2\.js\?v=20261229-optimistic-send1/);
  assert.ok(worker.includes('\\\"/device-id.mjs\\\"'));
  assert.match(worker, /chat-viewport\.js\?v=20261224-chat-keyboard2/);
});


test("les identifiants retournés par open_conversation et seller_open_conversation ouvrent Chat V2", () => {
  const html = read("site/index.html");
  const routeCount = html.split("go('#/messages/v2-'+cid);").length - 1;
  assert.equal(routeCount, 4, "les quatre parcours vendeur/acheteur doivent ouvrir les identifiants chat_threads dans Chat V2");
  assert.match(html, /if\(error\|\|!c\)\{[\s\S]{0,360}V\.chatV2\(cid\)/);
});


test("les délais de chargement utilisent abortSignal lorsqu'il est disponible sans dépendre de cette méthode dans les clients simulés", () => {
  const module = read("site/chat-v2.js");
  assert.ok(module.includes("function withAbortSignal(query, signal)"));
  assert.ok(module.includes('typeof query.abortSignal === "function"'));
  assert.ok(module.includes("withAbortSignal(messageQuery, controller.signal)"));
  assert.ok(module.includes('withAbortSignal(ctx.sb.rpc("chat_inbox"), signal)'));
});


test("Chat V2 prend en charge les réponses, les actions de message et le masquage personnel", () => {
  const module = read("site/chat-v2.js");
  const css = read("site/account-messaging.css");
  assert.match(module, /id="vchat2ReplyComposer"/);
  assert.match(module, /row\.reply_to = Number\(replyTarget\.id\)/);
  assert.match(module, /data-vchat2-reply-jump/);
  assert.match(module, /scrollIntoView\(\{ behavior: "smooth", block: "center" \}\)/);
  assert.match(module, /vchat2-message-highlight/);
  assert.match(module, /pointerdown/);
  assert.match(module, /contextmenu/);
  assert.match(module, /dx >= 64/);
  assert.match(module, /chat_reactions/);
  assert.match(module, /chat_pin_message/);
  assert.match(module, /chat_hidden_messages/);
  assert.match(module, /navigator\.clipboard\.writeText/);
  assert.match(module, /Transférer/);
  assert.match(module, /storage\.from\(bucket\)\.download/);
  assert.match(module, /forwarded: true/);
  assert.match(css, /\.vchat2-reply-quote/);
  assert.match(css, /\.vchat2-message-menu/);
  assert.match(css, /\.vchat2-forward-overlay/);
  assert.match(css, /@keyframes vchat2-message-flash/);
});


test("Chat V2 n'accuse lecture qu'après l'enregistrement local du contenu et des médias visibles", () => {
  const module = read("site/chat-v2.js");
  const start = module.indexOf("async function appendMessages(rows, prepend = false)");
  const end = module.indexOf("async function markVisibleMessages()", start);
  assert.ok(start >= 0 && end > start);
  const append = module.slice(start, end);
  assert.ok(append.indexOf("await persistRowsLocally(fresh)") < append.indexOf("await markVisibleMessages()"));
  const reader = module.slice(end, module.indexOf("function onMessageListScroll()", end));
  assert.match(reader, /getBoundingClientRect/);
  assert.match(reader, /localSavedMessageIds\.has/);
  assert.match(module, /getVAlexDeviceId/);
  assert.match(module, /chat_register_device/);
  assert.match(module, /p_device_id: deviceId/);
  assert.match(module, /sender_device_id: deviceId/);
  assert.match(module, /rpc\("chat_confirm_local_read"/);
  assert.match(module, /indexedDB\.open\("valex-chat-local-v1"/);
  assert.match(module, /storage\.from\(bucket\)\.download\(message\.attachment_path\)/);
  assert.match(module, /objectStore\("media"\)\.put/);
  assert.match(module, /URL\.revokeObjectURL/);
});

test("l'historique local conserve les messages et pièces jointes après leur purge serveur", () => {
  const module = read("site/chat-v2.js");
  const initialStart = module.indexOf("const serverRows = (result.data || []).slice().reverse()", module.indexOf("async function loadInitial()"));
  assert.ok(initialStart >= 0);
  const initial = module.slice(initialStart, initialStart + 1000);
  assert.match(initial, /loadCachedMessages\(null, MESSAGE_PAGE_SIZE\)/);
  assert.match(initial, /mergedRows/);
  const olderStart = module.indexOf("const serverRows = (result.data || []).slice().reverse()", module.indexOf("async function loadOlderMessages()"));
  assert.ok(olderStart >= 0);
  assert.match(module.slice(olderStart, olderStart + 1000), /loadCachedMessages\(firstId, MESSAGE_PAGE_SIZE\)/);
  assert.match(module, /async function localMediaUrl\(messageId\)[\s\S]*?getLocalMediaBlob\(messageId\)/);
});

test("la migration planifie 60 minutes après confirmation locale de chaque appareil destinataire", () => {
  const migration = read("supabase/migrations/20261228145651_chat_local_first_read_retention_60m.sql");
  assert.match(migration, /private\.chat_devices/);
  assert.match(migration, /private\.chat_message_device_receipts/);
  assert.match(migration, /chat_register_device/);
  assert.match(migration, /chat_confirm_local_read\(uuid, bigint\[\], uuid\)/);
  assert.match(migration, /targeted_user_count = recipient_user_count/);
  assert.match(migration, /confirmed_device_count = recipient_device_count/);
  assert.match(migration, /sender_saved_device_count > 0/);
  assert.match(migration, /interval '90 days'/);
  assert.match(migration, /final_read_at \+ interval '60 minutes'/);
  assert.match(migration, /for update skip locked/i);
  assert.match(migration, /sender_id uuid,\s+thread_id uuid,\s+attachment_bucket text/);
  assert.match(migration, /chat_retention_finalize/);
  assert.match(migration, /chat_retention_release/);
  assert.match(migration, /cron\.schedule/);
  assert.match(migration, /vault\.create_secret/);
  assert.match(migration, /last_text = 'Nouveau message'/);
  assert.doesNotMatch(migration, /left\(new\.body,\s*1[24]0\)/i);
});

test("la notification de messagerie ne contient plus de texte ou aperçu du message", () => {
  const migration = read("supabase/migrations/20261228145651_chat_local_first_read_retention_60m.sql");
  const pushStart = migration.indexOf("create or replace function public.chat_push()");
  const pushEnd = migration.indexOf("$function$;", pushStart);
  const push = migration.slice(pushStart, pushEnd);
  assert.ok(pushStart >= 0 && pushEnd > pushStart);
  assert.match(push, /Nouveau message sur VAlex/);
  assert.match(push, /Ouvrez VAlex pour le consulter/);
  assert.doesNotMatch(push, /new\.body|attachment_path|attachment_mime|latitude|longitude/i);
});

test("la fonction planifiée supprime d'abord les médias puis la ligne de message avec une clé privée", () => {
  const edge = read("supabase/functions/chat-retention-cleanup/index.ts");
  const removeAt = edge.indexOf(".storage.from(bucket).remove([path])");
  const finalizeAt = edge.indexOf('admin.rpc("chat_retention_finalize"');
  assert.ok(removeAt >= 0 && finalizeAt > removeAt);
  assert.match(edge, /vault_get/);
  assert.match(edge, /chat_retention_claim_due/);
  assert.match(edge, /chat_retention_release/);
  assert.match(edge, /allowedBuckets = new Set\(\["chat-media", "message-attachments"\]\)/);
  assert.match(edge, /parts\[0\] !== String\(item\.sender_id\)/);
  assert.match(edge, /parts\[1\] !== String\(item\.thread_id\)/);
  assert.match(edge, /expectedFilename\.test\(parts\[2\]\)/);
  assert.match(edge, /Cache-Control/);
  assert.match(read("supabase/config.toml"), /\[functions\.chat-retention-cleanup\][\s\S]*verify_jwt = false/);
});


test("une conversation sans session affiche un accès clair à la connexion", () => {
  const module = read("site/chat-v2.js");
  assert.match(module, /function renderChatLoginRequired\(ctx, title\)/);
  assert.match(module, /Connectez-vous pour accéder à vos messages/);
  assert.match(module, /href="#\/compte" class="vchat2-login-button">Se connecter/);
  assert.match(module, /if \(!user\) \{ renderChatLoginRequired\(ctx, "Messages"\); return; \}/);
  assert.match(module, /if \(!user\) \{ renderChatLoginRequired\(ctx, "Conversation"\); return; \}/);
});

test("le message apparaît immédiatement puis disparaît si le serveur le refuse, sans vider le composeur", () => {
  const module = read("site/chat-v2.js");
  const start = module.indexOf("async function sendMessage()");
  const end = module.indexOf("sendButton.addEventListener", start);
  assert.ok(start >= 0 && end > start);
  const send = module.slice(start, end);
  assert.ok(send.indexOf("box.insertAdjacentHTML") < send.indexOf("auth.getSession"));
  assert.ok(send.indexOf("box.insertAdjacentHTML") < send.indexOf('.from("chat_messages").insert(row)'));
  assert.ok(send.includes("pending: true"));
  assert.ok(send.includes("Votre message apparaît dans la conversation pendant sa vérification."));
  assert.ok(send.includes("if (optimisticNode && optimisticNode.isConnected) optimisticNode.remove();"));
  assert.ok(send.includes("Message non envoyé : "));
  assert.ok(send.includes("Votre texte et votre pièce jointe sont conservés. Modifiez-les puis réessayez."));
  assert.ok(send.includes("const rejected = isDefiniteMessageRejection(error);"));
  assert.ok(send.includes('input.value = "";'), "le composeur n'est vidé qu'après une insertion confirmée");
  assert.ok(send.includes('fileInput.value = "";'), "la pièce jointe n'est vidée qu'après une insertion confirmée");
  assert.ok(module.includes('id="vchat2LoginNote"'));
  assert.ok(module.includes('href="#/compte">Se connecter</a>'));
  assert.ok(module.includes("saveDraftOnExit"));
});

test("une session expirée déclenche une demande de connexion et conserve le texte", () => {
  const module = read("site/chat-v2.js");
  assert.match(module, /async function isChatAuthError|function isChatAuthError/);
  assert.match(module, /code === "VALEX_AUTH_REQUIRED"/);
  assert.match(module, /loginNote\.hidden = false/);
  assert.match(module, /Votre texte reste dans le champ/);
  assert.match(module, /window\.addEventListener\("pagehide", saveDraftOnExit\)/);
});

