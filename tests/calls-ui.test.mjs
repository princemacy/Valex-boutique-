import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const calls = read("../site/calls.js");
const chat = read("../site/chat-v2.js");
const index = read("../site/index.html");
const sw = read("../site/sw.js");
const headers = read("../site/_headers");
const worker = read("../site/_worker.js");
const edge = read("../supabase/functions/valex-calls/index.ts");
const callsSchema = read("../supabase/migrations/20261228062818_chat_calls_provider_failover_20261227.sql");
const callsQuota = read("../supabase/migrations/20261228062822_chat_calls_quota_hardening_20261227.sql");
const notificationRealtime = read("../supabase/migrations/20261228062825_call_notification_realtime_20261227.sql");
const callReadRealtime = read("../supabase/migrations/20261228063655_call_sessions_participant_read_realtime.sql");
const callMissedSweep = read("../supabase/migrations/20261228064408_call_missed_sweep.sql");
const roomCleanupMigration = read("../supabase/migrations/20261228113119_call_room_cleanup_dispatch.sql");
const callEventTypesMigration = read("../supabase/migrations/20261228113708_call_event_types_hardening.sql");
const idleCallExpiryMigration = read("../supabase/migrations/20261228114109_expire_idle_call_sessions.sql");
const callPushPriorityMigration = read("../supabase/migrations/20261228115411_prioritize_call_notifications.sql");
const callSummaryIdempotencyMigration = read("../supabase/migrations/20261228115938_call_system_message_idempotency.sql");
const roomCleanupEdge = read("../supabase/functions/valex-call-cleanup/index.ts");
const roomCleanupDeno = read("../supabase/functions/valex-call-cleanup/deno.json");

test("les appels apparaissent uniquement dans une conversation directe acceptée et non bloquée", () => {
  assert.match(chat, /thread\.kind === "direct" && other && !blocked && !blockCheckFailed && !isRequest/);
  assert.match(chat, /activeMembers\.length === 2 && activeMembers\.every\(\(member\) => member\.accepted === true\)/);
  assert.match(chat, /id="vchat2AudioCall"/);
  assert.match(chat, /id="vchat2VideoCall"/);
  assert.match(chat, /window\.VAlexCalls\.start/);
});

test("le site charge les appels et le service worker met en cache uniquement le module public", () => {
  assert.ok(index.includes('<script type="module" src="/calls.js?v=20261228-call-controls2"></script>'));
  assert.match(sw, /valex-static-v116/);
  assert.ok(sw.includes('"/calls.js?v=20261228-call-controls2"'));
  const precache = sw.slice(sw.indexOf("const PRECACHE"), sw.indexOf("];", sw.indexOf("const PRECACHE")) + 2);
  assert.doesNotMatch(precache, /supabase|functions\/v1|call_sessions|auth_token/i);
  assert.ok(worker.includes("const VALEX_SW_SOURCE="));
  assert.ok(worker.includes("calls.js?v=20261228-call-controls2"));
  assert.ok(worker.includes("valex-static-v116"));
  assert.ok(index.includes("account-messaging.css?v=20261228-call-events1"));
  assert.ok(index.includes("chat-v2.js?v=20261228-call-events1"));
});

test("le navigateur peut demander microphone et caméra sous la CSP autorisée", () => {
  assert.match(headers, /camera=\(self\), microphone=\(self\)/);
  assert.match(worker, /camera=\(self\), microphone=\(self\)/);
  assert.match(headers, /download\.agora\.io/);
  assert.match(headers, /wss:\/\/\*\.livekit\.cloud/);
  assert.match(headers, /wss:\/\/\*\.realtime\.cloudflare\.com/);
});

test("le client ne contient aucune clé fournisseur et passe par l'Edge Function", () => {
  assert.match(calls, /functions\.invoke\(FUNCTION_NAME/);
  assert.match(calls, /const FUNCTION_NAME = "valex-calls"/);
  assert.doesNotMatch(calls, /cloudflare_realtime_api_token|livekit_api_secret|agora_app_certificate/);
  assert.match(edge, /vault_get/);
  assert.match(edge, /qg_snapshot/);
  assert.match(edge, /cloudflare_realtime_audio_preset_name/);
  assert.match(edge, /credentials_ready_audio/);
  assert.ok(edge.includes("cloudflareAudioPresetStatus"));
  assert.ok(edge.includes("isCloudflareAudioRoomPreset"));
  assert.ok(edge.includes("?search="));
  assert.ok(edge.includes("audio_preset_status"));
  assert.match(edge, /providerFailure/);
  assert.match(edge, /https:\/\/qg\.valexboutique\.store/);
});

test("incoming calls are revalidated against current membership and mutual blocks", () => {
  assert.match(edge, /async function directPeer\(threadId: string, actorId: string\)/);
  assert.match(edge, /actorBlockError \|\| peerBlockError \|\| profileError/);
  assert.match(edge, /const peerId = await directPeer\(call\.thread_id, userId\)/);
  assert.match(edge, /incoming_call_access_check_failed/);
  assert.match(edge, /call_access_revoked/);
});

test("accepting an incoming call rechecks the accepted direct conversation and both block directions", () => {
  const acceptStart = edge.indexOf('if (action === "accept")');
  const declineStart = edge.indexOf('if (action === "decline")', acceptStart);
  const acceptBlock = edge.slice(acceptStart, declineStart);
  assert.ok(acceptStart >= 0 && declineStart > acceptStart);
  assert.ok(acceptBlock.includes("allowedPeer = await directPeer(call.thread_id, actor.userId)"));
  assert.ok(acceptBlock.includes("await closeRevokedCall(call)"));
  assert.ok(acceptBlock.includes('return json({ error: "call_access_revoked" }, 403, origin)'));
  assert.ok(acceptBlock.includes('.gt("expires_at", iso())'));
});

test("media joins and active-call heartbeats fail closed when conversation access is revoked", () => {
  assert.ok(edge.includes("async function joinCall(call: any, actor: Actor)"));
  assert.ok(edge.includes("const allowedPeer = await directPeer(call.thread_id, actor.userId)"));
  assert.ok(edge.includes('if (action === "heartbeat")'));
  assert.ok(edge.includes("const permittedPeer = await directPeer(call.thread_id, actor.userId)"));
  assert.ok(edge.includes("await closeRevokedCall(call)"));
  assert.ok(edge.includes('last_error_code: "call_access_revoked"'));
  const switchStart = edge.indexOf("async function switchProvider(call: any, reason: string)");
  const incomingStart = edge.indexOf("async function incoming(userId: string)", switchStart);
  const switchBlock = edge.slice(switchStart, incomingStart);
  assert.ok(switchStart >= 0 && incomingStart > switchStart);
  assert.ok(switchBlock.includes("directPeer(call.thread_id, call.created_by)"));
  assert.ok(switchBlock.includes("await closeRevokedCall(call)"));
  assert.ok(switchBlock.includes('new Error("call_access_revoked")'));
  assert.ok(edge.includes("Re-read the preset before each new routing decision"));
  assert.ok(edge.includes('"conversation_members_unavailable"'));
  assert.ok(edge.includes('"conversation_access_check_failed"'));
  assert.ok(calls.includes('"conversation_members_unavailable"'));
  assert.ok(calls.includes('"conversation_access_check_failed"'));
});

test("l’échec d’un fournisseur demande un basculement serveur puis libère l’ancien média", () => {
  assert.match(calls, /api\("failover"/);
  assert.match(calls, /api\("joined"/);
  assert.match(calls, /call_access_revoked/);
  assert.match(calls, /NotAllowedError/);
  assert.match(calls, /await leaveProvider\(\)/);
  assert.match(edge, /call_expired_missed/);
  assert.match(edge, /provider_chain_exhausted/);
  assert.match(edge, /deactivateRoom/);
  assert.match(calls, /await leaveProvider\(\)/);
  assert.match(calls, /CALL_POLL_MS = 3500/);
  assert.match(calls, /incomingPending && next.status === "ringing"/);
  assert.match(calls, /Acceptez pour rejoindre/);
  assert.match(calls, /Sonnerie en cours/);
  assert.match(edge, /provider_session_version/);
  assert.match(edge, /provider_switched/);
  assert.match(edge, /async function confirmCallParticipantJoined/);
  assert.match(edge, /only then do we start accounting participant time/);
  assert.match(edge, /if \(action === "joined"\)/);
  assert.match(edge, /deactivateRoom/);
});

test("l’écran d’appel offre haut-parleur, microphone, caméra, caméra avant/arrière et économie de données", () => {
  assert.match(calls, /id="valexCallSpeaker"/);
  assert.match(calls, /id="valexCallMute"/);
  assert.match(calls, /id="valexCallCamera"/);
  assert.match(calls, /id="valexCallFlip"/);
  assert.match(calls, /id="valexCallData"/);
  assert.match(calls, /function toggleSpeaker/);
  assert.match(calls, /function flipCamera/);
  assert.match(calls, /function toggleDataSaver/);
  assert.match(calls, /updateVideoConstraints/);
  assert.match(calls, /restartTrack/);
  assert.match(calls, /width: 320/);
  assert.match(calls, /height: 240/);
  assert.match(calls, /frameRate: 15/);
});

test("les appels écrivent un événement système idempotent et notifient sans exposer les données d’appel au push", () => {
  assert.match(edge, /async function writeCallSystemMessage/);
  assert.match(edge, /kind: "system"/);
  assert.match(edge, /is_auto: true/);
  assert.match(edge, /client_msg_id: clientMessageId/);
  assert.match(edge, /created_at: createdAt/);
  assert.match(edge, /last_message_id: messageId/);
  assert.match(edge, /last_text: body/);
  assert.match(edge, /last_at: createdAt/);
  assert.match(edge, /async function callMessageId/);
  assert.match(edge, /async function notifyCallUser/);
  assert.match(edge, /"call_incoming"/);
  assert.match(edge, /const threadRoute = "\/#\/messages\/v2-"/);
  assert.match(edge, /triggerImmediateCallPush/);
  assert.match(edge, /"x-valex-push-key"/);
  assert.match(chat, /message\.kind === "system"/);
  assert.match(chat, /vchat2-system-event/);
  assert.match(chat, /article\.classList\.contains\("system"\)/);
});

test("les notifications de la personne connectée réveillent le panneau d’appel au premier plan", () => {
  assert.match(calls, /attachCallNotificationSubscription/);
  assert.match(calls, /table: "notifications"/);
  assert.match(calls, /filter: "user_id=eq\."/);
  assert.match(calls, /payload\?\.new\?\.kind === "call_incoming"/);
  assert.match(edge, /await admin\.rpc\("notify_user"/);
  assert.match(worker, /notificationclick/);
  assert.match(worker, /clients\.openWindow/);
});

test("les résumés système ont un style dédié, et restent hors des menus de messages", () => {
  const css = read("../site/account-messaging.css");
  assert.match(css, /\.vchat2-message\.system/);
  assert.match(css, /\.vchat2-system-event/);
});

test("les migrations d’appels gardent RLS et accès service_role uniquement, sans activer les dépenses", () => {
  for (const table of [
    "call_provider_settings",
    "call_sessions",
    "call_participants",
    "call_usage_monthly",
  ]) {
    assert.match(callsSchema, new RegExp("ALTER TABLE public\\." + table + " ENABLE ROW LEVEL SECURITY", "i"));
  }
  assert.match(callsSchema, /REVOKE ALL ON TABLE public\.call_provider_settings, public\.call_sessions/i);
  assert.match(callsSchema, /GRANT ALL ON TABLE public\.call_provider_settings, public\.call_sessions,[\s\S]*?TO service_role/i);
  assert.match(callsSchema, /paid_calls_enabled boolean not null default false/i);
  assert.match(callsSchema, /monthly_spend_cap_usd numeric\(10,2\) not null default 0/i);
  assert.match(callsSchema, /'cloudflare_realtimekit'[\s\S]*false, 0/);
  assert.match(callsSchema, /'livekit'[\s\S]*false, 0/);
  assert.match(callsSchema, /'agora'[\s\S]*false, 0/);
  assert.match(callsSchema, /'daily'[\s\S]*false, 0/);
  assert.match(callsQuota, /ALTER TABLE public\.call_provider_events ENABLE ROW LEVEL SECURITY/i);
  assert.match(callsQuota, /REVOKE ALL ON TABLE public\.call_provider_events FROM public, anon, authenticated/i);
  assert.match(callsQuota, /GRANT ALL ON TABLE public\.call_provider_events TO service_role/i);
  assert.match(callsQuota, /call_sessions_single_active_participant/);
  assert.doesNotMatch(callsSchema + callsQuota, /GRANT (?:SELECT|INSERT|UPDATE|DELETE|ALL)[^;]* TO (?:anon|authenticated)/i);
});

test("Realtime des appels est limité au caller et au callee, sans création ou modification directe", () => {
  assert.match(callReadRealtime, /ALTER TABLE public\.call_sessions ENABLE ROW LEVEL SECURITY/i);
  assert.match(callReadRealtime, /REVOKE ALL ON TABLE public\.call_sessions FROM anon, authenticated/i);
  assert.match(callReadRealtime, /GRANT SELECT ON TABLE public\.call_sessions TO authenticated/i);
  assert.match(callReadRealtime, /CREATE POLICY call_sessions_select_participants[\s\S]*?auth\.uid\(\) = created_by OR auth\.uid\(\) = target_user_id/i);
  assert.match(callReadRealtime, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.call_sessions/i);
  assert.doesNotMatch(callReadRealtime, /GRANT (?:INSERT|UPDATE|DELETE|ALL)[^;]* TO authenticated/i);
  assert.match(calls, /table: "call_sessions"/);
  assert.match(calls, /filter: "created_by=eq\."/);
  assert.match(calls, /filter: "target_user_id=eq\."/);
  assert.match(calls, /if \(activeCall && String\(activeCall\.id\) === String\(row\.id\)\)/);
  assert.match(calls, /void pollState\(false\)/);
});

test("la migration Realtime publie les notifications uniquement après vérification et sans toucher à leur RLS", () => {
  assert.match(notificationRealtime, /IF EXISTS \(SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'\)/);
  assert.match(notificationRealtime, /NOT EXISTS \([\s\S]*tablename = 'notifications'/);
  assert.match(notificationRealtime, /ALTER PUBLICATION supabase_realtime ADD TABLE public\.notifications/i);
  assert.doesNotMatch(notificationRealtime, /DISABLE ROW LEVEL SECURITY|DROP POLICY|CREATE POLICY|GRANT .*notifications/i);
});


test("les appels sans réponse sont finalisés côté serveur après expiration, même hors ligne", () => {
  assert.match(callMissedSweep, /UPDATE public\.call_sessions[\s\S]*status = 'missed'[\s\S]*WHERE status = 'ringing'[\s\S]*expires_at <= v_now/i);
  assert.match(callMissedSweep, /INSERT INTO public\.chat_messages/);
  assert.match(callMissedSweep, /kind, body, is_auto, client_msg_id, created_at/);
  assert.match(callMissedSweep, /UPDATE public\.chat_threads[\s\S]*last_message_id = v_message_id[\s\S]*last_text = v_body[\s\S]*last_at = v_now/);
  assert.match(callMissedSweep, /public\.notify_user\([\s\S]*'call_missed'/);
  assert.match(callMissedSweep, /REVOKE ALL ON FUNCTION private\.call_expire_missed\(\)[\s\S]*FROM PUBLIC, anon, authenticated/i);
  assert.match(callMissedSweep, /GRANT EXECUTE ON FUNCTION private\.call_expire_missed\(\)[\s\S]*TO service_role/i);
  assert.match(callMissedSweep, /cron\.schedule\(\$1, \$2, \$3\)/);
  assert.match(callMissedSweep, /'\* \* \* \* \*'/);
});

test("la fermeture des salles fournisseur est interne, signée, rejouable et sans fuite de secrets", () => {
  assert.match(roomCleanupMigration, /provider_room_closed_at/);
  assert.match(roomCleanupMigration, /provider_room_cleanup_attempted_at/);
  assert.match(roomCleanupMigration, /provider_room_cleanup_error/);
  assert.match(roomCleanupMigration, /vault\.create_secret/);
  assert.match(roomCleanupMigration, /call_cleanup_hmac_key/);
  assert.match(roomCleanupMigration, /extensions\.hmac/);
  assert.match(roomCleanupMigration, /net\.http_post/);
  assert.match(roomCleanupMigration, /valex-call-cleanup/);
  assert.match(roomCleanupMigration, /'\* \* \* \* \*'/);
  assert.match(roomCleanupMigration, /REVOKE ALL ON FUNCTION private\.call_dispatch_room_cleanup\(\)[\s\S]*FROM PUBLIC, anon, authenticated/i);
  assert.match(roomCleanupMigration, /GRANT EXECUTE ON FUNCTION private\.call_dispatch_room_cleanup\(\)[\s\S]*TO service_role/i);

  assert.match(roomCleanupEdge, /x-valex-timestamp/);
  assert.match(roomCleanupEdge, /x-valex-signature/);
  assert.match(roomCleanupEdge, /vault_get/);
  assert.match(roomCleanupEdge, /crypto\.subtle\.sign\("HMAC"/);
  assert.match(roomCleanupEdge, /cloudflare_realtime_api_token/);
  assert.match(roomCleanupEdge, /method: "PATCH"/);
  assert.match(roomCleanupEdge, /status: "INACTIVE"/);
  assert.match(roomCleanupEdge, /new LiveKitAPI/);
  assert.match(roomCleanupEdge, /deleteRoom/);
  assert.match(roomCleanupEdge, /provider_room_closed_at/);
  assert.match(roomCleanupEdge, /provider_room_cleanup_attempted_at/);
  assert.match(roomCleanupDeno, /"nodeModulesDir": "auto"/);
  assert.match(roomCleanupEdge, /\.or\("provider_room_cleanup_attempted_at\.is\.null/);
  assert.doesNotMatch(roomCleanupEdge, /console\.log|Authorization: "Bearer " \+ SERVICE_KEY/);
});

test("la télémétrie accepte les diagnostics de messages système et de notifications sans ouvrir la table", () => {
  for (const eventType of [
    "call_system_message_failed",
    "call_notification_failed",
    "call_push_dispatch_unavailable",
    "call_push_dispatch_failed",
    "call_thread_preview_failed",
  ]) {
    assert.ok(callEventTypesMigration.includes("'" + eventType + "'"));
  }
  assert.match(callEventTypesMigration, /DROP CONSTRAINT IF EXISTS call_provider_events_event_type_check/);
  assert.match(callEventTypesMigration, /ADD CONSTRAINT call_provider_events_event_type_check/);
  assert.doesNotMatch(callEventTypesMigration, /GRANT .*call_provider_events|DISABLE ROW LEVEL SECURITY/);
});

test("les appels acceptés et actifs expirent après leur bail et sont comptabilisés avant fermeture", () => {
  assert.match(idleCallExpiryMigration, /status IN \('accepted','active','switching'\)[\s\S]*expires_at <= v_now/i);
  assert.match(idleCallExpiryMigration, /public\.call_service_account_usage\(v_call\.id, v_call\.created_by\)/);
  assert.match(idleCallExpiryMigration, /status = 'ended'[\s\S]*call_session_expired/);
  assert.match(idleCallExpiryMigration, /UPDATE public\.call_participants[\s\S]*left_at = v_now/);
  assert.match(idleCallExpiryMigration, /INSERT INTO public\.chat_messages/);
  assert.match(idleCallExpiryMigration, /UPDATE public\.chat_threads[\s\S]*last_message_id = v_message_id/);
  assert.match(idleCallExpiryMigration, /call_stale_cleaned'[\s\S]*call_session_expired/);
  assert.match(idleCallExpiryMigration, /FOR UPDATE SKIP LOCKED/);
  assert.match(idleCallExpiryMigration, /concurrent heartbeat renewed the lease[\s\S]*CONTINUE;/i);
});

test("la file push donne la priorité aux appels entrants et aux alertes call_* avant les notifications ordinaires", () => {
  assert.match(callPushPriorityMigration, /CREATE OR REPLACE FUNCTION public\.push_due/);
  assert.match(callPushPriorityMigration, /n\.kind LIKE 'call\\_%'[\s\S]*?THEN 0 ELSE 1 END/);
  assert.match(callPushPriorityMigration, /n2\.kind LIKE 'call\\_%'[\s\S]*?THEN 0 ELSE 1 END/);
  assert.match(callPushPriorityMigration, /n2\.created_at END DESC NULLS LAST/);
  assert.match(callPushPriorityMigration, /FOR UPDATE OF d SKIP LOCKED/);
  assert.match(callPushPriorityMigration, /attempts < 5/);
  assert.match(callPushPriorityMigration, /GRANT EXECUTE ON FUNCTION public\.push_due\(integer\)[\s\S]*TO service_role/i);
  assert.match(callPushPriorityMigration, /REVOKE ALL ON FUNCTION public\.push_due\(integer\)[\s\S]*FROM PUBLIC, anon, authenticated/i);
});

test("le balayage SQL et le navigateur partagent exactement le même UUID SHA-256 pour un résumé d'appel", () => {
  assert.match(callSummaryIdempotencyMigration, /extensions\.digest\([\s\S]*'sha256'/);
  assert.match(callSummaryIdempotencyMigration, /convert_to\('valex-call-system:' \|\| v_closed\.id::text, 'UTF8'\)/);
  assert.match(callSummaryIdempotencyMigration, /substr\(v_hash, 1, 8\)[\s\S]*substr\(v_hash, 9, 4\)[\s\S]*'-5'[\s\S]*'-8'/);
  assert.match(callSummaryIdempotencyMigration, /ON CONFLICT \(thread_id, sender_id, client_msg_id\)/);
  assert.match(callSummaryIdempotencyMigration, /DO NOTHING/);
  assert.match(calls, /crypto\.subtle\.digest\([\s\S]*"SHA-256"/);
  assert.match(edge, /async function callMessageId/);
});
