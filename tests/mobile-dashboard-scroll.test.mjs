import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../site/partner-dashboard.css", import.meta.url), "utf8");

test("seller and partner navigation panels remain independently scrollable on mobile", () => {
  const accountNav = css.match(/\.nav\s*\{[^}]*\}/s)?.[0] || "";
  const partnerDrawer = css.match(/\.partner-drawer\s*\{[^}]*\}/s)?.[0] || "";
  assert.match(accountNav, /overflow-y:\s*auto/);
  assert.match(accountNav, /height:\s*100vh;\s*height:\s*100dvh/);
  assert.match(accountNav, /overscroll-behavior-y:\s*contain/);
  assert.match(accountNav, /-webkit-overflow-scrolling:\s*touch/);
  assert.match(partnerDrawer, /overflow-y:\s*auto/);
  assert.match(css, /\.partner-drawer\s*\{[^}]*height:\s*calc\(100vh\s*-\s*20px\);\s*height:\s*calc\(100dvh\s*-\s*20px\)/s);
  assert.match(partnerDrawer, /overscroll-behavior:\s*contain/);
  assert.match(partnerDrawer, /-webkit-overflow-scrolling:\s*touch/);
  assert.match(css, /\.nav\s*>\s*\*,\s*\.partner-drawer\s*>\s*\*\s*\{[^}]*flex:\s*0\s+0\s+auto/s);
});
