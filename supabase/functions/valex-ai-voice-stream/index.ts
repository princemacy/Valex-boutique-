import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import DeepgramSocket from "npm:ws@8";
import { Buffer } from "node:buffer";

const MAX_DURATION_MS = 60_000;
const MAX_AUDIO_BYTES = 1_920_000; // 16 kHz, 16-bit, mono, 60 seconds.
const ALLOWED_ORIGINS = new Set([
  "https://valexboutique.store",
  "https://www.valexboutique.store",
  "http://localhost:8788",
]);

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const jsonError = (message: string, status: number) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function protocolTicket(req: Request) {
  const protocols = (req.headers.get("sec-websocket-protocol") || "")
    .split(",").map((part) => part.trim()).filter(Boolean);
  if (!protocols.includes("valex-voice")) return "";
  return protocols.find((part) => /^[a-f0-9]{64}$/.test(part)) || "";
}

async function deepgramKey() {
  const { data, error } = await admin.rpc("vault_get", {
    p_names: ["deepgram_2", "deepgram"],
  });
  if (error) throw new Error("voice_secret_unavailable");
  const key = String(data?.deepgram_2 || data?.deepgram || "").trim();
  if (!key) throw new Error("voice_secret_missing");
  return key;
}

async function settleSession(
  sessionId: string,
  success: boolean,
  usedMs: number,
  audioBytes: number,
  errorCode: string | null,
) {
  const { data, error } = await admin.rpc("svc_ai_voice_session_settle", {
    p_session_id: sessionId,
    p_success: success,
    p_used_ms: Math.min(Math.max(Math.round(usedMs), 0), MAX_DURATION_MS),
    p_audio_bytes: Math.min(Math.max(Math.round(audioBytes), 0), MAX_AUDIO_BYTES),
    p_error_code: errorCode,
  });
  if (error || !data?.ok) throw new Error("voice_credit_settlement_failed");
  return data;
}

Deno.serve(async (req) => {
  if ((req.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
    return jsonError("Cette route accepte uniquement une connexion vocale WebSocket.", 400);
  }

  const origin = req.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.has(origin)) return jsonError("Origine non autorisée.", 403);

  const ticket = protocolTicket(req);
  if (!ticket) return jsonError("Ticket vocal manquant ou invalide.", 401);
  const ticketHash = await sha256(ticket);

  const { data: session, error: sessionError } = await admin
    .from("ai_voice_sessions")
    .select("id,user_id,assistant_mode,status,expires_at")
    .eq("ticket_hash", ticketHash)
    .maybeSingle();

  if (sessionError || !session || session.status !== "reserved") {
    return jsonError("Cette session vocale est invalide ou déjà utilisée.", 401);
  }
  if (new Date(session.expires_at).getTime() <= Date.now()) {
    await settleSession(session.id, false, 0, 0, "expired").catch(() => {});
    return jsonError("Cette session vocale a expiré. Relancez la dictée.", 410);
  }

  const { data: activeSession, error: activateError } = await admin
    .from("ai_voice_sessions")
    .update({
      status: "active",
      started_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + MAX_DURATION_MS + 10_000).toISOString(),
    })
    .eq("id", session.id)
    .eq("status", "reserved")
    .gt("expires_at", new Date().toISOString())
    .select("id")
    .maybeSingle();

  if (activateError || !activeSession) {
    return jsonError("Cette session vocale a déjà été démarrée ou a expiré.", 409);
  }

  let key: string;
  try {
    key = await deepgramKey();
  } catch {
    await settleSession(session.id, false, 0, 0, "provider_unavailable").catch(() => {});
    return jsonError("Le service de transcription française est momentanément indisponible.", 503);
  }

  const query = new URLSearchParams({
    model: "nova-3",
    language: "fr",
    encoding: "linear16",
    sample_rate: "16000",
    channels: "1",
    interim_results: "true",
    endpointing: "1000",
    utterance_end_ms: "1000",
    punctuate: "true",
    smart_format: "true",
    vad_events: "true",
  });
  const upstream = new DeepgramSocket(
    "wss://api.deepgram.com/v1/listen?" + query.toString(),
    { headers: { Authorization: "Token " + key }, perMessageDeflate: false },
  );

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("deepgram_connect_timeout")), 7000);
      upstream.once("open", () => { clearTimeout(timeout); resolve(); });
      upstream.once("error", (error) => { clearTimeout(timeout); reject(error); });
    });
  } catch {
    try { upstream.terminate(); } catch (_) {}
    await settleSession(session.id, false, 0, 0, "provider_connection_failed").catch(() => {});
    return jsonError("La connexion de transcription n’a pas pu être établie. Aucun crédit n’a été débité.", 503);
  }

  let socket: WebSocket;
  let response: Response;
  try {
    ({ socket, response } = Deno.upgradeWebSocket(req, { protocol: "valex-voice" }));
  } catch {
    try { upstream.terminate(); } catch (_) {}
    await settleSession(session.id, false, 0, 0, "client_upgrade_failed").catch(() => {});
    return jsonError("Impossible d’ouvrir la session vocale.", 500);
  }

  let finished = false;
  let finalTranscriptSeen = false;
  let audioBytes = 0;
  const startedAt = Date.now();
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  let durationTimer: ReturnType<typeof setTimeout> | null = null;
  let finishPromise: Promise<void> | null = null;
  let resolveLifetime!: () => void;
  const lifetime = new Promise<void>((resolve) => { resolveLifetime = resolve; });
  (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil?: (promise: Promise<unknown>) => void } })
    .EdgeRuntime?.waitUntil?.(lifetime);

  const sendClient = (message: Record<string, unknown>) => {
    if (socket.readyState === WebSocket.OPEN) {
      try { socket.send(JSON.stringify(message)); } catch (_) {}
    }
  };

  const finish = (reason: string, requestSuccess = true, graceMs = 450) => {
    if (finishPromise) return finishPromise;
    finishPromise = (async () => {
      if (graceMs > 0) await delay(graceMs);
      if (finished) return;
      finished = true;
      if (stopTimer) clearTimeout(stopTimer);
      if (durationTimer) clearTimeout(durationTimer);

      const usedMs = Math.min(Date.now() - startedAt, MAX_DURATION_MS);
      const success = Boolean(requestSuccess && finalTranscriptSeen && audioBytes > 0);
      try {
        const settled = await settleSession(
          session.id, success, usedMs, audioBytes, success ? null : reason,
        );
        sendClient({
          type: "done",
          success,
          charged_credits: settled.charged_credits || 0,
          quota_used: settled.quota_used === true,
        });
      } catch {
        sendClient({ type: "error", message: "Le règlement sécurisé de la session vocale a échoué. Contactez le support avant de recommencer." });
      }

      try { if (upstream.readyState === DeepgramSocket.OPEN) upstream.close(); else upstream.terminate(); } catch (_) {}
      if (socket.readyState === WebSocket.OPEN) {
        try { socket.close(1000, "voice_session_done"); } catch (_) {}
      }
      try {
        await admin.from("ai_log").insert({
          user_id: session.user_id,
          task: "voice_transcription",
          provider: "deepgram",
          ok: success,
          ms: usedMs,
          err: success ? null : String(reason || "voice_no_transcript").slice(0, 80),
        });
      } catch (_) {}
      try {
        const outcome = await admin
          .from("ai_voice_sessions")
          .select("status,charged_credits,quota_used")
          .eq("id", session.id)
          .maybeSingle();
        await admin.from("ai_guard_events").insert({
          user_id: session.user_id,
          assistant_mode: session.assistant_mode,
          task: "voice_transcription",
          event_code: success ? "voice_session_completed" : "voice_session_failed",
          severity: success ? "info" : "low",
          provider: "deepgram",
          request_id: session.id,
          detail: success ? "Transcription vocale terminée." : "Session vocale interrompue ou échouée.",
          metadata: {
            duration_ms: usedMs,
            audio_bytes: audioBytes,
            status: outcome.data?.status || (success ? "completed" : "failed"),
            charged_credits: outcome.data?.charged_credits || 0,
            quota_used: outcome.data?.quota_used === true,
          },
        });
      } catch (_) {}
      resolveLifetime();
    })();
    return finishPromise;
  };

  upstream.on("message", (data: unknown, isBinary: boolean) => {
    if (finished || isBinary) return;
    const text = Buffer.isBuffer(data) ? data.toString("utf8") : String(data);
    let payload: Record<string, any> | null = null;
    try { payload = JSON.parse(text); } catch (_) {}
    if (payload) {
      const transcript = String(payload.channel?.alternatives?.[0]?.transcript || "").trim();
      if (transcript && (payload.is_final === true || payload.speech_final === true)) {
        finalTranscriptSeen = true;
      }
      sendClient({ type: "deepgram", payload });
      if (payload.speech_final === true && transcript) {
        void finish("speech_final", true, 350);
        return;
      }
      if (payload.type === "Error") {
        sendClient({ type: "error", message: "La transcription a rencontré une erreur. Réessayez." });
        void finish("provider_error", false, 0);
      }
      return;
    }
    sendClient({ type: "message", text: text.slice(0, 2000) });
  });

  upstream.on("error", () => {
    sendClient({ type: "error", message: "La connexion de transcription a été interrompue." });
    void finish("provider_stream_error", false, 0);
  });

  upstream.on("close", () => {
    if (!finished) void finish("provider_closed", finalTranscriptSeen, 0);
  });

  socket.onopen = () => {
    sendClient({ type: "ready", max_duration_seconds: 60, language: "fr" });
    durationTimer = setTimeout(() => {
      sendClient({ type: "limit_reached", max_duration_seconds: 60 });
      try {
        if (upstream.readyState === DeepgramSocket.OPEN) {
          upstream.send(JSON.stringify({ type: "CloseStream" }));
        }
      } catch (_) {}
      void finish("duration_limit", true, 700);
    }, MAX_DURATION_MS);
  };

  socket.onmessage = async (event) => {
    if (finished) return;
    if (typeof event.data === "string") {
      let command: Record<string, unknown> = {};
      try { command = JSON.parse(event.data); } catch (_) {}
      if (command.type === "cancel") {
        void finish("user_cancelled", false, 0);
        return;
      }
      if (command.type === "stop") {
        try {
          if (upstream.readyState === DeepgramSocket.OPEN) {
            upstream.send(JSON.stringify({ type: "CloseStream" }));
          }
        } catch (_) {}
        void finish("user_stopped", true, 800);
      }
      return;
    }

    let bytes: Uint8Array;
    if (event.data instanceof ArrayBuffer) {
      bytes = new Uint8Array(event.data);
    } else if (event.data instanceof Blob) {
      bytes = new Uint8Array(await event.data.arrayBuffer());
    } else if (ArrayBuffer.isView(event.data)) {
      bytes = new Uint8Array(event.data.buffer, event.data.byteOffset, event.data.byteLength);
    } else {
      return;
    }

    if (!bytes.byteLength || audioBytes + bytes.byteLength > MAX_AUDIO_BYTES) {
      sendClient({ type: "limit_reached", max_duration_seconds: 60 });
      try {
        if (upstream.readyState === DeepgramSocket.OPEN) upstream.send(JSON.stringify({ type: "CloseStream" }));
      } catch (_) {}
      void finish("audio_limit", true, 700);
      return;
    }

    audioBytes += bytes.byteLength;
    if (upstream.readyState !== DeepgramSocket.OPEN) {
      void finish("provider_not_open", false, 0);
      return;
    }
    try {
      upstream.send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    } catch (_) {
      void finish("provider_send_failed", false, 0);
    }
  };

  socket.onerror = () => {
    void finish("client_socket_error", false, 0);
  };

  socket.onclose = () => {
    if (!finished) {
      try {
        if (upstream.readyState === DeepgramSocket.OPEN) upstream.send(JSON.stringify({ type: "CloseStream" }));
      } catch (_) {}
      void finish("client_disconnected", finalTranscriptSeen, 500);
    }
  };

  return response;
});
