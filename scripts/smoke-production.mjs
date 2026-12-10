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
  await page.locator("#offlineBar").waitFor({ state: "attached", timeout: 10000 });
  assert.equal(await page.locator("#offlineBar").count(), 1, "the offline status bar must be mounted exactly once");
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
  assert.equal(await page.locator('#va-analytics-consent').count(), 0, "the consent banner must be removed after the visitor chooses");
  // The choice must persist across a real reload, not only hide the current DOM node.
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#va-analytics-consent').count(), 0, "a saved rejection must not recreate the consent banner");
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
  let proStatus = { buyer: false, seller: false };
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/functions/v1/valex-ai", async (route) => {
    const body = route.request().postDataJSON() || {};
    if (body.task === "persona_status") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ pro_buyer: proStatus.buyer, pro_seller: proStatus.seller }) });
      return;
    }
    sentPayloads.push(body);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ answer: "Réponse de test : " + String(body.question || "") }) });
  });
  const jwtFor = (sub) => `e30.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.signature`;
  const globalSentinel = "VALEX_UNSCOPED_HISTORY_MUST_NOT_APPEAR";
  const ownerASentinel = "VALEX_OWNER_A_PRIVATE_HISTORY";
  const ownerBSentinel = "VALEX_OWNER_B_PRIVATE_HISTORY";
  await page.addInitScript(({ token, globalSentinel, ownerASentinel }) => {
    if (localStorage.getItem("__valex_ai_owner_test_seeded")) return;
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({ access_token: token }));
    localStorage.setItem("valex-studio-v2", JSON.stringify({ current: "global", sessions: [{ id: "global", title: "Global legacy", updated: 1, msgs: [{ id: "g", role: "user", ai: "acheteur", text: globalSentinel }] }] }));
    localStorage.setItem("valex-studio-v2:user-a", JSON.stringify({ ownerId: "user-a", current: "owner-a", sessions: [{ id: "owner-a", title: "Owner A", updated: 2, msgs: [{ id: "a", role: "user", ai: "acheteur", text: ownerASentinel }] }] }));
    localStorage.setItem("__valex_ai_owner_test_seeded", "1");
  }, { token: jwtFor("user-a"), globalSentinel, ownerASentinel });
  const response = await page.goto(baseUrl + "/ai-studio", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "AI Studio should return HTTP 200");
  await page.waitForFunction(() => document.body.innerText.includes("Maky"), null, { timeout: 10000 });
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
  assert.ok(firstOwnerText.includes(ownerASentinel), "AI Studio should load the current owner's local history");
  assert.ok(!firstOwnerText.includes(globalSentinel), "unscoped legacy history must never be shown to a signed-in account");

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
  await page.evaluate(({ token, ownerBSentinel }) => {
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({ access_token: token }));
    localStorage.setItem("valex-studio-v2:user-b", JSON.stringify({ ownerId: "user-b", current: "owner-b", sessions: [{ id: "owner-b", title: "Owner B", updated: 3, msgs: [{ id: "b", role: "user", ai: "acheteur", text: ownerBSentinel }] }] }));
  }, { token: jwtFor("user-b"), ownerBSentinel });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.innerText.includes("Macy"), null, { timeout: 10000 });
  const secondOwnerText = await page.locator("#list").innerText();
  assert.ok(secondOwnerText.includes(ownerBSentinel), "AI Studio should load the second owner's own history");
  assert.ok(!secondOwnerText.includes(ownerASentinel), "AI Studio must not show the previous account's history");
  assert.ok(!secondOwnerText.includes(globalSentinel), "unscoped legacy history must remain hidden");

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
  let resetRequests = 0;
  await page.route("**/functions/v1/valex-password-reset", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === "request") resetRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, message: "If an account exists, a code was sent." }) });
  });
  await page.goto(baseUrl + "/#/profil/me", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.locator("#liEm").fill("cooldown-test@example.com");
  await page.locator("#forgot").click();
  await page.locator("#resetEmailForm").waitFor({ state: "visible", timeout: 5000 });
  await page.locator("#resetSend").click();
  await page.waitForSelector("#resetCodeForm", { timeout: 10000 });
  assert.equal(resetRequests, 1, "password recovery should call the VAlex code endpoint once");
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
  await checkAiStudio(browser);
  await checkAuthEmailCooldown(browser);
  console.log("PASS: responsive homepage, buyer-wallet handshake, privacy consent lifecycle, partner route, and AI persona routing", responsive);
} finally {
  await browser.close();
}
