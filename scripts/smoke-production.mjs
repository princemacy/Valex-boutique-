import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const baseUrl = (process.env.BASE_URL || "https://127.0.0.1:8787").replace(/\/$/, "");
const expectedMarkers = [
  "sentry-monitor.js?v=20261209-privacy",
  "account-wallet.js?v=20261219-two-balances",
  "shop-create-validation.js?v=20261217-shop-errors1",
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

async function checkDeepLinkBootDoesNotWaitForSession(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const user = {
    id: "e4f4d49d-bfa9-4ea6-84d0-3d0c66fd75c8",
    aud: "authenticated",
    role: "authenticated",
    email: "deep-link-boot@valex.invalid",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    created_at: "2026-01-01T00:00:00.000Z",
  };
  let releaseSession;
  const sessionGate = new Promise((resolve) => { releaseSession = resolve; });
  let markSessionReads;
  const sessionReadsStarted = new Promise((resolve) => { markSessionReads = resolve; });
  let sessionReadCount = 0;
  const errors = [];
  const observedSupabaseRequests = [];
  page.on("pageerror", (error) => errors.push(error.stack || error.message));
  page.on("request", (request) => {
    if (request.url().includes("amigpgmtbyfobbcjlave.supabase.co")) {
      observedSupabaseRequests.push({ method: request.method(), url: request.url() });
    }
  });

  await page.addInitScript(({ user }) => {
    const encode = (value) => btoa(unescape(encodeURIComponent(JSON.stringify(value))))
      .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const now = Math.floor(Date.now() / 1000);
    const accessToken = encode({ alg: "HS256", typ: "JWT" }) + "." +
      encode({
        sub: user.id, aud: "authenticated", role: "authenticated",
        iss: "https://amigpgmtbyfobbcjlave.supabase.co/auth/v1",
        iat: now, exp: now + 3600, email: user.email,
        app_metadata: user.app_metadata, user_metadata: user.user_metadata,
      }) + ".test-signature";
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: "deep-link-boot-test-refresh-token",
      user,
    }));
  }, { user });

  await page.route("https://amigpgmtbyfobbcjlave.supabase.co/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const origin = request.headers().origin || "https://127.0.0.1:8787";
    const json = (body, status = 200) => route.fulfill({
      status,
      headers: {
        "access-control-allow-origin": origin,
        "access-control-allow-credentials": "true",
        "vary": "Origin",
      },
      contentType: "application/json",
      body: JSON.stringify(body),
    });

    if (request.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
          "access-control-allow-headers": request.headers()["access-control-request-headers"] ||
            "apikey, authorization, content-type, x-client-info, prefer",
          "access-control-max-age": "600",
          "vary": "Origin",
        },
      });
    }

    if (request.method() === "GET" &&
        (url.pathname === "/rest/v1/profiles" || url.pathname === "/rest/v1/shops")) {
      sessionReadCount++;
      if (sessionReadCount === 2) markSessionReads();
      await sessionGate;
      if (url.pathname === "/rest/v1/profiles") {
        return json({
          id: user.id, first_name: "Test", last_name: "Deep Link",
          role: "buyer", phone: null, department: null,
        });
      }
      return json({
        code: "PGRST116",
        details: "The result contains 0 rows",
        hint: null,
        message: "JSON object requested, multiple (or no) rows returned",
      }, 406);
    }
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname === "/rest/v1/categories") {
      return json([{ id: "boot-category", name: "Test", slug: "test",
        parent_id: null, position: 0, is_active: true }]);
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) return json(0);
    if (url.pathname.startsWith("/rest/v1/")) return json([]);
    return route.continue();
  });

  try {
    const response = await page.goto(baseUrl + "/#/tableau-de-bord", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.equal(response?.status(), 200, "deep seller route should return HTTP 200");

    const sessionStarted = await Promise.race([
      sessionReadsStarted.then(() => true),
      sleep(8000).then(() => false),
    ]);
    assert.equal(sessionStarted, true,
      "initial session/profile reads should start before checking the boot overlay");

    await page.waitForFunction(() =>
      document.querySelector("#boot")?.classList.contains("hidden") &&
      !document.querySelector("#shell")?.classList.contains("hidden"),
    null, { timeout: 5000 });
    await page.waitForFunction(() =>
      document.querySelector("#view")?.innerText.includes("Vérification de votre session…"),
    null, { timeout: 5000 });

    const bootState = await page.evaluate(() => ({
      bootHidden: document.querySelector("#boot")?.classList.contains("hidden"),
      shellVisible: !document.querySelector("#shell")?.classList.contains("hidden"),
      pendingPrivateRoute: document.querySelector("#view")?.innerText.includes("Vérification de votre session…"),
      hash: location.hash,
    }));
    assert.equal(bootState.bootHidden, true,
      "the full-screen boot overlay must disappear while profile/session requests are slow");
    assert.equal(bootState.shellVisible, true,
      "the public application shell must become visible before session reads finish");
    assert.equal(bootState.pendingPrivateRoute, true,
      "a private route must wait instead of rendering before the session is ready");
    assert.equal(bootState.hash, "#/tableau-de-bord",
      "the requested deep link must be preserved while session reads are pending");

    releaseSession();
    try {
      await page.waitForFunction(() => {
        const pending = document.querySelector("#view")?.innerText.includes("Vérification de votre session…");
        const allowedRoutes = ["#/devenir-vendeur", "#/compte", "#/compte/infos", "#/tableau-de-bord"];
        return !pending && allowedRoutes.includes(location.hash);
      }, null, { timeout: 15000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        hash: location.hash,
        bootHidden: document.querySelector("#boot")?.classList.contains("hidden"),
        shellVisible: !document.querySelector("#shell")?.classList.contains("hidden"),
        viewText: document.querySelector("#view")?.innerText?.slice(0, 420) || "",
        sessionPending: document.querySelector("#view")?.innerText.includes("Vérification de votre session…"),
      }));
      throw new Error("La session a été libérée mais le routeur n’a pas quitté son état d’attente : " +
        JSON.stringify(state) + "; requêtes Supabase=" + JSON.stringify(observedSupabaseRequests) +
        "; erreurs navigateur=" + errors.join("\\n---\\n") + ". " + error.message);
    }
    assert.deepEqual(errors, [],
      "deep-link startup should not throw browser errors after session recovery: " + errors.join("\n---\n"));
  } finally {
    releaseSession();
    await context.close();
  }
}

async function checkPartnerRoute(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, deviceScaleFactor: 3.75, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.stack || error.message));
  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200);
  await page.locator("#view").waitFor({ state: "visible", timeout: 20000 });
  await page.locator("#tabbar a").first().waitFor({ state: "visible", timeout: 20000 });
  await page.waitForFunction(() => Boolean(document.querySelector("#view")?.children.length), null, { timeout: 20000 });
  assert.deepEqual(errors, [], "homepage should finish booting without uncaught JavaScript errors. Stack traces: " + errors.join("\n---\n"));
  errors.length = 0;
  await page.evaluate(() => { location.hash = "#/espace-partenaires"; });
  await page.waitForFunction(() => location.hash.startsWith("#/espace-partenaires"), null, { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector("#view")?.innerText.includes("Espace partenaire"), null, { timeout: 15000 });
  const route = await page.evaluate(() => location.hash);
  assert.equal(route, "#/espace-partenaires", "partner route should not redirect to the homepage");
  await page.waitForTimeout(300);
  assert.deepEqual(errors, [], "partner route should not throw uncaught JavaScript errors after navigation. Stack traces: " + errors.join("\n---\n"));
  await context.close();
}

async function checkNavigationRaceWithSlowNetwork(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const user = {
    id: "a8e0a20e-2e93-4d04-9a0d-4a33d2e90f31",
    aud: "authenticated",
    role: "authenticated",
    email: "navigation-race@valex.invalid",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    created_at: "2026-01-01T00:00:00.000Z",
  };
  let releaseOrders;
  const ordersGate = new Promise((resolve) => { releaseOrders = resolve; });
  let markOrdersRequested;
  const ordersRequested = new Promise((resolve) => { markOrdersRequested = resolve; });
  const pageErrors = [];
  const observedRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("supabase.co")) observedRequests.push(request.url());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.addInitScript(({ user }) => {
    const encode = (value) => btoa(unescape(encodeURIComponent(JSON.stringify(value))))
      .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const now = Math.floor(Date.now() / 1000);
    const accessToken = encode({ alg: "HS256", typ: "JWT" }) + "." +
      encode({
        sub: user.id, aud: "authenticated", role: "authenticated",
        iss: "https://amigpgmtbyfobbcjlave.supabase.co/auth/v1",
        iat: now, exp: now + 3600, email: user.email,
        app_metadata: user.app_metadata, user_metadata: user.user_metadata,
      }) + ".test-signature";
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: "navigation-race-test-refresh-token",
      user,
    }));
  }, { user });

  await page.route("https://amigpgmtbyfobbcjlave.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });

    if (url.pathname === "/rest/v1/orders" &&
        (url.searchParams.get("select") || "").includes("shops(name,slug,logo_url)")) {
      markOrdersRequested();
      await ordersGate;
      return json([]);
    }
    if (url.pathname === "/rest/v1/profiles") {
      return json({
        id: user.id, first_name: "Test", last_name: "Navigation",
        role: "buyer", phone: null, department: null,
      });
    }
    if (url.pathname === "/rest/v1/shops") {
      return json({
        code: "PGRST116",
        details: "The result contains 0 rows",
        hint: null,
        message: "JSON object requested, multiple (or no) rows returned",
      }, 406);
    }
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname.startsWith("/rest/v1/rpc/")) return json(0);
    if (url.pathname.startsWith("/rest/v1/")) return json([]);
    return route.continue();
  });

  try {
    const response = await page.goto(baseUrl + "/#/compte", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.equal(response?.status(), 200, "SPA should return HTTP 200");

    await page.locator("#view .me").waitFor({ state: "visible", timeout: 20000 });
    await page.locator('#tabbar a[data-nav-name="accueil"]').waitFor({ state: "visible", timeout: 5000 });
    await page.locator('#view a[href="#/mes-commandes"]').click({ timeout: 10000 });

    const requestResult = await Promise.race([
      ordersRequested.then(() => ({ requested: true })),
      sleep(15000).then(async () => ({
        requested: false,
        state: await page.evaluate(() => ({
          hash: location.hash,
          title: document.querySelector("#view")?.innerText?.slice(0, 240) || "",
          loader: Boolean(document.querySelector("#vaPageLoader.is-visible")),
        })),
      })),
    ]);
    assert.equal(requestResult.requested, true,
      "Mes commandes should issue the orders request before leaving; state=" +
      JSON.stringify(requestResult.state || {}) + "; Supabase requests=" +
      observedRequests.join(" | "));
    await page.waitForFunction(() => {
      const loader = document.getElementById("vaPageLoader");
      return loader && loader.classList.contains("is-visible");
    }, null, { timeout: 10000 });

    const loaderState = await page.locator("#vaPageLoader").evaluate((element) => ({
      pointerEvents: getComputedStyle(element).pointerEvents,
      visible: !element.hidden,
    }));
    assert.equal(loaderState.visible, true, "slow request should keep the page loader visible");
    assert.equal(loaderState.pointerEvents, "none",
      "the loading overlay must not intercept the Accueil tab during a slow request");

    const privacyChoice = page.locator('#va-analytics-consent [data-choice="rejected"]');
    if (await privacyChoice.count()) {
      await privacyChoice.click({ timeout: 5000 });
      await page.locator("#va-analytics-consent").waitFor({ state: "detached", timeout: 5000 });
    }
    await page.locator('#tabbar a[data-nav-name="accueil"]').click({ timeout: 5000 });
    let homeReady = true;
    try {
      await page.waitForFunction(() =>
        location.hash === "#/" &&
        Boolean(document.querySelector("#view .audtabs")) &&
        Boolean(document.querySelector("#view .promise")),
      null, { timeout: 12000 });
    } catch (_) {
      homeReady = false;
    }
    const homeState = homeReady ? null : await page.evaluate(() => ({
      hash: location.hash,
      homeTabs: Boolean(document.querySelector("#view .audtabs")),
      homePromise: Boolean(document.querySelector("#view .promise")),
      viewText: document.querySelector("#view")?.innerText?.slice(0, 260) || "",
      loader: (() => {
        const el = document.getElementById("vaPageLoader");
        return el ? { hidden: el.hidden, visible: el.classList.contains("is-visible"),
          pointerEvents: getComputedStyle(el).pointerEvents } : null;
      })(),
      consent: Boolean(document.querySelector("#va-analytics-consent")),
    }));
    assert.equal(homeReady, true,
      "Accueil did not render after the tab click: " + JSON.stringify(homeState || {}) +
      "; pageErrors=" + pageErrors.join(" | ") + "; Supabase requests=" + observedRequests.join(" | "));

    releaseOrders();
    await page.waitForTimeout(350);
    const finalView = await page.evaluate(() => ({
      hash: location.hash,
      homeTabs: Boolean(document.querySelector("#view .audtabs")),
      homePromise: Boolean(document.querySelector("#view .promise")),
      oldPageVisible: Boolean(document.querySelector("#view .plist")),
    }));
    assert.equal(finalView.hash, "#/", "Accueil should become the current route");
    assert.equal(finalView.homeTabs, true, "the homepage audience tabs should remain visible");
    assert.equal(finalView.homePromise, true, "the homepage trust banner should remain visible");
    assert.equal(finalView.oldPageVisible, false,
      "the previous orders list must never cover the homepage");
    assert.deepEqual(pageErrors, [], "navigation race should not throw browser errors");
  } finally {
    releaseOrders();
    await context.close();
  }
}


async function checkDirectVideoPostOpen(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const postId = "7c452bd9-c1e2-4bbf-8bf0-1a15e59e8a21";
  const ownerId = "c4cf16a8-34ed-4f01-8ad9-18c1d8c5a292";
  const pageErrors = [];
  const observedRequests = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const json = (route, body, status = 200) => route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
  await page.route("https://amigpgmtbyfobbcjlave.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    observedRequests.push(url.pathname + url.search);
    if (url.pathname === "/rest/v1/rpc/feed_get") return json(route, []);
    if (url.pathname === "/rest/v1/video_posts") {
      return json(route, {
        id: postId,
        views: 0,
        user_id: ownerId,
        shop_id: null,
        product_id: null,
        title: "Vidéo de test publiée",
        category: "Événement",
        caption: "Publication de test isolée.",
        author_name: "Créateur de test",
        author_avatar_url: null,
        storage_path: ownerId + "/r2-test.mp4",
        created_at: "2026-12-22T12:00:00.000Z",
        moderation_status: "published",
        moderation_categories: [],
        shops: null,
      });
    }
    if (url.pathname === "/functions/v1/valex-public-video-url") {
      return json(route, { urls: { [postId]: "https://media.invalid/video-test.mp4" } });
    }
    if (url.pathname === "/auth/v1/user") return json(route, { message: "No active session" }, 401);
    if (url.pathname.startsWith("/rest/v1/")) return json(route, []);
    return route.continue();
  });

  try {
    const response = await page.goto(baseUrl + "/#/videos/" + postId, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.equal(response?.status(), 200, "direct video route should return HTTP 200");
    const title = page.locator('.feed__item[data-id="' + postId + '"] .feed__title');
    try {
      await title.waitFor({ state: "visible", timeout: 15000 });
    } catch (error) {
      const state = await page.locator("#feedL").innerText().catch(() => "feedL absent");
      throw new Error("La vidéo directe n’est pas affichée. État du fil: " + state +
        "; requêtes Supabase: " + observedRequests.join(" | ") +
        "; erreurs navigateur: " + pageErrors.join(" | "), { cause: error });
    }
    assert.equal(await title.innerText(), "Vidéo de test publiée");
    assert.deepEqual(pageErrors, [], "opening a published video directly must not throw browser errors");
  } finally {
    await context.close();
  }
}

async function checkVideoFeedTimeout(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  let releaseFeed;
  const feedGate = new Promise((resolve) => { releaseFeed = resolve; });
  let markFeedRequested;
  const feedRequested = new Promise((resolve) => { markFeedRequested = resolve; });
  const pageErrors = [];
  const observedFeedRequests = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));
  page.on("request", (request) => {
    if (request.url().includes("/rest/v1/rpc/feed_get")) observedFeedRequests.push(request.url());
  });
  await page.route("https://amigpgmtbyfobbcjlave.supabase.co/rest/v1/rpc/feed_get*", async (route) => {
    markFeedRequested();
    await feedGate;
    await route.abort("timedout");
  });

  try {
    const response = await page.goto(baseUrl + "/", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.equal(response?.status(), 200, "homepage should return HTTP 200 before opening the video feed");
    await page.locator("#view .audtabs").waitFor({ state: "visible", timeout: 20000 });
    await page.evaluate(() => { location.hash = "#/videos"; });
    const requestStarted = await Promise.race([
      feedRequested.then(() => true),
      sleep(12000).then(() => false),
    ]);
    assert.equal(requestStarted, true,
      "the video feed should request its ranked content; hash=" +
      await page.evaluate(() => location.hash));
    try {
      await page.locator("#feedRetry").waitFor({ state: "visible", timeout: 20000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        hash: location.hash,
        feedExists: Boolean(document.querySelector("#feedL")),
        feedText: document.querySelector("#feedL")?.innerText || "",
        feedConnected: Boolean(document.querySelector("#feedL")?.isConnected),
        viewText: document.querySelector("#view")?.innerText?.slice(0, 400) || "",
      }));
      throw new Error("Le fil n’a pas affiché son état de reprise après le délai. État: " +
        JSON.stringify(state) + "; requêtes: " + observedFeedRequests.join(" | ") +
        "; erreurs: " + pageErrors.join(" | "), { cause: error });
    }
    const message = await page.locator("#feedL").innerText();
    assert.match(message, /Chargement bloqué/);
    assert.match(message, /Le fil vidéo n’a pas répondu à temps/);
    assert.deepEqual(pageErrors, [], "a stalled video feed should show a retry state without browser errors");
  } finally {
    releaseFeed();
    await context.close();
  }
}

async function checkVideoLibraryUploadRecovery(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const ownerId = "bbf5f5f8-2076-40fd-bec9-8f0b1d2e9c01";
  const postId = "c613f6b9-19a6-46da-9d12-dbe9f1c69b23";
  const user = {
    id: ownerId, aud: "authenticated", role: "authenticated", email: "video-recovery@valex.invalid",
    app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, created_at: "2026-01-01T00:00:00.000Z",
  };
  let r2Uploaded = false;
  let uploadedSize = 0;
  let uploadCount = 0;
  let uploadPostId = null;
  let statusCount = 0;
  let unauthorizedStatusCount = 0;
  let moderationCount = 0;
  let moderationBeforeUpload = 0;
  let publishInsertCount = 0;
  let markUpload;
  let markModeration;
  const uploadDone = new Promise((resolve) => { markUpload = resolve; });
  const moderationDone = new Promise((resolve) => { markModeration = resolve; });
  const errors = [];
  const consoleErrors = [];
  const consoleMessages = [];
  const failedRequests = [];
  const videoRequests = [];
  page.on("pageerror", (error) => errors.push(error.stack || error.message));
  page.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.includes("/api/media/video/status") || path.includes("/api/media/video/upload")) videoRequests.push({ url: request.url(), method: request.method(), headers: request.headers() }); });
  page.on("console", (message) => { consoleMessages.push({ type: message.type(), text: message.text() }); if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("requestfailed", (request) => failedRequests.push(request.url() + " :: " + (request.failure()?.errorText || "request failed")));
  await page.addInitScript(({ user }) => {
    const encode = (value) => btoa(unescape(encodeURIComponent(JSON.stringify(value))))
      .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const now = Math.floor(Date.now() / 1000);
    const accessToken = encode({ alg: "HS256", typ: "JWT" }) + "." + encode({
      sub: user.id, aud: "authenticated", role: "authenticated",
      iss: "https://amigpgmtbyfobbcjlave.supabase.co/auth/v1", iat: now, exp: now + 3600,
      email: user.email, app_metadata: user.app_metadata, user_metadata: user.user_metadata,
    }) + ".test-signature";
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({
      access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: now + 3600,
      refresh_token: "video-recovery-test-refresh-token", user,
    }));
  }, { user });

  const post = {
    id: postId, user_id: ownerId, title: "Vidéo à reprendre", caption: "Transfert interrompu pendant le test.",
    category: "Autre", views: 0, created_at: "2026-12-28T10:00:00.000Z",
    moderation_status: "pending", moderation_categories: [],
    storage_path: ownerId + "/r2-" + postId + ".mp4",
  };
  await page.route("https://amigpgmtbyfobbcjlave.supabase.co/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = request.headers();
    const origin = headers.origin || baseUrl;
    const json = (body, status = 200) => route.fulfill({
      status,
      headers: { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", vary: "Origin" },
      contentType: "application/json",
      body: JSON.stringify(body),
    });
    if (request.method() === "OPTIONS") {
      return route.fulfill({ status: 204, headers: {
        "access-control-allow-origin": origin, "access-control-allow-credentials": "true",
        "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
        "access-control-allow-headers": headers["access-control-request-headers"] || "apikey, authorization, content-type, x-client-info, prefer",
        "access-control-max-age": "600", vary: "Origin",
      } });
    }
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname === "/rest/v1/profiles") return json({ id: ownerId, first_name: "Video", last_name: "Test", role: "buyer", phone: null, department: null });
    if (url.pathname === "/rest/v1/shops") return json({
      code: "PGRST116", details: "The result contains 0 rows", hint: null,
      message: "JSON object requested, multiple (or no) rows returned",
    }, 406);
    if (url.pathname === "/rest/v1/categories") return json([]);
    if (url.pathname === "/rest/v1/video_posts") {
      if (request.method() === "POST") { publishInsertCount++; return json({ message: "Unexpected duplicate video post" }, 409); }
      const singular = String(headers.accept || "").includes("vnd.pgrst.object");
      return json(singular ? post : [post]);
    }
    if (url.pathname === "/rest/v1/video_post_likes" || url.pathname === "/rest/v1/video_post_saves") return json([]);
    if (url.pathname === "/functions/v1/valex-auto-moderate") {
      moderationCount++;
      if (!r2Uploaded) moderationBeforeUpload++;
      markModeration();
      post.moderation_status = "published";
      return json({ status: "published", published: true, reason: "Test de reprise réussi." });
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) return json(0);
    if (url.pathname.startsWith("/rest/v1/")) return json([]);
    if (url.pathname.startsWith("/functions/v1/")) return json({ urls: {} });
    return route.continue();
  });
  await page.route("**/api/media/video/status", async (route) => {
    statusCount++;
    if (!route.request().headers().authorization) unauthorizedStatusCount++;
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      uploaded: r2Uploaded, size: uploadedSize, contentType: "video/mp4",
    }) });
  });
  await page.route("**/api/media/video/upload", async (route) => {
    uploadCount++;
    const request = route.request();
    const headers = request.headers();
    uploadPostId = headers["x-media-id"] || null;
    const bytes = request.postDataBuffer() || Buffer.alloc(0);
    assert.equal(headers["x-media-kind"], "post", "recovery must reuse a video post upload");
    assert.equal(uploadPostId, postId, "recovery must reuse the original post id");
    assert.ok(bytes.length > 0, "the original file bytes must be sent to R2");
    uploadedSize = bytes.length;
    r2Uploaded = true;
    markUpload();
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({
      key: "videos/staging/" + ownerId + "/r2-" + postId + ".mp4",
      size: bytes.length, contentType: "video/mp4", visibility: "private",
    }) });
  });

  try {
    const response = await page.goto(baseUrl + "/#/videos/waiting", { waitUntil: "domcontentloaded", timeout: 60000 });
    assert.equal(response?.status(), 200, "video library route should return HTTP 200");
    try {
      await page.locator("#videoLibraryRoot").waitFor({ state: "visible", timeout: 25000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        hash: location.hash,
        routeHash: window.__VALEX_LAST_ROUTE_HASH__ || null,
        hasVideoBridge: !!window.VAlexVideoApp,
        hasVideoFeed: !!(window.VAlexVideoApp && window.VAlexVideoApp.V && window.VAlexVideoApp.V.feed),
        hasSupabase: !!window.sb,
        hasDraftStore: !!window.VAlexVideoDraftStore,
        shellHidden: !!document.querySelector("#shell")?.classList.contains("hidden"),
        bootHidden: !!document.querySelector("#boot")?.classList.contains("hidden"),
        viewText: String(document.querySelector("#view")?.innerText || "").slice(0, 900),
        bodyText: String(document.body?.innerText || "").slice(0, 1200),
      }));
      throw new Error("Video library did not mount: " + JSON.stringify({
        state, pageErrors: errors.slice(-12), consoleErrors: consoleErrors.slice(-20),
        failedRequests: failedRequests.slice(-20), waitError: error.message,
      }));
    }
    const retry = page.locator('[data-vl-retry="' + postId + '"]');
    await retry.waitFor({ state: "visible", timeout: 20000 });
    const status = await page.locator(".video-library__status").first().innerText();
    assert.equal(status, "Analyse en attente", "the waiting library should show the pending moderation state");
    assert.equal(moderationCount, 0, "moderation must not run before the recovery upload");
    await retry.click();
    const choose = page.locator('[data-vl-recovery-for="' + postId + '"]');
    await choose.waitFor({ state: "visible", timeout: 10000 });
    assert.equal(moderationCount, 0, "moderation must not run while the R2 object is missing");
    await choose.click();
    const [fileChooser] = await Promise.all([
      page.waitForEvent("filechooser", { timeout: 10000 }),
      choose.click(),
    ]);
    await fileChooser.setFiles({ name: "video-recovery.mp4", mimeType: "video/mp4", buffer: Buffer.from("synthetic-mp4-recovery-payload") });
    const uploaded = await Promise.race([uploadDone.then(() => true), sleep(15000).then(() => false)]);
    if (!uploaded) {
      const recoveryState = await page.evaluate((id) => ({
        hash: location.hash,
        chooseText: document.querySelector('[data-vl-recovery-for="' + id + '"]')?.innerText || null,
        fileInputs: Array.from(document.querySelectorAll('input[type="file"]')).map(input => ({ hidden: input.hidden, files: input.files?.length || 0, accept: input.accept })),
        viewText: String(document.querySelector("#view")?.innerText || "").slice(-1200),
        bodyText: String(document.body?.innerText || "").slice(-1800),
        uploadGlobal: typeof window.VAlexVideoUploadWithProgress,
        uploadStatusGlobal: typeof window.VAlexVideoUploadStatus,
        stateUserId: window.VAlexVideoApp?.getState?.()?.user?.id || null,
      }), postId);
      throw new Error("Video recovery upload not received: " + JSON.stringify({
        recoveryState, uploadCount, uploadPostId, statusCount, moderationCount,
        moderationBeforeUpload, videoRequests, pageErrors: errors.slice(-10),
        consoleErrors: consoleErrors.slice(-15), consoleMessages: consoleMessages.slice(-30), failedRequests: failedRequests.slice(-15),
      }));
    }
    const moderated = await Promise.race([moderationDone.then(() => true), sleep(15000).then(() => false)]);
    assert.equal(moderated, true, "moderation should run after the server confirms the R2 file");
    assert.equal(uploadCount, 1, "the same file should be uploaded once");
    assert.equal(statusCount >= 3, true, "R2 presence should be checked before and after the upload");
    assert.equal(unauthorizedStatusCount, 0, "R2 status checks must include the signed-in session");
    assert.equal(moderationCount, 1, "one recovery should produce one moderation request");
    assert.equal(moderationBeforeUpload, 0, "moderation must never run before the R2 upload completes");
    assert.equal(uploadPostId, postId, "the existing video post must be reused instead of creating a duplicate");
    assert.equal(publishInsertCount, 0, "recovery must not create a second video_posts row");
    assert.deepEqual(errors, [], "the video library recovery flow should not throw browser errors: " + errors.join("\\n---\\n"));
  } finally {
    await context.close();
  }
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
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  // The SPA renders a provisional account view, then the initial categories
  // response can trigger one more route() call. Observe the login input node
  // so the test never types into a view that is about to be replaced.
  await page.addInitScript(() => {
    const state = { node: null, changedAt: performance.now(), replacements: 0 };
    Object.defineProperty(window, "__vaLoginViewState", { value: state });
    const observer = new MutationObserver(() => {
      const current = document.querySelector("#liEm");
      if (current && current !== state.node) {
        state.node = current;
        state.changedAt = performance.now();
        state.replacements += 1;
      }
    });
    observer.observe(document, { childList: true, subtree: true });
  });

  await page.route("**/rest/v1/categories**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([{
        id: "00000000-0000-4000-8000-000000000001",
        parent_id: null,
        is_active: true,
        position: 1,
        slug: "smoke-test",
        name: "Smoke test",
        measure_profile: "none"
      }])
    });
  });
  await page.route("**/functions/v1/valex-password-reset", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === "request") resetRequests += 1;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, message: "If an account exists, a code was sent." }) });
  });

  const categoriesResponse = page.waitForResponse(
    response => response.url().includes("/rest/v1/categories") && response.request().method() === "GET" && response.ok(),
    { timeout: 15000 }
  );
  await page.goto(baseUrl + "/#/compte", { waitUntil: "domcontentloaded", timeout: 60000 });
  await categoriesResponse;
  await page.locator("#liEm").waitFor({ state: "visible", timeout: 10000 });
  await page.waitForFunction(
    () => {
      const state = window.__vaLoginViewState;
      const field = document.querySelector("#liEm");
      return state && field && state.node === field && performance.now() - state.changedAt >= 1000;
    },
    null,
    { timeout: 15000 }
  );

  await page.locator("#liEm").fill("cooldown-test@example.com");
  assert.equal(await page.locator("#liEm").inputValue(), "cooldown-test@example.com", "login email should persist after startup rendering");
  await page.waitForFunction(
    () => {
      const button = document.querySelector("#forgot");
      const wrapper = button?.parentElement;
      return typeof button?.onclick === "function" &&
        wrapper &&
        Number.parseFloat(getComputedStyle(wrapper).opacity) >= 0.99;
    },
    null,
    { timeout: 10000 },
  );
  assert.equal(await page.locator("#liEm").inputValue(), "cooldown-test@example.com", "login email should remain after the login intro animation");

  await page.locator("#forgot").click();
  await page.waitForFunction(
    () => location.hash === "#/reinitialiser-mot-de-passe",
    null,
    { timeout: 10000 },
  );
  try {
    await page.locator("#resetEmailForm").waitFor({ state: "visible", timeout: 12000 });
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      hash: location.hash,
      title: document.title,
      viewText: document.querySelector("#view")?.innerText?.slice(0, 1200) || "",
      viewHtml: document.querySelector("#view")?.innerHTML?.slice(0, 1800) || "",
      loginVisible: Boolean(document.querySelector("#liEm")),
      resetEmailForm: Boolean(document.querySelector("#resetEmailForm")),
      resetHeading: [...document.querySelectorAll("#view h1, #view h2")].map(node => node.textContent).slice(0, 5),
    }));
    throw new Error("Password recovery route did not render its email form: " +
      JSON.stringify({ diagnostics, pageErrors, consoleErrors: consoleErrors.slice(-10), cause: error.message }));
  }
  await page.locator("#resetSend").click();
  await page.waitForSelector("#resetCodeForm", { timeout: 10000 });
  assert.equal(resetRequests, 1, "password recovery should call the VAlex code endpoint once");
  await context.close();
}

async function checkShopCreationValidation(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    ignoreHTTPSErrors: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "VAlex should load before testing shop creation validation");
  await page.waitForFunction(
    () => document.documentElement.dataset.vxShopCreateValidation === "ready",
    { timeout: 15000 },
  );

  await page.evaluate(() => {
    const wizard = document.getElementById("wiz");
    const card = document.getElementById("wizCard");
    if (!wizard || !card) throw new Error("Shop creation wizard shell is missing");
    wizard.classList.add("on");
    card.innerHTML = [
      '<div class="wiz__head"><h2>Votre boutique</h2></div>',
      '<div class="field"><label for="f_sn">Nom de la boutique</label><input id="f_sn" value=""><div class="err">Donnez un nom.</div></div>',
      '<div class="field"><label for="f_ac">Activité</label><input id="f_ac" value=""><div class="err">Décrivez votre activité.</div></div>',
      '<div class="field"><label for="f_sd">Département</label><select id="f_sd"><option value="">Choisir</option><option value="Nord">Nord</option></select><div class="err">Champ obligatoire.</div></div>',
      '<div class="field"><label for="f_sc">Ville</label><select id="f_sc"><option value="">Choisir</option><option value="Cap-Haïtien">Cap-Haïtien</option></select><div class="err">Champ obligatoire.</div></div>',
      '<div class="field"><label for="f_sp">Téléphone</label><input id="f_sp" value=""><div class="err">8 chiffres attendus.</div></div>',
      '<button type="button" id="nx">Ouvrir ma boutique</button>',
    ].join("");
  });

  await page.locator("#wiz #nx").evaluate((button) => button.click());
  const notice = page.locator("#vx-shop-create-notice");
  await notice.waitFor({ state: "visible", timeout: 5000 });
  assert.match(await notice.innerText(), /Nom de la boutique/);
  assert.match(await notice.innerText(), /Département/);
  assert.match(await notice.innerText(), /Ville/);
  assert.match(await notice.innerText(), /Numéro de contact/);
  assert.equal(await notice.getAttribute("role"), "alert");
  assert.equal(await page.locator("#f_sn").getAttribute("aria-invalid"), "true");
  assert.equal(await page.locator("#f_sn").evaluate((node) => node.closest(".field").classList.contains("is-bad")), true);

  await page.locator("#f_sn").fill("Boutique test");
  await page.locator("#f_ac").fill("Vêtements");
  await page.locator("#f_sd").selectOption("Nord");
  await page.locator("#f_sc").selectOption("Cap-Haïtien");
  await page.locator("#f_sp").fill("34567890");
  await notice.waitFor({ state: "detached", timeout: 5000 });

  await page.evaluate(() => {
    const toast = document.getElementById("toastTxt");
    if (!toast) throw new Error("VAlex toast output is missing");
    toast.textContent = "Impossible de créer la boutique : ce numéro est déjà associé à une autre boutique.";
  });
  await page.waitForSelector('#vx-shop-create-notice[data-kind="server"]', { timeout: 5000 });
  assert.match(await page.locator("#vx-shop-create-notice").innerText(), /Message de VAlex/);
  assert.match(await page.locator("#vx-shop-create-notice").innerText(), /numéro est déjà associé/);
  assert.deepEqual(errors, [], "shop validation must not throw uncaught JavaScript errors");

  await context.close();
}


function readProductPublishingRuntime() {
  const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  const marker = "const runtime = ";
  const assignment = worker.indexOf(marker);
  assert.notEqual(assignment, -1, "Worker must keep its product-publishing runtime");
  const start = worker.indexOf('"', assignment + marker.length);
  assert.notEqual(start, -1, "product-publishing runtime must be a quoted string");
  let end = start + 1;
  let escaped = false;
  for (; end < worker.length; end += 1) {
    const char = worker[end];
    if (escaped) { escaped = false; continue; }
    if (char === "\\") { escaped = true; continue; }
    if (char === '"') break;
  }
  assert.ok(end < worker.length, "product-publishing runtime string must close");
  const runtime = JSON.parse(worker.slice(start, end + 1));
  assert.match(runtime, /window\.__VALEX_PRODUCT_PUBLISHING_UX=true;/);
  return runtime;
}

async function checkProductCompositionStability(browser) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  try {
    await page.setContent('<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body>' +
      '<div id="tb">' +
      '<div id="productWizardCounter">Étape 2 sur 6</div>' +
      '<section data-vx-pub-pane="1"><div class="field"><label for="pT">Produit</label><input id="pT" value="Produit de test"></div>' +
      '<div class="field"><label for="pD">Description</label><textarea id="pD">Description synthétique</textarea></div></section>' +
      '<section data-vx-pub-pane="2"></section><section data-vx-pub-pane="3"></section>' +
      '<button id="pub" type="button">Publier</button><button id="drf" type="button">Brouillon</button>' +
      '<button id="productWizardNext" type="button">Continuer</button></div>' +
      '<button id="outsideAction" type="button">Autre écran</button></body></html>');
    await page.evaluate(() => {
      window.S = { subs: {}, partnerContext: null };
      window.V = { productForm: async () => true, product: async () => true };
      window.COLORS = [["Noir", "#000000"]];
      window.PROFILES = {};
      window.sb = {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      };
      window.toast = () => {};
      const NativeMutationObserver = window.MutationObserver;
      window.__vxEditorObserverCallbacks = 0;
      window.__vxEditorObserverLoopDetected = false;
      window.MutationObserver = function guardedMutationObserver(callback) {
        return new NativeMutationObserver((records, observer) => {
          window.__vxEditorObserverCallbacks += 1;
          // Bound a runaway microtask loop so the test reports a failure rather
          // than hanging Chromium in the same way as the real browser freeze.
          if (window.__vxEditorObserverCallbacks > 20) {
            window.__vxEditorObserverLoopDetected = true;
            observer.disconnect();
            return;
          }
          callback(records, observer);
        });
      };
      window.__vxOutsideClicks = 0;
      document.getElementById("outsideAction").addEventListener("click", () => {
        window.__vxOutsideClicks += 1;
      });
    });
    await page.addScriptTag({ content: readProductPublishingRuntime() });
    await page.evaluate(async () => { await window.V.productForm(null); });
    await page.locator("#vx-composition").waitFor({ state: "attached", timeout: 5000 });

    const multiple = page.locator('input[name="vx-piece-mode"][value="multiple"]');
    const single = page.locator('input[name="vx-piece-mode"][value="single"]');
    const assertResponsive = async (label) => {
      await page.waitForTimeout(30);
      const state = await page.evaluate(() => ({
        loopDetected: window.__vxEditorObserverLoopDetected,
        callbacks: window.__vxEditorObserverCallbacks,
      }));
      assert.equal(state.loopDetected, false,
        label + ": editor MutationObserver repeated " + state.callbacks + " times after one UI change");
    };

    await multiple.check();
    await assertResponsive("selecting Ensemble");
    assert.equal(await page.locator("#vx-piece-rows [data-vx-piece]").count(), 2);
    assert.equal(await page.locator("#vx-piece-list").isVisible(), true);

    await single.check();
    await assertResponsive("selecting 1 pièce");
    assert.equal(await page.locator("#vx-piece-list").isVisible(), false);
    assert.equal(await page.locator("#vx-piece-rows [data-vx-piece]").count(), 0);

    for (let index = 0; index < 3; index += 1) {
      await multiple.check();
      await assertResponsive("retour à Ensemble (" + (index + 1) + ")");
      await single.check();
      await assertResponsive("retour à 1 pièce (" + (index + 1) + ")");
    }

    await multiple.check();
    await assertResponsive("réouverture de l'ensemble");
    await page.locator("#vx-composition [data-vx-add-piece]").click();
    await assertResponsive("ajout d'une pièce");
    assert.equal(await page.locator("#vx-piece-rows [data-vx-piece]").count(), 3);
    await page.locator('#vx-piece-rows [data-vx-piece="0"]').fill("Pièce A");
    await page.locator('#vx-piece-rows [data-vx-piece="1"]').fill("Pièce B");
    await page.locator('#vx-piece-rows [data-vx-remove="2"]').click();
    await assertResponsive("suppression d'une pièce");
    assert.equal(await page.locator("#vx-piece-rows [data-vx-piece]").count(), 2);
    assert.equal(await page.locator('#vx-piece-rows [data-vx-piece="0"]').inputValue(), "Pièce A");
    assert.equal(await page.locator('#vx-piece-rows [data-vx-piece="1"]').inputValue(), "Pièce B");

    await page.evaluate(() => {
      window.__VALEX_PRODUCT_AUTO_CATEGORY = { category_guess: "Divers" };
      window.__VALEX_PRODUCT_CLASSIFICATION_STATE = "ready";
      document.getElementById("productWizardCounter").textContent = "Étape 1 sur 6";
    });
    await assertResponsive("mise à jour du classement automatique");
    assert.equal(await page.locator("#vx-auto-category-status").textContent(), "Catégorie : Divers");
    assert.equal(await page.locator("#vx-auto-category-badge").textContent(), "OK");

    await page.locator("#outsideAction").click();
    assert.equal(await page.evaluate(() => window.__vxOutsideClicks), 1,
      "un clic hors du formulaire doit encore fonctionner");
    assert.deepEqual(pageErrors, [], "composition toggles must not throw uncaught browser errors");
  } finally {
    await context.close();
  }
}



async function checkProductDetailConsistencyRuntime(browser) {
  const workerSource = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  const runtimeMatch = workerSource.match(/const productDetailConsistencyRuntime = ("(?:\\.|[^"])*");/);
  assert.ok(runtimeMatch, "le runtime de cohérence produit doit être présent dans le Worker");
  const runtime = JSON.parse(runtimeMatch[1]);

  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.stack || error.message));

  const markup = [
    '<h1 class="t-h1">Chemiz de test</h1>',
    '<div class="dchips"><span>Livraison incluse · frais du vendeur</span></div>',
    '<button id="stBtn">Image pour mon statut WhatsApp</button>',
    '<div class="qtyrow" id="quantity"><strong>Quantité</strong><span>1</span></div>',
    '<p class="pprice">2390 GDS</p>',
    '<p class="description">Description du produit</p>',
    '<div class="actrow"><button id="statBtn">Image statut</button><button id="shareBtn">Partager</button></div>',
    '<div class="card"><div class="card__h"><h3>Livraison et paiement</h3></div>',
    '<div class="card__b"><table class="measure-tab">',
    '<tr><td>Livrezon</td><td>Livraison en supplément : 0 GDS</td></tr>',
    '<tr><td>Delè anonse</td><td>2 à 3 jours</td></tr>',
    '<tr><td>Vin pran sou plas</td><td>Possible</td></tr>',
    '<tr><td>Peman</td><td>Lajan kach lè yo livre</td></tr>',
    '</table><p class="t-small">Une commande annulée avant l’acceptation ne vous coûte rien.</p></div></div>',
    '<div class="card rate"><span class="rate__s">★★★★★</span><strong>Les avis produit sont fermés</strong></div>',
    '<button id="repBtn">Signaler ce produit</button>',
    '<div class="buybar"><button id="addCart" __CART_DISABLED__>Panier</button>',
    '<button id="buyNow" __BUY_DISABLED__>Acheter</button></div>'
  ].join("");

  try {
    await page.setContent('<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body><main id="view"></main></body></html>');
    await page.evaluate((fixture) => {
      window.__fixtureMarkup = fixture;
      window.__isDemo = false;
      window.__buyClicks = 0;
      window.__language = "ht";
      window.VAlexLocale = { getLanguage: () => window.__language };
      window.ONLINE_PAY = false;
      window.S = { profile: { department: "Nord" } };
      window.gds = (amount) => String(amount) + " GDS";
      window.shipFor = () => 0;
      window.__renderFixture = () => {
        const root = document.getElementById("view");
        root.innerHTML = window.__fixtureMarkup
          .replace("__BUY_DISABLED__", window.__isDemo ? "disabled" : "")
          .replace("__CART_DISABLED__", window.__isDemo ? "disabled" : "");
        const button = root.querySelector("#buyNow");
        if (button) button.addEventListener("click", () => { window.__buyClicks += 1; });
      };
      window.V = {
        product: async () => {
          window.__renderFixture();
          return { rendered: true };
        }
      };
      const records = {
        products: {
          data: {
            id: "test-product",
            shop_id: "test-shop",
            ship_mode: null,
            ship_fee_cents: 0,
            delivery_scope: "all",
            delivery_departments: [],
            is_demo: false
          }, error: null
        },
        app_settings: { data: { value: "on" }, error: null },
        shops: {
          data: { id: "test-shop", city: "Cap-Haïtien", department: "Nord", return_policy: "none" },
          error: null
        },
        shop_delivery: {
          data: {
            mode: "separate",
            fee_cents: 0,
            dept_fees: {},
            fees_may_vary: false,
            allows_pickup: true,
            delay_label: "2 à 3 jours",
            express_city: true,
            terminal_ok: true
          }, error: null
        }
      };
      window.sb = {
        from(table) {
          const query = {
            select() { return query; },
            eq() { return query; },
            maybeSingle: async () => {
              if (table === "products") {
                return { ...records.products, data: { ...records.products.data, is_demo: window.__isDemo } };
              }
              return records[table] || { data: null, error: null };
            }
          };
          return query;
        }
      };
      window.location.hash = "#/produit/test-product";
    }, markup);

    await page.addScriptTag({ content: runtime });
    await page.evaluate(async () => { await window.V.product("test-product"); });

    const readState = async () => page.evaluate(() => {
      const root = document.getElementById("view");
      const rows = Array.from(root.querySelectorAll(".measure-tab tr"));
      const rowValue = (label) => rows.find((row) =>
        row.cells[0]?.textContent.trim() === label
      )?.cells[1]?.textContent.trim() || null;
      const chips = Array.from(root.querySelectorAll(".dchips span")).map((node) => node.textContent.trim());
      const buyBar = root.querySelector(".buybar");
      const quantity = root.querySelector(".qtyrow");
      return {
        chips,
        chipCount: root.querySelectorAll(".dchips").length,
        delivery: rowValue("Livrezon"),
        payment: rowValue("Peman"),
        pickup: rowValue("Vin pran sou plas"),
        delay: rowValue("Delè anonse"),
        delayRowCount: rows.filter((row) => ["Delè anonse", "Délai annoncé"].includes(row.cells[0]?.textContent.trim())).length,
        oldStatusButtons: root.querySelectorAll(".actrow #statBtn").length,
        whatsappStatusButtons: root.querySelectorAll("#stBtn").length,
        fakeReviewStars: root.querySelectorAll(".rate__s").length,
        buttonText: root.querySelector("#buyNow")?.textContent.trim() || null,
        buttonDisabled: root.querySelector("#buyNow")?.disabled ?? null,
        buyBarAfterQuantity: Boolean(buyBar && quantity && buyBar.previousElementSibling === quantity),
        notice: root.querySelector("#vx-product-order-notice")?.textContent || null
      };
    });

    const initial = await readState();
    assert.equal(initial.chipCount, 1, "une seule rangée de conditions doit rester");
    assert.ok(initial.chips.some((text) => text.includes("Peman santralize VAlex")),
      "la fiche doit indiquer le paiement centralisé");
    assert.ok(initial.chips.some((text) => text.includes("Pa gen frè livrezon anplis (0 GDS)")),
      "le badge doit afficher le même tarif que le tableau");
    assert.ok(initial.chips.some((text) => text.includes("Pa gen retou")),
      "la politique de retour doit être affichée");
    assert.equal(initial.delivery, "Pa gen frè livrezon anplis (0 GDS)",
      "le tableau ne doit pas annoncer un supplément à zéro");
    assert.equal(initial.payment, "MonCash atravè VAlex (peman sekirize)",
      "les paiements personnels du vendeur ne doivent pas être présentés comme paiement VAlex");
    assert.equal(initial.pickup, "Posib", "le retrait activé doit rester visible");
    assert.equal(initial.delay, "2 à 3 jours", "le délai configuré doit être conservé");
    assert.equal(initial.delayRowCount, 1, "le délai ne doit apparaître qu'une seule fois");
    assert.equal(initial.oldStatusButtons, 0, "le bouton de statut ne doit pas être dupliqué");
    assert.equal(initial.whatsappStatusButtons, 1);
    assert.equal(initial.fakeReviewStars, 0, "les étoiles doivent disparaître lorsque les avis produit sont fermés");
    assert.equal(initial.buttonText, "Kòmande", "l’action principale doit être nommée Commander");
    assert.equal(initial.buttonDisabled, false);
    assert.equal(initial.buyBarAfterQuantity, true, "Commander doit se trouver juste après la quantité");
    assert.equal(initial.notice, null);

    // Simule le re-rendu exécuté par les sélecteurs de taille, couleur et quantité.
    await page.evaluate(() => window.__renderFixture());
    await page.waitForFunction(() => {
      const root = document.getElementById("view");
      const button = root.querySelector("#buyNow");
      const bar = root.querySelector(".buybar");
      const quantity = root.querySelector(".qtyrow");
      return button?.textContent.trim() === "Kòmande" &&
        bar?.previousElementSibling === quantity &&
        root.querySelectorAll(".dchips").length === 1 &&
        root.querySelectorAll(".rate__s").length === 0;
    }, null, { timeout: 5000 });

    await page.locator("#buyNow").click();
    assert.equal(await page.evaluate(() => window.__buyClicks), 1,
      "le déplacement du bouton ne doit pas supprimer son action existante");

    // Le même produit doit rester correctement traduit après un changement de langue.
    await page.evaluate(() => {
      window.__language = "fr";
      window.dispatchEvent(new CustomEvent("valex:language-change", { detail: { language: "fr" } }));
    });
    await page.waitForFunction(() => {
      const root = document.getElementById("view");
      return root.querySelector("#buyNow")?.textContent.trim() === "Commander" &&
        root.querySelector(".measure-tab tr:first-child td:nth-child(2)")?.textContent.trim() === "Aucun supplément de livraison (0 GDS)" &&
        root.querySelector(".measure-tab tr:nth-child(4) td:nth-child(2)")?.textContent.trim() === "MonCash via VAlex (paiement sécurisé)" &&
        Array.from(root.querySelectorAll(".measure-tab tr")).filter((row) => row.cells[0]?.textContent.trim() === "Délai annoncé").length === 1;
    }, null, { timeout: 5000 });
    await page.evaluate(() => {
      window.__language = "ht";
      window.dispatchEvent(new CustomEvent("valex:language-change", { detail: { language: "ht" } }));
    });
    await page.waitForFunction(() =>
      document.querySelector("#view #buyNow")?.textContent.trim() === "Kòmande" &&
      document.querySelector("#view .measure-tab tr:first-child td:nth-child(2)")?.textContent.trim() === "Pa gen frè livrezon anplis (0 GDS)" &&
      Array.from(document.querySelectorAll("#view .measure-tab tr")).filter((row) => row.cells[0]?.textContent.trim() === "Delè anonse").length === 1
    , null, { timeout: 5000 });

    // Un article d'exemple ne doit jamais être présenté comme commandable.
    await page.evaluate(async () => {
      window.__isDemo = true;
      window.location.hash = "#/produit/demo";
      await window.V.product("test-product");
    });
    await page.waitForFunction(() => {
      const button = document.querySelector("#view #buyNow");
      return button?.textContent.trim() === "Egzanp" && button.disabled;
    }, null, { timeout: 5000 });

    await page.evaluate(() => {
      window.location.hash = "#/";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    await page.waitForFunction(() => window.__VALEX_PRODUCT_DETAIL_OBSERVER === null, null, { timeout: 5000 });
    assert.deepEqual(pageErrors, [], "la fiche produit corrigée ne doit pas provoquer d'erreur navigateur");
  } finally {
    await context.close();
  }
}


async function checkAmbassadorDraftAndValidation(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const userId = "7b3267af-aaf1-44f1-b3e6-f80bc1acb971";
  const email = "ambassador-smoke@valex.invalid";
  const user = {
    id: userId,
    aud: "authenticated",
    role: "authenticated",
    email,
    email_confirmed_at: "2026-12-22T12:00:00.000Z",
    created_at: "2026-12-22T12:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
  };
  const pageErrors = [];
  let applicationSubmissions = 0;
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(({ account, userRecord }) => {
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({
      access_token: "smoke-access-token",
      refresh_token: "smoke-refresh-token",
      token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: userRecord,
    }));
  }, { account: email, userRecord: user });

  await page.route("https://amigpgmtbyfobbcjlave.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    const json = (body, status = 200) => route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname === "/rest/v1/rpc/influencer_ambassador_apply_v2") {
      applicationSubmissions += 1;
      return json({ message: "Le test ne doit jamais envoyer la candidature." }, 400);
    }
    if (url.pathname.startsWith("/rest/v1/")) return json([]);
    if (url.pathname.startsWith("/auth/v1/")) return json({});
    return route.continue();
  });

  try {
    const response = await page.goto(baseUrl + "/#/programme-ambassadeur", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.equal(response?.status(), 200, "the Ambassador route should return HTTP 200");
    await page.locator("#ambassador-phone").waitFor({ state: "visible", timeout: 25000 });
    assert.equal(await page.locator(".ambassador-phone-prefix").innerText(), "+509",
      "the +509 prefix must be visible outside the editable input");
    assert.equal(await page.locator("#ambassador-phone").getAttribute("maxlength"), "8",
      "the editable phone field must be limited to eight digits");
    assert.equal(await page.locator("#ambassador-phone").getAttribute("pattern"), "[0-9]{8}");
    assert.equal(await page.locator(".ambassador-phone-prefix").evaluate(node => node.tagName), "SPAN",
      "the country prefix should be a fixed, non-editable label");
    assert.equal(await page.getByText("Votre objectif", { exact: true }).count(), 1,
      "the objective section should be clearly visible");

    await page.locator("#ambassador-full-name").fill("Test Ambassadeur");
    await page.locator("#ambassador-phone").evaluate((input) => {
      const transfer = new DataTransfer();
      transfer.setData("text/plain", "123456789");
      input.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }));
    });
    assert.equal(await page.locator("#ambassador-phone").evaluate(input => input.dataset.invalidPaste), "true",
      "a pasted number without the +509 prefix must be rejected");
    await page.locator('form.stack button[type="submit"]').click();
    await page.locator("#ambassador-form-error-summary").waitFor({ state: "visible", timeout: 5000 });
    assert.match(await page.locator("#ambassador-form-error-summary").innerText(), /8 chiffres après le préfixe \+509/);
    assert.equal(await page.locator("#ambassador-phone").evaluate(input => input.closest(".field").classList.contains("is-bad")), true,
      "an invalid phone must be highlighted in red");
    assert.equal(applicationSubmissions, 0, "invalid phone data must never reach the application RPC");

    // Simulate pasting a full Haitian number: only the eight local digits remain.
    await page.locator("#ambassador-phone").evaluate((input) => {
      const transfer = new DataTransfer();
      transfer.setData("text/plain", "+509 1234 5678");
      input.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: transfer,
      }));
    });
    assert.equal(await page.locator("#ambassador-phone").inputValue(), "12345678",
      "pasting +509 and eight digits should normalize to the eight editable digits");

    await page.locator("#ambassador-full-name").fill("Test Ambassadeur");
    await page.locator("#ambassador-country").fill("Haïti");
    await page.locator("#ambassador-city").fill("Cap-Haïtien");
    await page.locator("#ambassador-category").selectOption("gaming");
    await page.locator("#ambassador-platform").selectOption("tiktok");
    await page.locator("#ambassador-handle").fill("valexsmoketest");
    await page.locator("#ambassador-profile-url").fill("https://www.tiktok.com/@valexsmoketest");
    await page.locator("#ambassador-followers").fill("1000");
    await page.locator("#ambassador-content-description").fill("Je publie des vidéos de jeux et de culture populaire.");
    await page.locator("#ambassador-shop-search-status").selectOption("not_yet");
    await page.locator(".ambassador-choice-group").nth(0).locator('input[value="mode"]').check();
    await page.locator("#ambassador-posting-frequency").selectOption("weekly_1_2");
    await page.locator("#ambassador-primary-objective").selectOption("brand_awareness");
    await page.locator("#ambassador-goal").fill("A".repeat(30) + " ".repeat(60));
    await page.locator(".ambassador-choice-group").nth(1).locator('input[value="videos"]').check();
    await page.locator(".ambassador-check-field").nth(0).locator('input[type="checkbox"]').check();
    await page.locator(".ambassador-check-field").nth(1).locator('input[type="checkbox"]').check();

    const draftKey = "valex-ambassador-draft-v1:" + userId;
    const beforeReload = await page.evaluate((key) => {
      const draft = JSON.parse(localStorage.getItem(key) || "null");
      return draft && {
        version: draft.version,
        full_name: draft.values?.full_name,
        phone: draft.values?.phone,
        follower_count: draft.values?.follower_count,
        goal: draft.values?.collaboration_goal,
        categories: draft.values?.preferred_shop_categories,
      };
    }, draftKey);
    assert.equal(beforeReload?.version, 1, "form input should save a versioned local draft");
    assert.equal(beforeReload?.full_name, "Test Ambassadeur");
    assert.equal(beforeReload?.phone, "12345678");
    assert.equal(beforeReload?.follower_count, "1000", "the follower count must be part of the saved draft");
    assert.ok(beforeReload?.categories?.includes("mode"));

    // A full refresh simulates returning from the TikTok app after Android suspends Chrome.
    await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator("#ambassador-phone").waitFor({ state: "visible", timeout: 25000 });
    assert.equal(await page.locator("#ambassador-full-name").inputValue(), "Test Ambassadeur",
      "the applicant's name should survive returning to the route");
    assert.equal(await page.locator("#ambassador-phone").inputValue(), "12345678",
      "the phone number should survive a full page refresh");
    assert.equal(await page.locator("#ambassador-followers").inputValue(), "1000",
      "the follower count should survive a full page refresh");
    assert.equal(await page.locator("#ambassador-goal").inputValue(), "A".repeat(30) + " ".repeat(60),
      "the goal text should be restored exactly before validation");
    assert.equal(await page.locator(".ambassador-choice-group").nth(0).locator('input[value="mode"]').isChecked(), true,
      "selected shop categories should survive a full page refresh");

    await page.locator('form.stack button[type="submit"]').click();
    await page.locator("#ambassador-form-error-summary").waitFor({ state: "visible", timeout: 5000 });
    assert.match(await page.locator("#ambassador-form-error-summary").innerText(), /40 caractères utiles/);
    assert.equal(await page.locator("#ambassador-goal").inputValue(), "A".repeat(30),
      "repeated spaces should be collapsed before the goal length check");
    assert.equal(await page.locator("#ambassador-goal").evaluate((input) => input.closest(".field").classList.contains("is-bad")), true,
      "the invalid goal field should be highlighted in red");
    assert.equal(await page.locator("#ambassador-goal-error").isVisible(), true,
      "the field-specific red error should appear under the goal");
    assert.equal(await page.locator("#ambassador-goal").evaluate((input) => document.activeElement === input), true,
      "the first invalid field should receive focus");
    assert.equal(applicationSubmissions, 0, "invalid form data must never reach the application RPC");
    assert.deepEqual(pageErrors, [], "the Ambassador form should not throw browser errors");
  } finally {
    await context.close();
  }
}

function readChatV2Module() {
  return readFileSync(new URL("../site/chat-v2.js", import.meta.url), "utf8")
    .replace(
      /^import \{ getVAlexDeviceId \} from "\.\/device-id\.mjs";\s*/m,
      'const getVAlexDeviceId = async () => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";\n'
    );
}

async function checkChatV2ContactSearch(browser) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  try {
    await page.setContent('<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body></body></html>');
    await page.evaluate(async (moduleSource) => {
      window.__chatV2Smoke = { queries: [], route: "", errors: [], stored: [] };
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        value: { setItem: (key, value) => window.__chatV2Smoke.stored.push([key, value]) }
      });
      const moduleUrl = URL.createObjectURL(new Blob([moduleSource], { type: "text/javascript" }));
      const M = await import(moduleUrl);
      URL.revokeObjectURL(moduleUrl);
      const ctx = {
        S: { user: { id: "11111111-1111-4111-8111-111111111111" }, shop: null },
        sb: {
          rpc: async (name, args) => {
            window.__chatV2Smoke.queries.push({ name, args });
            if (name === "chat_search_contacts") {
              if (args && args.q === "Sl") await new Promise((resolve) => setTimeout(resolve, 450));
              return {
              data: [
                { id: "22222222-2222-4222-8222-222222222222", username: "maya", display_name: "Maya Pierre", avatar_url: null, is_verified: true, account_number: "4871234567", can_message: true },
                { id: "33333333-3333-4333-8333-333333333333", username: "marc", display_name: "Marc Joseph", avatar_url: null, is_verified: false, account_number: "4877654321", can_message: false }
              ],
              error: null
              };
            }
            if (name === "chat_start_direct") return { data: "44444444-4444-4444-8444-444444444444", error: null };
            return { data: null, error: { message: "Unexpected RPC: " + name } };
          }
        },
        topbar: () => {},
        go: (route) => { window.__chatV2Smoke.route = route; },
        toast: () => {},
        fail: (error) => { window.__chatV2Smoke.errors.push(String(error)); },
        esc: (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
        attr: (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
        ico: () => "",
        fdt: () => "",
        avatarImg: (value) => value,
        shopImg: (value) => value,
        shrink: async (file) => file,
        ask: async () => true,
        render: (markup) => { document.body.innerHTML = markup; }
      };
      await M.addContact(ctx);
    }, readChatV2Module());


    await page.locator("#vchat2ContactQuery").fill("Sl");
    await page.waitForFunction(
      () => window.__chatV2Smoke.queries.some((entry) => entry.args && entry.args.q === "Sl"),
      null,
      { timeout: 5000 }
    );
    await page.locator("#vchat2ContactQuery").fill("");
    await page.waitForTimeout(550);
    assert.equal(await page.locator(".vchat2-contact-row").count(), 0, "une ancienne recherche ne doit pas réafficher des résultats après effacement");
    assert.match(await page.locator("#vchat2ContactResults").innerText(), /Continuez/);

    await page.locator("#vchat2ContactQuery").fill("Ma");
    await page.locator(".vchat2-contact-row").first().waitFor({ state: "visible", timeout: 5000 });
    const view = await page.evaluate(() => ({
      query: window.__chatV2Smoke.queries.find((entry) => entry.args && entry.args.q === "Ma"),
      rows: Array.from(document.querySelectorAll(".vchat2-contact-row")).map((row) => ({
        text: row.innerText,
        disabled: row.disabled
      }))
    }));
    assert.equal(view.query.name, "chat_search_contacts");
    assert.equal(view.query.args.q, "Ma");
    assert.equal(view.rows.length, 2);
    assert.equal(view.rows[1].disabled, true, "un profil qui refuse les nouveaux messages doit rester non cliquable");

    await page.locator('.vchat2-contact-row[data-user-id="22222222-2222-4222-8222-222222222222"]').click();
    await page.waitForFunction(() => window.__chatV2Smoke.route === "#/messages/v2-44444444-4444-4444-8444-444444444444", null, { timeout: 5000 });
    const finalState = await page.evaluate(() => ({
      lastRpc: window.__chatV2Smoke.queries[window.__chatV2Smoke.queries.length - 1],
      route: window.__chatV2Smoke.route,
      stored: window.__chatV2Smoke.stored,
      errors: window.__chatV2Smoke.errors
    }));
    assert.equal(finalState.lastRpc.name, "chat_start_direct");
    assert.equal(finalState.lastRpc.args.other, "22222222-2222-4222-8222-222222222222");
    assert.deepEqual(finalState.stored, [["valex_inb", "msg"]]);
    assert.deepEqual(finalState.errors, []);
  } finally {
    await context.close();
  }
}


async function checkChatV2ShopThreadCompatibility(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 360, height: 800 }
  });
  const page = await context.newPage();
  const userId = "11111111-1111-4111-8111-111111111111";
  const threadId = "22222222-2222-4222-8222-222222222222";
  try {
    // Keep the page on a trustworthy HTTPS origin so IndexedDB is available,
    // then replace only the document body with the isolated Chat V2 fixture.
    await page.goto(baseUrl + "/favicon.svg");
    await page.setContent('<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body></body></html>');
    await page.evaluate(async ({ moduleSource, userId, threadId }) => {
      const state = { inserted: [], rpcCalls: [], errors: [], queries: [], removed: false };
      window.__chatV2ShopSmoke = state;
      const values = new Map([["valex_draft_" + threadId, "Bonjour Boutique"]]);
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        value: {
          getItem: (key) => values.has(key) ? values.get(key) : null,
          setItem: (key, value) => values.set(key, String(value)),
          removeItem: (key) => values.delete(key)
        }
      });

      const messages = [{
        id: 1, thread_id: threadId, sender_id: "33333333-3333-4333-8333-333333333333",
        kind: "text", body: "Bonjour, comment puis-je vous aider ?", created_at: new Date().toISOString(),
        deleted_at: null, is_auto: false, attachment_path: null
      }];
      state.fixture = { expectedThreadId: threadId, messageThreadIds: messages.map((row) => row.thread_id), fixtureCount: messages.length };

      async function resolveQuery(q) {
        if (q.mode === "insert") {
          const row = { id: 2, created_at: new Date().toISOString(), ...q.row };
          state.inserted.push(row);
          messages.push(row);
          return { data: row, error: null };
        }
        if (q.table === "chat_threads") {
          return { data: { id: threadId, kind: "shop", title: null, avatar_path: null, shop_id: "44444444-4444-4444-8444-444444444444" }, error: null };
        }
        if (q.table === "chat_hidden_messages") {
          const hiddenIds = q.filters.message_id && q.filters.message_id.in
            ? q.filters.message_id.in : [];
          return { data: [], error: null };
        }
        if (q.table === "shops") {
          return { data: { name: "Boutique Test", logo_url: null }, error: null };
        }
        if (q.table === "chat_members") {
          return { data: { accepted: true }, error: null };
        }
        if (q.table === "chat_messages") {
          if (q.selection === "client_msg_id") {
            state.queries.push({ table: q.table, selection: q.selection, filters: q.filters, limitValue: q.limitValue });
            return { data: null, error: { code: "PGRST204", message: "Could not find the 'client_msg_id' column in the schema cache" } };
          }
          let rows = q.filters.thread_id === threadId ? messages.slice() : [];
          if (q.gtFilter) rows = rows.filter((row) => Number(row[q.gtFilter.key]) > Number(q.gtFilter.value));
          if (q.ltFilter) rows = rows.filter((row) => Number(row[q.ltFilter.key]) < Number(q.ltFilter.value));
          if (q.ordering) rows.sort((a, b) => q.ordering.ascending ? Number(a.id) - Number(b.id) : Number(b.id) - Number(a.id));
          if (Number.isFinite(q.limitValue)) rows = rows.slice(0, q.limitValue);
          state.queries.push({ table: q.table, selection: q.selection, filters: q.filters, ordering: q.ordering, limitValue: q.limitValue, count: rows.length, ids: rows.map((row) => row.id), fixture: state.fixture });
          return { data: rows, error: null };
        }
        return { data: [], error: null };
      }

      function makeQuery(table) {
        const q = { table, mode: "select", selection: "*", filters: {}, ordering: null, gtFilter: null, ltFilter: null, limitValue: Infinity, row: null };
        q.select = (selection) => { q.selection = selection; return q; };
        q.eq = (key, value) => { q.filters[key] = value; return q; };
        q.neq = (key, value) => { q.filters[key] = { neq: value }; return q; };
        q.in = (key, values) => { q.filters[key] = { in: Array.isArray(values) ? values.slice() : [] }; return q; };
        q.gt = (key, value) => { q.gtFilter = { key, value }; return q; };
        q.lt = (key, value) => { q.ltFilter = { key, value }; return q; };
        q.order = (key, options) => { q.ordering = { key, ascending: !!(options && options.ascending) }; return q; };
        q.limit = (value) => { q.limitValue = value; return q; };
        q.insert = (row) => { q.mode = "insert"; q.row = row; return q; };
        q.maybeSingle = async () => resolveQuery(q);
        q.single = async () => resolveQuery(q);
        q.then = (resolve, reject) => Promise.resolve(resolveQuery(q)).then(resolve, reject);
        return q;
      }

      const sb = {
        from: (table) => makeQuery(table),
        rpc: async (name, args) => {
          state.rpcCalls.push({ name, args });
          if (name === "chat_thread_members") {
            return { data: [
              { user_id: userId, role: "member", display_name: "Acheteur Test", username: "acheteur" },
              { user_id: "33333333-3333-4333-8333-333333333333", role: "owner", display_name: "Boutique Test", username: "boutique" }
            ], error: null };
          }
          if (name === "chat_register_device") return { data: true, error: null };
          if (name === "chat_receipts") return { data: [], error: null };
          if (name === "chat_touch_presence") return { data: null, error: null };
          if (name === "chat_confirm_local_read") return { data: 1, error: null };
          if (name === "chat_mark_delivered_until" || name === "chat_mark_read_until") {
            return { data: null, error: { code: "PGRST202", message: "Function not found in the schema cache" } };
          }
          return { data: null, error: { message: "Unexpected RPC: " + name } };
        },
        channel: () => ({
          on() { return this; },
          subscribe() { return this; }
        }),
        removeChannel: () => { state.removed = true; }
      };

      const moduleUrl = URL.createObjectURL(new Blob([moduleSource], { type: "text/javascript" }));
      const M = await import(moduleUrl);
      URL.revokeObjectURL(moduleUrl);
      const ctx = {
        S: { user: { id: userId }, shop: null },
        sb,
        topbar: () => {},
        go: (route) => { state.route = route; },
        toast: () => {},
        fail: (error) => { state.errors.push(String(error)); },
        esc: (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
        attr: (value) => String(value).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])),
        ico: () => "",
        fdt: () => "",
        avatarImg: (value) => value,
        shopImg: (value) => value,
        shrink: async (file) => file,
        ask: async () => true,
        render: (markup) => { document.body.innerHTML = markup; }
      };
      await M.openThread(ctx, threadId);
    }, { moduleSource: readChatV2Module(), userId, threadId });

    await page.locator("#vchat2Input").waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await page.locator("#vchat2Input").inputValue(), "Bonjour Boutique",
      "un brouillon créé par l'ancien parcours doit être restauré dans le fil boutique V2");
    const initialMessageCount = await page.locator(".vchat2-message").count();
    const initialDebug = await page.evaluate(() => ({
      queries: window.__chatV2ShopSmoke.queries,
      markup: document.getElementById("vchat2Messages") && document.getElementById("vchat2Messages").innerHTML,
      rpcCalls: window.__chatV2ShopSmoke.rpcCalls,
      fixture: window.__chatV2ShopSmoke.fixture
    }));
    assert.equal(initialMessageCount, 1,
      "les messages existants du fil boutique doivent être lisibles sans les RPC de curseur de la migration complémentaire: " + JSON.stringify(initialDebug));

    await page.locator("#vchat2Send").click();
    await page.waitForFunction(() => {
      const state = window.__chatV2ShopSmoke;
      const inserted = state.inserted[0];
      return !!inserted && state.rpcCalls.some((item) =>
        item.name === "chat_confirm_local_read" &&
        Array.isArray(item.args && item.args.p_message_ids) &&
        item.args.p_message_ids.includes(Number(inserted.id))
      );
    }, null, { timeout: 5000 });
    const state = await page.evaluate(() => ({
      inserted: window.__chatV2ShopSmoke.inserted[0],
      errors: window.__chatV2ShopSmoke.errors,
      markerCalls: window.__chatV2ShopSmoke.rpcCalls.filter((item) => item.name === "chat_mark_read_until" || item.name === "chat_mark_delivered_until").length,
      deviceRegistrationCalls: window.__chatV2ShopSmoke.rpcCalls.filter((item) => item.name === "chat_register_device").length,
      localReadCalls: window.__chatV2ShopSmoke.rpcCalls.filter((item) => item.name === "chat_confirm_local_read").length,
      senderLocalReadConfirmed: window.__chatV2ShopSmoke.rpcCalls.some((item) =>
        item.name === "chat_confirm_local_read" &&
        Array.isArray(item.args && item.args.p_message_ids) &&
        item.args.p_message_ids.includes(Number(window.__chatV2ShopSmoke.inserted[0].id))
      )
    }));
    assert.equal(state.inserted.body, "Bonjour Boutique");
    assert.equal(state.inserted.sender_id, userId);
    assert.match(state.inserted.sender_device_id, /^[0-9a-f-]{36}$/i);
    assert.equal(state.deviceRegistrationCalls, 1, "l'appareil doit être enregistré avant de lire ou envoyer des messages");
    assert.ok(state.senderLocalReadConfirmed, "la copie locale de l'expéditeur doit être confirmée pour le message qu'il vient d'envoyer");
    assert.equal(Object.prototype.hasOwnProperty.call(state.inserted, "client_msg_id"), false,
      "l'insertion doit rester compatible avec le schéma live sans client_msg_id");
    assert.equal(state.markerCalls, 2, "les RPC optionnelles de curseur sont détectées comme absentes sans bloquer le fil");
    assert.deepEqual(state.errors, []);
    assert.equal(await page.locator("#vchat2Input").inputValue(), "",
      "le composeur est vidé après l'envoi réussi");
    await page.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
  } finally {
    await context.close();
  }
}

async function checkOAuthConsentCompact(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.stack || error.message));

  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js*", (route) => route.fulfill({
    status: 200,
    contentType: "application/javascript",
    body: `window.supabase = {
      createClient: () => ({
        auth: {
          getUser: async () => ({ data: { user: { email: "ulyssdodo@gmail.com" } }, error: null }),
          getSession: async () => ({ data: { session: { access_token: "consent-ui-test-token" } }, error: null }),
          oauth: {
            getAuthorizationDetails: async (id) => ({
              data: {
                authorization_id: id,
                client: { name: "Claude" },
                redirect_uri: "https://claude.ai/api/mcp/auth_callback",
                scope: "email offline_access"
              },
              error: null
            })
          }
        }
      })
    };`
  }));

  try {
    const response = await page.goto(
      baseUrl + "/oauth/consent?authorization_id=consent-ui-test-request-123456",
      { waitUntil: "domcontentloaded", timeout: 30000 }
    );
    assert.equal(response?.status(), 200, "OAuth consent route should return HTTP 200");
    await page.locator("#consent:not(.hidden)").waitFor({ state: "visible", timeout: 10000 });

    const state = await page.evaluate(() => ({
      title: document.querySelector("#consent h1")?.textContent?.trim(),
      app: document.querySelector("#client-name")?.textContent?.trim(),
      domain: document.querySelector("#client-domain")?.textContent?.trim(),
      account: document.querySelector("#account-email")?.textContent?.trim(),
      identitySummary: document.querySelector("#client-scope")?.textContent?.trim(),
      rawScopesVisible: document.body.innerText.includes("email offline_access"),
      detailsOpen: document.querySelector("#redirect-details")?.open,
      fullRedirectVisible: document.body.innerText.includes("https://claude.ai/api/mcp/auth_callback"),
      cardHeight: document.querySelector(".request-card")?.getBoundingClientRect().height || 0,
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
    }));

    assert.equal(state.title, "Autoriser l’accès à VAlex");
    assert.equal(state.app, "Claude");
    assert.equal(state.domain, "claude.ai", "redirect root domain must remain visible");
    assert.equal(state.account, "Compte : u•••o@gmail.com", "account email must be masked");
    assert.match(state.identitySummary, /adresse e-mail/i);
    assert.match(state.identitySummary, /maintenue jusqu’à sa révocation/i);
    assert.equal(state.rawScopesVisible, false, "technical OAuth scope identifiers must not be shown");
    assert.equal(state.detailsOpen, false, "full redirect URI must stay collapsed by default");
    assert.equal(state.fullRedirectVisible, false, "full redirect URI must not be visible on first render");
    assert.ok(state.cardHeight < 190, "request identity must fit in one compact card");
    assert.ok(state.scrollWidth <= state.viewportWidth + 2, "consent page must not overflow horizontally on mobile");
    assert.deepEqual(errors, [], "OAuth consent page should not throw browser errors: " + errors.join("\\n---\\n"));
  } finally {
    await context.close();
  }
}

async function checkPublicDocumentation(browser) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 384, height: 854 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const response = await page.goto(baseUrl + "/documentation/", { waitUntil: "domcontentloaded", timeout: 30000 });
  assert.equal(response?.status(), 200, "documentation route should return HTTP 200");
  await page.locator("h1").waitFor({ state: "visible", timeout: 5000 });
  assert.match(await page.locator("h1").innerText(), /Documentation VAlex Boutique/i);
  await context.close();
}

async function checkSellerEntry(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  await context.addInitScript(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.supabase = { createClient: () => {
      const result = { data: [], error: null };
      const query = () => {
        const q = { select() { return q; }, eq() { return q; }, neq() { return q; },
          is() { return q; }, in() { return q; }, order() { return Promise.resolve(result); },
          limit() { return Promise.resolve(result); }, maybeSingle() { return Promise.resolve({ data: null, error: null }); },
          single() { return Promise.resolve({ data: null, error: null }); },
          then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); }
        }; return q;
      };
      return { auth: { getSession: async () => ({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
        from: () => query(), rpc: async () => ({ data: null, error: null }),
        functions: { invoke: async () => ({ data: null, error: null }) } };
    } };
  });
  const page = await context.newPage();
  await page.route("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/dist/umd/supabase.js*", (route) => route.abort());
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await page.goto(baseUrl + "/", { waitUntil: "domcontentloaded", timeout: 60000 });
  assert.equal(response?.status(), 200, "seller entry should return HTTP 200");
  await page.locator("#shell:not(.hidden)").waitFor({ state: "visible", timeout: 30000 });
  await page.evaluate(() => { location.hash = "#/devenir-vendeur"; });
  try {
    await page.waitForFunction(() => location.hash === "#/devenir-vendeur" && document.querySelector("#view")?.textContent.includes("Ouvrez votre boutique"), null, { timeout: 20000 });
  } catch (error) {
    const state = await page.evaluate(() => ({ hash: location.hash, view: document.querySelector("#view")?.innerText || document.querySelector("#view")?.textContent || "", boot: document.querySelector("#boot")?.className || "", shell: document.querySelector("#shell")?.className || "" }));
    throw new Error("Seller route did not render. Browser state: " + JSON.stringify(state) + ". " + error.message);
  }
  await page.locator("#startSeller").click();
  await page.locator("#wiz").waitFor({ state: "visible", timeout: 5000 });
  await page.locator("#f_fn").waitFor({ state: "visible", timeout: 5000 });
  assert.match(await page.locator("#wizCount").innerText(), /Étape 1 sur 3/);
  assert.match(await page.locator("#wizCard").innerText(), /Ces informations restent privées/);
  assert.deepEqual(errors, [], "seller signup entry should not throw JavaScript errors");
  await context.close();
}
async function checkChatV2MobileComposerLayout(browser) {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
  const page = await context.newPage();
  try {
    const css = readFileSync(new URL("../site/account-messaging.css", import.meta.url), "utf8");
    const viewportSource = readFileSync(new URL("../site/chat-viewport.js", import.meta.url), "utf8");
    await page.setContent(`<!doctype html><html lang="fr"><head><meta charset="utf-8">
      <style>
        html,body{margin:0;width:100%;height:100%;overflow:hidden}
        #shell{position:fixed;inset:0;display:flex;flex-direction:column;overflow:hidden}
        #topbar{height:58px;flex:0 0 58px}
        .main{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden;padding:0}
        #view{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden}
        .vchat2-thread-head{height:64px}
        .vchat2-message-list{background:#eee}
        .vchat2-composer textarea{height:42px}
      </style>
      <style>${css}</style></head><body class="inchat">
      <div id="shell"><header id="topbar"></header><main class="main"><div id="view">
        <section class="vchat2-thread">
          <header class="vchat2-thread-head">Discussion</header>
          <div class="vchat2-message-list" id="vchat2Messages"></div>
          <div class="vchat2-composer" id="vchat2Composer">
            <button type="button">Photo</button><textarea id="vchat2Input"></textarea>
            <button type="button" id="vchat2Send" class="vchat2-send"><svg class="vchat2-send-icon" viewBox="0 0 24 24"></svg></button>
          </div>
        </section>
      </div></main></div></body></html>`);
    await page.evaluate(() => {
      const listeners = new Map();
      const vv = {
        height: 800,
        offsetTop: 0,
        addEventListener(name, fn) {
          if (!listeners.has(name)) listeners.set(name, new Set());
          listeners.get(name).add(fn);
        },
        removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
        dispatch(name) { (listeners.get(name) || []).forEach((fn) => fn()); }
      };
      Object.defineProperty(window, "visualViewport", { configurable: true, value: vv });
      window.__testViewport = vv;
    });
    await page.addScriptTag({ content: viewportSource });
    await page.waitForFunction(() => getComputedStyle(document.getElementById("shell")).height === "800px");
    const before = await page.evaluate(() => {
      const shell = document.getElementById("shell").getBoundingClientRect();
      const list = document.getElementById("vchat2Messages").getBoundingClientRect();
      const composer = document.getElementById("vchat2Composer").getBoundingClientRect();
      return { shellBottom: shell.bottom, listHeight: list.height, composerBottom: composer.bottom };
    });
    assert.ok(Math.abs(before.composerBottom - before.shellBottom) <= 1,
      "le composeur doit rester collé au bas du viewport visible avant ouverture du clavier");

    await page.evaluate(() => {
      window.__testViewport.height = 430;
      window.__testViewport.dispatch("resize");
    });
    await page.waitForFunction(() => getComputedStyle(document.getElementById("shell")).height === "430px");
    const after = await page.evaluate(() => {
      const shell = document.getElementById("shell").getBoundingClientRect();
      const list = document.getElementById("vchat2Messages").getBoundingClientRect();
      const composer = document.getElementById("vchat2Composer").getBoundingClientRect();
      return { shellBottom: shell.bottom, listHeight: list.height, composerBottom: composer.bottom };
    });
    assert.ok(Math.abs(after.composerBottom - after.shellBottom) <= 1,
      "le composeur doit rester juste au-dessus du clavier quand visualViewport rétrécit");
    assert.ok(after.listHeight < before.listHeight,
      "la zone des messages doit se réduire pour laisser la place au clavier et au composeur");
  } finally {
    await context.close();
  }
}


async function checkWalletCheckoutOpensItsReceipt(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 384, height: 854 },
    deviceScaleFactor: 3.75,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const user = {
    id: "b7c36b50-76ec-4c95-9d15-4e2a1a720001",
    aud: "authenticated",
    role: "authenticated",
    email: "payment-receipt@valex.invalid",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    created_at: "2026-12-27T00:00:00.000Z",
  };
  const receiptId = "b7c36b50-76ec-4c95-9d15-4e2a1a720099";
  const errors = [];
  const observed = { checkoutCalls: 0, receiptCalls: 0, receiptId: null };
  page.on("pageerror", (error) => errors.push(error.stack || error.message));

  await page.addInitScript(({ user }) => {
    const encode = (value) => btoa(unescape(encodeURIComponent(JSON.stringify(value))))
      .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
    const now = Math.floor(Date.now() / 1000);
    const accessToken = encode({ alg: "HS256", typ: "JWT" }) + "." +
      encode({
        sub: user.id, aud: "authenticated", role: "authenticated",
        iss: "https://amigpgmtbyfobbcjlave.supabase.co/auth/v1",
        iat: now, exp: now + 3600, email: user.email,
        app_metadata: user.app_metadata, user_metadata: user.user_metadata,
      }) + ".test-signature";
    localStorage.setItem("sb-amigpgmtbyfobbcjlave-auth-token", JSON.stringify({
      access_token: accessToken,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: "payment-receipt-test-refresh-token",
      user,
    }));
  }, { user });

  await page.route("https://amigpgmtbyfobbcjlave.supabase.co/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const origin = request.headers().origin || "https://127.0.0.1:8787";
    const cors = {
      "access-control-allow-origin": origin,
      "access-control-allow-credentials": "true",
      "vary": "Origin",
    };
    const json = (body, status = 200) => route.fulfill({
      status, headers: cors, contentType: "application/json", body: JSON.stringify(body),
    });

    if (request.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          ...cors,
          "access-control-allow-methods": "GET, POST, PATCH, DELETE, OPTIONS",
          "access-control-allow-headers": request.headers()["access-control-request-headers"] ||
            "apikey, authorization, content-type, x-client-info, prefer",
          "access-control-max-age": "600",
        },
      });
    }
    if (url.pathname === "/auth/v1/user") return json(user);
    if (url.pathname === "/rest/v1/profiles") {
      return json({
        id: user.id, first_name: "Acheteur", last_name: "Test",
        role: "buyer", phone: "30000000", department: "Nord",
      });
    }
    if (url.pathname === "/rest/v1/shops") {
      return json({
        code: "PGRST116", details: "The result contains 0 rows",
        hint: null, message: "JSON object requested, multiple (or no) rows returned",
      }, 406);
    }
    if (url.pathname === "/rest/v1/rpc/wallet_checkout") {
      observed.checkoutCalls++;
      return json({
        ok: true,
        orders: [{
          order_id: "b7c36b50-76ec-4c95-9d15-4e2a1a720088",
          order_number: "VX-CI-RECEIPT",
          total_cents: 12000,
        }],
        total_cents: 12000,
        balance_cents: 18000,
        receipt_id: receiptId,
        receipt_number: "VX-REC-20261227-00000042",
        reused: false,
      });
    }
    if (url.pathname === "/rest/v1/rpc/wallet_payment_receipt_get") {
      observed.receiptCalls++;
      try {
        observed.receiptId = JSON.parse(request.postData() || "{}").p_receipt_id || null;
      } catch (_) {}
      return json({
        receipt_id: receiptId,
        receipt_number: "VX-REC-20261227-00000042",
        currency: "HTG",
        payment_method: "valex_wallet",
        status: "paid",
        total_cents: 12000,
        refunded_cents: 0,
        balance_before_cents: 30000,
        balance_after_cents: 18000,
        details: {
          buyer: { name: "Acheteur Test", phone: "30000000" },
          summary: { subtotal_cents: 10000, discount_cents: 0, shipping_cents: 2000 },
          orders: [{
            order_number: "VX-CI-RECEIPT",
            shop_name: "Boutique Test",
            total_cents: 12000,
            items: [{
              title: "Article de test",
              variant_label: "Noir · M",
              quantity: 1,
              unit_price_cents: 10000,
              line_total_cents: 10000,
            }],
            subtotal_cents: 10000,
            discount_cents: 0,
            shipping_cents: 2000,
            delivery_mode: "delivery",
            delivery: {
              recipient: "Acheteur Test",
              phone: "30000000",
              city: "Cap-Haïtien",
              department: "Nord",
              landmark: "Rue de test",
            },
            seller_blocked_cents: 9000,
            platform_fee_cents: 3000,
          }],
        },
        ledger_transaction_count: 1,
        created_at: "2026-12-27T13:00:00-05:00",
      });
    }
    if (url.pathname === "/rest/v1/categories") {
      return json([{ id: "receipt-category", name: "Test", slug: "test",
        parent_id: null, position: 0, is_active: true }]);
    }
    if (url.pathname.startsWith("/rest/v1/rpc/")) return json(0);
    if (url.pathname.startsWith("/rest/v1/")) return json([]);
    return route.continue();
  });

  try {
    const response = await page.goto(baseUrl + "/", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    assert.equal(response?.status(), 200, "checkout receipt test should start from HTTP 200");
    await page.waitForFunction(() =>
      Boolean(window.sb && window.sb.rpc && window.sb.rpc.__valexReceiptWrapped),
    null, { timeout: 20000 });

    const checkout = await page.evaluate(async () => {
      const result = await window.sb.rpc("wallet_checkout", {
        p_orders: [],
        p_address: null,
        p_idempotency_key: "ci-wallet-checkout-receipt-0001",
      });
      return { data: result.data, error: result.error?.message || null };
    });
    assert.equal(checkout.error, null, "the mocked wallet checkout should succeed");
    assert.equal(checkout.data?.receipt_id, receiptId, "the checkout should return the server receipt id");

    const pendingReceipt = await page.evaluate(() =>
      sessionStorage.getItem("valex_pending_wallet_receipt"),
    );
    assert.equal(pendingReceipt, receiptId,
      "the checkout RPC wrapper must capture the receipt id before navigation");

    await page.evaluate(() => { location.hash = "#/commandes"; });
    await page.waitForFunction(() =>
      location.hash === "#/paiement-recu/b7c36b50-76ec-4c95-9d15-4e2a1a720099",
    null, { timeout: 12000 });
    await page.locator("#va-payment-receipt").waitFor({ state: "visible", timeout: 20000 });

    const receipt = await page.evaluate(() => ({
      heading: document.querySelector("#va-payment-receipt h1")?.textContent?.trim(),
      body: document.querySelector("#va-payment-receipt")?.innerText || "",
      homepageFallback: document.querySelector("#view")?.innerText.includes("Achetez sans mauvaise surprise"),
    }));
    assert.equal(receipt.heading, "Reçu de paiement",
      "the main SPA router must not replace the receipt with its homepage fallback");
    assert.ok(receipt.body.includes("VX-REC-20261227-00000042"), "receipt reference should be visible");
    assert.ok(receipt.body.includes("Carte VAlex"), "receipt payment method should be visible");
    assert.ok(receipt.body.includes("Article de test"), "item details should be visible");
    assert.ok(receipt.body.includes("Acheteur Test"), "buyer identity should be visible");
    assert.equal(receipt.homepageFallback, false, "checkout navigation must not fall back to the homepage");
    assert.equal(observed.checkoutCalls, 1, "wallet checkout should be called once");
    assert.equal(observed.receiptCalls, 1, "the receipt should be fetched once through its secure RPC");
    assert.equal(observed.receiptId, receiptId, "the receipt getter must receive the exact checkout receipt id");
    assert.deepEqual(errors, [], "checkout-to-receipt navigation should not throw browser errors: " + errors.join("\n---\n"));
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ headless: true });
try {
  await waitForAppReady(browser);
  await checkProductCompositionStability(browser);
  await checkProductDetailConsistencyRuntime(browser);
  await checkChatV2ContactSearch(browser);
  await checkChatV2ShopThreadCompatibility(browser);
  await checkChatV2MobileComposerLayout(browser);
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
  await checkWalletCheckoutOpensItsReceipt(browser);
  await checkOAuthConsentCompact(browser);
  await checkPublicDocumentation(browser);
  await checkSellerEntry(browser);
  await checkDeepLinkBootDoesNotWaitForSession(browser);
  await checkPartnerRoute(browser);
  await checkNavigationRaceWithSlowNetwork(browser);
  await checkDirectVideoPostOpen(browser);
  await checkVideoFeedTimeout(browser);
  await checkVideoLibraryUploadRecovery(browser);
  await checkSupportHistoryIsolation(browser);
  await checkPrivacyConsent(browser);
  await checkAiStudio(browser);
  await checkAuthEmailCooldown(browser);
  await checkShopCreationValidation(browser);
  await checkAmbassadorDraftAndValidation(browser);
  console.log("PASS: responsive homepage, buyer-wallet handshake, privacy consent lifecycle, partner route, AI persona routing, and shop creation validation", responsive);
} finally {
  await browser.close();
}
