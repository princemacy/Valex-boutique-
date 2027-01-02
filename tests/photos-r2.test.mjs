import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../site/_worker.js", import.meta.url), "utf8");
const start = source.indexOf("const PRODUCT_PHOTO_RECHECK_MS");
const end = source.indexOf("\nconst site = {", start);
const PNG = new Uint8Array([137, 80, 78, 71]);
const PATH = "boutique/photo.png";

function setup({ supabase, age = 0, inR2 = false }) {
  const store = new Map(), calls = [];
  const key = "photos/product-images/" + PATH;
  const put = (k, bytes, options) => store.set(k, { bytes, type: options.httpMetadata.contentType, uploaded: new Date(Date.now() - age) });
  if (inR2) put(key, PNG.buffer, { httpMetadata: { contentType: "image/png" } });
  const env = { MEDIA_BUCKET: {
    async get(k) { const o = store.get(k); return o ? { httpMetadata: { contentType: o.type }, uploaded: o.uploaded, arrayBuffer: async () => o.bytes } : null; },
    async put(k, bytes, options) { put(k, bytes, options); },
    async delete(k) { store.delete(k); }
  } };
  const fakeFetch = async (_url, options = {}) => { calls.push(options.method || "GET"); return supabase(options.method || "GET"); };
  const run = new Function("fetch", "secure", "SB", "caches", "console", source.slice(start, end) + "\nreturn productPhotoResponse;")(
    fakeFetch, async r => r, "https://supabase.test", undefined, { error() {} });
  const url = new URL("https://site.test/media/public/product-images/" + PATH);
  return { store, calls, key, get: (method = "GET") => run(new Request(url, { method }), env, undefined, url, PATH) };
}
const ok = () => new Response(PNG, { headers: { "content-type": "image/png" } });

test("photo absente de R2 : servie depuis Supabase puis copiée", async () => {
  const s = setup({ supabase: ok });
  const first = await s.get();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("x-valex-photo"), "supabase");
  assert.deepEqual(new Uint8Array(await first.arrayBuffer()), PNG);
  assert.ok(s.store.has(s.key));
  const second = await s.get();
  assert.equal(second.headers.get("x-valex-photo"), "r2");
  assert.deepEqual(new Uint8Array(await second.arrayBuffer()), PNG);
  assert.deepEqual(s.calls, ["GET"]);
});

test("photo retirée de Supabase : la copie R2 disparaît aussi", async () => {
  for (const status of [400, 404]) {
    const s = setup({ inR2: true, age: 7200000, supabase: () => new Response(null, { status }) });
    assert.equal((await s.get()).status, 404);
    assert.equal(s.store.has(s.key), false);
  }
});

test("panne de Supabase : la photo reste visible depuis R2", async () => {
  for (const supabase of [() => new Response(null, { status: 503 }), () => { throw new Error("réseau"); }]) {
    const s = setup({ inR2: true, age: 7200000, supabase });
    const response = await s.get();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-valex-photo"), "r2");
    assert.ok(s.store.has(s.key));
  }
});

test("un contenu qui n'est pas une image n'est ni servi ni copié", async () => {
  const s = setup({ supabase: () => new Response("<html>", { headers: { "content-type": "text/html" } }) });
  assert.equal((await s.get()).status, 415);
  assert.equal(s.store.size, 0);
});

test("le site demande les photos des produits à son propre domaine", async () => {
  for (const file of ["index.html", "ads.js", "video-experience.js"]) {
    const text = await readFile(new URL("../site/" + file, import.meta.url), "utf8");
    assert.ok(text.includes("/media/public/product-images/"), file);
  }
});
