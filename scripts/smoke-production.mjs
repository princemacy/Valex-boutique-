import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.BASE_URL || "https://127.0.0.1:8787").replace(/\/$/, "");
const expectedMarkers = [
  "sentry-monitor.js?v=20261209-privacy",
  "account-wallet.js?v=20261209-ready-handshake",
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForAppReady(browser) {
  const deadline = Date.now() + 4 * 60 * 1000;
  let lastStatus = "no response";
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  try {
    while (Date.now() < deadline) {
      try {
        const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 30000 });
        lastStatus = String(response?.status() || "no response");
        if (response?.ok()) {
          const html = await page.content();
          if (expectedMarkers.every((marker) => html.includes(marker))) return;
        }
      } catch (error) {
        lastStatus = error?.message || String(error);
      }
      await sleep(5000);
    }
    throw new Error("VAlex Worker did not expose the expected app assets. Last status: " + lastStatus);
  } finally {
    await context.close();
  }
}

async function checkResponsiveHome(browser, viewport, mobile = false) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport,
    deviceScaleFactor: mobile ? 3.75 : 1,
    isMobile: mobile,
    hasTouch: mobile,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "homepage should return HTTP 200");
  await page.waitForTimeout(1200);

  const metrics = await page.evaluate(() => ({
    title: document.title,
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    sentry: Boolean(document.querySelector('script[src*="sentry-monitor.js"]')),
  }));
  assert.match(metrics.title, /VAlex/i, "homepage title should identify VAlex");
  assert.ok(metrics.sentry, "homepage should load the Sentry monitor bootstrap");
  assert.ok(metrics.width <= metrics.viewport + 2, `horizontal overflow at ${viewport.width}px: ${metrics.width}px`);
  assert.deepEqual(pageErrors, [], "homepage should not throw uncaught JavaScript errors");

  await context.close();
  return metrics;
}

async function checkBuyerWalletHandshake(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200);
  await page.evaluate(() => {
    window.__valexWalletReady = false;
    window.addEventListener("message", (event) => {
      if (event.origin === location.origin && event.data?.type === "VALEX_WALLET_READY") {
        window.__valexWalletReady = true;
      }
    });
    location.hash = "#/portefeuille";
  });

  await page.waitForSelector("#valex-buyer-wallet-overlay iframe", { timeout: 20000 });
  await page.waitForFunction(() => window.__valexWalletReady === true, null, { timeout: 25000 });
  const sameDocument = await page.evaluate(() => ({
    origin: performance.timeOrigin,
    iframe: document.querySelector("#valex-buyer-wallet-overlay iframe")?.src || "",
  }));
  assert.ok(sameDocument.iframe.includes("/buyer-wallet.html?embed=1"), "buyer wallet iframe should use the embedded wallet route");

  // The old fallback timer fired after 12 seconds even when the iframe had finished loading.
  await page.waitForTimeout(13000);
  const recoveryVisible = await page.locator("#valex-wallet-recovery").isVisible().catch(() => false);
  assert.equal(recoveryVisible, false, "wallet recovery overlay must remain hidden after READY");
  const afterOrigin = await page.evaluate(() => performance.timeOrigin);
  assert.equal(afterOrigin, sameDocument.origin, "SPA should not reload while opening the wallet");
  assert.deepEqual(pageErrors, [], "wallet route should not throw uncaught JavaScript errors");

  await context.close();
}

async function checkPartnerRoute(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, deviceScaleFactor: 3.75, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200);
  await page.evaluate(() => { location.hash = "#/espace-partenaires"; });
  await page.waitForFunction(() => location.hash.startsWith("#/espace-partenaires"), null, { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector("#view")?.innerText.includes("Espace partenaire"), null, { timeout: 15000 });
  const route = await page.evaluate(() => location.hash);
  assert.equal(route, "#/espace-partenaires", "partner route should not redirect to the homepage");
  assert.deepEqual(errors, [], "partner route should not throw uncaught JavaScript errors");
  await context.close();
}

async function checkSupportHistoryIsolation(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const sentinel = "SECRET_PREVIOUS_ACCOUNT_SENTINEL";
  await page.addInitScript(({ sentinel }) => {
    sessionStorage.setItem("valex_agent_chat_v1", JSON.stringify({
      ownerId: "previous-account-id",
      ticketId: "previous-ticket-id",
      escalated: false,
      language: "fr",
      messages: [{ role: "user", content: sentinel }]
    }));
  }, { sentinel });
  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200);
  // The consent dialog is intentionally shown in a fresh browser context.
  // Reject optional analytics in the test so it cannot intercept the support button.
  const consent = page.locator('#va-analytics-consent');
  if (await consent.isVisible().catch(() => false)) {
    await consent.locator('[data-choice="rejected"]').click();
    await consent.waitFor({ state: "detached", timeout: 5000 });
  }
  // No floating privacy shortcut should remain after the visitor has chosen.
  await page.locator("#va-analytics-settings").evaluate((node) => node.remove()).catch(() => {});
  await page.locator("#agentBtn").waitFor({ state: "visible", timeout: 15000 });
  await page.locator("#agentBtn").click();
  await page.waitForFunction(() => document.querySelector("#agentShell")?.hidden === false, null, { timeout: 10000 });
  await page.waitForFunction(() => {
    const value = sessionStorage.getItem("valex_agent_chat_v1");
    return !!value && JSON.parse(value).ownerId === null;
  }, null, { timeout: 15000 });
  const stored = await page.evaluate(() => JSON.parse(sessionStorage.getItem("valex_agent_chat_v1") || "null"));
  const visible = await page.locator("#agentShell").innerText();
  assert.ok(stored, "agent chat state should be re-saved for the current anonymous session");
  assert.equal(stored.ownerId, null, "old account ownership must not be retained");
  assert.equal(stored.ticketId, null, "old account ticket must be discarded");
  assert.ok(!JSON.stringify(stored).includes(sentinel), "old account messages must be removed from sessionStorage");
  assert.ok(!visible.includes(sentinel), "old account messages must not be displayed");
  const studioEntry = page.locator("#agentQuick [data-va-open-ai-studio]");
  await studioEntry.waitFor({ state: "visible", timeout: 5000 });
  await studioEntry.click();
  const studioFrame = page.locator("#va-ai-studio-overlay iframe");
  await studioFrame.waitFor({ state: "attached", timeout: 10000 });
  assert.equal(await studioFrame.getAttribute("src"), "/ai-studio", "support panel should open the existing AI Studio route");
  await page.evaluate(() => history.back());
  await page.locator("#va-ai-studio-overlay").waitFor({ state: "detached", timeout: 10000 });
  await context.close();
}

async function checkAiStudio(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, deviceScaleFactor: 3.75, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  const sentPayloads = [];
  let activeOwner = "user-a";
  const ownerAConversation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const ownerBConversation = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const serverConversations = {
    "user-a": [{ id: ownerAConversation, title: "Historique serveur A", updated_at: "2026-12-10T10:00:00Z", assistant_mode: "auto" }],
    "user-b": [{ id: ownerBConversation, title: "Historique serveur B", updated_at: "2026-12-10T11:00:00Z", assistant_mode: "auto" }],
  };
  const serverMessages = {
    [ownerAConversation]: [{ id: "a-message", role: "user", content: "VALEX_OWNER_A_SERVER_HISTORY", metadata: { assistant_persona: "maky" }, created_at: "2026-12-10T10:00:00Z" }],
    [ownerBConversation]: [{ id: "b-message", role: "user", content: "VALEX_OWNER_B_SERVER_HISTORY", metadata: { assistant_persona: "maky" }, created_at: "2026-12-10T11:00:00Z" }],
  };
  let proStatus = { buyer: false, seller: false };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/functions/v1/valex-ai", async (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.task === "persona_status") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pro_buyer: proStatus.buyer, pro_seller: proStatus.seller }) });
      return;
    }
    sentPayloads.push(body);
    if (body.conversation_id) (serverMessages[body.conversation_id] ||= []).push({ id: "assistant-" + serverMessages[body.conversation_id].length, role: "assistant", content: "Réponse de test : " + String(body.question || ""), metadata: { trusted: true, assistant_persona: body.assistant_persona, assistant_mode: body.assistant_mode }, created_at: new Date().toISOString() });
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ answer: "Réponse de test : " + String(body.question || "") }) });
  });
  await page.route("**/auth/v1/user", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: activeOwner, email: activeOwner + "@example.test" }) });
  });
  const legacyAConversation = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const legacyBConversation = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  await page.route("**/rest/v1/rpc/import_legacy_ai_history", async (route) => {
    const body = route.request().postDataJSON() || {};
    assert.equal(body.p_owner_id, activeOwner, "legacy import must be bound to the verified account");
    for (const legacy of body.p_conversations || []) {
      const id = activeOwner === "user-a" ? legacyAConversation : legacyBConversation;
      const row = { id, title: legacy.title, updated_at: activeOwner === "user-a" ? "2026-12-10T12:00:00Z" : "2026-12-10T13:00:00Z", assistant_mode: "auto" };
      serverConversations[activeOwner] = [row, ...(serverConversations[activeOwner] || []).filter(x => x.id !== id)];
      serverMessages[id] = (legacy.msgs || []).map((m, index) => ({ id: "legacy-" + index, conversation_id: id, user_id: activeOwner, role: m.role, content: m.text, metadata: { legacy_import: true, trusted: false, assistant_persona: m.ai }, created_at: new Date().toISOString() }));
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify((body.p_conversations || []).length) });
  });
  await page.route("**/rest/v1/ai_conversations**", async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(serverConversations[activeOwner] || []) });
    if (request.method() === "POST") {
      const body = request.postDataJSON() || {}, row = { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", title: body.title, updated_at: new Date().toISOString(), assistant_mode: body.assistant_mode };
      serverConversations[activeOwner] = [row, ...(serverConversations[activeOwner] || [])]; serverMessages[row.id] = [];
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify([row]) });
    }
    if (request.method() === "PATCH") {
      const id = (url.searchParams.get("id") || "").replace("eq.", ""), body = request.postDataJSON() || {};
      const row = (serverConversations[activeOwner] || []).find(x => x.id === id); if (row) Object.assign(row, body);
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill({ status: 405, body: "unsupported" });
  });
  await page.route("**/rest/v1/ai_conversation_messages**", async (route) => {
    const request = route.request(), url = new URL(request.url());
    const conversationId = (url.searchParams.get("conversation_id") || "").replace("eq.", "");
    if (request.method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(serverMessages[conversationId] || []) });
    if (request.method() === "POST") {
      const body = request.postDataJSON() || {}, row = { id: "message-" + (serverMessages[body.conversation_id] || []).length, ...body, created_at: new Date().toISOString() };
      (serverMessages[body.conversation_id] ||= []).push(row);
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify([row]) });
    }
    return route.fulfill({ status: 405, body: "unsupported" });
  });
  const jwtFor = (sub) => `e30.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.signature`;
  const globalSentinel = "VALEX_UNSCOPED_HISTORY_MUST_NOT_APPEAR";
  const ownerASentinel = "VALEX_OWNER_A_SERVER_HISTORY";
  const ownerBSentinel = "VALEX_OWNER_B_SERVER_HISTORY";
  const ownerALocalSentinel = "VALEX_OWNER_A_LEGACY_HISTORY_IMPORTED";
  const ownerBLocalSentinel = "VALEX_OWNER_B_LEGACY_HISTORY_IMPORTED";
  await page.addInitScript(({ token, globalSentinel, ownerALocalSentinel }) => {
    if (localStorage.getItem("__valex_ai_owner_test_seeded")) return;
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({ access_token: token }));
    localStorage.setItem("valex-studio-v2", JSON.stringify({ current: "global", sessions: [{ id: "global", title: "Global legacy", updated: 1, msgs: [{ id: "g", role: "user", ai: "acheteur", text: globalSentinel }] }] }));
    localStorage.setItem("valex-studio-v2:user-a", JSON.stringify({ ownerId: "user-a", current: "owner-a", sessions: [{ id: "owner-a", title: "Owner A", updated: 2, msgs: [{ id: "a", role: "user", ai: "acheteur", text: ownerALocalSentinel }, { id: "a-ai", role: "ai", ai: "acheteur", text: "Réponse locale de Maky à importer." }] }] }));
    localStorage.setItem("__valex_ai_owner_test_seeded", "1");
  }, { token: jwtFor("user-a"), globalSentinel, ownerALocalSentinel });
  const response = await page.goto(baseUrl + "/ai-studio", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "AI Studio should return HTTP 200");
  await page.waitForFunction(() => document.body.innerText.includes("Maky"), null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector("#list")?.innerText.includes("VALEX_OWNER_A_LEGACY_HISTORY_IMPORTED"), null, { timeout: 10000 });
  const result = await page.evaluate(() => ({
    title: document.title,
    body: document.body.innerText,
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    sentry: Boolean(document.querySelector('script[src*="sentry-monitor.js"]')),
  }));
  assert.match(result.title, /VAlex/i);
  assert.match(result.body, /Maky/i);
  assert.ok(result.sentry, "AI Studio should load the Sentry monitor bootstrap");
  assert.ok(result.width <= result.viewport + 2, "AI Studio should not overflow horizontally on mobile");
  const firstOwnerText = await page.locator("#list").innerText();
  assert.ok(firstOwnerText.includes(ownerALocalSentinel), "AI Studio should import the matching account's previous device history into the server");
  assert.ok(firstOwnerText.includes("Ancien historique importé"), "legacy assistant replies must be visibly marked as imported");
  assert.ok(serverMessages[legacyAConversation].some(message => message.metadata?.legacy_import === true), "legacy messages must be stored in Supabase");
  assert.ok(!firstOwnerText.includes(globalSentinel), "unscoped legacy history must never be shown to a signed-in account");

  const legacyKeys = await page.evaluate(() => ["valex-studio-v2", "valex-studio-v2:user-a", "valex-studio-v1"].filter(key => localStorage.getItem(key) !== null));
  assert.deepEqual(legacyKeys, [], "legacy local AI conversations must be removed from the device");

  const tinyPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/X9sAAAAASUVORK5CYII=", "base64");
  const attachTestImage = async () => {
    await page.locator("#file").setInputFiles({ name: "tiny.png", mimeType: "image/png", buffer: tinyPng });
    await page.waitForFunction(() => Boolean(document.querySelector("#prev img")), null, { timeout: 10000 });
  };
  const clearTestImage = async () => {
    await page.locator('#prev button[aria-label^="Retirer"]').click();
  };

  await page.locator("#plus").click();
  await page.locator("#menu .opt").first().waitFor({ state: "visible", timeout: 5000 });
  let options = await page.locator("#menu").innerText();
  assert.match(options, /Maky/i, "free buyer assistant should be Maky");
  assert.match(options, /Vira/i, "free shop assistant should be Vira");
  assert.match(options, /Luma/i, "free photo studio should be Luma");

  // Chat agents may analyze an uploaded image, but they must not route an edit request to image generation.
  await page.locator("#menu .opt").filter({ hasText: "Maky" }).click();
  await page.waitForFunction(() => document.body.innerText.includes("Vous écrivez à Maky"));
  await attachTestImage();
  await page.locator("#txt").fill("Que vois-tu sur cette image ?");
  await page.locator("#send").click();
  await page.waitForFunction(() => document.querySelector("#list")?.innerText.includes("Réponse de test : Que vois-tu sur cette image ?"));
  assert.equal(sentPayloads.at(-1)?.task, "assistant");
  assert.equal(sentPayloads.at(-1)?.assistant_persona, "maky");
  assert.equal(sentPayloads.at(-1)?.conversation_id, legacyAConversation, "AI Studio must send the imported server conversation ID");
  assert.ok(serverMessages[legacyAConversation].some(message => message.role === "user" && message.content === "Que vois-tu sur cette image ?"), "user turns must be persisted in Supabase");
  assert.ok(sentPayloads.at(-1)?.image?.length > 0, "chat may send an image for analysis");
  
  await attachTestImage();
  const sentBeforeEdit = sentPayloads.length;
  await page.locator("#txt").fill("Retouche cette photo avec un fond blanc");
  await page.locator("#send").click();
  await page.locator("#perr").waitFor({ state: "visible", timeout: 5000 });
  assert.equal(sentPayloads.length, sentBeforeEdit, "chat must not send image-edit/generation requests");
  assert.match(await page.locator("#perr").innerText(), /Luma/i);
  await clearTestImage();
  await page.locator("#txt").fill("");

  // Free photo studio keeps its basic actions and daily free quota.
  await page.locator("#plus").click();
  await page.locator("#menu .opt").filter({ hasText: "Luma" }).click();
  await page.waitForFunction(() => document.body.innerText.includes("Vous écrivez à Luma"));
  await attachTestImage();
  await page.locator("#txt").fill("Améliore la lumière de cette photo");
  await page.locator("#send").click();
  await page.waitForFunction(() => document.querySelector("#list")?.innerText.includes("Réponse de test : Améliore la lumière de cette photo"));
  assert.equal(sentPayloads.at(-1)?.task, "seller_photo");
  assert.equal(sentPayloads.at(-1)?.assistant_persona, "photo");
  assert.equal(sentPayloads.at(-1)?.photo_action, "light_enhance");

  await page.locator("#plus").click();
  await page.locator("#menu .opt").filter({ hasText: "Vira" }).click();
  await page.waitForFunction(() => document.body.innerText.includes("Vous écrivez à Vira"));

  proStatus = { buyer: true, seller: true };
  activeOwner = "user-b";
  await page.evaluate(({ token, ownerBLocalSentinel }) => {
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({ access_token: token }));
    localStorage.setItem("valex-studio-v2:user-b", JSON.stringify({ ownerId: "user-b", current: "owner-b", sessions: [{ id: "owner-b", title: "Owner B", updated: 3, msgs: [{ id: "b", role: "user", ai: "acheteur", text: ownerBLocalSentinel }, { id: "b-ai", role: "ai", ai: "acheteur", text: "Réponse locale de Maky pour B." }] }] }));
  }, { token: jwtFor("user-b"), ownerBLocalSentinel });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.innerText.includes("Macy"), null, { timeout: 10000 });
  await page.waitForFunction(() => document.querySelector("#list")?.innerText.includes("VALEX_OWNER_B_LEGACY_HISTORY_IMPORTED"), null, { timeout: 10000 });
  const secondOwnerText = await page.locator("#list").innerText();
  assert.ok(secondOwnerText.includes(ownerBLocalSentinel), "AI Studio should import the second account's own device history");
  assert.ok(serverMessages[legacyBConversation].some(message => message.metadata?.legacy_import === true), "second account history must be imported to its own server conversations");
  assert.ok(!secondOwnerText.includes(ownerASentinel), "AI Studio must not show the previous account history");
  assert.ok(!secondOwnerText.includes(ownerALocalSentinel), "AI Studio must not show the first account imported history to the second account");
  assert.ok(!secondOwnerText.includes(globalSentinel), "unscoped legacy history must remain hidden");
  const secondLegacyKeys = await page.evaluate(() => Object.keys(localStorage).filter(key => key === "valex-studio-v2" || key.startsWith("valex-studio-v2:")));
  assert.deepEqual(secondLegacyKeys, [], "no account-scoped AI history should remain in localStorage");

  await page.locator("#plus").click();
  options = await page.locator("#menu").innerText();
  assert.match(options, /Macy/i, "Pro buyer persona should be Macy");
  assert.match(options, /Ulyss/i, "Pro shop persona should be Ulyss");
  assert.match(options, /Luma Pro/i, "Pro photo studio should be Luma Pro");

  await page.locator("#menu .opt").filter({ hasText: "Ulyss" }).click();
  await page.waitForFunction(() => document.body.innerText.includes("Vous écrivez à Ulyss"));
  await page.locator("#txt").fill("Question test vendeur");
  await page.locator("#send").click();
  await page.waitForFunction(() => document.querySelector("#list")?.innerText.includes("Réponse de test : Question test vendeur"));
  assert.equal(sentPayloads.at(-1)?.assistant_persona, "ulyss", "Pro shop requests must route to Ulyss");

  await page.locator("#plus").click();
  await page.locator("#menu .opt").filter({ hasText: "Macy" }).click();
  await page.waitForFunction(() => document.body.innerText.includes("Vous écrivez à Macy"));
  await page.locator("#txt").fill("Question test acheteur");
  await page.locator("#send").click();
  await page.waitForFunction(() => document.querySelector("#list")?.innerText.includes("Réponse de test : Question test acheteur"));
  assert.equal(sentPayloads.at(-1)?.assistant_persona, "macy", "Pro buyer requests must route to Macy");

  await page.locator("#plus").click();
  await page.locator("#menu .opt").filter({ hasText: "Luma Pro" }).click();
  await page.waitForFunction(() => document.body.innerText.includes("Vous écrivez à Luma Pro"));
  await attachTestImage();
  await page.locator("#txt").fill("Fond blanc");
  await page.locator("#send").click();
  await page.waitForFunction(() => document.querySelector("#list")?.innerText.includes("Réponse de test : Fond blanc"));
  assert.equal(sentPayloads.at(-1)?.task, "seller_photo");
  assert.equal(sentPayloads.at(-1)?.assistant_persona, "photo_pro", "Pro photo requests must route to Luma Pro");
  assert.equal(sentPayloads.at(-1)?.photo_action, "pro_background", "Pro photo actions must preserve their server operation");

  assert.deepEqual(errors, [], "AI Studio should not throw uncaught JavaScript errors");
  await context.close();
}

async function checkAiStudioAnonymousIsolation(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const sentinel = "ANONYMOUS_MUST_NOT_SEE_PRIVATE_HISTORY";
  await page.addInitScript(({ sentinel }) => {
    localStorage.setItem("valex-studio-v2", JSON.stringify({ current: "legacy", sessions: [{ id: "legacy", title: "Legacy", updated: 1, msgs: [{ id: "g", role: "user", ai: "acheteur", text: sentinel }] }] }));
    localStorage.setItem("valex-studio-v2:user-a", JSON.stringify({ ownerId: "user-a", current: "a", sessions: [{ id: "a", title: "Private A", updated: 2, msgs: [{ id: "a", role: "user", ai: "acheteur", text: sentinel }] }] }));
  }, { sentinel });
  const response = await page.goto(baseUrl + "/ai-studio", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "AI Studio should return HTTP 200 for anonymous visitors");
  await page.waitForFunction(() => document.body.innerText.includes("Connectez-vous"), null, { timeout: 10000 });
  const body = await page.locator("body").innerText();
  assert.ok(!body.includes(sentinel), "anonymous visitors must never see legacy private AI messages");
  const remaining = await page.evaluate(() => Object.keys(localStorage).filter(key => key === "valex-studio-v2" || key === "valex-studio-v1"));
  assert.deepEqual(remaining, [], "anonymous visits must clear unscoped legacy AI history");
  assert.ok(await page.evaluate(() => localStorage.getItem("valex-studio-v2:user-a") !== null), "owner-scoped history must remain hidden until its verified owner signs in and can migrate it safely");
  assert.equal(await page.locator("#txt").isDisabled(), true, "anonymous visitors cannot send AI requests");
  await context.close();
}

async function checkPrivacyConsent(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "homepage should return HTTP 200");
  const consent = page.locator("#va-analytics-consent");
  await consent.waitFor({ state: "visible", timeout: 10000 });
  await consent.locator('[data-choice="accepted"]').click();
  await consent.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await page.locator("#va-analytics-settings").count(), 0, "floating privacy shortcut must disappear after consent");
  await page.reload({ waitUntil: "domcontentloaded" });
  assert.equal(await page.locator("#va-analytics-consent").count(), 0, "saved consent must not reopen the banner");
  assert.equal(await page.locator("#va-analytics-settings").count(), 0, "no floating privacy shortcut should be recreated");
  await page.evaluate(() => { location.hash = "#/confidentialite"; });
  const settings = page.locator("#view [data-va-analytics-settings]");
  await settings.waitFor({ state: "visible", timeout: 10000 });
  await settings.click();
  await page.locator("#va-analytics-consent").waitFor({ state: "visible", timeout: 5000 });
  assert.deepEqual(errors, [], "privacy settings should not throw uncaught JavaScript errors");
  await context.close();
}
async function checkAuthEmailCooldown(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  let recoverRequests = 0;
  await page.route("**/auth/v1/recover**", async (route) => {
    recoverRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ message: "Email sent" }) });
  });
  await page.goto(baseUrl + "/#/profil/me", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator("#liEm").fill("cooldown-test@example.com");
  await page.locator("#forgot").click();
  await page.locator("#mdFoot [data-a=\"1\"]").waitFor({ state: "visible", timeout: 5000 });
  await page.locator("#mdFoot [data-a=\"1\"]").click();
  await page.waitForFunction(() => (document.querySelector("#mdTitle")?.textContent || "").includes("envoyé"), { timeout: 10000 });
  assert.equal(recoverRequests, 1, "first password recovery request should reach Supabase");
  await page.locator("#mdFoot [data-a=\"1\"]").click();
  await page.locator("#forgot").click();
  await page.locator("#mdFoot [data-a=\"1\"]").waitFor({ state: "visible", timeout: 5000 });
  await page.locator("#mdFoot [data-a=\"1\"]").click();
  await page.waitForFunction(() => (document.querySelector("#toastTxt")?.textContent || "").includes("Patientez encore"));
  assert.equal(recoverRequests, 1, "second recovery click inside 60 seconds must be blocked locally");
  await context.close();
}

const browser = await chromium.launch({ headless: true });
try {
  await waitForAppReady(browser);
  const viewports = [
    { width: 360, height: 800, mobile: true },
    { width: 384, height: 854, mobile: true },
    { width: 768, height: 1024, mobile: false },
    { width: 1365, height: 768, mobile: false },
  ];
  const responsive = [];
  for (const item of viewports) {
    responsive.push(await checkResponsiveHome(browser, { width: item.width, height: item.height }, item.mobile));
  }
  await checkBuyerWalletHandshake(browser);
  await checkPartnerRoute(browser);
  await checkSupportHistoryIsolation(browser);
  await checkPrivacyConsent(browser);
  await checkAiStudioAnonymousIsolation(browser);
  await checkAiStudio(browser);
  await checkAuthEmailCooldown(browser);
  console.log("PASS: responsive homepage, buyer-wallet handshake, privacy consent lifecycle, partner route, and AI persona routing", responsive);
} finally {
  await browser.close();
}
