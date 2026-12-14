import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
const block = source.slice(source.indexOf("const VIDEO_ORIGIN"), source.indexOf("export default {"));
const PATH = "11111111-1111-1111-1111-111111111111/clip.mp4";
const DATA = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

function setup(state = { exists: true }) {
  const stored = new Map(), calls = [];
  const bucket = {
    async head(k) { const v = stored.get(k); return v ? { size: v.length, httpEtag: '"x"', httpMetadata: { contentType: "video/mp4" } } : null; },
    async put(k, body) { stored.set(k, new Uint8Array(await new Response(body).arrayBuffer())); },
    async get(k, o) { const v = stored.get(k); return { body: o ? v.slice(o.range.offset, o.range.offset + o.range.length) : v }; },
    async delete(k) { stored.delete(k); },
  };
  const fakeFetch = async (_url, init = {}) => {
    calls.push(init.method || "GET");
    if (!state.exists) return new Response("", { status: 400 });
    return new Response(init.method === "HEAD" ? null : DATA, { headers: { "content-type": "video/mp4", "content-length": "10" } });
  };
  const handler = new Function("SB", "fetch", block + "; return productVideo;")("https://example.supabase.co", fakeFetch);
  const get = (headers = {}, path = PATH) => {
    const url = new URL("https://valexboutique.store/media/video/" + path);
    return handler(new Request(url, { headers }), { MEDIA_BUCKET: bucket }, url);
  };
  return { get, stored, calls, state };
}

test("la vidéo est copiée une seule fois dans R2", async () => {
  const s = setup();
  assert.equal((await s.get()).status, 200);
  assert.equal((await s.get()).status, 200);
  assert.equal(s.calls.filter((m) => m === "GET").length, 1);
});

test("la lecture par morceaux renvoie 206", async () => {
  const s = setup();
  const res = await s.get({ range: "bytes=2-5" });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get("content-range"), "bytes 2-5/10");
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [2, 3, 4, 5]);
  assert.equal((await s.get({ range: "bytes=50-" })).status, 416);
});

test("une vidéo retirée de Supabase est aussi retirée de R2", async () => {
  const s = setup();
  await s.get();
  s.state.exists = false;
  assert.equal((await s.get()).status, 404);
  assert.equal(s.stored.size, 0);
});

test("un chemin suspect est refusé", async () => {
  const s = setup();
  assert.equal((await s.get({}, "abc/clip.mp4")).status, 404);
  assert.equal(s.calls.length, 0);
});
