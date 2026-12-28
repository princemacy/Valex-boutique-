import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { LiveKitAPI } from "npm:livekit-server-sdk@2.21.0";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = createClient(PROJECT_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const enc = new TextEncoder();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function safeCode(provider: string, value: unknown) {
  const message = String(value ?? "").toLowerCase();
  if (message.includes("credentials_missing")) return provider + "_credentials_missing";
  if (provider === "cloudflare_realtimekit") {
    if (message.includes("not_found")) return "cloudflare_meeting_not_found";
    return "cloudflare_cleanup_failed";
  }
  if (provider === "livekit") return "livekit_cleanup_failed";
  if (provider === "agora") return "agora_cleanup_failed";
  return "provider_cleanup_failed";
}

function fromHex(value: string): Uint8Array | null {
  if (!/^[a-f0-9]{64}$/i.test(value)) return null;
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function authorize(req: Request) {
  const timestamp = req.headers.get("x-valex-timestamp") || "";
  const supplied = fromHex(req.headers.get("x-valex-signature") || "");
  const numericTimestamp = Number(timestamp);
  const now = Math.floor(Date.now() / 1000);
  if (!/^\d{10,13}$/.test(timestamp) || !Number.isFinite(numericTimestamp) ||
      Math.abs(now - Math.floor(numericTimestamp > 1e12 ? numericTimestamp / 1000 : numericTimestamp)) > 300 ||
      !supplied) return false;

  const { data, error } = await admin.rpc("vault_get", {
    p_names: ["call_cleanup_hmac_key"],
  });
  const secret = !error && typeof data?.call_cleanup_hmac_key === "string"
    ? data.call_cleanup_hmac_key
    : "";
  if (!secret) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(timestamp)));
  let diff = expected.length ^ supplied.length;
  for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ supplied[i];
  return diff === 0;
}

function liveKitHost(value: string) {
  const u = new URL(value);
  if (u.protocol === "wss:") u.protocol = "https:";
  if (u.protocol === "ws:") u.protocol = "http:";
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("livekit_host_invalid");
  return u.origin;
}

async function closeProviderRoom(call: any, secrets: Record<string, string>) {
  if (call.provider_id === "cloudflare_realtimekit") {
    const account = secrets.cloudflare_realtime_account_id || "";
    const app = secrets.cloudflare_realtime_app_id || "";
    const token = secrets.cloudflare_realtime_api_token || "";
    if (!account || !app || !token) throw new Error("cloudflare_cleanup_credentials_missing");

    const response = await fetch(
      "https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(account) +
        "/realtime/kit/" + encodeURIComponent(app) + "/meetings/" + encodeURIComponent(call.provider_room_id),
      {
        method: "PATCH",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "INACTIVE" }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (response.status === 404) return; // The room is already gone.
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.success !== true) {
      throw new Error("cloudflare_meeting_deactivate_failed");
    }
    return;
  }

  if (call.provider_id === "livekit") {
    const url = secrets.livekit_server_url || "";
    const apiKey = secrets.livekit_api_key || "";
    const apiSecret = secrets.livekit_api_secret || "";
    if (!url || !apiKey || !apiSecret) throw new Error("livekit_cleanup_credentials_missing");
    const api = new LiveKitAPI({
      host: liveKitHost(url),
      apiKey,
      secret: apiSecret,
    });
    try {
      await api.room.deleteRoom(call.provider_room_id);
    } catch (error) {
      if (/not.?found|does not exist/i.test(String(error))) return;
      throw new Error("livekit_room_delete_failed");
    }
    return;
  }

  if (call.provider_id === "agora") {
    // Agora channels are ephemeral and have no server-side room resource to delete.
    // Releasing the local VAlex cleanup marker is sufficient.
    return;
  }

  throw new Error("call_provider_cleanup_unsupported");
}

async function handle(req: Request) {
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  if (!PROJECT_URL || !SERVICE_KEY) return json({ ok: false, error: "service_configuration_missing" }, 500);
  if (!await authorize(req)) return json({ ok: false, error: "unauthorized" }, 401);

  let limit = 25;
  try {
    const body = await req.json().catch(() => ({}));
    limit = Math.min(50, Math.max(1, Number(body?.limit) || 25));
  } catch {
    return json({ ok: false, error: "invalid_request" }, 400);
  }

  const now = new Date();
  const retryBefore = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const { data: rows, error } = await admin.from("call_sessions")
    .select("id,provider_id,provider_room_id,provider_room_url,status,provider_room_closed_at,provider_room_cleanup_attempted_at")
    .in("status", ["missed", "ended", "failed", "declined"])
    .not("provider_room_id", "is", null)
    .is("provider_room_closed_at", null)
    .or("provider_room_cleanup_attempted_at.is.null,provider_room_cleanup_attempted_at.lt." + retryBefore)
    .order("ended_at", { ascending: true })
    .limit(limit);
  if (error) return json({ ok: false, error: "cleanup_queue_read_failed" }, 500);
  if (!rows?.length) return json({ ok: true, scanned: 0, closed: 0, failed: 0 });

  const names = [
    "cloudflare_realtime_api_token",
    "cloudflare_realtime_account_id",
    "cloudflare_realtime_app_id",
    "livekit_server_url",
    "livekit_api_key",
    "livekit_api_secret",
  ];
  const { data: secretsData, error: secretsError } = await admin.rpc("vault_get", { p_names: names });
  const secrets = !secretsError && secretsData && typeof secretsData === "object"
    ? secretsData as Record<string, string>
    : {};

  let closed = 0;
  let failed = 0;
  for (const call of rows) {
    const attemptedAt = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin.from("call_sessions")
      .update({ provider_room_cleanup_attempted_at: attemptedAt, provider_room_cleanup_error: null })
      .eq("id", call.id)
      .is("provider_room_closed_at", null)
      .or("provider_room_cleanup_attempted_at.is.null,provider_room_cleanup_attempted_at.lt." + retryBefore)
      .select("id")
      .maybeSingle();
    if (claimError || !claimed) continue;

    try {
      await closeProviderRoom(call, secrets);
      const { error: updateError } = await admin.from("call_sessions")
        .update({
          provider_room_closed_at: new Date().toISOString(),
          provider_room_cleanup_error: null,
        })
        .eq("id", call.id)
        .is("provider_room_closed_at", null);
      if (updateError) throw new Error("cleanup_completion_record_failed");
      closed += 1;
    } catch (error) {
      await admin.from("call_sessions").update({
        provider_room_cleanup_error: safeCode(call.provider_id, error),
      }).eq("id", call.id).is("provider_room_closed_at", null);
      failed += 1;
    }
  }

  return json({ ok: true, scanned: rows.length, closed, failed });
}

Deno.serve(handle);
