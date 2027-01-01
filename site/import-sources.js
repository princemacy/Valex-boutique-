// VAlex - lien d'achat du fournisseur dans l'espace vendeur.
//
// Le lien vient de `my_import_sources`, qui ne répond qu'au propriétaire de la
// boutique. Un acheteur ou un partenaire ne reçoit rien, donc ne voit rien.
const TTL = 60000;
let cache = null;
let cachedFor = "";
let cachedAt = 0;

export function routeKind(hash) {
  const [name, id] = String(hash || "").replace(/^#\//, "").split("?")[0].split("/");
  if (name === "commandes") return { kind: "orders" };
  if (name !== "produits") return null;
  if (!id) return { kind: "products" };
  return id === "nouveau" ? null : { kind: "product", id };
}

export function safeUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.href : null;
  } catch (_) {
    return null;
  }
}

export function sourceText(source, qty = 0) {
  const price = Number(source?.purchase_price_usd_cents) || 0;
  return [
    qty > 0 ? `Quantité commandée : ${qty}` : "",
    source?.source_variant || "",
    price ? `${(price / 100).toFixed(2)} $ l’unité vendue` : "",
    source?.source_seller || "",
  ].filter(Boolean).join(" · ");
}

export function buyBlock(doc, source, title = "", qty = 0) {
  const href = safeUrl(source?.source_url);
  if (!href) return null;
  const box = doc.createElement("div");
  box.className = "import-source";
  box.style.cssText = "margin-top:8px;padding:10px 12px;border:1px solid var(--line,#ddd);border-radius:12px";
  if (title) {
    const name = doc.createElement("strong");
    name.textContent = title;
    box.appendChild(name);
  }
  const info = doc.createElement("p");
  info.className = "t-small";
  info.style.margin = "2px 0 8px";
  info.textContent = sourceText(source, qty);
  box.appendChild(info);
  const link = doc.createElement("a");
  link.className = "btn btn--sm";
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "Acheter chez le fournisseur";
  box.appendChild(link);
  return box;
}

async function sources() {
  const sb = window.sb;
  const { data: auth } = await sb.auth.getSession();
  const user = auth?.session?.user?.id || "";
  if (!user) return new Map();
  if (cache && cachedFor === user && Date.now() - cachedAt < TTL) return cache;
  const { data, error } = await sb.rpc("my_import_sources");
  if (error) return new Map();
  cache = new Map((data || []).map((row) => [row.product_id, row]));
  cachedFor = user;
  cachedAt = Date.now();
  return cache;
}

async function decorate() {
  const route = routeKind(location.hash);
  if (!route || !window.sb) return;
  const view = document.getElementById("view");
  const ready = view?.querySelector(
    route.kind === "orders" ? ".ocard:not([data-src])" : route.kind === "products" ? ".pitem[data-id]:not([data-src])" : "#pub",
  );
  if (!ready || (route.kind === "product" && view.querySelector(".import-source"))) return;
  const map = await sources();
  if (!map.size) return;

  if (route.kind === "products") {
    // Chaque ligne est déjà un bouton : le lien se place juste dessous.
    for (const row of view.querySelectorAll(".pitem[data-id]:not([data-src])")) {
      row.dataset.src = "1";
      const block = map.has(row.dataset.id) && buyBlock(document, map.get(row.dataset.id));
      if (block) row.insertAdjacentElement("afterend", block);
    }
    return;
  }
  if (route.kind === "product") {
    const block = map.has(route.id) && buyBlock(document, map.get(route.id), "Lien d’achat (visible par vous seulement)");
    if (block && !view.querySelector(".import-source")) view.querySelector(".phead")?.insertAdjacentElement("afterend", block);
    return;
  }

  const cards = [...view.querySelectorAll(".ocard:not([data-src])")];
  const byOrder = new Map();
  for (const card of cards) {
    card.dataset.src = "1";
    const id = card.querySelector("[data-o]")?.dataset.o || card.querySelector("[data-chato]")?.dataset.chato;
    if (id) byOrder.set(id, card);
  }
  if (!byOrder.size) return;
  const { data, error } = await window.sb.from("order_items")
    .select("order_id,product_id,title,qty").in("order_id", [...byOrder.keys()]);
  if (error) {
    for (const card of cards) delete card.dataset.src;
    return;
  }
  for (const item of data || []) {
    const block = map.has(item.product_id) && buyBlock(document, map.get(item.product_id), item.title, item.qty);
    if (block) byOrder.get(item.order_id)?.querySelector(".card__b")?.appendChild(block);
  }
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  let timer = 0;
  const plan = () => {
    clearTimeout(timer);
    timer = setTimeout(() => decorate().catch(() => {}), 80);
  };
  const start = () => {
    const view = document.getElementById("view");
    if (view) new MutationObserver(plan).observe(view, { childList: true, subtree: true });
    plan();
  };
  window.addEventListener("hashchange", plan);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
}
