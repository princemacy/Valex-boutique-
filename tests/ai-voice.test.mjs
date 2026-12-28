import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

const migration = read("supabase/migrations/20261228050000_ai_voice_assistant.sql");
const issuer = read("supabase/functions/valex-ai-voice-token/index.ts");
const stream = read("supabase/functions/valex-ai-voice-stream/index.ts");
const hub = read("site/ai-hub.js");
const agent = read("site/agent.js");
const index = read("site/index.html");

test("les sessions vocales sont privées et ne stockent ni audio ni transcription", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.ai_voice_sessions/);
  assert.match(migration, /ALTER TABLE public\.ai_voice_sessions ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.ai_voice_sessions FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /GRANT ALL ON TABLE public\.ai_voice_sessions TO service_role/);
  assert.match(migration, /ticket_hash text NOT NULL UNIQUE/);
  assert.match(migration, /audio_bytes bigint NOT NULL/);
  assert.match(migration, /used_ms integer NOT NULL/);
  assert.doesNotMatch(migration, /\b(transcript|transcription_text|audio_blob|audio_url)\s+(text|bytea|jsonb)/i);
  assert.doesNotMatch(stream, /from\(["']ai_conversation_messages["']\)/);
  assert.doesNotMatch(stream, /from\(["']ai_voice_transcripts["']\)/);
  assert.match(stream, /task: "voice_transcription"/);
  assert.match(stream, /from\("ai_guard_events"\)/);
  assert.match(stream, /event_code: success \? "voice_session_completed" : "voice_session_failed"/);
  assert.match(stream, /duration_ms: usedMs/);
  assert.match(stream, /charged_credits: outcome\.data\?\.charged_credits/);
  assert.match(migration, /created_at < now\(\) - interval '30 days'/);
  assert.doesNotMatch(stream.slice(stream.indexOf('from("ai_log")'), stream.indexOf('from("ai_log")') + 500), /transcript\s*[:=]|audio_(?:blob|url)\s*[:=]/i);
});

test("un ticket vocal aléatoire est haché, à usage unique et réservé à l'utilisateur connecté", () => {
  assert.match(issuer, /admin\.auth\.getUser\(bearer\)/);
  assert.match(issuer, /crypto\.getRandomValues/);
  assert.match(issuer, /crypto\.subtle\.digest\("SHA-256"/);
  assert.match(issuer, /p_ticket_hash: ticketHash/);
  assert.match(issuer, /action === "cancel"/);
  assert.match(issuer, /action !== "prepare"/);
  assert.match(issuer, /profiles/);
  assert.match(issuer, /is_blocked/);
  assert.match(issuer, /shop/);
  assert.doesNotMatch(issuer, /DEEPGRAM_API_KEY|deepgramKey|Authorization:\s*["']Token/);
  assert.match(stream, /eq\("status", "reserved"\)/);
  assert.match(stream, /eq\("ticket_hash", ticketHash\)/);
  assert.match(stream, /ALLOWED_ORIGINS\.has\(origin\)/);
});

test("l'usage Pro est réservé avant le micro et restitué si la dictée échoue", () => {
  assert.match(migration, /svc_pro_quota_consume\(p_user, 'voice_min', 1\)/);
  assert.match(migration, /quota_reserved boolean NOT NULL DEFAULT false/);
  assert.match(migration, /svc_credit_reserve\(\s*p_user, p_mode, 'chat', v_op, v_idem, 1\s*\)/);
  assert.match(migration, /svc_credit_capture\(s\.hold_id\)/);
  assert.match(migration, /svc_credit_release\(\s*s\.hold_id/);
  assert.match(migration, /UPDATE public\.pro_quotas\s+SET used = used - 1/);
  assert.match(migration, /UPDATE public\.ai_usage\s+SET n = n - 1/);
  assert.match(migration, /p_mode IS NULL/);
  assert.match(migration, /max_duration_seconds/);
});

test("le relais Deepgram protège la clé, limite le flux et annule sans débit", () => {
  assert.match(stream, /vault_get/);
  assert.match(stream, /p_names: \["deepgram_2", "deepgram"\]/);
  assert.match(stream, /Authorization: "Token " \+ key/);
  assert.match(stream, /model: "nova-3"/);
  assert.match(stream, /language: "fr"/);
  assert.match(stream, /endpointing: "1000"/);
  assert.match(stream, /MAX_DURATION_MS = 60_000/);
  assert.match(stream, /MAX_AUDIO_BYTES = 1_920_000/);
  assert.match(stream, /command\.type === "cancel"/);
  assert.match(stream, /finish\("user_cancelled", false, 0\)/);
  assert.match(stream, /svc_ai_voice_session_settle/);
  assert.match(stream, /EdgeRuntime\?\.waitUntil/);
});

test("l'assistant vocal reste éphémère, reprend le mode acheteur/boutique et parle français", () => {
  assert.ok(agent.includes("ai-hub.js?v=20261228-voice-assistant1"));
  assert.ok(index.includes("agent.js?v=20261228-voice-assistant1"));
  assert.match(hub, /id="vahub-mic"/);
  assert.match(hub, /navigator\.mediaDevices\.getUserMedia/);
  assert.match(hub, /valex-ai-voice-token/);
  assert.match(hub, /valex-ai-voice-stream/);
  assert.match(hub, /sampleRate: 16000/);
  assert.match(hub, /language: "fr"/);
  assert.match(hub, /voice_ephemeral: true/);
  assert.match(hub, /window\.speechSynthesis\.speak\(utterance\)/);
  assert.match(hub, /utterance\.lang = "fr-FR"/);
  assert.match(hub, /Vous pouvez aussi saisir votre demande dans le champ de texte ci-dessous/);

  const start = hub.indexOf("async function requestVoiceAnswer");
  const end = hub.indexOf("async function finishVoiceClient", start);
  assert.ok(start >= 0 && end > start);
  const voiceTurn = hub.slice(start, end);
  assert.doesNotMatch(voiceTurn, /conversation_id\s*:/);
  assert.doesNotMatch(voiceTurn, /ai_conversation_messages/);
  assert.match(voiceTurn, /assistant\.task/);
  assert.match(voiceTurn, /assistant\.mode/);
});

test("une dictée ne peut pas continuer derrière le panneau ni mélanger deux conversations", () => {
  assert.match(hub, /document\.addEventListener\("visibilitychange"/);
  assert.match(hub, /if \(!document\.hidden\) return/);
  assert.match(hub, /if \(state\.voice\) void stopVoiceCapture\(true\)/);
  assert.match(hub, /window\.speechSynthesis\.cancel\(\)/);
  assert.match(hub, /if \(!state\.open \|\| document\.hidden\) return/);
  assert.match(hub, /state\.ephemeralMessages = \[\]/);
  assert.match(hub, /Terminez la dictée vocale avant de changer de conversation/);
  assert.match(hub, /Terminez ou annulez la dictée avant d’envoyer un autre message/);
});
