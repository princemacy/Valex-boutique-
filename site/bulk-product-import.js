/* VAlex — importation sécurisée de 1 à 5 produits par boutique.
   Les écritures utilisent exclusivement la session Supabase du vendeur connecté.
   Les images passent par media-staging et la modération IA existante. */
(() => {
  "use strict";
  const ROOT = () => document.getElementById("view");
  const DB = () => window.sb || null;
  const ROUTE = "#/produits?bulk=1";
  const MAX_BATCH = 5, MAX_IMAGES = 8, MAX_IMAGE_BYTES = 3 * 1024 * 1024;
  const CONDITIONS = ["Neuf avec étiquette", "Neuf sans étiquette", "Comme neuf", "Très bon état", "Bon état", "Usé"];
  const $ = (selector, root) => (root || ROOT())?.querySelector(selector) || null;
  const esc = (value) => String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
  const hash = () => String(location.hash || "");
  const isBulkRoute = () => hash().split("?")[0] === "#/produits" && new URLSearchParams(hash().split("?")[1] || "").get("bulk") === "1";
  const isProductsRoute = () => hash().split("?")[0] === "#/produits" && !isBulkRoute();
  const waitForClient = async () => {
    for (let attempt = 0; attempt < 60; attempt++) {
      const client = DB();
      if (client?.auth?.getUser) return client;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return null;
  };
  const uuid = () => {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID().replace(/-/g, "");
    const bytes = new Uint8Array(16); window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (x) => x.toString(16).padStart(2, "0")).join("");
  };
  const toast = (message, kind) => { if (typeof window.toast === "function") window.toast(message, kind || "info"); };

  function addStyle() {
    if ($("#vbulk-style", document)) return;
    const style = document.createElement("style");
    style.id = "vbulk-style";
    style.textContent = [
      ".vbulk{max-width:780px;margin:0 auto;padding:16px;color:var(--ink,#202938)}",
      ".vbulk h1{font-size:22px;margin:0 0 6px}.vbulk .muted{color:var(--ink-3,#687385);font-size:13px;line-height:1.55}",
      ".vbulk-card{border:1px solid var(--line,#e3e8ef);background:var(--card,#fff);border-radius:14px;padding:15px;margin:14px 0}",
      ".vbulk label{display:block;font-size:13px;font-weight:700;margin:12px 0 6px}",
      ".vbulk input,.vbulk select,.vbulk textarea{box-sizing:border-box;width:100%;padding:11px 12px;border:1px solid var(--line,#ccd5e1);border-radius:10px;background:#fff;color:#202938;font:inherit;font-size:15px}",
      ".vbulk textarea{min-height:220px;font:12px/1.5 ui-monospace,monospace}",
      ".vbulk .vbulk-actions{display:flex;gap:8px;flex-wrap:wrap;margin:16px 0}",
      ".vbulk .vbulk-btn{border:0;border-radius:10px;padding:12px 16px;background:#ff6a00;color:white;font-weight:700;cursor:pointer}",
      ".vbulk .vbulk-btn.secondary{background:#eef1f5;color:#202938}.vbulk .vbulk-btn:disabled{opacity:.5;cursor:wait}",
      ".vbulk .vbulk-error{background:#fff0ef;color:#922b25;border:1px solid #f1c6c2;border-radius:10px;padding:12px}",
      ".vbulk .vbulk-ok{background:#effaf3;color:#17663b;border:1px solid #bfe6ce;border-radius:10px;padding:12px}",
      ".vbulk .vbulk-item{padding:10px;border-bottom:1px solid var(--line,#e3e8ef)}.vbulk .vbulk-item:last-child{border-bottom:0}",
      ".vbulk .vbulk-status{font-size:13px;font-weight:700}.vbulk .vbulk-status.published{color:#17663b}.vbulk .vbulk-status.draft{color:#a15a00}",
      ".vbulk .vbulk-link{display:inline-flex;align-items:center;gap:8px;padding:10px 13px;border:1px solid var(--line,#e3e8ef);border-radius:11px;color:inherit;text-decoration:none;background:#fff;font-weight:700}",
      "@media(max-width:520px){.vbulk{padding:12px}}"
    ].join("");
    document.head.appendChild(style);
  }

  function renderShell(root) {
    root.replaceChildren();
    const wrap = document.createElement("section");
    wrap.className = "vbulk";
    wrap.innerHTML =
      '<h1>Importer plusieurs produits</h1>' +
      '<p class="muted">Importez jusqu’à cinq fiches dans votre propre boutique. Chaque produit est d’abord créé en brouillon. Les images sont téléversées dans le stockage privé, contrôlées par la modération IA, puis la fiche ne passe en ligne que si toutes les vérifications réussissent.</p>' +
      '<p><a class="vbulk-link" href="#/produits">← Retour aux produits</a></p>' +
      '<div id="vbulk-auth" class="vbulk-card"><p>Vérification de votre session VAlex…</p></div>' +
      '<div id="vbulk-form" hidden>' +
        '<div class="vbulk-card"><label for="vbulk-shop">Boutique à utiliser</label><select id="vbulk-shop"></select><p id="vbulk-shop-hint" class="muted"></p></div>' +
        '<div class="vbulk-card">' +
          '<label for="vbulk-json">Fiches produits (format JSON)</label><textarea id="vbulk-json" spellcheck="false" autocapitalize="off"></textarea>' +
          '<p class="muted">Chaque fiche doit contenir : title, description (en kreyòl haïtien), category_slug, price_gds, stock, image_prefix. Le prix saisi est le prix de vente final en gourdes, pas le prix fournisseur.</p>' +
          '<label for="vbulk-images">Photos réelles des modèles exacts</label><input id="vbulk-images" type="file" accept="image/jpeg,image/png,image/webp" multiple>' +
          '<p class="muted">Nommez la photo principale avec image_prefix, par exemple fnirsi-lpm-10a.jpg. Les autres peuvent être fnirsi-lpm-10a-2.jpg, -3.jpg, etc. Une photo réelle du modèle exact est obligatoire.</p>' +
          '<div class="vbulk-actions"><button type="button" class="vbulk-btn secondary" id="vbulk-example">Charger l’exemple vide</button><button type="button" class="vbulk-btn" id="vbulk-run">Vérifier et publier</button></div>' +
          '<p class="muted">Aucun achat n’est effectué. L’importateur ne modifie ni les commissions, ni les frais de boutique, ni les paramètres de paiement.</p>' +
        '</div><div id="vbulk-results" class="vbulk-card" hidden aria-live="polite"></div>' +
      '</div>';
    root.appendChild(wrap);
    return wrap;
  }

  function exampleJson() {
    return JSON.stringify([{
      title: "Nom exact du produit et du modèle",
      description: "Mete yon deskripsyon klè an kreyòl ayisyen. Bay modèl egzak la, karakteristik ki konfime yo, sa ki nan bwat la ak limit konpatibilite yo.",
      category_slug: "tech-accessoires",
      condition: "Neuf sans étiquette",
      price_gds: 0,
      stock: 1,
      minimum_order_quantity: 1,
      sell_unit: "piece",
      image_prefix: "nom-modele-exact"
    }], null, 2);
  }

  function validateBatch(raw, categories) {
    let items;
    try { items = JSON.parse(raw); } catch (_) { throw new Error("Le JSON des produits n’est pas valide."); }
    if (!Array.isArray(items) || items.length < 1 || items.length > MAX_BATCH) throw new Error("Importez entre 1 et " + MAX_BATCH + " produits par lot.");
    const bySlug = new Map(categories.map((c) => [c.slug, c])), seen = new Set();
    return items.map((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("La fiche " + (index + 1) + " n’est pas un objet valide.");
      const title = String(item.title || "").trim(), description = String(item.description || "").trim();
      const category = bySlug.get(String(item.category_slug || "").trim());
      const price = Number(item.price_gds), stock = Number(item.stock);
      const minimum = item.minimum_order_quantity == null ? 1 : Number(item.minimum_order_quantity);
      const unit = String(item.sell_unit || "piece"), prefix = String(item.image_prefix || "").trim().toLowerCase();
      const condition = String(item.condition || "Neuf sans étiquette");
      if (title.length < 2 || title.length > 100) throw new Error("Nom invalide pour la fiche " + (index + 1) + ".");
      if (description.length < 20 || description.length > 2000) throw new Error("La description de « " + title + " » doit contenir entre 20 et 2 000 caractères en kreyòl.");
      if (!category || !category.is_active || !(category.product_types || []).includes("physical")) throw new Error("Catégorie physique indisponible pour « " + title + " ».");
      if (!Number.isFinite(price) || price <= 0 || price > 100000000) throw new Error("Le prix de vente en GDS doit être positif pour « " + title + " ».");
      if (!Number.isInteger(stock) || stock < 1 || stock > 1000000) throw new Error("Le stock de « " + title + " » doit être un entier positif.");
      if (!Number.isInteger(minimum) || minimum < 1 || minimum > stock) throw new Error("Le minimum de commande de « " + title + " » dépasse le stock.");
      if (!(category.sale_units || []).includes(unit)) throw new Error("L’unité « " + unit + " » n’est pas autorisée pour la catégorie de « " + title + " ».");
      if (!CONDITIONS.includes(condition)) throw new Error("État du produit invalide pour « " + title + " ».");
      if (!/^[a-z0-9][a-z0-9_-]{2,60}$/.test(prefix)) throw new Error("image_prefix invalide pour « " + title + " ».");
      const key = title.toLocaleLowerCase("fr");
      if (seen.has(key)) throw new Error("Le lot contient deux fois le même titre : « " + title + " ».");
      seen.add(key);
      return { title, description, category, category_id: category.id, condition,
        price_cents: Math.round(price * 100), stock, minimum, unit, prefix,
        units_per_pack: unit === "paire" ? 2 : null };
    });
  }

  function matchImageFiles(files, prefix) {
    const re = new RegExp("^" + prefix + "(?:-([2-8]))?\\.(?:jpe?g|png|webp)$", "i");
    return Array.from(files || []).filter((file) => re.test(file.name))
      .sort((a, b) => {
        const ai = Number((a.name.match(/-(\d+)\./) || [])[1] || 1);
        const bi = Number((b.name.match(/-(\d+)\./) || [])[1] || 1);
        return ai - bi;
      }).slice(0, MAX_IMAGES);
  }

  async function compressImage(file) {
    if (!file || !/^image\/(?:jpeg|png|webp)$/i.test(file.type) || file.size <= 0) throw new Error("Format de photo non accepté : utilisez JPEG, PNG ou WebP.");
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const scale = Math.min(1, 1100 / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Impossible de préparer la photo.");
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise((resolve, reject) => canvas.toBlob((value) =>
        value ? resolve(value) : reject(new Error("Compression de la photo impossible.")), "image/jpeg", 0.78));
      if (!blob || blob.size <= 0 || blob.size > MAX_IMAGE_BYTES) throw new Error("La photo compressée dépasse la limite de 3 Mo.");
      return { blob, width, height };
    } finally { if (bitmap) bitmap.close(); }
  }

  function sha256(blob) {
    return blob.arrayBuffer().then((bytes) => crypto.subtle.digest("SHA-256", bytes)).then((hashBytes) =>
      Array.from(new Uint8Array(hashBytes), (value) => value.toString(16).padStart(2, "0")).join(""));
  }

  async function uploadModeratedImage(db, user, shop, productId, file) {
    const prepared = await compressImage(file), digest = await sha256(prepared.blob);
    const path = user.id + "/" + uuid() + ".jpg";
    const { data: claimId, error: claimError } = await db.rpc("storage_claim", {
      p_shop: shop.id, p_product: productId, p_bucket: "media-staging",
      p_path: path, p_mime: "image/jpeg", p_bytes: prepared.blob.size,
      p_sha256: digest, p_width: prepared.width, p_height: prepared.height, p_duration_seconds: null
    });
    if (claimError || !claimId) throw new Error("Réservation du stockage refusée : " + (claimError?.message || "aucun identifiant média."));
    let uploaded = false;
    try {
      const { error: uploadError } = await db.storage.from("media-staging").upload(path, prepared.blob, {
        contentType: "image/jpeg", cacheControl: "31536000", upsert: false
      });
      if (uploadError) throw uploadError;
      uploaded = true;
      const { error: attachError } = await db.rpc("storage_attach_product", { p_asset: claimId, p_product: productId });
      if (attachError) throw attachError;
      const { error: targetError } = await db.rpc("storage_set_publish_bucket", { p_asset: claimId, p_bucket: "product-images" });
      if (targetError) throw targetError;
      const { data: moderation, error: moderationError } = await db.functions.invoke("valex-auto-moderate", { body: { assetId: claimId } });
      if (moderationError) throw moderationError;
      if (moderation?.status !== "published" || moderation?.published !== true) {
        return { approved: false, assetId: claimId, path, status: moderation?.status || "quarantined",
          reason: moderation?.reason || moderation?.code || "La photo n’a pas reçu l’approbation automatique." };
      }
      return { approved: true, assetId: claimId, path };
    } catch (error) {
      if (uploaded) await db.storage.from("media-staging").remove([path]).catch(() => {});
      await db.rpc("storage_release", {
        p_asset: claimId, p_reason: "Import par lot interrompu avant la modération.", p_status: "deleted"
      }).catch(() => {});
      throw error;
    }
  }

  async function importOne(db, user, shop, product) {
    const { data: duplicate, error: duplicateError } = await db.from("products")
      .select("id,title,status").eq("shop_id", shop.id).eq("title", product.title).limit(1);
    if (duplicateError) throw duplicateError;
    if (duplicate?.length) return { title: product.title, status: "skipped", reason: "Une fiche portant déjà ce titre existe dans cette boutique." };

    const { data: inserted, error: insertError } = await db.from("products").insert({
      shop_id: shop.id, category_id: product.category_id, declared_category_id: product.category_id,
      title: product.title, description: product.description, condition: product.condition,
      search_tags: [product.title, product.category.label].map((x) => x.slice(0, 48)),
      status: "draft", published_at: null, has_variants: false,
      base_price_cents: product.price_cents, pay_mode: null, cod_ok: false, ship_mode: null, ship_fee_cents: null,
      sell_unit: product.unit, units_per_pack: product.units_per_pack,
      minimum_order_quantity: product.minimum, piece_mode: "single", included_pieces: [],
      delivery_scope: "all", delivery_departments: [], product_type: "physical"
    }).select("id").single();
    if (insertError || !inserted?.id) throw insertError || new Error("La fiche brouillon n’a pas été créée.");
    const productId = inserted.id;

    const { data: variants, error: variantError } = await db.from("product_variants").select("id").eq("product_id", productId);
    if (variantError) throw variantError;
    if (variants?.length > 1) throw new Error("Plusieurs variantes inattendues ont été créées; la fiche reste en brouillon.");
    if (variants?.length === 1) {
      const { error } = await db.from("product_variants").update({
        price_cents: product.price_cents, stock: product.stock, is_default: true, position: 0
      }).eq("id", variants[0].id);
      if (error) throw error;
    } else {
      const { error } = await db.from("product_variants").insert({
        product_id: productId, price_cents: product.price_cents, stock: product.stock, is_default: true, position: 0
      });
      if (error) throw error;
    }

    if (!product.files.length) throw new Error("Aucune image trouvée pour le préfixe « " + product.prefix + " ».");
    for (let index = 0; index < product.files.length; index++) {
      const media = await uploadModeratedImage(db, user, shop, productId, product.files[index]);
      if (!media.approved) return {
        title: product.title, status: "draft", productId,
        reason: "Photo " + (index + 1) + " non approuvée (" + media.status + ") : " + media.reason
      };
      const { error: imageError } = await db.from("product_images").insert({
        product_id: productId, storage_path: media.path, position: index,
        is_primary: index === 0, color: null, variant_id: null
      });
      if (imageError) throw imageError;
    }

    const { error: publishError } = await db.from("products").update({
      status: "published", published_at: new Date().toISOString()
    }).eq("id", productId).eq("shop_id", shop.id).eq("status", "draft");
    if (publishError) return {
      title: product.title, status: "draft", productId,
      reason: "Images approuvées, mais la validation finale de la boutique a refusé la publication : " + publishError.message
    };
    return { title: product.title, status: "published", productId };
  }

  async function getOwnedShops(db, user) {
    const { data, error } = await db.from("shops")
      .select("id,name,slug,status,is_active,owner_id")
      .eq("owner_id", user.id).eq("status", "approved").eq("is_active", true)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function setupForm(host) {
    const db = DB(), authBox = $("#vbulk-auth", host), form = $("#vbulk-form", host);
    if (!db?.auth?.getUser) {
      authBox.className = "vbulk-card vbulk-error";
      authBox.textContent = "Le service de connexion VAlex n’est pas prêt. Rechargez la page.";
      return;
    }
    const { data: authData, error: authError } = await db.auth.getUser(), user = authData?.user;
    if (authError || !user) {
      authBox.innerHTML = '<p>Connectez-vous au compte vendeur concerné pour importer sous la bonne boutique.</p><a class="vbulk-link" href="#/compte">Ouvrir mon compte VAlex</a>';
      return;
    }
    let shops;
    try { shops = await getOwnedShops(db, user); }
    catch (error) {
      authBox.className = "vbulk-card vbulk-error";
      authBox.textContent = "Impossible de vérifier les boutiques de ce compte : " + String(error.message || error);
      return;
    }
    if (!shops.length) {
      authBox.className = "vbulk-card vbulk-error";
      authBox.textContent = "Ce compte ne possède aucune boutique approuvée et active. Aucun produit ne sera créé.";
      return;
    }
    authBox.hidden = true; form.hidden = false;
    const shopSelect = $("#vbulk-shop", host);
    shopSelect.innerHTML = shops.map((shop) => '<option value="' + esc(shop.id) + '">' + esc(shop.name) + "</option>").join("");
    $("#vbulk-shop-hint", host).textContent = "L’importation est limitée aux boutiques dont ce compte est réellement propriétaire.";
    $("#vbulk-json", host).value = exampleJson();
    $("#vbulk-example", host).addEventListener("click", () => { $("#vbulk-json", host).value = exampleJson(); });

    $("#vbulk-run", host).addEventListener("click", async () => {
      const button = $("#vbulk-run", host), resultBox = $("#vbulk-results", host);
      if (button.disabled) return;
      button.disabled = true; resultBox.hidden = false; resultBox.className = "vbulk-card"; resultBox.textContent = "Vérification du lot…";
      try {
        const shop = shops.find((item) => item.id === shopSelect.value);
        if (!shop || shop.owner_id !== user.id || shop.status !== "approved" || shop.is_active !== true) {
          throw new Error("La boutique sélectionnée n’appartient pas à cette session ou n’est pas active.");
        }
        const { data: missing, error: missingError } = await db.rpc("shop_missing", { s: shop.id });
        if (missingError) throw new Error("Configuration de la boutique incomplète : " + missingError.message);
        if (Array.isArray(missing) && missing.length) throw new Error("Terminez la configuration de la boutique : " + missing.join(", "));
        const { data: delivery, error: deliveryError } = await db.from("shop_delivery")
          .select("mode,fee_cents,dept_fees").eq("shop_id", shop.id).maybeSingle();
        if (deliveryError) throw deliveryError;
        const categoriesResult = await db.from("categories")
          .select("id,slug,label,is_active,product_types,sale_units").eq("is_active", true);
        if (categoriesResult.error) throw categoriesResult.error;
        const items = validateBatch($("#vbulk-json", host).value, categoriesResult.data || []);
        const files = Array.from($("#vbulk-images", host).files || []);
        if (!files.length) throw new Error("Sélectionnez les photos des modèles exacts à publier.");
        items.forEach((product) => {
          product.files = matchImageFiles(files, product.prefix);
          if (!product.files.length) throw new Error("Photo manquante pour « " + product.title + " ». Fichier attendu : " + product.prefix + ".jpg ou " + product.prefix + "-2.jpg.");
          if (delivery?.mode === "separate" && !Object.keys(delivery.dept_fees || {}).length && Number(delivery.fee_cents || 0) > Math.floor(product.price_cents * 0.2)) {
            throw new Error("Les frais de livraison configurés dépassent 20 % du prix de « " + product.title + " ». Corrigez Livraison avant publication.");
          }
        });

        const summary = [];
        resultBox.textContent = "Lot validé. Les fiches vont être créées une par une; les photos seront modérées avant toute mise en ligne.";
        for (let index = 0; index < items.length; index++) {
          const product = items[index];
          resultBox.textContent = "Traitement " + (index + 1) + "/" + items.length + " : " + product.title;
          try { summary.push(await importOne(db, user, shop, product)); }
          catch (error) { summary.push({ title: product.title, status: "draft", reason: String(error.message || error) }); }
          resultBox.innerHTML = summary.map((row) =>
            '<div class="vbulk-item"><b>' + esc(row.title) + '</b><div class="vbulk-status ' + esc(row.status) + '">' +
            (row.status === "published" ? "Publié" : row.status === "skipped" ? "Ignoré — doublon" : "Brouillon conservé") +
            '</div><p class="muted">' + esc(row.reason || (row.productId ? "Référence : " + row.productId : "Publication terminée.")) + "</p></div>"
          ).join("");
        }
        const published = summary.filter((row) => row.status === "published").length;
        const drafts = summary.filter((row) => row.status === "draft").length;
        const skipped = summary.filter((row) => row.status === "skipped").length;
        resultBox.className = "vbulk-card " + (drafts ? "" : "vbulk-ok");
        resultBox.insertAdjacentHTML("afterbegin", "<p><b>Résultat : " + published + " publié(s), " + drafts + " en brouillon, " + skipped + " doublon(s) ignoré(s).</b></p>");
        toast(published + " produit(s) publié(s); " + drafts + " brouillon(s) conservé(s).", drafts ? "info" : "success");
      } catch (error) {
        resultBox.hidden = false; resultBox.className = "vbulk-card vbulk-error";
        resultBox.textContent = String(error.message || error); toast(String(error.message || error), "error");
      } finally { button.disabled = false; }
    });
  }

  async function render() {
    if (!isBulkRoute()) return;
    addStyle();
    const root = ROOT(); if (!root) return;
    if (root.querySelector(".vbulk")) return;
    const host = renderShell(root);
    await setupForm(host);
  }

  function addProductsEntry() {
    if (!isProductsRoute()) return;
    const root = ROOT(); if (!root || root.querySelector("[data-valex-bulk-import]")) return;
    const link = document.createElement("a");
    link.href = ROUTE; link.className = "vbulk-link"; link.dataset.valexBulkImport = "1";
    link.textContent = "Importer jusqu’à 5 produits"; link.style.margin = "8px 0 14px"; link.style.display = "inline-flex";
    root.prepend(link);
  }

  function scheduleRoute() {
    if (isBulkRoute()) { setTimeout(render, 40); setTimeout(render, 250); }
    else addProductsEntry();
  }

  window.VAlexBulkProductImport = { render, validateBatch };
  window.addEventListener("hashchange", scheduleRoute);
  const root = ROOT();
  if (root && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(() => {
      if (isBulkRoute()) { if (!root.querySelector(".vbulk")) setTimeout(render, 20); }
      else addProductsEntry();
    });
    observer.observe(root, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scheduleRoute, { once: true });
  else scheduleRoute();
})();