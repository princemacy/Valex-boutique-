import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const sql = read("supabase/migrations/20270101090000_marketing_email_unsubscribe.sql");
const fn = read("supabase/functions/valex-unsubscribe/index.ts");
const page = read("site/desabonnement.html");
const script = read("site/desabonnement.js");

test("la liste d'envoi exclut les personnes désabonnées et reste privée", () => {
  assert.match(sql, /kind in \('marketing', '\*'\) and not n\.email_enabled/);
  for (const name of ["marketing_email_audience\\(\\)", "marketing_email_choice\\(uuid, boolean\\)"]) {
    assert.match(sql, new RegExp("revoke all on function public\\." + name + " from public, anon, authenticated"));
  }
});

test("ouvrir le lien ne désabonne pas, seul un POST le fait", () => {
  const get = fn.slice(fn.indexOf('req.method === "GET"'), fn.indexOf('req.method !== "POST"'));
  assert.match(get, /status: 302/);
  assert.doesNotMatch(get, /rpc\(/);
});

test("la page est bilingue, non indexée et sans script en ligne", () => {
  assert.match(page, /noindex,nofollow/);
  assert.doesNotMatch(page, /<script(?![^>]*\ssrc=)/);
  assert.match(script, /ht: \{/);
  assert.match(script, /fr: \{/);
});
