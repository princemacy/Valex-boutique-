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

test("la publication accepte le français et le créole, mais bloque une description en anglais", () => {
  const js = read("site/publication-2-etapes.js");
  const start = js.indexOf("function guessDescriptionLanguage(");
  const end = js.indexOf("\n\n  function createPublicationQueueModel", start);
  assert.ok(start >= 0 && end > start, "le détecteur de langue doit rester testable");
  const detect = runInNewContext(js.slice(start, end) + "; guessDescriptionLanguage", {});
  const french = "Apportez une touche d'élégance et de luminosité à votre garde-robe avec ce magnifique chemisier jaune moutarde pour femme. Sa coupe cintrée met délicatement la silhouette en valeur, tandis que son col classique, sa fermeture boutonnée sur le devant et ses manches longues avec poignets boutonnés lui donnent une finition soignée. Son design raffiné convient aussi bien aux tenues professionnelles qu'aux sorties et aux occasions élégantes.";
  const creole = "Mwen renmen chemiz sa a paske li bèl anpil. Li gen koulè jòn ak bouton devan, epi li bon pou chak jou.";
  const english = "This lightweight laptop bag is made for everyday use, with a padded compartment, durable fabric and an adjustable shoulder strap.";
  assert.equal(detect(french), "fr");
  assert.equal(detect(creole), "ht");
  assert.equal(detect(english), "en");
  assert.ok(js.includes('if (language === "en")'));
  assert.ok(js.includes("if (publish && !checkDescriptionLanguage()) return;"));
  assert.ok(js.includes("description_not_french_or_creole"));
  assert.ok(js.includes("Description (français ou kreyòl ayisyen)"));
  assert.ok(js.includes("Rédiger ou traduire avec l’IA"));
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
  assert.ok(html.includes("/publication-2-etapes.js?v=20261230-luma-products1"));
  assert.ok(worker.includes("/publication-2-etapes.js?v=20261230-luma-products1"));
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
  assert.ok(html.includes("/publication-2-etapes.js?v=20261230-luma-products1"));
  assert.ok(worker.includes("/publication-2-etapes.js?v=20261230-luma-products1"));
  assert.match(worker, /valex-static-v123/);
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


test("la recherche d’images ne révèle aucune source externe dans l’interface", () => {
  const js = read("site/publication-2-etapes.js");
  const hub = read("site/ai-hub.js");
  const edge = read("supabase/functions/valex-image-discovery/index.ts");
  assert.match(js, /action: "search_text"/);
  assert.match(js, /action: "prepare_pixabay_illustration"/);
  assert.match(js, /function imageResultUrl\(value\)/);
  assert.doesNotMatch(js, /item\.provider|data\.providers|Google Images ·|Openverse ·|Pixabay ·|Ouvrir la source/);
  assert.doesNotMatch(hub, /item\.provider|data\.providers|Google Images ·|Openverse ·|Pixabay ·|recherche dans Pixabay/);
  assert.match(edge, /function publicImageCandidate/);
  assert.match(edge, /images: images\.slice\(0, 12\)\.map\(publicImageCandidate\)/);
  const searchStart = edge.indexOf("async function searchProductByText");
  const payloadStart = edge.indexOf('status: "results"', searchStart);
  const payloadEnd = edge.indexOf("async function catalogueMatches", searchStart);
  const publicPayload = edge.slice(payloadStart, payloadEnd);
  assert.ok(searchStart >= 0 && payloadStart > searchStart && payloadEnd > payloadStart);
  assert.match(publicPayload, /images: images\.slice\(0, 12\)\.map\(publicImageCandidate\)/);
  assert.doesNotMatch(publicPayload, /providers\s*,|Pixabay :|Openverse :|Google Images :/);
  assert.match(edge, /rights_state: "unknown_rights"/);
  assert.match(edge, /rights_state: "license_metadata_unverified"/);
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


test("le flux de l'assistant protège la connexion et restaure un message rejeté", () => {
  const hub = read("site/ai-hub.js");
  assert.ok(hub.includes('id="vahub-auth-notice"'));
  assert.ok(hub.includes('location.hash = "#/compte"'));
  assert.ok(hub.includes("savePendingDraft()"));
  assert.ok(hub.includes("pending: true"));
  assert.ok(hub.includes('delete().eq("id", savedMessageId).eq("conversation_id", conversation.id)'));
  assert.ok(hub.includes("Il a été remis dans le champ d’écriture"));
  assert.ok(hub.includes("Connectez-vous pour envoyer ce message"));
});

test("l'identification exige une précision confirmée avant la recherche précise", () => {
  const hub = read("site/ai-hub.js");
  const edge = read("supabase/functions/valex-image-discovery/index.ts");
  assert.ok(hub.includes("renderDiscoveryProductDetails"));
  assert.ok(hub.includes("Précisez la marque et le modèle"));
  assert.ok(edge.includes('status: "needs_product_details"'));
  assert.ok(edge.includes("product_details_confirmed"));
  assert.ok(edge.includes("product.identity_confirmed === true"));
  assert.ok(edge.includes("exactIdentity"));
});

test("la réponse IA traduit le contenu produit dans la langue du vendeur", () => {
  const ai = read("supabase/functions/valex-ai/index.ts");
  assert.ok(ai.includes("Traduis systématiquement tout titre, détail ou texte descriptif fourni en anglais"));
  assert.ok(ai.includes("Aucun passage descriptif ne doit rester en anglais"));
});

test("la règle SQL permet français et créole mais refuse l'anglais", () => {
  const migration = read("supabase/migrations/20261229120000_allow_french_product_descriptions.sql");
  assert.ok(migration.includes("public.ht_language_guess(new.description) = 'en'"));
  assert.ok(migration.includes("description_not_french_or_creole"));
  assert.doesNotMatch(migration, /in\s*\('fr',\s*'en'\)/i);
});
