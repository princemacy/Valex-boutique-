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
    collaboration_goal: "Présenter des produits VAlex utiles à ma communauté et générer des visites qualifiées."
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
