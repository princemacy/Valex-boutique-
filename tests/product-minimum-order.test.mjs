import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = path => readFileSync(resolve(root, path), "utf8");

test("le minimum facultatif est enregistré dans products et exposé au catalogue", () => {
  const migration = read("supabase/migrations/20261222110000_product_minimum_order_quantity.sql");
  const html = read("site/index.html");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS minimum_order_quantity integer/);
  assert.match(migration, /minimum_order_quantity IS NULL OR minimum_order_quantity >= 1/);
  assert.match(migration, /p\.minimum_order_quantity/);
  assert.match(migration, /ALTER VIEW public\.catalog_products SET \(security_invoker = true\)/);
  assert.match(html, /id="pMinQty"/);
  assert.match(html, /minOrderQty:p&&p\.minimum_order_quantity/);
  assert.match(html, /d\.minOrderQty=val\('#pMinQty'\)/);
  assert.match(html, /minimum_order_quantity: Number\(d\.minOrderQty\)>=1\?/);
});

test("place_order refuse le minimum avant de créer la commande ou de réserver le stock", () => {
  const migration = read("supabase/migrations/20261222110000_product_minimum_order_quantity.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.place_order");
  const finish = migration.indexOf("$function$;", start);
  assert.ok(start >= 0 && finish > start);
  const fn = migration.slice(start, finish);
  const guard = fn.indexOf("for v_min in");
  const createOrder = fn.toLowerCase().indexOf("insert into orders");
  const stockUpdate = fn.toLowerCase().indexOf("update product_variants set stock");
  assert.match(fn, /sum\(\(line\.item->>'qty'\)::bigint\) as requested_qty/);
  assert.match(fn, /group by pr\.id, pr\.title, pr\.minimum_order_quantity/);
  assert.match(fn, /where pr\.shop_id = p_shop/);
  assert.match(fn, /requested_qty < v_min\.minimum_order_quantity/);
  assert.ok(guard >= 0 && createOrder > guard && stockUpdate > guard,
    "le minimum est vérifié avant la création de commande et la mise à jour du stock");
});

test("le minimum est visible dans le panier, contrôlé avant checkout et additionné sur plusieurs variantes", () => {
  const html = read("site/index.html");
  assert.match(html, /function cartAddWithMinimum\(/);
  assert.match(html, /alreadyInCart/);
  assert.match(html, /const available=Math.max\(0,Number\(target\.stock\)\|\|0\)-lineQty/);
  assert.match(html, /const quantity=Math.min\(desired,available\)/);
  assert.match(html, /const missing=Math.max\(0,minimum-\(alreadyInCart\+quantity\)\)/);
  assert.match(html, /cartMinimumAddMessage/);
  assert.match(html, /selectedByProduct/);
  assert.match(html, /vx-cart-minimum/);
  assert.match(html, /const minimumMiss=valid\.find/);
  assert.match(html, /minimum_order_quantity, shops\(id,name,slug,city\)/);
  assert.match(html, /minimum_order_quantity, shops\(id,name,slug,city,department/);
});
