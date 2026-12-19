import test from "node:test";
import assert from "node:assert/strict";
import { decideAmbassadorReview, validateAmbassadorProfile } from "../supabase/functions/valex-ambassador-review/policy.mjs";

const application = {
  application_data: {
    platform: "instagram",
    handle: "valex_creator",
    profile_url: "https://www.instagram.com/valex_creator/",
    follower_count: 12,
    content_description: "Je publie des vidéos sur le gaming et des tests de produits.",
    collaboration_goal: "Présenter des produits VAlex utiles à ma communauté et générer des visites qualifiées.",
    shop_search_status: "not_yet",
    shop_interest_name: "",
    preferred_shop_categories: ["tech","autre"],
    product_interests: "Téléphones, accessoires et petits équipements électroniques.",
    store_content_plan: "Je publierai des démonstrations courtes, des présentations de produits, des comparaisons honnêtes et des stories vers les boutiques.",
    posting_frequency: "weekly_1_2",
    primary_partnership_objective: "shop_visits",
    partnership_objectives: ["shop_visits"],
    partnership_rules_accepted: true,
    partnership_rules_version: "2026-12-18-v2"
  }
};
const searchResults = [{
  title: "valex_creator · Instagram",
  url: "https://www.instagram.com/valex_creator/",
  content: "Profil public valex_creator. Vidéos gaming et tests."
}];

test("platform, username and exact HTTPS profile URL must match", () => {
  assert.equal(validateAmbassadorProfile("instagram", "@valex_creator", "https://www.instagram.com/valex_creator/").ok, true);
  assert.equal(validateAmbassadorProfile("instagram", "another_creator", "https://www.instagram.com/valex_creator/").ok, false);
  assert.equal(validateAmbassadorProfile("instagram", "valex_creator", "https://example.invalid/valex_creator").ok, false);
  assert.equal(validateAmbassadorProfile("tiktok", "valex_creator", "http://www.tiktok.com/@valex_creator").ok, false);
});

test("automatic approval requires exact profile evidence, positive match and confidence", () => {
  const result = decideAmbassadorReview({
    application,
    searchResults,
    assessment: {
      recommendation: "approve",
      confidence: 0.97,
      profile_match: true,
      content_fit: true,
      risk_flags: [],
      summary_fr: "Le profil indiqué correspond au compte public."
    }
  });
  assert.equal(result.status, "approved");
  assert.equal(result.confidence, 0.97);
});

test("no follower minimum is invented or enforced", () => {
  const result = decideAmbassadorReview({
    application,
    searchResults,
    assessment: {
      recommendation: "approve",
      confidence: 0.97,
      profile_match: true,
      content_fit: true,
      risk_flags: [],
      summary_fr: "Le profil indiqué correspond au compte public."
    }
  });
  assert.equal(result.status, "approved");
  assert.equal(application.application_data.follower_count, 12);
});

test("missing evidence, low confidence or a risk flag routes to a human", () => {
  const cases = [
    { searchResults: [], assessment: { recommendation:"approve",confidence:0.99,profile_match:true,content_fit:true,risk_flags:[] } },
    { searchResults, assessment: { recommendation:"approve",confidence:0.89,profile_match:true,content_fit:true,risk_flags:[] } },
    { searchResults, assessment: { recommendation:"approve",confidence:0.99,profile_match:true,content_fit:true,risk_flags:["Profil potentiellement usurpé"] } },
    { searchResults, assessment: { recommendation:"reject",confidence:0.99,profile_match:true,content_fit:false,risk_flags:[] } },
  ];
  for (const input of cases) {
    const result = decideAmbassadorReview({application,...input});
    assert.equal(result.status, "manual_review");
  }
});

test("a malformed platform profile never receives automatic approval", () => {
  const result = decideAmbassadorReview({
    application: {application_data:{...application.application_data,profile_url:"https://instagram.com/not-the-declared-account/"}},
    searchResults,
    assessment: { recommendation:"approve",confidence:0.99,profile_match:true,content_fit:true,risk_flags:[] }
  });
  assert.equal(result.status, "manual_review");
});

test("a model recommendation to reject never directly rejects a candidate", () => {
  const result = decideAmbassadorReview({
    application, searchResults,
    assessment: { recommendation:"reject",confidence:0.999,profile_match:true,content_fit:false,risk_flags:["Risque à examiner"] }
  });
  assert.equal(result.status, "manual_review");
});

test("no existing shop is required when the candidate has a clear category-based plan", () => {
  assert.equal("shop_id" in application.application_data, false);
  const result = decideAmbassadorReview({
    application, searchResults,
    assessment: {
      recommendation: "approve", confidence: 0.97, profile_match: true, content_fit: true,
      risk_flags: [], summary_fr: "Profil et plan de boutique cohérents."
    }
  });
  assert.equal(result.status, "approved");
});

test("missing or outdated partnership-rule acceptance blocks automatic approval", () => {
  for (const changes of [
    { partnership_rules_accepted: false },
    { partnership_rules_version: "ancienne-version" },
    { preferred_shop_categories: [] },
    { store_content_plan: "Plan trop court." },
    { posting_frequency: "" },
    { partnership_objectives: [] }
  ]) {
    const result = decideAmbassadorReview({
      application: { application_data: { ...application.application_data, ...changes } },
      searchResults,
      assessment: {
        recommendation: "approve", confidence: 0.99, profile_match: true, content_fit: true,
        risk_flags: [], summary_fr: "Profil cohérent."
      }
    });
    assert.equal(result.status, "manual_review");
  }
});

test("a candidate can apply without a shop already identified", () => {
  const result = decideAmbassadorReview({
    application,
    searchResults,
    assessment: {
      recommendation: "approve",
      confidence: 0.97,
      profile_match: true,
      content_fit: true,
      risk_flags: [],
      summary_fr: "Le profil public correspond au compte déclaré."
    }
  });
  assert.equal(application.application_data.shop_search_status, "not_yet");
  assert.equal(result.status, "approved");
});

test("old or missing rules consent can never receive automatic approval", () => {
  const stale = {
    application_data: {
      ...application.application_data,
      partnership_rules_version: "2026-12-18-v1",
    }
  };
  const result = decideAmbassadorReview({
    application: stale,
    searchResults,
    assessment: {
      recommendation: "approve",
      confidence: 0.999,
      profile_match: true,
      content_fit: true,
      risk_flags: [],
      summary_fr: "Profil confirmé."
    }
  });
  assert.equal(result.status, "manual_review");
  assert.match(result.admin_notes_fr, /version actuelle des règles/i);
});

test("profile share links with tracking parameters remain valid and normalize safely", () => {
  const cases = [
    ["instagram","@valex_creator","https://www.instagram.com/valex_creator/?igsh=MTF4Y2Qx"],
    ["tiktok","valex_creator","https://www.tiktok.com/@valex_creator?is_from_webapp=1&sender_device=pc"],
    ["youtube","@valex_creator","https://www.youtube.com/@valex_creator?si=tracking-code"],
    ["twitch","valex_creator","https://www.twitch.tv/valex_creator?tt_content=profile"],
    ["x","valex_creator","https://x.com/valex_creator?utm_source=share"],
    ["facebook","123456789","https://www.facebook.com/profile.php?id=123456789&ref=share"]
  ];
  for (const [platform, handle, url] of cases) {
    const result = validateAmbassadorProfile(platform, handle, url);
    assert.equal(result.ok, true, platform + " should accept a valid profile share URL");
    assert.doesNotMatch(result.normalizedUrl, /utm_|igsh=|sender_device=|tt_content=|si=tracking/);
  }
  assert.equal(
    validateAmbassadorProfile("facebook","123456789","https://www.facebook.com/profile.php?id=123456789&ref=share").normalizedUrl,
    "https://www.facebook.com/profile.php?id=123456789"
  );
});

test("profile validator rejects lookalike domains and mismatched accounts", () => {
  assert.equal(validateAmbassadorProfile("instagram","valex_creator","https://instagram.com.evil.example/valex_creator/").ok,false);
  assert.equal(validateAmbassadorProfile("tiktok","other_creator","https://www.tiktok.com/@valex_creator?share=1").ok,false);
  assert.equal(validateAmbassadorProfile("youtube","valex_creator","https://www.youtube.com/channel/UCabc?feature=shared").ok,false);
  assert.equal(validateAmbassadorProfile("youtube","UCabc","https://www.youtube.com/channel/UCabc?feature=shared").ok,true);
});
