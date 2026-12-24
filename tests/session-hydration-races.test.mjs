import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

test("une ancienne hydratation ne peut pas écraser le compte connecté ensuite", async () => {
  const start = html.indexOf("let sessionRevision=0;");
  const end = html.indexOf("/* Contexte temporaire d’une boutique partenaire", start);
  assert.ok(start >= 0 && end > start, "bloc de chargement de session trouvé");
  const source = html.slice(start, end);
  const delayed = { profile: deferred(), shop: deferred() };
  let activeUserId = "user-a";
  let getSessionCalls = 0;

  const sb = {
    auth: {
      getSession: async () => {
        getSessionCalls += 1;
        return { data: { session: { user: { id: activeUserId } } }, error: null };
      }
    },
    from: (table) => {
      let userId = null;
      const query = {
        select() { return this; },
        eq(_column, value) { userId = value; return this; },
        maybeSingle() {
          if (userId === "user-a") return delayed[table === "profiles" ? "profile" : "shop"].promise;
          if (table === "profiles") return Promise.resolve({ data: { id: "user-b", first_name: "Compte B" }, error: null });
          return Promise.resolve({ data: { id: "shop-b", owner_id: "user-b" }, error: null });
        }
      };
      return query;
    },
    rpc: async () => ({ data: null, error: null })
  };
  const state = { user: null, profile: null, shop: null, partnerContext: null };
  const storage = { getItem: () => null, removeItem: () => {} };
  const factory = new Function("sb", "S", "sessionStorage", "moderatePendingShopMedia", "hydrateStagedMediaPreviews",
    source + "; return { loadSession, invalidateSessionHydration };");
  const { loadSession, invalidateSessionHydration } = factory(sb, state, storage, () => {}, async () => {});

  const oldLoad = loadSession();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(state.user.id, "user-a", "la première session doit avoir commencé son hydratation");
  assert.equal(getSessionCalls, 1);

  activeUserId = "user-b";
  invalidateSessionHydration();
  await loadSession();
  assert.equal(state.user.id, "user-b");
  assert.equal(state.profile.first_name, "Compte B");
  assert.equal(state.shop.owner_id, "user-b");
  assert.equal(getSessionCalls, 2, "l'invalidation doit lancer une nouvelle lecture de session");

  delayed.profile.resolve({ data: { id: "user-a", first_name: "Ancien compte A" }, error: null });
  delayed.shop.resolve({ data: { id: "shop-a", owner_id: "user-a" }, error: null });
  await oldLoad;

  assert.equal(state.user.id, "user-b");
  assert.equal(state.profile.first_name, "Compte B");
  assert.equal(state.shop.owner_id, "user-b");
});

test("le changement d'authentification invalide immédiatement les anciennes données de compte", () => {
  assert.match(html, /sb\.auth\.onAuthStateChange\(\(ev,session\)=>\{/);
  assert.match(html, /const authRevision=invalidateSessionHydration\(\)/);
  assert.match(html, /ev==='SIGNED_OUT'\|\|\(nextUserId&&previousUserId!==nextUserId\)/);
  assert.match(html, /S\.user=null; S\.profile=null; S\.shop=null; S\.partnerContext=null/);
  assert.match(html, /if\(authRevision!==sessionRevision\)return/);
  assert.match(html, /if\(sessionInFlight&&sessionInFlight\.revision===revision\)return sessionInFlight\.promise/);
});
