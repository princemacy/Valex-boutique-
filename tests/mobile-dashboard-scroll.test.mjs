import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../site/partner-dashboard.css", import.meta.url), "utf8");

test("seller and partner navigation panels remain independently scrollable on mobile", () => {
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*height:\s*100vh;\s*height:\s*100dvh/s);
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*overscroll-behavior-y:\s*contain/s);
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*-webkit-overflow-scrolling:\s*touch/s);
  assert.match(css, /\.nav\s*>\s*\*,\s*\.partner-drawer\s*>\s*\*\s*\{[^}]*flex:\s*0\s+0\s+auto/s);
});
