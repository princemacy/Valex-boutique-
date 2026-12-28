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

test("les appels apparaissent uniquement dans une conversation directe acceptée et non bloquée", () => {
  assert.match(chat, /thread\.kind === "direct" && other && !blocked && !blockCheckFailed && !isRequest/);
  assert.match(chat, /activeMembers\.length === 2 && activeMembers\.every\(\(member\) => member\.accepted === true\)/);
  assert.match(chat, /id="vchat2AudioCall"/);
  assert.match(chat, /id="vchat2VideoCall"/);
  assert.match(chat, /window\.VAlexCalls\.start/);
});

test("le site charge les appels et le service worker met en cache uniquement le module public", () => {
  assert.ok(index.includes('<script type="module" src="/calls.js?v=20261227-call-chain1"></script>'));
  assert.match(sw, /valex-static-v115/);
  assert.ok(sw.includes('"/calls.js?v=20261227-call-chain1"'));
  const precache = sw.slice(sw.indexOf("const PRECACHE"), sw.indexOf("];", sw.indexOf("const PRECACHE")) + 2);
  assert.doesNotMatch(precache, /supabase|functions\/v1|call_sessions|auth_token/i);
  assert.ok(worker.includes("const VALEX_SW_SOURCE="));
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
