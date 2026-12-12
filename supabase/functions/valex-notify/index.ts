// VAlex - adaptateur de notifications.
//
// Enregistre une notification applicative via `notify_user` (p49) et signale
// honnetement l'absence de canal externe. Aucun push, e-mail ou SMS n'est
// simule : si le fournisseur n'est pas configure, la fonction le dit.
//
// Appel reserve au serveur : en-tete `x-valex-notify-key` compare a la cle
// `notify_dispatch_key` du coffre. Aucune cle n'est journalisee.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.45.4";
import {
  buildNotification,
  supportedEvents,
} from "./core/notify.mjs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-valex-notify-key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const J = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

function env(name: string): string | null {
  const value = Deno.env.get(name);
  return value && value.trim() !== "" ? value : null;
}

function adminClient() {
  const url = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("configuration_supabase_absente");
  return createClient(url, key, { auth: { persistSession: false } });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function dispatchKey(admin: SupabaseClient) {
  const { data, error } = await admin.rpc("vault_get", {
    p_names: [
      "notify_dispatch_key",
      "push_webhook",
      "onesignal_app_id",
      "onesignal_rest_api_key",
      "onesignal_rest_key",
    ],
  });
  if (error) return {} as Record<string, string>;
  const secrets = (data ?? {}) as Record<string, string>;
  // Backward-compatible alias: the existing production vault stores this key
  // under onesignal_rest_key, while newer code expects onesignal_rest_api_key.
  if (!secrets.onesignal_rest_api_key && secrets.onesignal_rest_key) {
    secrets.onesignal_rest_api_key = secrets.onesignal_rest_key;
  }
  return secrets;
}

async function sendOneSignalPush(
  admin: SupabaseClient,
  notification: {
    userId: string;
    kind: string;
    title: string;
    body: string;
    data: Record<string, unknown> | null;
  },
  notificationId: string,
  keys: Record<string, string>,
) {
  if (!keys.onesignal_app_id || !keys.onesignal_rest_api_key) {
    return { configured: false, accepted: false, reason: "onesignal_not_configured" };
  }

  // Match push_due preference precedence: event-specific setting, then global,
  // with true as the default when the user has never changed this channel.
  const { data: preferences, error: preferenceError } = await admin
    .from("notification_preferences")
    .select("kind,push_enabled")
    .eq("user_id", notification.userId)
    .in("kind", [notification.kind, "*"]);

  // Fail closed if preferences cannot be read: never send around a user choice.
  if (preferenceError) {
    return { configured: true, accepted: false, reason: "preferences_unavailable" };
  }

  const rows = Array.isArray(preferences) ? preferences : [];
  const specific = rows.find((row) => row.kind === notification.kind);
  const global = rows.find((row) => row.kind === "*");
  const pushEnabled = specific?.push_enabled ?? global?.push_enabled ?? true;
  if (!pushEnabled) {
    return { configured: true, accepted: false, reason: "push_disabled" };
  }

  const rawPath = notification.data?.url;
  const path = typeof rawPath === "string" &&
      rawPath.startsWith("/") && !rawPath.startsWith("//") &&
      !rawPath.includes("\\")
    ? rawPath.slice(0, 300)
    : "/";
  const destination = new URL(path, "https://valexboutique.store").toString();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch("https://api.onesignal.com/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Authorization": `Key ${keys.onesignal_rest_api_key}`,
      },
      body: JSON.stringify({
        app_id: keys.onesignal_app_id,
        target_channel: "push",
        include_aliases: { external_id: [notification.userId] },
        headings: { fr: notification.title },
        contents: { fr: notification.body },
        url: destination,
        data: {
          notification_id: notificationId,
          ...(notification.data ?? {}),
        },
      }),
      signal: controller.signal,
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        configured: true,
        accepted: false,
        reason: "onesignal_http_error",
        http_status: response.status,
      };
    }

    return {
      configured: true,
      accepted: Boolean(result && result.id),
      message_id: typeof result?.id === "string" ? result.id : null,
      recipients: Number.isFinite(Number(result?.recipients))
        ? Number(result.recipients)
        : null,
      reason: result?.id ? null : "no_push_subscription",
    };
  } catch (_) {
    return { configured: true, accepted: false, reason: "onesignal_network_error" };
  } finally {
    clearTimeout(timer);
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const admin = adminClient();

    if (req.method === "GET") {
      const keys = await dispatchKey(admin);
      const onesignalConfigured = Boolean(
        keys.onesignal_app_id && keys.onesignal_rest_api_key,
      );
      return J({
        events: supportedEvents(),
        delivery: onesignalConfigured ? "in_app+onesignal" : "in_app",
        onesignal_configured: onesignalConfigured,
        direct_web_push: true,
      });
    }

    if (req.method !== "POST") return J({ error: "methode_refusee" }, 405);

    const keys = await dispatchKey(admin);
    const expected = keys.notify_dispatch_key ?? "";
    if (!expected) {
      return J(
        {
          error: "notifications_non_configurees",
          detail:
            "La cle notify_dispatch_key est absente du coffre. Aucune notification n'est acceptee.",
          owner_action: "B03",
        },
        503,
      );
    }

    const provided = req.headers.get("x-valex-notify-key") ?? "";
    if (!timingSafeEqual(expected, provided)) {
      return J({ error: "acces_refuse" }, 403);
    }

    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const eventName = typeof body.event === "string" ? body.event : "";
    const recipientId =
      typeof body.recipient_id === "string" ? body.recipient_id : "";
    const context =
      body.context && typeof body.context === "object" && !Array.isArray(body.context)
        ? body.context as Record<string, unknown>
        : {};

    if (!recipientId) return J({ error: "destinataire_requis" }, 400);

    const notification = buildNotification({
      eventName,
      context,
      recipientId,
    });
    if (!notification) {
      return J(
        {
          error: "evenement_inconnu",
          event: eventName,
          supported: supportedEvents(),
        },
        422,
      );
    }

    const { data: id, error } = await admin.rpc("notify_user", {
      p_user: notification.userId,
      p_kind: notification.kind,
      p_title: notification.title,
      p_body: notification.body,
      p_dedupe_key: notification.dedupeKey,
      p_data: notification.data,
    });
    if (error) {
      return J(
        { error: "enregistrement_impossible", detail: error.message },
        500,
      );
    }

    // Une notification deja presente (meme cle) renvoie null : ce n'est pas
    // une erreur, c'est la deduplication voulue.
    const duplicate = id === null || id === undefined;
    const onesignalConfigured = Boolean(
      keys.onesignal_app_id && keys.onesignal_rest_api_key,
    );

    let push = {
      configured: onesignalConfigured,
      accepted: false,
      reason: duplicate ? "duplicate_notification" : "not_sent",
    };

    // Do not send a duplicate event twice. Only a new in-app notification
    // can fan out to OneSignal.
    if (!duplicate && onesignalConfigured && id) {
      push = await sendOneSignalPush(admin, notification, id, keys);
    }

    const delivery = push.accepted
      ? "in_app+onesignal_accepted"
      : push.reason === "push_disabled"
        ? "in_app+push_disabled"
        : "in_app";

    return J({
      ok: true,
      duplicate,
      notification_id: id ?? null,
      delivery,
      push_configured: onesignalConfigured,
      push_accepted: push.accepted,
      push_reason: push.reason,
      push_message_id: push.message_id ?? null,
      push_http_status: push.http_status ?? null,
      push_recipients: push.recipients ?? null,
      detail: push.accepted
        ? "OneSignal a accepté la demande d'envoi ciblée."
        : push.reason === "push_disabled"
          ? "Push désactivé dans les préférences de cet utilisateur."
          : !onesignalConfigured
            ? "Clé API OneSignal absente du coffre : notifications internes uniquement."
            : "Notification interne enregistrée ; push non confirmé.",
      owner_action: onesignalConfigured ? null : "A08",
    }, duplicate ? 200 : 201);
  } catch (error) {
    return J(
      {
        error: "erreur_interne",
        detail: error instanceof Error ? error.message : "inconnue",
      },
      500,
    );
  }
}

if (import.meta.main) Deno.serve(handler);
