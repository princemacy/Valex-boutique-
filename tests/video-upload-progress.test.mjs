import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("le téléversement vidéo expose une progression réelle, une estimation et une annulation", () => {
  const uploader = read("site/video-upload.js");
  const css = read("site/video-upload.css");
  const html = read("site/index.html");
  assert.match(uploader, /XMLHttpRequest/);
  assert.ok(uploader.includes('updateFeedButton(state.percent, "uploading")'));
  assert.ok(uploader.includes("vx-video-upload-button-ring"));
  assert.ok(uploader.includes('updateFeedButton(100, "complete")'));
  assert.ok(uploader.includes("xhr.timeout = 0"));
  assert.match(uploader, /UPLOAD_IDLE_TIMEOUT_MS = 180000/);
  assert.match(uploader, /resetIdleTimer/);
  assert.match(uploader, /idleTimedOut/);
  assert.match(uploader, /Aucune progression n’a été détectée pendant 3 minutes/);
  assert.match(uploader, /catch \(error\) \{\s*clearIdleTimer\(\);\s*reject\(error\);/);
  assert.match(html, /window\.VAlexVideoUploadWithProgress/);
  assert.match(uploader, /xhr\.upload\.addEventListener\("progress"/);
  assert.match(uploader, /aria-valuenow/);
  assert.match(uploader, /reste ~/);
  assert.match(uploader, /xhr\.abort\(\)/);
  assert.match(uploader, /Un téléversement vidéo est déjà en cours/);
  assert.match(uploader, /window\.sb/);
  assert.match(css, /\.vx-video-upload-ring/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.ok(css.includes(".feed__add.vx-video-upload-active"));
  assert.ok(css.includes(".vx-video-upload-button-ring"));
  assert.match(html, /video-upload\.css\?v=20261215-upload-ring1/);
  assert.match(html, /video-upload\.js\?v=20261221-upload-result2/);
});

test("les erreurs du serveur vidéo gardent leur vraie cause et la progression attend une confirmation", () => {
  const uploader = read("site/video-upload.js");
  assert.match(uploader, /function uploadFailureMessage\(error\)/);
  assert.match(uploader, /r2_upload_failed/);
  assert.match(uploader, /video_size_mismatch/);
  assert.match(uploader, /error\.status = xhr\.status/);
  assert.match(uploader, /error\.code = typeof payload\.error === "string" \? payload\.error : ""/);
  assert.match(uploader, /Transfert terminé\. Attente de la confirmation du serveur/);
  assert.match(uploader, /Transfert terminé\. Le serveur confirme l’enregistrement/);
  assert.match(uploader, /upload_confirmation_invalid/);
  assert.match(uploader, /error\.name = "NetworkError"/);
  assert.doesNotMatch(uploader, /Envoi interrompu\. Vérifiez la connexion puis réessayez/);
});

test("les notifications système sont facultatives et utilisent le service worker existant", () => {
  const uploader = read("site/video-upload.js");
  const serviceWorker = read("site/sw.js");
  assert.match(uploader, /Notification\.requestPermission\(\)/);
  assert.match(uploader, /registration\.showNotification/);
  assert.match(uploader, /window\.location\.origin \+ "\/#\/videos"/);
  assert.match(uploader, /navigator\.serviceWorker\.ready/);
  assert.match(uploader, /tag: NOTIFICATION_TAG/);
  assert.match(uploader, /navigator\.serviceWorker\.getRegistration\(\)/);
  assert.match(serviceWorker, /self\.addEventListener\("notificationclick"/);
  assert.match(uploader, /if \(!\("Notification" in window\) \|\| Notification\.permission !== "default"\)/);
});

test("les nouveaux assets de progression sont versionnés dans le cache PWA", () => {
  const serviceWorker = read("site/sw.js");
  const worker = read("site/_worker.js");
  assert.match(serviceWorker, /valex-static-v85/);
  assert.ok(serviceWorker.includes("/video-upload.js?v=20261221-upload-result2"));
  assert.ok(serviceWorker.includes("/video-upload.css?v=20261215-upload-ring1"));
  assert.match(worker, /valex-static-v85/);
  assert.ok(worker.includes("/video-upload.js?v=20261221-upload-result2"));
  assert.ok(worker.includes("/video-upload.css?v=20261215-upload-ring1"));
});