import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const DISPATCH_HEADER = "x-valex-chat-retention-key";
const MAX_BATCH = 100;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!SUPABASE_URL || !SERVICE_ROLE) return json({ error: "server_configuration_missing" }, 500);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const suppliedKey = request.headers.get(DISPATCH_HEADER) ?? "";
  const { data: secrets, error: secretError } = await admin.rpc("vault_get", {
    p_names: ["chat_retention_dispatch_key"],
  });
  const expectedKey = String(secrets?.chat_retention_dispatch_key ?? "");
  if (secretError || !safeEqual(suppliedKey, expectedKey)) {
    return json({ error: "unauthorized" }, 401);
  }

  let batchSize = MAX_BATCH;
  try {
    const payload = await request.json();
    if (Number.isInteger(payload?.batch_size)) {
      batchSize = Math.max(1, Math.min(MAX_BATCH, payload.batch_size));
    }
  } catch {
    // The scheduled caller may send an empty body; the bounded default is safe.
  }

  const { data: claimed, error: claimError } = await admin.rpc("chat_retention_claim_due", {
    p_limit: batchSize,
  });
  if (claimError) return json({ error: "retention_claim_failed" }, 500);

  let deleted = 0;
  let retried = 0;

  for (const item of (claimed ?? []) as Array<{
    message_id: number;
    attachment_bucket: string | null;
    attachment_path: string | null;
    claim_token: string;
  }>) {
    try {
      const bucket = String(item.attachment_bucket || "chat-media");
      const path = String(item.attachment_path || "");

      // Remove the media object through Storage before deleting its DB row.
      // A failure leaves the message available and eligible for a later retry.
      if (path) {
        const { error: storageError } = await admin.storage.from(bucket).remove([path]);
        if (storageError) throw new Error("storage_remove_failed");
      }

      const { data: finalized, error: finalizeError } = await admin.rpc("chat_retention_finalize", {
        p_message_id: item.message_id,
        p_claim_token: item.claim_token,
      });
      if (finalizeError || finalized !== true) {
        throw new Error("retention_finalize_failed");
      }
      deleted++;
    } catch {
      try {
        await admin.rpc("chat_retention_release", {
          p_message_id: item.message_id,
          p_claim_token: item.claim_token,
        });
      } catch {
        // The ten-minute claim lease allows another worker to recover this row.
      }
      retried++;
    }
  }

  return json({
    claimed: claimed?.length ?? 0,
    deleted,
    retried,
  });
});
