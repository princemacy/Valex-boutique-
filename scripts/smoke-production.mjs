import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = (process.env.BASE_URL || "https://127.0.0.1:8787").replace(/\/$/, "");
const expectedMarkers = [
  "sentry-monitor.js?v=20261209-privacy",
  "account-wallet.js?v=20261209-ready-handshake",
  "ai-buyer-dashboard.js?v=20261214-buyer-dashboard1",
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

async function checkBuyerAIDashboard(browser) {
  const viewports = [
    { width: 360, height: 800, mobile: true },
    { width: 390, height: 844, mobile: true },
    { width: 1365, height: 768, mobile: false },
  ];
  for (const viewport of viewports) {
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.mobile ? 3.75 : 1,
      isMobile: viewport.mobile,
      hasTouch: viewport.mobile,
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
    assert.equal(response?.status(), 200, "buyer AI dashboard shell should return HTTP 200");
    await page.evaluate(() => { location.hash = "#/ai-acheteur"; });
    await page.waitForSelector("#vab-root:not([hidden])", { timeout: 15000 });
    await page.waitForFunction(() => document.querySelector("#vab-root h1")?.textContent === "IA Acheteur", null, { timeout: 5000 });
    const state = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
      title: document.querySelector("#vab-root h1")?.textContent || "",
      visible: Boolean(document.querySelector("#vab-root") && !document.querySelector("#vab-root").hidden),
    }));
    assert.equal(state.title, "IA Acheteur", "buyer AI dashboard should render its own heading");
    assert.equal(state.visible, true, "buyer AI dashboard overlay should be visible on its route");
    assert.ok(state.width <= state.viewport + 2, "buyer AI dashboard should not overflow at " + viewport.width + "px");
    assert.deepEqual(errors, [], "buyer AI dashboard should not throw uncaught JavaScript errors at " + viewport.width + "px");
    await context.close();
  }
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
  const stored = await page.evaluate(() => JSON.parse(sessionStorage.getItem("valex_agent_chat_v1") || "null"));
  const visible = await page.locator("body").innerText();
  assert.ok(stored, "legacy support history should remain stored until its owner is verified");
  assert.equal(stored.ownerId, "previous-account-id", "an anonymous visitor must not rewrite legacy history ownership");
  assert.ok(JSON.stringify(stored).includes(sentinel), "legacy history must remain intact for later owner verification");
  assert.ok(!visible.includes(sentinel), "unverified legacy messages must never appear on the public page");
  await context.close();
}

async function checkAiStudio(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, deviceScaleFactor: 3.75, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  const loaded = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => loaded.push(response.url()));
  const response = await page.goto(baseUrl + "/ai-studio", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "AI Hub entry should return HTTP 200");
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  assert.ok(loaded.some((url) => { try { return new URL(url).pathname.endsWith("/ai-hub.js"); } catch (_) { return false; } }), "AI Hub client bundle should load from the Worker");
  const result = await page.evaluate(() => ({
    title: document.title,
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    path: location.pathname,
  }));
  assert.match(result.title, /VAlex/i);
  assert.equal(result.path, "/", "legacy AI Studio entry should redirect to the current VAlex AI Hub route");
  assert.ok(result.width <= result.viewport + 2, "AI Hub entry should not overflow horizontally on mobile");
  assert.deepEqual(errors, [], "AI Hub entry should not throw uncaught JavaScript errors");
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
  await page.evaluate(() => window.VAlexAnalytics?.openSettings());
  await page.locator("#va-analytics-consent").waitFor({ state: "visible", timeout: 5000 });
  await page.locator('#va-analytics-consent [data-choice="rejected"]').click();
  await page.locator("#va-analytics-consent").waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await page.evaluate(() => window.VAlexAnalytics?.status()), "rejected", "privacy settings should persist an explicit refusal");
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
  await checkBuyerAIDashboard(browser);
  await checkPartnerRoute(browser);
  await checkSupportHistoryIsolation(browser);
  await checkPrivacyConsent(browser);
  await checkAiStudio(browser);
  await checkAuthEmailCooldown(browser);
  console.log("PASS: responsive homepage, buyer-wallet handshake, buyer AI dashboard, privacy consent lifecycle, partner route, and AI persona routing", responsive);
} finally {
  await browser.close();
}
