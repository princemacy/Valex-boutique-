import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";

class MemoryStorage {
  #values = new Map();
  getItem(key) { return this.#values.has(key) ? this.#values.get(key) : null; }
  setItem(key, value) { this.#values.set(key, String(value)); }
  removeItem(key) { this.#values.delete(key); }
}

test("un achat publicitaire réutilise la même clé après une réponse réseau incertaine", async () => {
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.localStorage;
  const previousCrypto = globalThis.crypto;
  const storage = new MemoryStorage();
  const calls = [];

  if (!globalThis.crypto) globalThis.crypto = webcrypto;
  globalThis.localStorage = storage;
  globalThis.window = {
    sb: {
      rpc: async (name, params) => {
        assert.equal(name, "ad_purchase");
        calls.push(params);
        if (calls.length === 1) {
          // Le serveur a pu traiter l'opération, mais le navigateur n'a pas reçu la réponse.
          return { data: null, error: { message: "network_unavailable" } };
        }
        return { data: "campaign-" + calls.length, error: null };
      },
    },
  };

  try {
    const input = {
      shopId: "123e4567-e89b-42d3-a456-426614174000",
      tier: "standard",
      hours: 1,
      title: "Campagne de test",
      targetUrl: "/boutique/test",
      imagePath: "product-images/upload-1.jpg",
      idempotencyScope: "same-form-and-selected-file",
    };

    const firstModule = await import("../site/ads.js?ad-payment-first");
    await assert.rejects(firstModule.createPayment(input), /network_unavailable/);

    // Une nouvelle instance du module simule le rechargement de la page.
    const reloadedModule = await import("../site/ads.js?ad-payment-reload");
    const retryInput = { ...input, imagePath: "product-images/upload-2.jpg" };
    const result = await reloadedModule.createPayment(retryInput);
    assert.equal(result.status, "paid");
    assert.equal(calls[0].p_idempotency_key, calls[1].p_idempotency_key);
    assert.equal(storage.getItem("valex_ad_wallet_pending_v1"), null);

    await reloadedModule.createPayment(retryInput);
    assert.notEqual(calls[1].p_idempotency_key, calls[2].p_idempotency_key);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previousStorage;
    if (previousCrypto === undefined) delete globalThis.crypto;
    else globalThis.crypto = previousCrypto;
  }
});

test("le bouton de réservation publicitaire verrouille la soumission avant confirmation", () => {
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  assert.match(html, /let adPurchaseInFlight=false;/);
  assert.match(html, /if\(adPurchaseInFlight\)return;/);
  assert.match(html, /busy\(adButton,true,'Préparation…'\);/);
  assert.match(html, /if\(adButton\.isConnected\)busy\(adButton,false\);/);
});
