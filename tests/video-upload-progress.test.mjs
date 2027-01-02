import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readRaw = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const read = (path) => {
  const content = readRaw(path);
  return path === "site/index.html"
    ? content.replace('<link rel="stylesheet" href="/app.css?v=20261222-maincss1">', '<style>' + readRaw("site/app.css") + '</style>')
    : content;
};

test("le téléversement vidéo expose une progression réelle, une estimation et une annulation", () => {
  const uploader = read("site/video-upload.js");
  const css = read("site/video-upload.css");
  const html = read("site/index.html");
  assert.match(uploader, /XMLHttpRequest/);
  assert.ok(uploader.includes('updateFeedButton(state.percent, "uploading")'));
  assert.ok(uploader.includes("vx-video-upload-button-ring"));
  assert.ok(uploader.includes('updateFeedButton(100, "pending")'));
  assert.ok(uploader.includes('mode === "success" ? "complete"'));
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
  assert.match(uploader, /videoApp\.getSupabase\(\)/);
  assert.match(uploader, /: window\.sb/);
  assert.match(css, /\.vx-video-upload-ring/);
  assert.match(css, /safe-area-inset-bottom/);
  assert.ok(css.includes(".feed__add.vx-video-upload-active"));
  assert.ok(css.includes(".vx-video-upload-button-ring"));
  assert.match(html, /video-upload\.css\?v=20261222-upload-mobile-sticky1/);
  assert.match(html, /video-upload\.js\?v=20261228-upload-recovery1/);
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
  assert.match(serviceWorker, /valex-static-v136/);
  assert.ok(serviceWorker.includes("/video-upload.js?v=20261228-upload-recovery1"));
  assert.ok(serviceWorker.includes("/video-upload.css?v=20261222-upload-mobile-sticky1"));
  assert.match(worker, /valex-static-v136/);
  assert.ok(worker.includes("/video-upload.js?v=20261228-upload-recovery1"));
  assert.ok(worker.includes("/video-upload.css?v=20261222-upload-mobile-sticky1"));
});
 
test("le résultat de modération reste visible jusqu'à une fermeture explicite",()=>{
 const uploader=read("site/video-upload.js");
 assert.match(uploader,/window\.VAlexVideoUploadFinish\s*=\s*function/);
 assert.match(uploader,/finish\(message, mode\)/);
 assert.match(uploader,/dismissButton\.hidden = false/);
 assert.match(uploader,/dismissButton\.addEventListener\("click", \(\) => state\.dismiss\(\)\)/);
 assert.doesNotMatch(uploader,/setTimeout\(\(\) => host\.remove\(\),\s*7000\)/);
 assert.doesNotMatch(uploader,/setTimeout\(\(\) => host\.remove\(\),\s*10000\)/);
});
test("un incident après création vidéo ne supprime ni le post ni le fichier R2",()=>{
 const html=read("site/index.html");
 const start=html.indexOf("async function publishVideo()");
 const end=html.indexOf("/* ==========================================================",start);
 const publisher=html.slice(start,end);
 assert.match(publisher,/let postId=null, uploadConfirmed=false/);
 assert.match(publisher,/window\.VAlexVideoUploadFinish\?\./);
 assert.match(publisher,/enregistrement conservé/);
 assert.doesNotMatch(publisher,/deleteR2Video\('post',postId\)/);
 assert.doesNotMatch(publisher,/from\('video_posts'\)\.delete\(\)/);
});
test("le bouton de publication vidéo reste accessible sur petit écran",()=>{
 const css=read("site/app.css");
 assert.match(css,/#modal\.va-video-publish \.modal__box \.foot\{position:sticky/);
 assert.match(css,/safe-area-inset-bottom/);
 assert.match(css,/#modal\.va-video-publish \.modal__box \.body\{min-height:0/);
});


test("le fichier vidéo est conservé localement jusqu’à la confirmation de réception R2", () => {
  const uploader = read("site/video-upload.js");
  assert.match(uploader, /persistPostRecoveryDraft/);
  assert.match(uploader, /window\.VAlexVideoDraftStore\.put\(String\(id\)/);
  assert.match(uploader, /VAlexVideoUploadStatus/);
  assert.match(uploader, /tracker\.complete\(\);[\s\S]{0,500}VAlexVideoDraftStore\.remove/);
});


test("video uploads use the private SPA Supabase bridge before the legacy global fallback", () => {
  const uploader = read("site/video-upload.js");
  assert.match(uploader, /const videoApp = window\.VAlexVideoApp/);
  assert.match(uploader, /videoApp\.getSupabase\(\)/);
  assert.match(uploader, /: window\.sb/);
});
