import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = path => readFileSync(resolve(root, path), "utf8");

test("minimum de pièces facultatif : colonne, contrôle SQL par produit et vue publique", () => {
  const migration = read("supabase/migrations/20261222110000_product_minimum_order_quantity.sql");
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.place_order");
  const finish = migration.indexOf("$function$;", start);
  assert.ok(start >= 0 && finish > start, "la fonction place_order est redéfinie");
  const placeOrder = migration.slice(start, finish);
  const guard = placeOrder.indexOf("for v_min in");
  const createOrder = placeOrder.toLowerCase().indexOf("insert into orders");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS minimum_order_quantity integer/);
  assert.match(migration, /minimum_order_quantity IS NULL OR minimum_order_quantity >= 1/);
  assert.match(placeOrder, /sum\(\(e\.item->>'qty'\)::bigint\) as requested_qty/);
  assert.match(placeOrder, /group by p\.id, p\.title, p\.minimum_order_quantity/);
  assert.match(placeOrder, /where p\.shop_id = p_shop/);
  assert.match(placeOrder, /requested_qty < v_min\.minimum_order_quantity/);
  assert.ok(guard >= 0 && createOrder > guard, "le contrôle doit précéder la création de la commande");
  assert.match(migration, /p\.minimum_order_quantity/);
  assert.match(migration, /ALTER VIEW public\.catalog_products SET \(security_invoker = true\)/);
});

test("le minimum est saisi, enregistré et appliqué aux ajouts panier du client", () => {
  const html = read("site/index.html");
  assert.match(html, /id="pMinQty"/);
  assert.match(html, /minOrderQty:p&&p\.minimum_order_quantity/);
  assert.match(html, /minimum_order_quantity: Number\(d\.minOrderQty\)>=1\?/);
  assert.match(html, /function cartAddWithMinimum\(/);
  assert.match(html, /alreadyInCart/);
  assert.match(html, /cartAddWithMinimum\(variants,sel\.id,q,p\.minimum_order_quantity\)/);
  assert.match(html, /vx-min-order-note/);
});
