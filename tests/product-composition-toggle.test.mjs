import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("changer la composition reste dans le formulaire sans remplacer le panneau parent", () => {
  const worker = read("site/_worker.js");
  assert.doesNotMatch(worker, /node\.outerHTML=composition\(\)/);
  assert.match(worker, /vx-piece-mode/);
  assert.match(worker, /vx-piece-list/);
  assert.match(worker, /vx-piece-rows/);
  assert.match(worker, /s\.pieces=inputs\.map/);
  assert.match(worker, /s\.pieces=\[\]/);
  assert.match(worker, /piecesMarkup\(\)/);
  assert.match(worker, /if\(list\)list\.hidden=t\.value/);
});

test("les données de composition sont effacées pour un produit vendu à la pièce", () => {
  const worker = read("site/_worker.js");
  assert.match(worker, /if\(s\.pieceMode===.*multiple.*\)[\s\S]*?s\.pieces=inputs\.map/);
  assert.match(worker, /s\.pieces=\[\]/);
  assert.match(worker, /if\(t\.value===.*single.*\)s\.pieces=\[\]/);
});

test("les mises à jour de métadonnées restent idempotentes sous l’observateur du formulaire", () => {
  const worker = read("site/_worker.js");
  const start = worker.indexOf("const updateCategoryLock=function(tb){");
  const end = worker.indexOf("const setAutoCategoryStatus=function", start);
  assert.ok(start >= 0 && end > start, "la mise à jour de la catégorie doit rester repérable");
  const update = worker.slice(start, end);
  assert.match(update, /if\(host\.textContent!==categoryText\)host\.textContent=categoryText;/);

  const statusStart = worker.indexOf("const setAutoCategoryStatus=function");
  const statusEnd = worker.indexOf("const captureProductContext=function", statusStart);
  assert.ok(statusStart >= 0 && statusEnd > statusStart, "le statut de classement doit rester repérable");
  const status = worker.slice(statusStart, statusEnd);
  assert.match(status, /if\(text&&text\.textContent!==statusText\)text\.textContent=statusText;/);
  assert.match(status, /if\(badge&&badge\.textContent!==badgeText\)badge\.textContent=badgeText;/);
  assert.match(status, /if\(panel&&panel\.dataset\.state!==nextState\)panel\.dataset\.state=nextState;/);
});
