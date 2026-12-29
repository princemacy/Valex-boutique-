import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const gradle = read("android/ambassador/app/build.gradle.kts");
const manifest = read("android/ambassador/app/src/main/AndroidManifest.xml");
const activity = read("android/ambassador/app/src/main/java/store/valexboutique/ambassador/MainActivity.java");
const workflow = read(".github/workflows/build-ambassador-android.yml");
const page = read("site/applications-install.html");
const index = read("site/index.html");
const appEntry = read("site/android-app-entry.js");
const serviceWorker = read("site/sw.js");
const publicWorker = read("site/_worker.js");
const downloadHelper = read("scripts/activate-android-downloads.mjs");
const ambassadorInstallPage = read("site/ambassadeur-install.html");

test("the VAlex Android suite defines four independently installable packages and routes", () => {
  const apps = [
    ["store.valexboutique.app", "https://valexboutique.store/?va_app=valex#/"],
    ["store.valexboutique.ambassador", "https://valexboutique.store/?va_app=ambassador#/programme-ambassadeur"],
    ["store.valexboutique.orders", "https://valexboutique.store/?va_app=orders#/commandes"],
    ["store.valexboutique.management", "https://valexboutique.store/?va_app=management#/tableau-de-bord"],
  ];

  for (const [packageId, startUrl] of apps) {
    assert.ok(gradle.includes(`applicationId = "${packageId}"`), `Package absent : ${packageId}`);
    assert.ok(gradle.includes(startUrl), `Point d’entrée absent : ${startUrl}`);
  }

  assert.match(gradle, /applicationIdSuffix = "\.debug"/);
  assert.match(gradle, /create\("valex"\)/);
  assert.match(gradle, /create\("ambassador"\)/);
  assert.match(gradle, /create\("orders"\)/);
  assert.match(gradle, /create\("management"\)/);
});

test("each Android app returns to its own screen after the first VAlex login", () => {
  for (const entry of ["valex", "ambassador", "orders", "management"]) {
    assert.ok(gradle.includes(`va_app=${entry}`), `Entrée Android absente : ${entry}`);
    assert.match(appEntry, new RegExp(entry + ':'));
  }
  assert.match(index, /android-app-entry\.js\?v=20261229-route-restore1/);
  assert.ok(
    index.indexOf("android-app-entry.js") < index.indexOf("<script>\n(function(){"),
    "the route restoration handler must be loaded before the application router",
  );
  assert.match(appEntry, /hashchange/);
  assert.match(appEntry, /route !== "#\/profil\/me"/);
  assert.equal(appEntry.includes('route !== "#/profil"'), false);
  assert.match(appEntry, /sessionStorage\.removeItem\(key\)/);
  assert.match(appEntry, /location\.hash = target/);
  assert.match(serviceWorker, /valex-static-v122/);
  assert.match(serviceWorker, /android-app-entry\.js/);
  assert.match(publicWorker, /valex-static-v122/);
  assert.match(publicWorker, /android-app-entry\.js/);
});

test("Android app names and launcher icons are distinct by flavor", () => {
  for (const flavor of ["valex", "orders", "management"]) {
    assert.match(read(`android/ambassador/app/src/${flavor}/res/values/strings.xml`), /<string name="app_name">/);
    assert.match(read(`android/ambassador/app/src/${flavor}/res/drawable/ic_ambassador.xml`), /<vector/);
  }
  assert.match(read("android/ambassador/app/src/main/res/values/strings.xml"), /Ambassadeur VAlex/);
  assert.match(manifest, /android:icon="@drawable\/ic_ambassador"/);
});

test("the shared Android shell supports uploads while keeping local-file and mixed-content access closed", () => {
  assert.match(activity, /setAllowFileAccess\(false\)/);
  assert.match(activity, /setAllowFileAccessFromFileURLs\(false\)/);
  assert.match(activity, /setAllowUniversalAccessFromFileURLs\(false\)/);
  assert.match(activity, /MIXED_CONTENT_NEVER_ALLOW/);
  assert.match(activity, /onShowFileChooser/);
  assert.match(activity, /FileChooserParams\.parseResult/);
  assert.match(activity, /setAcceptThirdPartyCookies\(webView, false\)/);
  assert.match(activity, /BuildConfig\.START_URL/);
});

test("camera and microphone requests are granted only for the secure VAlex origin", () => {
  assert.match(manifest, /android\.permission\.CAMERA/);
  assert.match(manifest, /android\.permission\.RECORD_AUDIO/);
  assert.match(activity, /onPermissionRequest\(PermissionRequest request\)/);
  assert.match(activity, /isValexHost\(/);
  assert.match(activity, /request\.grant\(request\.getResources\(\)\)/);
  assert.match(activity, /request\.deny\(\)/);
});

test("the Worker serves only the four APKs with Android download headers", () => {
  assert.match(publicWorker, /u\.pathname\.startsWith\("\/downloads\/"\)/);
  assert.match(publicWorker, /application\/vnd\.android\.package-archive/);
  assert.match(publicWorker, /content-disposition/);
  assert.match(publicWorker, /publicApks\.has\(filename\)/);
  assert.match(publicWorker, /req\.method !== "GET" && req\.method !== "HEAD"/);
  for (const filename of [
    "valex-android-test.apk",
    "ambassadeur-valex-android-test.apk",
    "commandes-valex-android-test.apk",
    "gestion-valex-android-test.apk",
  ]) assert.ok(publicWorker.includes(filename), `APK Worker absent : ${filename}`);
});

test("the app suite never exposes the private QG route or embeds payment SDKs", () => {
  assert.doesNotMatch(gradle, /#\/qg|qg\.valexboutique\.store/i);
  assert.doesNotMatch(activity, /qg\.valexboutique\.store/i);
  assert.doesNotMatch(gradle, /com\.android\.billingclient|billingclient/i);
  assert.doesNotMatch(activity, /service_role|sb_secret_/i);
});

test("GitHub builds, verifies and publishes all four free test APKs", () => {
  for (const task of [
    ":app:assembleValexDebug",
    ":app:assembleAmbassadorDebug",
    ":app:assembleOrdersDebug",
    ":app:assembleManagementDebug",
  ]) assert.ok(workflow.includes(task), `Tâche Gradle absente : ${task}`);

  for (const apk of [
    "valex-android-test.apk",
    "ambassadeur-valex-android-test.apk",
    "commandes-valex-android-test.apk",
    "gestion-valex-android-test.apk",
  ]) assert.ok(workflow.includes(apk), `APK absent du workflow : ${apk}`);

  assert.match(workflow, /actions\/upload-artifact@v4/);
  assert.match(workflow, /\$APKSIGNER" verify/);
  assert.match(workflow, /site\/downloads/);
  assert.match(workflow, /scripts\/activate-android-downloads\.mjs/);
  assert.match(workflow, /APK-ASSETS/);
  assert.match(workflow, /actions: write/);
  assert.match(workflow, /git push origin/);
  for (const workflowName of [
    "verify.yml",
    "partner-sql-syntax.yml",
    "chat-v2-migration.yml",
    "ai-quota-migration.yml",
    "production-smoke.yml",
  ]) assert.ok(workflow.includes(`gh workflow run ${workflowName}`), `Validation non relancée : ${workflowName}`);
  assert.doesNotMatch(workflow, /wrangler deploy|CLOUDFLARE_API_TOKEN|gh release create/i);
});

test("the public applications page offers four free installable VAlex web apps", () => {
  for (const label of ["VAlex Boutique", "Ambassadeur VAlex", "VAlex Commandes", "VAlex Gestion"]) {
    assert.ok(page.includes(label), "Application absente : " + label);
  }
  for (const path of [
    "/installer-valex-boutique.html",
    "/ambassadeur-install.html",
    "/installer-valex-commandes.html",
    "/installer-valex-gestion.html",
  ]) assert.ok(page.includes('href="' + path + '"'), "Page d'installation absente : " + path);

  assert.match(page, /data-app-suite="pwa"/);
  assert.match(page, /sans abonnement ni achat intégré/i);
  assert.doesNotMatch(page, /APK en préparation|aucun téléchargement n'est annoncé/i);
  assert.match(ambassadorInstallPage, /id="install-pwa"/);
  assert.match(ambassadorInstallPage, /ambassador\.webmanifest/);
  assert.doesNotMatch(ambassadorInstallPage, /APK en préparation|Télécharger l’application Android/i);
  assert.match(downloadHelper, /25 \* 1024 \* 1024/);
  assert.match(downloadHelper, /data-app-suite="pwa"/);
});
