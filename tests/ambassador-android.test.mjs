import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const manifest = read("android/ambassador/app/src/main/AndroidManifest.xml");
const activity = read("android/ambassador/app/src/main/java/store/valexboutique/ambassador/MainActivity.java");
const gradle = read("android/ambassador/app/build.gradle.kts");
const strings = read("android/ambassador/app/src/main/res/values/strings.xml");

test("Android test app has a distinct package, app name and icon", () => {
  assert.match(manifest, /android:name="\.MainActivity"/);
  assert.match(manifest, /android:icon="@drawable\/ic_ambassador"/);
  assert.match(strings, /Ambassadeur VAlex/);
  assert.match(gradle, /applicationId = "store\.valexboutique\.ambassador"/);
});

test("Android wrapper opens the Ambassador route and retains web authentication locally", () => {
  assert.ok(activity.includes("https://valexboutique.store/#/programme-ambassadeur"));
  assert.match(activity, /setJavaScriptEnabled\(true\)/);
  assert.match(activity, /setDomStorageEnabled\(true\)/);
  assert.match(activity, /setAcceptCookie\(true\)/);
  assert.match(activity, /MIXED_CONTENT_NEVER_ALLOW/);
  assert.match(activity, /setAllowFileAccess\(false\)/);
});

test("Android wrapper restricts internal navigation and routes external links to browser", () => {
  assert.match(activity, /HOST\.equals\(host\)/);
  assert.match(activity, /Intent\.ACTION_VIEW/);
  // User-selected content:// files are allowed for uploads; local file URLs remain blocked.
  assert.match(activity, /setAllowContentAccess\(true\)/);
  assert.match(activity, /setAllowFileAccess\(false\)/);
  assert.match(activity, /onShowFileChooser/);
});
