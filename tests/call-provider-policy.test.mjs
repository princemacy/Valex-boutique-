import test from "node:test";
import assert from "node:assert/strict";
import {
  quotaForProvider,
  providerCredentialsReady,
  selectProviderChain,
  safeProviderError,
  validCallType,
  isCloudflareAudioRoomPreset,
} from "../supabase/functions/valex-calls/core/policy.mjs";

const settings = [
  {
    provider_id: "cloudflare_realtimekit",
    priority: 1,
    enabled: true,
    quota_mode: "separate_media",
    free_audio_participant_seconds: 600000,
    free_video_participant_seconds: 600000,
    free_combined_participant_seconds: 0,
    safety_percent: 85,
    paid_calls_enabled: false,
    monthly_spend_cap_usd: 0,
  },
  {
    provider_id: "livekit",
    priority: 2,
    enabled: true,
    quota_mode: "combined_media",
    free_combined_participant_seconds: 300000,
    free_downstream_bytes: 53687091200,
    safety_percent: 85,
    paid_calls_enabled: false,
    monthly_spend_cap_usd: 0,
  },
  {
    provider_id: "agora",
    priority: 3,
    enabled: true,
    quota_mode: "combined_media",
    free_combined_participant_seconds: 600000,
    safety_percent: 85,
    paid_calls_enabled: false,
    monthly_spend_cap_usd: 0,
  },
  {
    provider_id: "daily",
    priority: 4,
    enabled: false,
    quota_mode: "separate_media",
    free_audio_participant_seconds: 600000,
    free_video_participant_seconds: 600000,
    safety_percent: 85,
    paid_calls_enabled: false,
    monthly_spend_cap_usd: 0,
  },
];
const secrets = {
  cloudflare_realtime_api_token: "cf-token",
  cloudflare_realtime_account_id: "account",
  cloudflare_realtime_app_id: "app",
  cloudflare_realtime_audio_preset_name: "valex_voice_only",
  livekit_server_url: "wss://example.livekit.cloud",
  livekit_api_key: "lk-key",
  livekit_api_secret: "lk-secret",
  agora_app_id: "agora-app",
  agora_app_certificate: "agora-cert",
};

test("Cloudflare RealtimeKit has separate audio and video counters", () => {
  const setting = settings[0];
  const audio = quotaForProvider(setting, { audio_participant_seconds: 60000, video_participant_seconds: 200000 }, "audio");
  const video = quotaForProvider(setting, { audio_participant_seconds: 60000, video_participant_seconds: 200000 }, "video");
  assert.equal(audio.used, 60000);
  assert.equal(video.used, 200000);
  assert.equal(audio.limit, 510000);
  assert.equal(video.limit, 510000);
});

test("Cloudflare audio-only routing verifies the preset's actual RealtimeKit view type", () => {
  const presets = [{ id: "voice-id", name: "valex_voice_only" }];
  assert.equal(isCloudflareAudioRoomPreset("valex_voice_only", presets, {
    id: "voice-id",
    name: "valex_voice_only",
    config: { view_type: "AUDIO_ROOM" },
  }), true);
  assert.equal(isCloudflareAudioRoomPreset("valex_voice_only", presets, {
    id: "voice-id",
    name: "valex_voice_only",
    config: { view_type: "GROUP_CALL" },
  }), false);
  assert.equal(isCloudflareAudioRoomPreset("valex_voice_only", presets, {
    id: "voice-id",
    name: "another-preset",
    config: { view_type: "AUDIO_ROOM" },
  }), false);
  assert.equal(isCloudflareAudioRoomPreset("valex_voice_only", [], {}), false);
});

test("Cloudflare audio is not routed until the server verifies an AUDIO_ROOM preset", () => {
  const unverified = selectProviderChain({ settings, secrets, callType: "audio" });
  const verified = selectProviderChain({
    settings, secrets, callType: "audio", cloudflareAudioPresetVerified: true,
  });
  assert.ok(!unverified.some((item) => item.provider_id === "cloudflare_realtimekit"));
  assert.equal(verified[0]?.provider_id, "cloudflare_realtimekit");
});

test("Cloudflare audio quota exhaustion does not block its separate video pool", () => {
  const setting = settings[0];
  const usage = {
    audio_participant_seconds: 510000,
    video_participant_seconds: 0,
    audio_depleted_at: "2026-12-27T00:00:00.000Z",
    video_depleted_at: null,
  };
  const audio = quotaForProvider(setting, usage, "audio");
  const video = quotaForProvider(setting, usage, "video");
  assert.equal(audio.already_marked_depleted, true);
  assert.equal(audio.available, 0);
  assert.equal(video.already_marked_depleted, false);
  assert.equal(video.available, 510000);
});

test("Cloudflare video quota exhaustion does not block its separate audio pool", () => {
  const setting = settings[0];
  const usage = {
    audio_participant_seconds: 0,
    video_participant_seconds: 510000,
    audio_depleted_at: null,
    video_depleted_at: "2026-12-27T00:00:00.000Z",
  };
  const audio = quotaForProvider(setting, usage, "audio");
  const video = quotaForProvider(setting, usage, "video");
  assert.equal(video.already_marked_depleted, true);
  assert.equal(video.available, 0);
  assert.equal(audio.already_marked_depleted, false);
  assert.equal(audio.available, 510000);
});

test("a provider-wide depletion marker applies to separate media only when it has a shared downstream cap", () => {
  const usage = { depleted_at: "2026-12-27T00:00:00.000Z" };
  const withoutSharedCap = quotaForProvider(settings[0], usage, "audio");
  const withSharedCap = quotaForProvider({
    ...settings[0],
    free_downstream_bytes: 1000000,
  }, usage, "audio");
  assert.equal(withoutSharedCap.available, 510000);
  assert.equal(withSharedCap.available, 0);
});

test("RealtimeKit audio routing requires a Voice preset but video uses the video preset", () => {
  const withoutVoicePreset = { ...secrets };
  delete withoutVoicePreset.cloudflare_realtime_audio_preset_name;
  const audio = selectProviderChain({ settings, secrets: withoutVoicePreset, callType: "audio" });
  const video = selectProviderChain({ settings, secrets: withoutVoicePreset, callType: "video" });
  assert.ok(!audio.some((item) => item.provider_id === "cloudflare_realtimekit"));
  assert.ok(video.some((item) => item.provider_id === "cloudflare_realtimekit"));
  assert.equal(providerCredentialsReady("cloudflare_realtimekit", secrets, "audio"), true);
  assert.equal(providerCredentialsReady("cloudflare_realtimekit", withoutVoicePreset, "audio"), false);
});

test("LiveKit and Agora use a combined participant-minute pool", () => {
  const livekit = quotaForProvider(settings[1], { combined_participant_seconds: 150000 }, "video");
  assert.equal(livekit.used, 150000);
  assert.equal(livekit.limit, 255000);
  assert.equal(livekit.available, 105000);
});

test("provider chain is ordered and requires all credentials", () => {
  const chain = selectProviderChain({
    settings, secrets, callType: "audio", cloudflareAudioPresetVerified: true,
  });
  assert.deepEqual(chain.map((item) => item.provider_id), [
    "cloudflare_realtimekit", "livekit", "agora",
  ]);
});

test("Daily is never selected and paid calls are never selected by default", () => {
  const withDaily = settings.map((item) => ({ ...item, enabled: true }));
  withDaily[2] = { ...withDaily[2], paid_calls_enabled: true };
  assert.deepEqual(
    selectProviderChain({
      settings: withDaily,
      secrets: { ...secrets, daily_api_key: "key" },
      cloudflareAudioPresetVerified: true,
    })
      .map((item) => item.provider_id),
    ["cloudflare_realtimekit", "livekit"],
  );
});

test("fallback only considers a provider after the failed provider priority", () => {
  const chain = selectProviderChain({
    settings, secrets, callType: "audio", afterPriority: 1, cloudflareAudioPresetVerified: true,
  });
  assert.deepEqual(chain.map((item) => item.provider_id), ["livekit", "agora"]);
});

test("LiveKit video capacity is bounded by its downstream data allowance", () => {
  const video = quotaForProvider(settings[1], { combined_participant_seconds: 1000, downstream_bytes: 40 * 1024 ** 3 }, "video");
  assert.equal(video.participant_seconds_available, 254000);
  assert.ok(video.downstream_available_participant_seconds < video.participant_seconds_available);
  assert.equal(video.available, video.downstream_available_participant_seconds);
  assert.equal(video.estimated_downstream_bytes_per_participant_second, 312500);
});

test("provider is skipped when remaining free quota cannot reserve the safety slice", () => {
  const chain = selectProviderChain({
    settings,
    secrets,
    usageByProvider: {
      cloudflare_realtimekit: { audio_participant_seconds: 509000 },
      livekit: { combined_participant_seconds: 254000 },
      agora: { combined_participant_seconds: 1000 },
    },
    callType: "audio",
    cloudflareAudioPresetVerified: true,
  });
  assert.deepEqual(chain.map((item) => item.provider_id), ["agora"]);
});

test("missing credentials fail closed", () => {
  assert.equal(providerCredentialsReady("cloudflare_realtimekit", {}), false);
  assert.deepEqual(selectProviderChain({ settings, secrets: {} }), []);
});

test("invalid call types and provider errors are normalized", () => {
  assert.equal(validCallType("video"), true);
  assert.equal(validCallType("screen"), false);
  assert.equal(safeProviderError({ status: 429 }), "provider_capacity_exhausted");
  assert.equal(safeProviderError({ status: 503 }), "provider_unavailable");
  assert.equal(safeProviderError({ status: 401 }), "provider_credentials_rejected");
  assert.equal(safeProviderError({ message: "unexpected internal value" }), "provider_request_failed");
});
