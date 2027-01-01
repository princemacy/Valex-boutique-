import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  KNOWN_KINDS,
  effective,
  rowsFor,
  toggle,
  validateToggle,
} from "../site/notification-prefs-core.mjs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("les préférences email ont un défaut actif et peuvent être coupées indépendamment", () => {
  const initial = new Map();
  assert.deepEqual(
    (({inApp, push, email}) => ({inApp, push, email}))(effective(initial, "product_price_drop")),
    { inApp: true, push: true, email: true },
  );

  const changed = toggle(initial, "product_price_drop", "email", false);
  assert.equal(effective(changed, "product_price_drop").email, false);
  assert.equal(effective(changed, "product_price_drop").inApp, true);
  assert.equal(effective(changed, "product_price_drop").push, true);
  assert.equal(effective(changed, "product_trending").email, true);
  assert.equal(validateToggle({kind:"product_trending",field:"email"}).ok, true);
});

test("les réglages exposent séparément les alertes récurrentes et les premières étapes", () => {
  const kinds = new Set(KNOWN_KINDS.map((row) => row.kind));
  for (const kind of [
    "product_price_drop",
    "product_back_in_stock",
    "product_trending",
    "order_first_purchase",
    "order_first_received",
    "order_first_sale",
    "product_first_published",
  ]) assert.ok(kinds.has(kind), "préférence absente : " + kind);

  const rows = rowsFor(new Map());
  const priceRow = rows.find((row) => row.kind === "product_price_drop");
  assert.equal(priceRow.email, true);
  assert.equal(rows[0].email, true);
});

test("l'interface propose trois canaux et transmet le choix email au serveur", () => {
  const html = read("site/index.html");
  const prefs = read("site/notification-prefs.js");
  const push = read("site/push-core.mjs");
  assert.match(html, /npfCheck\(global\.kind,'email',global\.email,'Email'\)/);
  assert.match(html, /npfCheck\(row\.kind,'email',row\.email,'Email'\)/);
  assert.match(read("site/modules-tardifs.js"), /notification-prefs\.js\?v=20261219-email-preferences1/);
  assert.match(prefs, /p_email: Boolean\(email\)/);
  assert.match(push, /email: row\.email_enabled !== false/);
});
