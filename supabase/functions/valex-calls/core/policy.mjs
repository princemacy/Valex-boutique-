export const PROVIDERS = Object.freeze([
  "cloudflare_realtimekit",
  "livekit",
  "agora",
  "daily",
]);

export const PROVIDER_SECRET_KEYS = Object.freeze({
  cloudflare_realtimekit: [
    "cloudflare_realtime_api_token",
    "cloudflare_realtime_account_id",
    "cloudflare_realtime_app_id",
  ],
  livekit: [
    "livekit_server_url",
    "livekit_api_key",
    "livekit_api_secret",
  ],
  agora: [
    "agora_app_id",
    "agora_app_certificate",
  ],
  daily: [
    "daily_api_key",
  ],
});

export const OPTIONAL_PROVIDER_SECRET_KEYS = Object.freeze([
  "cloudflare_realtime_audio_preset_name",
  "cloudflare_realtime_video_preset_name",
]);

export const INITIAL_CALL_RESERVE_PARTICIPANT_SECONDS = 1800;

/**
 * @param {Record<string, any>} setting
 * @param {Record<string, any>} [usage]
 * @param {"audio" | "video"} [callType]
 */
export function quotaForProvider(setting, usage = {}, callType = "audio") {
  if (!setting || !["audio", "video"].includes(callType)) {
    return { used: 0, limit: 0, available: 0, mode: "invalid" };
  }

  const mode = String(setting.quota_mode || "");
  let used = 0;
  let free = 0;

  if (mode === "separate_media") {
    used = Number(callType === "audio"
      ? usage.audio_participant_seconds
      : usage.video_participant_seconds) || 0;
    free = Number(callType === "audio"
      ? setting.free_audio_participant_seconds
      : setting.free_video_participant_seconds) || 0;
  } else if (mode === "combined_media") {
    used = Number(usage.combined_participant_seconds) || 0;
    free = Number(setting.free_combined_participant_seconds) || 0;
  }

  const safetyPercent = Math.max(70, Math.min(90, Number(setting.safety_percent) || 85));
  const limit = Math.floor(free * safetyPercent / 100);
  const usedSeconds = Math.max(0, Math.floor(used));
  const participantSecondsAvailable = Math.max(0, limit - usedSeconds);

  // LiveKit's Build allowance has both participant-minute and downstream
  // data caps. VAlex estimates downstream at a deliberately conservative
  // fixed ceiling per participant-second: 2.5 Mbps for video, 64 Kbps audio.
  // This is an internal reserve, not a claim about provider-reported usage.
  const downstreamFree = Math.max(0, Number(setting.free_downstream_bytes) || 0);
  const downstreamUsed = Math.max(0, Math.floor(Number(usage.downstream_bytes) || 0));
  const mediaDepleted = mode === "separate_media"
    ? Boolean(callType === "audio" ? usage.audio_depleted_at : usage.video_depleted_at)
    : false;
  const alreadyMarkedDepleted = mode === "separate_media"
    ? mediaDepleted || (downstreamFree > 0 && Boolean(usage.depleted_at))
    : Boolean(usage.depleted_at);
  const downstreamLimit = Math.floor(downstreamFree * safetyPercent / 100);
  const estimatedBytesPerParticipantSecond = callType === "video" ? 312500 : 8000;
  const downstreamAvailableParticipantSeconds = downstreamFree > 0
    ? Math.max(0, Math.floor(Math.max(0, downstreamLimit - downstreamUsed) / estimatedBytesPerParticipantSecond))
    : Number.POSITIVE_INFINITY;
  const available = alreadyMarkedDepleted ? 0 : Math.min(participantSecondsAvailable, downstreamAvailableParticipantSeconds);

  return {
    mode,
    used: usedSeconds,
    limit: Math.max(0, limit),
    available: Math.max(0, available),
    participant_seconds_available: participantSecondsAvailable,
    estimated_downstream_bytes_per_participant_second: estimatedBytesPerParticipantSecond,
    used_downstream_bytes: downstreamUsed,
    already_marked_depleted: alreadyMarkedDepleted,
    downstream_safety_limit_bytes: downstreamFree > 0 ? downstreamLimit : null,
    downstream_available_participant_seconds: Number.isFinite(downstreamAvailableParticipantSeconds)
      ? downstreamAvailableParticipantSeconds
      : null,
  };
}

/**
 * @param {string} providerId
 * @param {Record<string, string>} [secrets]
 * @param {"audio" | "video"} [callType]
 */
export function providerCredentialsReady(providerId, secrets = {}, callType = "audio") {
  const required = PROVIDER_SECRET_KEYS[providerId];
  if (!required || providerId === "daily") return false;
  if (!required.every((key) => typeof secrets[key] === "string" && secrets[key].trim().length > 0)) return false;
  // RealtimeKit bills Audio-Only participants only when they join with a
  // custom Preset whose meeting type is Voice. Never assume that muting or
  // disabling the camera changes the billing class of a GROUP_CALL preset.
  if (providerId === "cloudflare_realtimekit" && callType === "audio") {
    return typeof secrets.cloudflare_realtime_audio_preset_name === "string" &&
      secrets.cloudflare_realtime_audio_preset_name.trim().length > 0;
  }
  return true;
}

/**
 * @param {string} presetName
 * @param {Array<Record<string, any>>} [presets]
 * @param {Record<string, any>} [presetDetails]
 */
export function isCloudflareAudioRoomPreset(presetName, presets = [], presetDetails = {}) {
  if (typeof presetName !== "string" || !presetName.trim() || !Array.isArray(presets)) return false;
  const matchingPreset = presets.find((preset) =>
    preset && preset.name === presetName && typeof preset.id === "string" && preset.id.length > 0
  );
  return Boolean(
    matchingPreset &&
    presetDetails &&
    presetDetails.id === matchingPreset.id &&
    presetDetails.name === presetName &&
    presetDetails.config?.view_type === "AUDIO_ROOM"
  );
}

/**
 * @param {{
 *   settings?: Record<string, any>[],
 *   usageByProvider?: Record<string, Record<string, any>>,
 *   secrets?: Record<string, string>,
 *   callType?: "audio" | "video",
 *   afterPriority?: number,
 *   reserveParticipantSeconds?: number,
 *   cloudflareAudioPresetVerified?: boolean
 * }} [options]
 */
export function selectProviderChain({
  settings = [],
  usageByProvider = {},
  secrets = {},
  callType = "audio",
  afterPriority = 0,
  reserveParticipantSeconds = INITIAL_CALL_RESERVE_PARTICIPANT_SECONDS,
  cloudflareAudioPresetVerified = false,
} = {}) {
  if (!["audio", "video"].includes(callType)) return [];

  return settings
    .filter((setting) => setting && setting.enabled === true)
    .filter((setting) => Number(setting.priority) > Number(afterPriority || 0))
    .filter((setting) =>
      setting.provider_id !== "cloudflare_realtimekit" ||
      callType !== "audio" ||
      cloudflareAudioPresetVerified === true
    )
    .filter((setting) => setting.provider_id !== "daily")
    .filter((setting) => setting.paid_calls_enabled !== true)
    .filter((setting) => Number(setting.monthly_spend_cap_usd || 0) === 0)
    .filter((setting) => providerCredentialsReady(setting.provider_id, secrets, callType))
    .map((setting) => {
      const quota = quotaForProvider(
        setting,
        usageByProvider[setting.provider_id] || {},
        callType,
      );
      return { setting, quota };
    })
    .filter(({ quota }) => quota.limit > 0 && quota.available >= reserveParticipantSeconds)
    .sort((a, b) => Number(a.setting.priority) - Number(b.setting.priority))
    .map(({ setting, quota }) => ({
      provider_id: setting.provider_id,
      priority: Number(setting.priority),
      quota,
    }));
}

export function validCallType(value) {
  return value === "audio" || value === "video";
}

export function safeProviderError(error) {
  const status = Number(error?.status || error?.statusCode || 0);
  const text = String(error?.message || error || "").toLowerCase();
  if (status === 429 || /rate.?limit|quota|credit|exceed/.test(text)) return "provider_capacity_exhausted";
  if (status >= 500 || /timeout|timed out|network|fetch failed|temporar/.test(text)) return "provider_unavailable";
  if (status === 401 || status === 403 || /unauthor|forbidden|credential|token/.test(text)) return "provider_credentials_rejected";
  return "provider_request_failed";
}
