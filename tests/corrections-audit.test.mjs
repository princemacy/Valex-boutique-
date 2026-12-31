import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../site/" + path, import.meta.url), "utf8");
const html = read("index.html");

function apiOf(file) {
  const body = read(file).match(/const api = \{([\s\S]*?)\n\};/)[1];
  return new Set(body.match(/[A-Za-z_]\w*/g));
}

test("chaque page trouve dans son module les fonctions qu'elle appelle", () => {
  const needs = {
    "refunds.js": ["CONFIRM_WORD", "sumRefunds", "validateCompletion", "validateDecision", "validateRequest"],
    "moderation.js": ["validateReview", "reviewMedia"],
    "notification-prefs.js": ["DYNAMIC_FAMILIES", "rowsFor", "summarize"],
  };
  for (const [file, names] of Object.entries(needs)) {
    const api = apiOf(file);
    for (const name of names) assert.ok(api.has(name), file + " : " + name);
  }
});

test("les deux pages de remboursement partagent les mêmes outils", () => {
  assert.equal(html.split("async function refundsModule()").length, 2);
  assert.ok(html.indexOf("async function refundsModule()") < html.indexOf("V.refunds=async function"));
});

test("les règles du propriétaire sont affichées", () => {
  assert.doesNotMatch(html, /31 décembre 2026|Codes partenaires|my_referral/);
  assert.match(html, /1er mois gratuit après validation/);
  assert.match(html, /'parrainage':\(\)=>go\('#\/programme-ambassadeur'\)/);
  assert.match(html, /id="langBtn"/);
});

test("le menu revient quand on quitte la page de connexion", () => {
  assert.match(html, /classList\.remove\('auth-login'\)/);
});
