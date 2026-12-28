import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { AccessToken, LiveKitAPI } from "npm:livekit-server-sdk@2.21.0";
import { RtcTokenBuilder, RtcRole } from "npm:agora-token@2.0.7";
import { OPTIONAL_PROVIDER_SECRET_KEYS, PROVIDER_SECRET_KEYS, providerCredentialsReady, selectProviderChain, safeProviderError, validCallType, isCloudflareAudioRoomPreset } from "./core/policy.mjs";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const PUBLIC = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const ORIGINS = new Set(["https://valexboutique.store", "https://www.valexboutique.store", "https://qg.valexboutique.store"]);
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ORIGINS.has(origin) ? origin : "https://valexboutique.store",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (data: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors(origin), "Content-Type": "application/json", "Cache-Control": "no-store" } });
const admin = createClient(PROJECT_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const iso = () => new Date().toISOString();
const uuid = () => crypto.randomUUID();
const safeText = (v: unknown, n = 100) => String(v ?? "").trim().slice(0, n);
const validUuid = (v: unknown): v is string => typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);

type Actor = { userId: string; displayName: string; userClient: any };
type ProviderRoom = { provider_id: string; room_id: string; room_url: string | null };
type CloudflareAudioPresetStatus = {
  valid: boolean;
  status: "valid" | "missing" | "credentials_missing" | "not_found" | "wrong_type" | "permission_denied" | "lookup_failed";
  view_type: string | null;
};
async function cloudflareAudioPresetStatus(secrets: Record<string, string>): Promise<CloudflareAudioPresetStatus> {
  const presetName = safeText(secrets.cloudflare_realtime_audio_preset_name, 120);
  if (!presetName) return { valid: false, status: "missing", view_type: null };

  const token = safeText(secrets.cloudflare_realtime_api_token, 500);
  const accountId = safeText(secrets.cloudflare_realtime_account_id, 100);
  const appId = safeText(secrets.cloudflare_realtime_app_id, 100);
  if (!token || !accountId || !appId) {
    return { valid: false, status: "credentials_missing", view_type: null };
  }

  // Re-read the preset before each new routing decision. A stale cached
  // AUDIO_ROOM result could otherwise keep charging audio as voice after a
  // preset has been changed back to GROUP_CALL.
  const headers = { Authorization: "Bearer " + token };
  const base = "https://api.cloudflare.com/client/v4/accounts/" +
    encodeURIComponent(accountId) + "/realtime/kit/" + encodeURIComponent(appId) + "/presets";
  let result: CloudflareAudioPresetStatus;
  try {
    const listResponse = await fetch(
      base + "?search=" + encodeURIComponent(presetName) + "&page_no=1&per_page=100",
      { headers, signal: AbortSignal.timeout(8000) },
    );
    const listPayload = await listResponse.json().catch(() => ({}));
    if (!listResponse.ok || listPayload?.success !== true || !Array.isArray(listPayload?.data)) {
      result = {
        valid: false,
        status: listResponse.status === 403 ? "permission_denied" : "lookup_failed",
        view_type: null,
      };
    } else {
      const preset = listPayload.data.find((item: any) =>
        item?.name === presetName && typeof item?.id === "string" && item.id.length > 0
      );
      if (!preset) {
        result = { valid: false, status: "not_found", view_type: null };
      } else {
        const detailResponse = await fetch(base + "/" + encodeURIComponent(preset.id), {
          headers,
          signal: AbortSignal.timeout(8000),
        });
        const detailPayload = await detailResponse.json().catch(() => ({}));
        const details = detailPayload?.data;
        const viewType = safeText(details?.config?.view_type, 32) || null;
        const valid = detailResponse.ok &&
          detailPayload?.success === true &&
          isCloudflareAudioRoomPreset(presetName, [preset], details);
        result = {
          valid,
          status: valid ? "valid" :
            detailResponse.status === 403 ? "permission_denied" :
            viewType ? "wrong_type" : "lookup_failed",
          view_type: viewType,
        };
      }
    }
  } catch (_) {
    result = { valid: false, status: "lookup_failed", view_type: null };
  }

  return result;
}

async function authenticate(req: Request): Promise<Actor> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || !PROJECT_URL || !SERVICE || !PUBLIC) throw Object.assign(new Error("unauthorized"), { httpStatus: 401 });
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data?.user) throw Object.assign(new Error("invalid_session"), { httpStatus: 401 });
  const userClient = createClient(PROJECT_URL, PUBLIC, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + token } },
  });
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("first_name,last_name,username,is_blocked").eq("id", data.user.id).maybeSingle();
  if (profileError || !profile || profile.is_blocked) throw Object.assign(new Error("account_unavailable"), { httpStatus: 403 });
  const displayName = safeText([profile.first_name, profile.last_name].filter(Boolean).join(" ") || profile.username || "Membre VAlex");
  return { userId: data.user.id, displayName, userClient };
}

async function loadSecrets() {
  const names = [...Object.values(PROVIDER_SECRET_KEYS).flat(), ...OPTIONAL_PROVIDER_SECRET_KEYS];
  const { data, error } = await admin.rpc("vault_get", { p_names: names });
  if (error || !data || typeof data !== "object") throw new Error("provider_secret_store_unavailable");
  return data as Record<string, string>;
}

async function loadProviderState() {
  const month = new Date();
  const monthStart = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const [{ data: settings, error: settingsError }, { data: usage, error: usageError }] = await Promise.all([
    admin.from("call_provider_settings").select("*").order("priority", { ascending: true }),
    admin.from("call_usage_monthly").select("*").eq("month_start", monthStart),
  ]);
  if (settingsError || usageError) throw new Error("provider_state_read_failed");
  const usageByProvider: Record<string, any> = {};
  for (const row of usage || []) usageByProvider[row.provider_id] = row;
  return { settings: settings || [], usageByProvider };
}

async function getChain(type: "audio" | "video", afterPriority = 0) {
  const [state, secrets] = await Promise.all([loadProviderState(), loadSecrets()]);
  const cloudflareCandidate = state.settings.some((row: any) =>
    row.provider_id === "cloudflare_realtimekit" &&
    row.enabled === true &&
    Number(row.priority) > Number(afterPriority || 0)
  );
  const audioPreset = type === "audio" && cloudflareCandidate
    ? await cloudflareAudioPresetStatus(secrets)
    : null;
  const chain = selectProviderChain({
    ...state,
    secrets,
    callType: type,
    afterPriority,
    cloudflareAudioPresetVerified: type !== "audio" || audioPreset?.valid === true,
  });
  return { secrets, state, chain, audioPreset };
}

function liveKitHost(value: string) {
  const u = new URL(value);
  if (u.protocol === "wss:") u.protocol = "https:";
  if (u.protocol === "ws:") u.protocol = "http:";
  if (!["https:", "http:"].includes(u.protocol)) throw new Error("livekit_host_invalid");
  return u.origin;
}
function liveKitWsUrl(value: string) {
  const u = new URL(value);
  if (u.protocol === "https:") u.protocol = "wss:";
  if (u.protocol === "http:") u.protocol = "ws:";
  if (!["wss:", "ws:"].includes(u.protocol)) throw new Error("livekit_host_invalid");
  return u.toString().replace(/\/$/, "");
}

async function makeRoom(provider: string, secrets: Record<string, string>, roomKey: string = uuid()): Promise<ProviderRoom> {
  if (provider === "cloudflare_realtimekit") {
    const account = encodeURIComponent(secrets.cloudflare_realtime_account_id);
    const app = encodeURIComponent(secrets.cloudflare_realtime_app_id);
    const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account + "/realtime/kit/" + app + "/meetings", {
      method: "POST",
      headers: { Authorization: "Bearer " + secrets.cloudflare_realtime_api_token, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "VAlex audio/video call" }),
      signal: AbortSignal.timeout(12000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload?.success !== true || !payload?.data?.id) {
      throw Object.assign(new Error("cloudflare_meeting_create_failed"), { status: response.status });
    }
    return { provider_id: provider, room_id: String(payload.data.id), room_url: null };
  }

  if (provider === "livekit") {
    const api = new LiveKitAPI({
      host: liveKitHost(secrets.livekit_server_url),
      apiKey: secrets.livekit_api_key,
      secret: secrets.livekit_api_secret,
    });
    const name = "va-" + roomKey.replace(/-/g, "");
    await api.room.createRoom({ name, emptyTimeout: 90, maxParticipants: 2 });
    return { provider_id: provider, room_id: name, room_url: liveKitWsUrl(secrets.livekit_server_url) };
  }

  if (provider === "agora") {
    return { provider_id: provider, room_id: "va-" + roomKey.replace(/-/g, ""), room_url: null };
  }
  throw new Error("provider_not_supported");
}

async function deactivateRoom(room: ProviderRoom, secrets: Record<string, string>) {
  try {
    if (room.provider_id === "cloudflare_realtimekit") {
      await fetch("https://api.cloudflare.com/client/v4/accounts/" +
        encodeURIComponent(secrets.cloudflare_realtime_account_id) + "/realtime/kit/" +
        encodeURIComponent(secrets.cloudflare_realtime_app_id) + "/meetings/" +
        encodeURIComponent(room.room_id), {
          method: "PATCH",
          headers: { Authorization: "Bearer " + secrets.cloudflare_realtime_api_token, "Content-Type": "application/json" },
          body: JSON.stringify({ status: "INACTIVE" }),
          signal: AbortSignal.timeout(8000),
        });
    } else if (room.provider_id === "livekit") {
      const api = new LiveKitAPI({
        host: liveKitHost(secrets.livekit_server_url),
        apiKey: secrets.livekit_api_key,
        secret: secrets.livekit_api_secret,
      });
      await api.room.deleteRoom(room.room_id);
    }
  } catch (_) { /* best-effort cleanup only */ }
}

async function event(callId: string | null, provider: string, kind: string, reason: string | null = null) {
  try {
    await admin.from("call_provider_events").insert({
      call_id: callId, provider_id: provider, event_type: kind, reason_code: reason,
    });
  } catch (_) { /* telemetry never interrupts a call */ }
}

async function directPeer(threadId: string, actorId: string) {
  const { data: thread, error: threadError } = await admin.from("chat_threads")
    .select("id,kind").eq("id", threadId).maybeSingle();
  if (threadError || !thread || thread.kind !== "direct") {
    throw Object.assign(new Error("direct_conversation_required"), { httpStatus: 403 });
  }
  const { data: members, error } = await admin.from("chat_members")
    .select("user_id,accepted,left_at").eq("thread_id", threadId);
  if (error || !Array.isArray(members)) {
    throw Object.assign(new Error("conversation_members_unavailable"), { httpStatus: 503 });
  }
  const active = members.filter((m) => m.left_at == null);
  if (active.length !== 2 || !active.every((m) => m.accepted === true)) {
    throw Object.assign(new Error("conversation_not_accepted"), { httpStatus: 403 });
  }
  const other = active.find((m) => m.user_id !== actorId);
  if (!active.some((m) => m.user_id === actorId) || !other) {
    throw Object.assign(new Error("conversation_access_denied"), { httpStatus: 403 });
  }
  const [
    { data: blockedByActor, error: actorBlockError },
    { data: blockedByPeer, error: peerBlockError },
    { data: otherProfile, error: profileError },
  ] = await Promise.all([
    admin.from("chat_blocks").select("blocker_id").eq("blocker_id", actorId).eq("blocked_id", other.user_id).maybeSingle(),
    admin.from("chat_blocks").select("blocker_id").eq("blocker_id", other.user_id).eq("blocked_id", actorId).maybeSingle(),
    admin.from("profiles").select("is_blocked").eq("id", other.user_id).maybeSingle(),
  ]);
  if (actorBlockError || peerBlockError || profileError) {
    throw Object.assign(new Error("conversation_access_check_failed"), { httpStatus: 503 });
  }
  if (blockedByActor || blockedByPeer || !otherProfile || otherProfile.is_blocked) {
    throw Object.assign(new Error("calls_not_allowed_for_this_contact"), { httpStatus: 403 });
  }
  return other.user_id;
}

async function closeRevokedCall(call: any) {
  const closedAt = iso();
  const { data: closed, error: closeError } = await admin.from("call_sessions").update({
    status: "ended",
    last_error_code: "call_access_revoked",
    ended_at: closedAt,
    last_activity_at: closedAt,
  }).eq("id", call.id)
    .in("status", ["ringing", "accepted", "active", "switching"])
    .select("*").maybeSingle();
  if (closeError) throw new Error("incoming_call_revocation_failed");

  if (closed) {
    const { error: participantError } = await admin.from("call_participants").update({ left_at: closedAt })
      .eq("call_id", call.id).is("left_at", null);
    if (participantError) throw new Error("call_participant_revocation_failed");
    if (call.provider_id && call.provider_room_id) {
      const secrets = await loadSecrets().catch(() => ({} as Record<string, string>));
      await deactivateRoom({
        provider_id: call.provider_id,
        room_id: call.provider_room_id,
        room_url: call.provider_room_url,
      }, secrets);
      await event(call.id, call.provider_id, "call_stale_cleaned", "call_access_revoked");
    }
    await writeCallSystemMessage(closed, "ended", closedAt);
    return closed;
  }
  return await getCall(call.id);
}

async function getCall(id: string) {
  const { data, error } = await admin.from("call_sessions").select("*").eq("id", id).maybeSingle();
  if (error || !data) throw Object.assign(new Error("call_not_found"), { httpStatus: 404 });
  return data;
}
function assertMember(call: any, userId: string) {
  if (call.created_by !== userId && call.target_user_id !== userId) {
    throw Object.assign(new Error("call_access_denied"), { httpStatus: 403 });
  }
}

async function snapshot(call: any) {
  const ids = [call.created_by, call.target_user_id];
  const [{ data: profiles }, { data: participants }] = await Promise.all([
    admin.from("profiles").select("id,first_name,last_name,username,avatar_url").in("id", ids),
    admin.from("call_participants").select("user_id,left_at,last_seen_at,provider_session_version").eq("call_id", call.id),
  ]);
  const byId = new Map((profiles || []).map((p: any) => [p.id, p]));
  const show = (id: string) => {
    const p: any = byId.get(id);
    return p ? {
      display_name: safeText([p.first_name, p.last_name].filter(Boolean).join(" ") || p.username || "Membre VAlex"),
      avatar_url: p.avatar_url || null,
    } : null;
  };
  return {
    id: call.id, thread_id: call.thread_id, call_type: call.call_type, status: call.status,
    provider_id: call.provider_id, provider_session_version: call.provider_session_version,
    switch_count: call.switch_count, switch_reason: call.switch_reason, last_error_code: call.last_error_code,
    created_by: call.created_by, target_user_id: call.target_user_id,
    caller: show(call.created_by), target: show(call.target_user_id),
    participants: (participants || []).map((p: any) => ({
      user_id: p.user_id, connected: p.left_at == null && p.last_seen_at != null,
      provider_session_version: p.provider_session_version,
    })),
    created_at: call.created_at, accepted_at: call.accepted_at, started_at: call.started_at,
    ended_at: call.ended_at, expires_at: call.expires_at,
  };
}

async function cleanupStaleThreadCalls(threadId: string) {
  const now = Date.now();
  const nowText = new Date(now).toISOString();
  const staleBefore = new Date(now - 3 * 60 * 1000).toISOString();
  const { data: rows, error } = await admin.from("call_sessions")
    .select("*")
    .eq("thread_id", threadId)
    .in("status", ["ringing", "accepted", "active", "switching"]);
  if (error) throw new Error("stale_call_lookup_failed");

  const secrets = await loadSecrets();
  for (const call of rows || []) {
    const expired = Date.parse(call.expires_at) <= now;
    const stale = Date.parse(call.last_activity_at) <= Date.parse(staleBefore);
    if (!expired && !stale) continue;

    if (call.status === "active") {
      const { error: meterError } = await admin.rpc("call_service_account_usage", {
        p_call_id: call.id,
        p_actor_id: call.created_by,
      });
      if (meterError) throw new Error("stale_call_usage_finalization_failed");
    }
    const finalStatus = call.status === "ringing" && expired ? "missed" : "ended";
    const { data: closed, error: closeError } = await admin.from("call_sessions")
      .update({
        status: finalStatus,
        last_error_code: stale ? "call_session_stale" : null,
        ended_at: nowText,
        last_activity_at: nowText,
      })
      .eq("id", call.id)
      .in("status", ["ringing", "accepted", "active", "switching"])
      .select("*")
      .maybeSingle();
    if (closeError) throw new Error("stale_call_cleanup_failed");

    if (closed && call.provider_id && call.provider_room_id) {
      await deactivateRoom({
        provider_id: call.provider_id,
        room_id: call.provider_room_id,
        room_url: call.provider_room_url,
      }, secrets);
      await event(call.id, call.provider_id, "call_stale_cleaned", "call_session_stale");
    }
    if (closed) {
      await admin.from("call_participants")
        .update({ left_at: nowText })
        .eq("call_id", call.id)
        .is("left_at", null);
      await writeCallSystemMessage(closed, finalStatus, nowText);
      if (finalStatus === "missed") {
        await notifyCallUser(
          closed.created_by,
          closed,
          "call_missed",
          "Appel manqué",
          "Votre appel VAlex est resté sans réponse.",
        );
      }
    }
  }
}


async function callMessageId(callId: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("valex-call-system:" + callId),
  );
  const bytes = new Uint8Array(digest).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) +
    "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}

function callSystemText(call: any, status: string, endedAt = iso()) {
  const kind = call.call_type === "video" ? "Appel vidéo" : "Appel vocal";
  if (status === "missed") return kind + " manqué";
  if (status === "declined") return kind + " refusé";
  if (status === "failed") return kind + " interrompu";
  if (status === "ended" && !call.started_at) return kind + " annulé";

  const startMs = Date.parse(call.started_at || "");
  const endMs = Date.parse(endedAt || call.ended_at || "");
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return kind + " terminé";
  }
  const seconds = Math.max(1, Math.floor((endMs - startMs) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const duration = minutes > 0
    ? minutes + " min" + (rest > 0 ? " " + rest + " s" : "")
    : seconds + " s";
  return kind + " · " + duration;
}

async function writeCallSystemMessage(call: any, status: string, endedAt = iso()) {
  if (!call?.id || !call?.thread_id || !call?.created_by) return false;
  try {
    const clientMessageId = await callMessageId(call.id);
    const createdAt = endedAt || iso();
    const body = callSystemText(call, status, createdAt);
    const { data: inserted, error } = await admin.from("chat_messages").insert({
      thread_id: call.thread_id,
      sender_id: call.created_by,
      kind: "system",
      body,
      is_auto: true,
      client_msg_id: clientMessageId,
      created_at: createdAt,
    }).select("id").maybeSingle();
    if (error && error.code !== "23505") {
      await event(call.id, call.provider_id, "call_system_message_failed", safeText(error.message, 100));
      return false;
    }

    let messageId = inserted?.id || null;
    if (!messageId) {
      const existing = await admin.from("chat_messages").select("id")
        .eq("thread_id", call.thread_id)
        .eq("sender_id", call.created_by)
        .eq("client_msg_id", clientMessageId)
        .maybeSingle();
      if (existing.error) throw new Error("call_system_message_lookup_failed");
      messageId = existing.data?.id || null;
    }
    if (messageId) {
      const { error: threadError } = await admin.from("chat_threads").update({
        last_message_id: messageId,
        last_text: body,
        last_at: createdAt,
      }).eq("id", call.thread_id).lte("last_at", createdAt);
      if (threadError) {
        await event(call.id, call.provider_id, "call_thread_preview_failed", safeText(threadError.message, 100));
      }
    }
    return true;
  } catch (error) {
    await event(call.id, call.provider_id, "call_system_message_failed", safeText(error, 100));
    return false;
  }
}

function triggerImmediateCallPush(callId: string, providerId: string) {
  const task = (async () => {
    try {
      const { data: secrets, error: secretError } = await admin.rpc("vault_get", {
        p_names: ["push_dispatch_key"],
      });
      if (secretError || !secrets?.push_dispatch_key) {
        await event(callId, providerId, "call_push_dispatch_unavailable", "push_dispatch_key_missing");
        return;
      }

      const { data, error } = await admin.functions.invoke("valex-push", {
        body: { limit: 25 },
        headers: { "x-valex-push-key": String(secrets.push_dispatch_key) },
      });
      if (error || data?.ok !== true) {
        await event(callId, providerId, "call_push_dispatch_failed", safeText(error?.message || data?.error || "push_dispatch_failed", 100));
      }
    } catch (error) {
      await event(callId, providerId, "call_push_dispatch_failed", safeText(error, 100));
    }
  })();

  const runtime = globalThis as typeof globalThis & {
    EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void };
  };
  if (runtime.EdgeRuntime?.waitUntil) runtime.EdgeRuntime.waitUntil(task);
  else void task;
}

async function notifyCallUser(
  userId: string,
  call: any,
  kind: string,
  title: string,
  body: string,
) {
  if (!userId || !call?.id || !call?.thread_id) return false;
  const threadRoute = "/#/messages/v2-" + encodeURIComponent(call.thread_id);
  try {
    const { error } = await admin.rpc("notify_user", {
      p_user: userId,
      p_kind: kind,
      p_title: title,
      p_body: body,
      p_dedupe_key: "call:" + call.id + ":" + kind + ":" + userId,
      p_data: {
        url: threadRoute,
        tag: "valex-call-" + call.id.slice(0, 40),
        call_id: call.id,
        thread_id: call.thread_id,
      },
    });
    if (error) {
      await event(call.id, call.provider_id, "call_notification_failed", safeText(error.message, 100));
      return false;
    }
    // Do not wait two minutes for the scheduled dispatcher: ring time is 60 seconds.
    triggerImmediateCallPush(call.id, call.provider_id);
    return true;
  } catch (error) {
    await event(call.id, call.provider_id, "call_notification_failed", safeText(error, 100));
    return false;
  }
}

async function startCall(actor: Actor, body: any) {
  const threadId = body?.thread_id;
  const type = body?.call_type;
  if (!validUuid(threadId) || !validCallType(type)) {
    throw Object.assign(new Error("invalid_call_request"), { httpStatus: 400 });
  }
  const targetId = await directPeer(threadId, actor.userId);
  // Release an expired ringing call or a call with no server heartbeat before
  // creating another room. This prevents a stale row from blocking this chat
  // forever through the unique one-open-call-per-thread index.
  await cleanupStaleThreadCalls(threadId);
  const { chain, secrets } = await getChain(type);
  if (!chain.length) throw Object.assign(new Error("no_free_provider_available"), { httpStatus: 503 });

  let room: ProviderRoom | null = null;
  let failedReason = "no_provider_accepted_request";
  for (const provider of chain) {
    try {
      room = await makeRoom(provider.provider_id, secrets);
      await event(null, provider.provider_id, "selected");
      break;
    } catch (error) {
      failedReason = safeProviderError(error);
      await event(null, provider.provider_id, "provider_failed", failedReason);
    }
  }
  if (!room) throw Object.assign(new Error("providers_unavailable"), { httpStatus: 503 });

  const { data: call, error } = await admin.from("call_sessions").insert({
    thread_id: threadId, created_by: actor.userId, target_user_id: targetId,
    call_type: type, status: "ringing", provider_id: room.provider_id,
    provider_room_id: room.room_id, provider_room_url: room.room_url,
    expires_at: new Date(Date.now() + 60000).toISOString(), last_activity_at: iso(),
  }).select("*").single();

  if (error || !call) {
    await deactivateRoom(room, secrets);
    if (error?.code === "23505") throw Object.assign(new Error("call_already_in_progress"), { httpStatus: 409 });
    throw new Error("call_create_failed");
  }
  await event(call.id, room.provider_id, "call_started");
  await notifyCallUser(
    call.target_user_id,
    call,
    "call_incoming",
    "Appel entrant sur VAlex",
    "Vous recevez un appel VAlex. Touchez cette notification pour ouvrir la conversation.",
  );
  return await snapshot(call);
}

async function makeJoinCredentials(call: any, actor: Actor, secrets: Record<string, string>) {
  const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();

  if (call.provider_id === "cloudflare_realtimekit") {
    const account = encodeURIComponent(secrets.cloudflare_realtime_account_id);
    const app = encodeURIComponent(secrets.cloudflare_realtime_app_id);
    const old = await admin.from("call_participants").select("provider_participant_id")
      .eq("call_id", call.id).eq("user_id", actor.userId)
      .eq("provider_session_version", call.provider_session_version).maybeSingle();

    let participantId = old.data?.provider_participant_id || null;
    let token = "";
    if (participantId) {
      const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account +
        "/realtime/kit/" + app + "/meetings/" + encodeURIComponent(call.provider_room_id) +
        "/participants/" + encodeURIComponent(participantId) + "/token", {
          method: "POST",
          headers: { Authorization: "Bearer " + secrets.cloudflare_realtime_api_token, "Content-Type": "application/json" },
          body: JSON.stringify({ expires_on: expires }),
          signal: AbortSignal.timeout(10000),
        });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.success !== true || !result?.data?.token) {
        throw Object.assign(new Error("cloudflare_participant_refresh_failed"), { status: response.status });
      }
      token = String(result.data.token);
    } else {
      const customId = call.id.replace(/-/g, "") + "-" + actor.userId.replace(/-/g, "").slice(0, 12) + "-" + call.provider_session_version;
      const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + account +
        "/realtime/kit/" + app + "/meetings/" + encodeURIComponent(call.provider_room_id) + "/participants", {
          method: "POST",
          headers: { Authorization: "Bearer " + secrets.cloudflare_realtime_api_token, "Content-Type": "application/json" },
          body: JSON.stringify({
            name: actor.displayName,
            custom_participant_id: customId,
            preset_name: call.call_type === "audio"
              ? secrets.cloudflare_realtime_audio_preset_name
              : (secrets.cloudflare_realtime_video_preset_name || "group_call_host"),
            token: { expires_on: expires },
          }),
          signal: AbortSignal.timeout(10000),
        });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.success !== true || !result?.data?.id || !result?.data?.token) {
        throw Object.assign(new Error("cloudflare_participant_create_failed"), { status: response.status });
      }
      participantId = String(result.data.id);
      token = String(result.data.token);
    }
    return { provider_id: call.provider_id, meeting_id: call.provider_room_id, participant_id: participantId, auth_token: token };
  }

  if (call.provider_id === "livekit") {
    const access = new AccessToken(secrets.livekit_api_key, secrets.livekit_api_secret, {
      identity: actor.userId, name: actor.displayName, ttl: "1h",
    });
    access.addGrant({ roomJoin: true, room: call.provider_room_id, canPublish: true, canSubscribe: true });
    return {
      provider_id: call.provider_id, server_url: call.provider_room_url,
      room_name: call.provider_room_id, token: await access.toJwt(),
    };
  }

  if (call.provider_id === "agora") {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(actor.userId));
    const uid = new DataView(digest).getUint32(0, false) || 1;
    const token = RtcTokenBuilder.buildTokenWithUid(
      secrets.agora_app_id, secrets.agora_app_certificate, call.provider_room_id, uid, RtcRole.PUBLISHER, 3600, 3600,
    );
    if (typeof token !== "string" || !token.startsWith("006")) throw new Error("agora_token_generation_failed");
    return { provider_id: call.provider_id, app_id: secrets.agora_app_id, channel: call.provider_room_id, uid, token };
  }
  throw new Error("provider_not_supported");
}

async function markJoined(call: any, userId: string, participantId: string | null) {
  const { error } = await admin.from("call_participants").upsert({
    call_id: call.id, user_id: userId, provider_participant_id: participantId,
    provider_session_version: call.provider_session_version,
    connected_at: iso(), last_seen_at: iso(), left_at: null,
  }, { onConflict: "call_id,user_id" });
  if (error) throw new Error("call_participant_update_failed");

  const { data: joined, error: joinedError } = await admin.from("call_participants")
    .select("user_id").eq("call_id", call.id)
    .eq("provider_session_version", call.provider_session_version).is("left_at", null);
  if (joinedError) throw new Error("call_participant_state_failed");
  if ((joined || []).length >= 2 && ["accepted", "switching"].includes(call.status)) {
    const { error: activeError } = await admin.from("call_sessions").update({
      status: "active", started_at: call.started_at || iso(),
      last_accounted_at: iso(), last_activity_at: iso(),
    }).eq("id", call.id).eq("provider_session_version", call.provider_session_version);
    if (activeError) throw new Error("call_activation_failed");
  }
}

async function joinCall(call: any, actor: Actor) {
  assertMember(call, actor.userId);
  if (call.status === "ringing" && call.created_by !== actor.userId) {
    throw Object.assign(new Error("accept_call_before_joining"), { httpStatus: 409 });
  }
  if (!["ringing", "accepted", "switching", "active"].includes(call.status)) {
    throw Object.assign(new Error("call_not_joinable"), { httpStatus: 409 });
  }
  const otherId = call.created_by === actor.userId ? call.target_user_id : call.created_by;
  const allowedPeer = await directPeer(call.thread_id, actor.userId);
  if (allowedPeer !== otherId) {
    throw Object.assign(new Error("call_access_revoked"), { httpStatus: 403 });
  }
  const secrets = await loadSecrets();
  let credentials: any;
  try {
    credentials = await makeJoinCredentials(call, actor, secrets);
  } catch (error) {
    // Tag only media-provider failures. Membership, privacy and Vault access
    // errors must never cause a provider switch.
    throw Object.assign(error instanceof Error ? error : new Error("provider_connection_failed"), {
      providerFailure: true,
    });
  }
  // Issuing a token is not proof that the media SDK joined the room. The
  // browser must call the separate "joined" action after the provider
  // connection succeeds; only then do we start accounting participant time.
  return { call_id: call.id, ...credentials, provider_session_version: call.provider_session_version };
}

async function confirmCallParticipantJoined(call: any, actor: Actor, body: any) {
  assertMember(call, actor.userId);
  const expectedVersion = Number(body?.provider_session_version);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw Object.assign(new Error("invalid_provider_session_version"), { httpStatus: 400 });
  }
  if (expectedVersion !== Number(call.provider_session_version)) {
    return { stale_session: true, call: await snapshot(call) };
  }
  const callerJoiningBeforeAnswer = call.status === "ringing" && call.created_by === actor.userId;
  if (!callerJoiningBeforeAnswer && !["accepted", "switching", "active"].includes(call.status)) {
    throw Object.assign(new Error("call_not_joinable"), { httpStatus: 409 });
  }

  const otherId = call.created_by === actor.userId ? call.target_user_id : call.created_by;
  const allowedOther = await directPeer(call.thread_id, actor.userId);
  if (allowedOther !== otherId) {
    throw Object.assign(new Error("call_access_revoked"), { httpStatus: 403 });
  }

  const participantId = call.provider_id === "cloudflare_realtimekit"
    ? safeText(body?.provider_participant_id, 180)
    : null;
  if (call.provider_id === "cloudflare_realtimekit" && !participantId) {
    throw Object.assign(new Error("provider_participant_id_required"), { httpStatus: 400 });
  }

  await markJoined(call, actor.userId, participantId);
  await event(call.id, call.provider_id, "participant_joined");
  return { stale_session: false, call: await snapshot(await getCall(call.id)) };
}

async function switchProvider(call: any, reason: string) {
  try {
    const permittedPeer = await directPeer(call.thread_id, call.created_by);
    if (permittedPeer !== call.target_user_id) {
      throw Object.assign(new Error("call_access_revoked"), { httpStatus: 403 });
    }
  } catch (accessError) {
    if (Number((accessError as any)?.httpStatus || 0) !== 403) throw accessError;
    await closeRevokedCall(call);
    throw Object.assign(new Error("call_access_revoked"), { httpStatus: 403 });
  }

  if (call.status === "active") {
    const { error: meterError } = await admin.rpc("call_service_account_usage", {
      p_call_id: call.id,
      p_actor_id: call.created_by,
    });
    if (meterError) throw new Error("call_usage_finalization_failed");
  }
  const state = await loadProviderState();
  const currentPriority = Number(state.settings.find((row: any) => row.provider_id === call.provider_id)?.priority || 0);
  const { secrets, chain } = await getChain(call.call_type, currentPriority);
  const expectedVersion = Number(call.provider_session_version);
  const reasonCode = reason === "quota" ? "quota_safety_threshold_reached" : "provider_connection_failed";

  for (const candidate of chain) {
    let room: ProviderRoom | null = null;
    try {
      room = await makeRoom(candidate.provider_id, secrets, call.id + "-" + (expectedVersion + 1));
      const { data: updated, error } = await admin.from("call_sessions").update({
        provider_id: room.provider_id, provider_room_id: room.room_id, provider_room_url: room.room_url,
        provider_session_version: expectedVersion + 1,
        switch_count: Number(call.switch_count || 0) + 1,
        switch_reason: reasonCode, last_error_code: null,
        status: call.status === "ringing" ? "ringing" : "switching", last_accounted_at: iso(), last_activity_at: iso(),
      }).eq("id", call.id).eq("provider_session_version", expectedVersion)
        .eq("provider_id", call.provider_id)
        .in("status", ["ringing", "accepted", "active", "switching"])
        .select("*").maybeSingle();
      if (error || !updated) {
        await deactivateRoom(room, secrets);
        return { switched: false, call: await snapshot(await getCall(call.id)), reason: "switch_already_handled" };
      }
      await admin.from("call_participants").update({ left_at: iso() })
        .eq("call_id", call.id).lt("provider_session_version", expectedVersion + 1);
      await deactivateRoom({
        provider_id: call.provider_id,
        room_id: call.provider_room_id,
        room_url: call.provider_room_url,
      }, secrets);
      await event(call.id, candidate.provider_id, "provider_switched", reasonCode);
      return { switched: true, call: await snapshot(updated) };
    } catch (error) {
      if (room) await deactivateRoom(room, secrets);
      await event(call.id, candidate.provider_id, "provider_failed", safeProviderError(error));
    }
  }

  const { data: failed } = await admin.from("call_sessions").update({
    status: "failed", last_error_code: "no_free_fallback_provider",
    switch_reason: reasonCode, ended_at: iso(), last_activity_at: iso(),
  }).eq("id", call.id).eq("provider_session_version", expectedVersion)
    .in("status", ["ringing", "accepted", "active", "switching"]).select("*").maybeSingle();
  if (failed) {
    await admin.from("call_participants").update({ left_at: iso() })
      .eq("call_id", call.id).is("left_at", null);
    if (call.provider_id && call.provider_room_id) {
      await deactivateRoom({
        provider_id: call.provider_id,
        room_id: call.provider_room_id,
        room_url: call.provider_room_url,
      }, secrets);
    }
  }
  await event(call.id, call.provider_id, "provider_chain_exhausted", "no_free_fallback_provider");
  if (failed) {
    await writeCallSystemMessage(failed, "failed", failed.ended_at);
    await notifyCallUser(
      failed.target_user_id,
      failed,
      "call_failed",
      "Appel interrompu",
      "La connexion média n’a pas pu être établie.",
    );
  }
  return { switched: false, call: await snapshot(failed || await getCall(call.id)), reason: "no_free_fallback_provider" };
}

async function incoming(userId: string) {
  const now = iso();
  const { data: expiredRows, error: expiredError } = await admin.from("call_sessions").select("*")
    .eq("target_user_id", userId).eq("status", "ringing").lte("expires_at", now);
  if (expiredError) throw new Error("incoming_calls_unavailable");
  const secrets = (expiredRows || []).length
    ? await loadSecrets().catch(() => ({} as Record<string, string>))
    : {};
  let expiredCount = 0;
  for (const call of expiredRows || []) {
    const { data: closed, error: closeError } = await admin.from("call_sessions").update({
      status: "missed", ended_at: now, last_activity_at: now,
    }).eq("id", call.id).eq("status", "ringing").lte("expires_at", now).select("*").maybeSingle();
    if (closeError) throw new Error("incoming_call_expiry_failed");
    if (!closed) continue;
    expiredCount += 1;
    await admin.from("call_participants").update({ left_at: now })
      .eq("call_id", call.id).is("left_at", null);
    if (call.provider_id && call.provider_room_id) {
      await deactivateRoom({
        provider_id: call.provider_id,
        room_id: call.provider_room_id,
        room_url: call.provider_room_url,
      }, secrets);
      await event(call.id, call.provider_id, "call_stale_cleaned", "call_expired_missed");
    }
    await writeCallSystemMessage(closed, "missed", now);
    await notifyCallUser(
      closed.created_by,
      closed,
      "call_missed",
      "Appel manqué",
      "Votre appel VAlex est resté sans réponse.",
    );
  }

  const { data, error } = await admin.from("call_sessions").select("*")
    .eq("target_user_id", userId).eq("status", "ringing").gt("expires_at", iso())
    .order("created_at", { ascending: false }).limit(5);
  if (error) throw new Error("incoming_calls_unavailable");
  const calls = [];
  for (const call of data || []) {
    let permitted = false;
    try {
      const peerId = await directPeer(call.thread_id, userId);
      permitted = peerId === call.created_by;
    } catch (accessError) {
      if (Number((accessError as any)?.httpStatus || 0) !== 403) {
        throw new Error("incoming_call_access_check_failed");
      }
    }

    if (!permitted) {
      await closeRevokedCall(call);
      continue;
    }
    calls.push(await snapshot(call));
  }
  return { calls, expired_count: expiredCount };
}

async function mine(userId: string) {
  const { data, error } = await admin.from("call_sessions").select("*")
    .or("created_by.eq." + userId + ",target_user_id.eq." + userId)
    .in("status", ["ringing", "accepted", "active", "switching"])
    .order("created_at", { ascending: false }).limit(5);
  if (error) throw new Error("active_calls_unavailable");
  const calls = [];
  for (const call of data || []) calls.push(await snapshot(call));
  return { calls };
}

async function qgSnapshot(actor: Actor) {
  const [{ data: isAdmin }, { data: aal }] = await Promise.all([
    actor.userClient.rpc("is_admin"), actor.userClient.rpc("current_aal"),
  ]);
  if (isAdmin !== true || aal !== "aal2") throw Object.assign(new Error("admin_aal2_required"), { httpStatus: 403 });
  const [{ data: rpcData, error }, secrets] = await Promise.all([
    (actor.userClient as any).rpc("admin_call_provider_ops", { p_action: "snapshot" }),
    loadSecrets(),
  ]);
  if (error || !rpcData) throw new Error("qg_call_snapshot_unavailable");
  const data: any = rpcData;
  const audioPreset = await cloudflareAudioPresetStatus(secrets);
  return {
    ...data,
    providers: (data.providers || []).map((row: any) => {
      const audioCredentials = providerCredentialsReady(row.provider_id, secrets, "audio");
      const audioReady = row.provider_id === "cloudflare_realtimekit"
        ? audioCredentials && audioPreset.valid
        : audioCredentials;
      return {
        ...row,
        credentials_ready_audio: audioReady,
        credentials_ready_video: providerCredentialsReady(row.provider_id, secrets, "video"),
        credentials_ready: providerCredentialsReady(row.provider_id, secrets, "video") || audioReady,
        audio_preset_required: row.provider_id === "cloudflare_realtimekit",
        audio_preset_status: row.provider_id === "cloudflare_realtimekit" ? audioPreset.status : "not_applicable",
        audio_preset_view_type: row.provider_id === "cloudflare_realtimekit" ? audioPreset.view_type : null,
        paid_calls_enabled: false,
        monthly_spend_cap_usd: 0,
      };
    }),
  };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") {
    if (origin && !ORIGINS.has(origin)) return json({ error: "origin_not_allowed" }, 403, origin);
    return new Response(null, { status: 204, headers: cors(origin) });
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);
  if (origin && !ORIGINS.has(origin)) return json({ error: "origin_not_allowed" }, 403, origin);

  try {
    const actor = await authenticate(req);
    const body = await req.json().catch(() => ({}));
    const action = safeText(body?.action, 32);

    if (action === "start") return json({ call: await startCall(actor, body) }, 201, origin);
    if (action === "incoming") return json(await incoming(actor.userId), 200, origin);
    if (action === "mine") return json(await mine(actor.userId), 200, origin);
    if (action === "qg_snapshot") return json(await qgSnapshot(actor), 200, origin);

    if (!validUuid(body?.call_id)) return json({ error: "invalid_call_id" }, 400, origin);
    const call = await getCall(body.call_id);

    if (action === "state") {
      assertMember(call, actor.userId);
      return json({ call: await snapshot(call) }, 200, origin);
    }

    if (action === "accept") {
      if (call.target_user_id !== actor.userId || call.status !== "ringing" || Date.parse(call.expires_at) <= Date.now()) {
        return json({ error: "call_not_available" }, 409, origin);
      }
      let allowedPeer: string;
      try {
        allowedPeer = await directPeer(call.thread_id, actor.userId);
      } catch (accessError) {
        if (Number((accessError as any)?.httpStatus || 0) !== 403) throw accessError;
        await closeRevokedCall(call);
        return json({ error: "call_access_revoked" }, 403, origin);
      }
      if (allowedPeer !== call.created_by) {
        await closeRevokedCall(call);
        return json({ error: "call_access_revoked" }, 403, origin);
      }
      const { data, error } = await admin.from("call_sessions").update({
        status: "accepted", accepted_at: iso(),
        expires_at: new Date(Date.now() + 5 * 60000).toISOString(), last_activity_at: iso(),
      }).eq("id", call.id).eq("status", "ringing").gt("expires_at", iso()).select("*").maybeSingle();
      if (error || !data) return json({ error: "call_accept_failed" }, 409, origin);
      return json({ call: await snapshot(data) }, 200, origin);
    }

    if (action === "decline") {
      if (call.target_user_id !== actor.userId || call.status !== "ringing") return json({ error: "call_not_available" }, 409, origin);
      const { data, error } = await admin.from("call_sessions").update({
        status: "declined", ended_at: iso(), last_activity_at: iso(),
      }).eq("id", call.id).eq("status", "ringing").select("*").maybeSingle();
      if (error || !data) return json({ error: "call_decline_failed" }, 409, origin);
      await admin.from("call_participants").update({ left_at: iso() })
        .eq("call_id", call.id).is("left_at", null);
      await writeCallSystemMessage(data, "declined", data.ended_at);
      await notifyCallUser(
        data.created_by,
        data,
        "call_declined",
        "Appel refusé",
        "Votre appel VAlex a été refusé.",
      );
      const secrets = await loadSecrets().catch(() => ({} as Record<string, string>));
      if (call.provider_id && call.provider_room_id) {
        await deactivateRoom({
          provider_id: call.provider_id,
          room_id: call.provider_room_id,
          room_url: call.provider_room_url,
        }, secrets);
      }
      return json({ call: await snapshot(data) }, 200, origin);
    }

    if (action === "failover") {
      assertMember(call, actor.userId);
      if (!["ringing", "accepted", "active", "switching"].includes(call.status)) {
        return json({ error: "call_not_joinable" }, 409, origin);
      }
      const switched = await switchProvider(call, "provider_failure");
      return json({ switch: switched }, switched.switched ? 200 : 503, origin);
    }

    if (action === "joined") {
      const joined = await confirmCallParticipantJoined(call, actor, body);
      return json(joined, 200, origin);
    }

    if (action === "join") {
      try {
        return json({ credentials: await joinCall(await getCall(call.id), actor) }, 200, origin);
      } catch (providerError) {
        if ((providerError as any)?.providerFailure === true) {
          const switched = await switchProvider(await getCall(call.id), "provider_failure");
          return json({ switch: switched, retry_after_switch: switched.switched }, switched.switched ? 202 : 503, origin);
        }
        throw providerError;
      }
    }

    if (action === "heartbeat") {
      assertMember(call, actor.userId);
      const expectedPeer = call.created_by === actor.userId ? call.target_user_id : call.created_by;
      try {
        const permittedPeer = await directPeer(call.thread_id, actor.userId);
        if (permittedPeer !== expectedPeer) throw Object.assign(new Error("call_access_revoked"), { httpStatus: 403 });
      } catch (accessError) {
        if (Number((accessError as any)?.httpStatus || 0) !== 403) throw accessError;
        await closeRevokedCall(call);
        return json({ error: "call_access_revoked" }, 403, origin);
      }
      const { data, error } = await admin.rpc("call_service_account_usage", {
        p_call_id: call.id, p_actor_id: actor.userId,
      });
      if (error) throw new Error("call_usage_accounting_failed");
      if (data?.switch_required) {
        const switched = await switchProvider(await getCall(call.id), "quota");
        return json({ heartbeat: data, switch: switched }, 200, origin);
      }
      return json({ heartbeat: data }, 200, origin);
    }

    if (action === "end" || action === "leave") {
      assertMember(call, actor.userId);
      if (call.status === "active") {
        const { error: meterError } = await admin.rpc("call_service_account_usage", {
          p_call_id: call.id,
          p_actor_id: actor.userId,
        });
        if (meterError) throw new Error("call_usage_finalization_failed");
      }
      const { data, error } = await admin.from("call_sessions").update({
        status: "ended", ended_at: iso(), last_activity_at: iso(),
      }).eq("id", call.id).in("status", ["ringing", "accepted", "active", "switching"])
        .select("*").maybeSingle();
      await admin.from("call_participants").update({ left_at: iso() }).eq("call_id", call.id);
      if (error) throw new Error("call_end_failed");
      const completedCall = data || await getCall(call.id);
      await writeCallSystemMessage(completedCall, "ended", completedCall.ended_at || iso());
      const secrets = await loadSecrets().catch(() => ({} as Record<string, string>));
      if (call.provider_id && call.provider_room_id) {
        await deactivateRoom({
          provider_id: call.provider_id, room_id: call.provider_room_id, room_url: call.provider_room_url,
        }, secrets);
      }
      return json({ call: await snapshot(data || await getCall(call.id)) }, 200, origin);
    }

    return json({ error: "unknown_action" }, 400, origin);
  } catch (error) {
    const status = Number((error as any)?.httpStatus || 500);
    const code = safeText((error as Error)?.message || "call_service_error", 100);
    const known = new Set([
      "unauthorized", "invalid_session", "account_unavailable", "direct_conversation_required",
      "conversation_not_accepted", "conversation_access_denied", "calls_not_allowed_for_this_contact",
      "conversation_members_unavailable", "conversation_access_check_failed", "incoming_call_access_check_failed",
      "invalid_call_request", "no_free_provider_available", "providers_unavailable",
      "call_already_in_progress", "call_not_found", "call_access_denied", "call_not_joinable",
      "accept_call_before_joining", "call_access_revoked", "admin_aal2_required",
      "invalid_provider_session_version", "provider_participant_id_required",
    ]);
    return json({ error: known.has(code) ? code : "call_service_error" }, status, origin);
  }
});
