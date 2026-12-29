import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("un nouveau produit passe par la publication en 2 étapes, la modification garde l'ancien formulaire", () => {
  const html = read("site/index.html");
  assert.match(html, /<script src="\/publication-2-etapes\.js\?v=[^"]+"><\/script>/);
  assert.match(html, /if\(!id&&window\.VAlexPublish2\)return window\.VAlexPublish2\(/);
});

test("la publication ne demande ni frais ni paiement et ne publie qu'en dernier", () => {
  const js = read("site/publication-2-etapes.js");
  assert.match(js, /pay_mode: null, cod_ok: false, ship_mode: null, ship_fee_cents: null/);
  assert.match(js, /minimum_order_quantity: Math\.round\(\+d\.min\)/);
  assert.match(js, /status: "draft", published_at: null/);
  assert.ok(js.indexOf('from("product_images").insert') < js.indexOf('update({ status: "published"'));
});

test("la langue de publication est vérifiée avant l'enregistrement selon la règle de la base", () => {
  const js = read("site/publication-2-etapes.js");
  const start = js.indexOf("function guessDescriptionLanguage(");
  const end = js.indexOf("\n\n  function createPublicationQueueModel", start);
  assert.ok(start >= 0 && end > start, "le détecteur de langue doit rester testable");
  const detect = runInNewContext(js.slice(start, end) + "; guessDescriptionLanguage", {});
  const french = "Apportez une touche d'élégance et de luminosité à votre garde-robe avec ce magnifique chemisier jaune moutarde pour femme. Sa coupe cintrée met délicatement la silhouette en valeur, tandis que son col classique, sa fermeture boutonnée sur le devant et ses manches longues avec poignets boutonnés lui donnent une finition soignée. Son design raffiné convient aussi bien aux tenues professionnelles qu'aux sorties et aux occasions élégantes.";
  const creole = "Mwen renmen chemiz sa a paske li bèl anpil. Li gen koulè jòn ak bouton devan, epi li bon pou chak jou.";
  assert.equal(detect(french), "fr");
  assert.equal(detect(creole), "ht");
  assert.ok(js.includes("if (publish && !checkDescriptionLanguage()) return;"));
  assert.ok(js.includes("description_not_creole"));
  assert.ok(js.includes("Appuyez sur « Rédiger en kreyòl avec l’IA »"));
});

test("le bouton Aperçu est supprimé et Publier dispose de plus de largeur", () => {
  const js = read("site/publication-2-etapes.js");
  assert.doesNotMatch(js, /p2-view|p2-preview|Aperçu/);
  assert.ok(js.includes(".p2-actions #p2-next{flex:1.55"));
  assert.ok(js.includes('id="p2-next"'));
});

test("la nouvelle version du formulaire est chargée par la page et le service worker", () => {
  const html = read("site/index.html");
  const worker = read("site/sw.js");
  assert.ok(html.includes("/publication-2-etapes.js?v=20261228-image-search1"));
  assert.ok(worker.includes("/publication-2-etapes.js?v=20261228-image-search1"));
});

test("la publication se détache du formulaire, suit ses étapes et autorise plusieurs produits", async () => {
  const js = read("site/publication-2-etapes.js");
  const start = js.indexOf("function createPublicationQueueModel(");
  const end = js.indexOf(String.fromCharCode(10) + String.fromCharCode(10) + "  function createPublicationQueueUI", start);
  assert.ok(start >= 0 && end > start, "le modèle de file de publication doit exister");
  const delayed = [];
  const createModel = runInNewContext(js.slice(start, end) + "; createPublicationQueueModel", {});
  const model = createModel(() => {}, (fn) => delayed.push(fn));
  const job = model.add("Chemise jaune");
  const second = model.add("Pantalon noir");
  assert.equal(job.status, "running");
  assert.equal(job.progress, 4);
  assert.equal(model.list().length, 2, "deux publications doivent pouvoir avancer ensemble");
  model.update(job, 58, "Rattachement des photos");
  model.update(job, 36, "Préparation");
  assert.equal(job.progress, 58, "la progression ne doit jamais reculer");
  assert.equal(job.phase, "Préparation");
  let retries = 0;
  model.setRetry(job, () => { retries++; });
  model.fail(job, "Publication interrompue");
  assert.equal(job.status, "failed");
  assert.equal(model.retry(job), true);
  await Promise.resolve();
  assert.equal(retries, 1);
  assert.equal(job.status, "running");
  model.complete(job, "La publication de « Chemise jaune » est terminée.");
  assert.equal(job.progress, 100);
  assert.equal(job.status, "done");
  assert.match(job.message, /Chemise jaune/);
  assert.equal(second.status, "running");
  assert.equal(delayed.length, 1);
});

test("une publication lancée libère le formulaire sans attendre la fin des écritures", () => {
  const js = read("site/publication-2-etapes.js");
  assert.ok(js.includes("var work = runSave(true, task);"));
  assert.ok(js.includes('ctx.go("#/produits");'));
  assert.ok(js.includes("publicationQueue.complete(task"));
  assert.ok(js.includes("data-pq-retry="));
  assert.ok(js.includes('progress(94, "Mise en ligne du produit")'));
});

test("le suivi des publications est indépendant du formulaire et respecte la réduction des animations", () => {
  const js = read("site/publication-2-etapes.js");
  assert.ok(js.includes('host.id = "vx-publish-queue"'));
  assert.ok(js.includes('aria-live", "polite"'));
  assert.ok(js.includes("prefers-reduced-motion:reduce"));
  assert.ok(js.includes("Publication en cours"));
});

test("la nouvelle version du formulaire et du cache PWA est synchronisée", () => {
  const html = read("site/index.html");
  const worker = read("site/sw.js");
  const embedded = read("site/_worker.js");
  assert.ok(html.includes("/publication-2-etapes.js?v=20261228-image-search1"));
  assert.ok(worker.includes("/publication-2-etapes.js?v=20261228-image-search1"));
  assert.match(worker, /valex-static-v119/);
  const start = embedded.indexOf("const VALEX_SW_SOURCE=");
  const end = embedded.indexOf(";" + String.fromCharCode(10) + String.fromCharCode(10) + "/* R2 video pipeline", start);
  assert.ok(start >= 0 && end > start);
  const source = embedded.slice(start + "const VALEX_SW_SOURCE=".length, end);
  assert.equal(JSON.parse(source), worker);
});

test("avec des variantes, le prix du haut est grisé et chaque variante porte son prix", () => {
  const form = readFileSync(new URL("../site/publication-2-etapes.js", import.meta.url), "utf8");
  assert.ok(form.includes('$("#p2-price").disabled = !!list.length'));
  assert.ok(form.includes("base_price_cents: ctx.toCents(shownPrice())"));
  assert.ok(form.includes("price_cents: ctx.toCents(v.price)"));
});

test("le chat IA suit la zone visible quand le clavier du téléphone s'ouvre", () => {
  const hub = readFileSync(new URL("../site/ai-hub.js", import.meta.url), "utf8");
  assert.match(hub, /visualViewport\?\.addEventListener\("resize", fitToKeyboard\)/);
});

test("la barre du bas ne recouvre pas la saisie du chat IA", () => {
  const hub = readFileSync(new URL("../site/ai-hub.js", import.meta.url), "utf8");
  assert.ok(hub.includes("body.agentopen #tabbar{display:none!important}"));
  assert.ok(hub.includes("#agentShell{z-index:1500}"));
});

test("sur l'accueil, une même photo ne sert qu'à une seule catégorie", () => {
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("top(parent.slug,parent.label,usedCovers)"));
  assert.ok(html.includes("&&!used.has(p.cover_path)"));
});


test("le formulaire de nouveau produit recherche sur plusieurs sources sans importer les résultats Google", () => {
  const js = read("site/publication-2-etapes.js");
  const edge = read("supabase/functions/valex-image-discovery/index.ts");
  assert.match(js, /action: "search_text"/);
  assert.match(js, /action: "prepare_pixabay_illustration"/);
  assert.match(js, /provider === "openverse"/);
  assert.match(js, /provider === "google_images"/);
  assert.match(edge, /searchOpenverseImages/);
  assert.match(edge, /searchProductByText/);
  assert.match(edge, /rights_state: "unknown_rights"/);
  assert.match(edge, /rights_state: "license_metadata_unverified"/);
  assert.match(js, /item\.provider === "pixabay" && item\.can_prepare_illustration === true/);
});

test("une illustration Pixabay ne peut jamais remplacer la photo réelle de couverture", () => {
  const js = read("site/publication-2-etapes.js");
  const edge = read("supabase/functions/valex-image-discovery/index.ts");
  assert.match(js, /function hasSellerPhoto\(\)/);
  assert.match(js, /!hasSellerPhoto\(\)/);
  assert.match(js, /sourceKind: "pixabay_illustration"/);
  assert.match(js, /sourceKind !== "pixabay_illustration"/);
  assert.match(js, /ctx\.upload\("product-images"/);
  assert.match(js, /d\.imgs = d\.imgs\.slice\(\)\.sort/);
  assert.match(js, /function imageForComposite/);
  assert.match(edge, /PHOTO RÉELLE DU VENDEUR/);
  assert.match(edge, /ILLUSTRATION EXTERNE/);
  assert.match(edge, /body\.seller_confirmed === true/);
});
