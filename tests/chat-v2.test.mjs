import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("VAlex Chat v2 is loaded only in the main SPA shell", () => {
  const worker = read("site/_worker.js");
  assert.match(worker, /id\\s*=\\s*["']view["']/);
  assert.ok(worker.includes("/chat-v2.js?v=20261215-1"));
  assert.ok(worker.includes("/chat-v2.css?v=20261215-1"));
  assert.ok(worker.includes('.on("head"'));
  assert.ok(worker.includes('.on("body"'));
});

test("VAlex Chat v2 uses the authenticated chat API and protected media buckets", () => {
  const app = read("site/chat-v2.js");
  assert.ok(app.includes('client().auth.getUser()'));
  for (const rpc of [
    "chat_inbox", "chat_search_users", "chat_start_direct", "chat_start_shop",
    "chat_create_group", "chat_accept", "chat_mark_read", "chat_mark_delivered",
    "chat_receipts", "chat_last_seen", "chat_status_feed", "chat_status_list",
  ]) assert.ok(app.includes('"' + rpc + '"'), "RPC missing: " + rpc);
  assert.ok(app.includes('.from("chat-media")'));
  assert.ok(app.includes('.from("chat-status")'));
  assert.ok(app.includes("createSignedUrl"));
  assert.ok(app.includes("25000"));
  assert.ok(!app.includes("SUPABASE_SERVICE_ROLE_KEY"));
  assert.ok(!app.includes("message-attachments"));
});

test("the PWA precaches the new assets and invalidates the previous shell cache", () => {
  const sw = read("site/sw.js");
  assert.ok(sw.includes('const CACHE = "valex-static-v53"'));
  assert.ok(sw.includes('"/chat-v2.js?v=20261215-1"'));
  assert.ok(sw.includes('"/chat-v2.css?v=20261215-1"'));
});

test("the Chat v2 view has mobile layouts for messages and attachments", () => {
  const css = read("site/chat-v2.css");
  assert.ok(css.includes(".vxchat-thread"));
  assert.ok(css.includes(".vxchat-messages"));
  assert.ok(css.includes(".vxchat-composer"));
  assert.ok(css.includes("env(safe-area-inset-bottom"));
  assert.ok(css.includes("@media(min-width:700px)"));
});

test("the original order-related messaging remains a separate feature", () => {
  const html = read("site/index.html");
  const app = read("site/chat-v2.js");
  assert.ok(html.includes("open_conversation"));
  assert.ok(html.includes("message-attachments"));
  assert.ok(html.includes("'messages':()=>{sessionStorage.setItem('valex_inb','msg');return V.inbox(a);}"));
  assert.ok(app.includes('const CHAT_BUCKET = "chat-media"'));
  assert.ok(!app.includes("open_conversation"));
});
