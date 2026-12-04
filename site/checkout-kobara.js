// VAlex — checkout groupé Kobara, production seulement.
// Le montant et la création des commandes restent calculés côté serveur.
// Aucun paiement direct au vendeur n'est proposé ici.

(function () {
  "use strict";

  const PENDING_KEY = "valex_kobara_pending_checkout_v1";
  const IDEM_KEY = "valex_kobara_checkout_idempotency_v1";
  const PRIMARY_ORIGIN = "https://valexboutique.store";
  // Kobara signale actuellement un incident NatCash côté paiements.
  // Réactiver "natcash" ici lorsque le fournisseur confirme le rétablissement.
  const AVAILABLE_KOBARA_METHODS = ["moncash"];

  function safeJson(value) {
    try { return JSON.parse(value || "null"); } catch (_) { return null; }
  }
  function readStorage(key) {
    try { return safeJson(localStorage.getItem(key)); } catch (_) { return null; }
  }
  function writeStorage(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }
  function removeStorage(key) {
    try { localStorage.removeItem(key); } catch (_) {}
  }
  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, function (v) { return v.toString(16).padStart(2, "0"); }).join("");
  }
  function fingerprint(lines) {
    return JSON.stringify((lines || []).map(function (x) {
      return { variantId: String(x.variantId), qty: Math.max(1, Number(x.qty) || 1) };
    }).sort(function (a, b) { return a.variantId.localeCompare(b.variantId); }));
  }
  function idempotencyKey(lines) {
    const sig = fingerprint(lines);
    const old = readStorage(IDEM_KEY);
    if (old && old.userId === S.user.id && old.fingerprint === sig &&
        typeof old.key === "string" && old.key.length >= 16) {
      return old.key;
    }
    const key = "valex-" + uid();
    writeStorage(IDEM_KEY, { userId: S.user.id, fingerprint: sig, key: key });
    return key;
  }
  function checkoutError(error, fallback) {
    const text = String(error && (error.message || error.error) || fallback || "Erreur serveur.");
    if (/online_pay|temporairement indisponible|temporairement désactivé/i.test(text)) {
      return "Le paiement central VAlex n'est pas encore activé en production. Votre commande n'a pas été envoyée.";
    }
    if (/Kobara.*activé|Kobara.*active|environnement/i.test(text)) {
      return "Kobara Live n'est pas encore activé dans la configuration serveur. Aucun paiement n'a été lancé.";
    }
    if (/numéro haïtien|phone|téléphone/i.test(text)) {
      return "Ajoutez un numéro haïtien valide de 8 chiffres dans votre profil avant de payer.";
    }
    if (/adresse de livraison|adresse/i.test(text)) {
      return "Choisissez une adresse de livraison valide.";
    }
    return text.slice(0, 280);
  }
  function shopTitle(shop) {
    return shop && shop.name ? String(shop.name) : "Boutique";
  }
  function cartQuantity(variant) {
    const line = S.cart.find(function (x) { return x.variantId === variant.id; });
    return line ? Math.max(1, Number(line.qty) || 1) : 1;
  }
  function makeCheckoutGroups(variants) {
    const map = {};
    (variants || []).forEach(function (variant) {
      const product = variant.products;
      if (!product || !product.shops) return;
      const shop = product.shops;
      if (!map[shop.id]) map[shop.id] = { shop: shop, items: [] };
      map[shop.id].items.push(variant);
    });
    return map;
  }
  function currentAddress(addresses, id) {
    return (addresses || []).find(function (x) { return x.id === id; }) || null;
  }
  function moneyTotal(group, state, address) {
    const subtotal = group.items.reduce(function (sum, variant) {
      return sum + lineTotal(variant, cartQuantity(variant));
    }, 0);
    if (state.pickup) return { subtotal: subtotal, shipping: 0, total: subtotal };
    if (state.relay) {
      const target = (RLD && RLD.relays || []).find(function (x) { return x.id === state.relay; });
      const fee = target ? Number(routePrice(group.shop.department, target.department) || 0) : 0;
      return { subtotal: subtotal, shipping: fee, total: subtotal + fee };
    }
    const dept = address ? address.department : "";
    const fee = shipFor(group.items, state.delivery, dept);
    return { subtotal: subtotal, shipping: fee, total: subtotal + fee };
  }
  function renderShopCard(id, group, state, address) {
    const amounts = moneyTotal(group, state, address);
    const delivery = state.delivery || {};
    const choices = delivery.mode === "pickup" ? [] : relayChoices(group.shop.department, address ? address.department : "");
    const canSellerDeliver = delivery.mode !== "pickup";
    const canPickup = delivery.mode === "pickup" || delivery.allows_pickup !== false;
    let modes = "";
    if (canSellerDeliver || choices.length || canPickup) {
      modes = '<div class="seg" style="margin-top:12px">';
      if (canSellerDeliver) {
        modes += '<button type="button" data-fulfill="' + attr(id) + '" data-mode="seller" class="' +
          (!state.pickup && !state.relay ? "on" : "") + '">Livraison du vendeur</button>';
      }
      if (choices.length) {
        modes += '<button type="button" data-fulfill="' + attr(id) + '" data-mode="relay" class="' +
          (state.relay ? "on" : "") + '">Relais VAlex</button>';
      }
      if (canPickup) {
        modes += '<button type="button" data-fulfill="' + attr(id) + '" data-mode="pickup" class="' +
          (state.pickup ? "on" : "") + '">Retrait sur place</button>';
      }
      modes += '</div>';
    }

    let relayPicker = "";
    if (state.relay && choices.length) {
      relayPicker = '<div class="field" style="margin:10px 0 0"><label for="kobara-relay-' + attr(id) + '">Votre relais VAlex</label>' +
        '<select id="kobara-relay-' + attr(id) + '">' +
        choices.map(function (relay) {
          const fee = routePrice(group.shop.department, relay.department);
          return '<option value="' + attr(relay.id) + '"' + (relay.id === state.relay ? " selected" : "") + '>' +
            esc(relay.name + " — " + relay.city + " (" + relay.department + ")") + " · " + gds(fee) + '</option>';
        }).join("") + '</select>' +
        '<p class="hint">Le paiement est effectué via VAlex. Le relais ne reçoit pas votre argent et le suivi reste dans votre compte.</p></div>';
    }

    const items = group.items.map(function (variant) {
      const product = variant.products;
      const image = (product.product_images || []).slice().sort(function (a, b) {
        return (Number(b.is_primary) - Number(a.is_primary)) || (a.position - b.position);
      })[0];
      const label = [variant.size, variant.color].filter(Boolean).join(" · ");
      return '<div class="citem" style="border:0;padding:7px 0">' +
        '<span class="citem__img">' + (image ? '<img src="' + attr(prodImg(image.storage_path)) + '" alt="">' : "") + '</span>' +
        '<span class="citem__b"><strong>' + esc(product.title) + '</strong>' +
        '<span class="t-small">' + esc(label) + (label ? " · " : "") + "× " + cartQuantity(variant) + '</span>' +
        (lotNote(variant, cartQuantity(variant)) ? '<span class="t-small lotok">' + lotNote(variant, cartQuantity(variant)) + '</span>' : "") +
        '</span><b class="price">' + gds(lineTotal(variant, cartQuantity(variant))) + '</b></div>';
    }).join("");

    const shipText = state.pickup ? "Retrait sur place" : "Livraison " + (amounts.shipping ? gds(amounts.shipping) : "à confirmer");
    return '<section class="card enter kobara-shop-card" data-shop="' + attr(id) + '" style="margin-top:14px">' +
      '<div class="card__h"><h3>' + esc(shopTitle(group.shop)) + '</h3><span class="t-small" style="margin-left:auto">' +
      esc(group.shop.city || "") + '</span></div>' +
      '<div class="card__b">' + items + modes + relayPicker +
      '<div class="field" style="margin:12px 0 0"><label for="kobara-note-' + attr(id) + '">Message au vendeur — facultatif</label>' +
      '<input type="text" id="kobara-note-' + attr(id) + '" maxlength="300" value="' + esc(state.note || "") +
      '" placeholder="Précision pour la remise du colis"></div>' +
      '</div><div class="card__f"><span class="t-small">Articles ' + gds(amounts.subtotal) + ' · ' + esc(shipText) +
      '</span><b class="price" style="margin-left:auto">' + gds(amounts.total) + '</b></div></section>';
  }

  V.checkout = async function () {
    topbar("back", { title: "Commander" });
    if (!S.user) { go("#/compte"); return; }
    if (!S.cart.length) { go("#/panier"); return; }

    const [onlineResult, providerResult] = await Promise.all([
      sb.from("app_settings").select("value").eq("key", "online_pay").maybeSingle(),
      sb.from("payment_providers").select("mode,active").eq("code", "kobara").maybeSingle()
    ]);
    const liveReady = !onlineResult.error && !providerResult.error &&
      onlineResult.data && onlineResult.data.value === "on" &&
      providerResult.data && providerResult.data.active === true &&
      providerResult.data.mode === "live";
    if (!liveReady) {
      this.set('<div class="phead enter"><div class="phead__t"><h1>Paiement VAlex indisponible</h1>' +
        '<p class="t-sub">Le checkout réel n’est pas encore ouvert. Votre panier reste enregistré et aucune commande n’a été envoyée.</p></div></div>' +
        '<section class="card enter"><div class="card__b"><p class="t-small">Pour protéger vos achats, VAlex exige que le paiement central soit activé et que Kobara soit configuré en mode Live. Le mode Test n’est pas utilisé sur ce parcours.</p>' +
        '<a class="btn btn--pri btn--wide" href="#/panier" style="margin-top:12px">Retourner au panier</a></div></section>');
      if (window.VAlexLocale && window.VAlexLocale.refresh) window.VAlexLocale.refresh();
      return;
    }

    this.set(skeleton(2));
    const cartSnapshot = S.cart.map(function (x) {
      return { variantId: x.variantId, qty: Math.max(1, Number(x.qty) || 1) };
    });
    const { data: variants, error: variantsError } = await sb.from("product_variants")
      .select("*, products(id,title,status,shop_id,is_demo,ship_mode,ship_fee_cents, shops(id,name,slug,city,department), product_images(storage_path,is_primary,position))")
      .in("id", cartSnapshot.map(function (x) { return x.variantId; }));

    if (variantsError) { fail(variantsError, "Commande"); return; }
    const valid = (variants || []).filter(function (v) {
      return v.products && v.products.status === "published" && !v.products.is_demo;
    });
    const invalidOrOutOfStock = valid.length !== cartSnapshot.length ||
      valid.some(function (variant) { return Number(variant.stock) < cartQuantity(variant); });
    if (invalidOrOutOfStock) {
      toast("Un ou plusieurs articles ne sont plus disponibles ou le stock est insuffisant. Vérifiez votre panier.");
      go("#/panier");
      return;
    }
    const groups = makeCheckoutGroups(valid);
    const ids = Object.keys(groups);
    if (!ids.length) {
      toast("Aucun article commandable dans le panier.");
      go("#/panier");
      return;
    }
    const [deliveryResult, addressResult] = await Promise.all([
      sb.from("shop_delivery").select("*").in("shop_id", ids),
      sb.from("addresses").select("*").eq("user_id", S.user.id).order("created_at")
    ]);
    if (deliveryResult.error) { fail(deliveryResult.error, "Livraison"); return; }
    if (addressResult.error) { fail(addressResult.error, "Adresses"); return; }
    await relayData();

    const addresses = addressResult.data || [];
    let addressId = addresses[0] ? addresses[0].id : null;
    const states = {};
    ids.forEach(function (id) {
      const delivery = (deliveryResult.data || []).find(function (x) { return x.shop_id === id; }) ||
        { mode: "separate", fee_cents: 0, allows_pickup: true, dept_fees: {} };
      states[id] = {
        delivery: delivery,
        pickup: delivery.mode === "pickup",
        relay: null,
        note: ""
      };
    });

    let method = "moncash";
    let message = "";
    const view = document.getElementById("view");

    const paint = () => {
      const address = currentAddress(addresses, addressId);
      const needsAddress = ids.some(function (id) { return !states[id].pickup; });
      if (!AVAILABLE_KOBARA_METHODS.includes(method)) {
        message = "Ce moyen de paiement est temporairement indisponible. Choisissez MonCash.";
        paint();
        return;
      }
      const totals = ids.map(function (id) { return moneyTotal(groups[id], states[id], address); });
      const estimate = totals.reduce(function (sum, x) { return sum + x.total; }, 0);
      const addressCard = needsAddress
        ? '<section class="card enter" style="margin-top:14px"><div class="card__h"><h3>Adresse de livraison</h3>' +
          '<a class="btn btn--sm" href="#/adresses">Gérer</a></div><div class="card__b">' +
          (addresses.length ? '<div class="picks">' + addresses.map(function (a) {
            return '<label class="pick ' + (addressId === a.id ? "on" : "") + '">' +
              '<input type="radio" name="kobara-address" value="' + attr(a.id) + '"' + (addressId === a.id ? " checked" : "") + '>' +
              '<span><strong>' + esc(a.label || "Adresse") + " — " + esc(a.full_name) + '</strong>' +
              '<span>' + esc(a.city) + ", " + esc(a.department) + " · " + esc(a.landmark || "") +
              " · +509 " + esc(a.phone) + '</span></span></label>';
          }).join("") + '</div>' : '<p class="t-small">Ajoutez une adresse avant de commander.</p>') +
          '<a class="btn btn--sm" href="#/adresses" style="margin-top:10px">Ajouter une adresse</a></div></section>'
        : "";

      const paymentCard =
        '<section class="card enter" style="margin-top:14px"><div class="card__h"><h3>Paiement sécurisé par VAlex</h3></div>' +
        '<div class="card__b"><p class="t-small">Le paiement est regroupé en une seule session Kobara, même si votre panier contient plusieurs boutiques. VAlex confirme la commande uniquement après la confirmation serveur du paiement.</p>' +
        '<div class="picks" style="margin-top:10px">' +
        '<label class="pick ' + (method === "moncash" ? "on" : "") + '"><input type="radio" name="kobara-method" value="moncash" checked>' +
        '<span><strong>MonCash</strong><span>Vous payez sur la page sécurisée Kobara.</span></span></label>' +
        '<label class="pick" aria-disabled="true" style="opacity:.55;pointer-events:none">' +
        '<input type="radio" name="kobara-method" value="natcash" disabled>' +
        '<span><strong>NatCash — indisponible temporairement</strong><span>Kobara signale un incident sur les paiements NatCash. MonCash reste proposé.</span></span></label>' +
        '</div><p class="t-small" style="margin-top:10px">Ne transférez pas d’argent directement à un vendeur. VAlex ne reconnaît un paiement que lorsque Kobara l’a confirmé côté serveur.</p>' +
        '</div></section>';

      this.set('<div class="phead enter"><div class="phead__t"><h1>Commander</h1>' +
        '<p class="t-sub">Un paiement groupé pour toutes les boutiques de votre panier.</p></div></div>' +
        addressCard + ids.map(function (id) {
          return renderShopCard(id, groups[id], states[id], address);
        }).join("") + paymentCard +
        '<section class="card enter" style="margin-top:14px"><div class="card__b">' +
        '<div class="sumline"><span>Total estimé</span><b>' + gds(estimate) + '</b></div>' +
        '<p class="t-small" style="margin-top:6px">Le montant définitif est calculé et vérifié par le serveur avant l’ouverture du paiement.</p>' +
        (message ? '<p class="t-small" role="status" style="color:var(--red);margin-top:8px">' + esc(message) + '</p>' : "") +
        '<button class="btn btn--pri btn--wide btn--lg" id="kobara-place" style="margin-top:14px">Continuer vers le paiement sécurisé</button>' +
        '</div></section>');

      $$('input[name="kobara-address"]').forEach(function (input) {
        input.onchange = function () { addressId = input.value; paint(); };
      });
      $$('input[name="kobara-method"]').forEach(function (input) {
        input.onchange = function () { method = input.value; paint(); };
      });
      $$('[data-fulfill]').forEach(function (button) {
        button.onclick = function () {
          const state = states[button.dataset.fulfill];
          if (!state) return;
          if (button.dataset.mode === "pickup") {
            state.pickup = true;
            state.relay = null;
          } else if (button.dataset.mode === "relay") {
            state.pickup = false;
            const group = groups[button.dataset.fulfill];
            const choices = relayChoices(group.shop.department, address ? address.department : "");
            state.relay = choices[0] ? choices[0].id : null;
          } else {
            state.pickup = false;
            state.relay = null;
          }
          paint();
        };
      });
      ids.forEach(function (id) {
        const relaySelect = $("#kobara-relay-" + id);
        if (relaySelect) relaySelect.onchange = function () { states[id].relay = relaySelect.value; };
      });
      ids.forEach(function (id) {
        const note = $("#kobara-note-" + id);
        if (note) note.oninput = function () { states[id].note = note.value; };
      });
      const submit = $("#kobara-place");
      if (submit) submit.onclick = submitCheckout;
    };

    const submitCheckout = async () => {
      const address = currentAddress(addresses, addressId);
      const needsAddress = ids.some(function (id) { return !states[id].pickup; });
      if (needsAddress && !address) {
        message = "Choisissez une adresse de livraison ou ajoutez-en une.";
        paint();
        return;
      }
      for (const id of ids) {
        const state = states[id];
        if (state.delivery.mode === "pickup" && !state.pickup) {
          message = shopTitle(groups[id].shop) + " propose uniquement le retrait sur place.";
          paint();
          return;
        }
        if (state.relay && !relayChoices(groups[id].shop.department, address ? address.department : "")
          .some(function (x) { return x.id === state.relay; })) {
          message = "Le relais choisi n'est pas disponible pour cette boutique.";
          paint();
          return;
        }
        if (state.delivery.mode !== "pickup" && !state.pickup && !state.relay &&
            !Object.keys(state.delivery.dept_fees || {}).length && !state.delivery.fee_cents) {
          // Un prix de livraison nul reste possible : le serveur reste l'autorité finale.
        }
      }
      const rawPhone = String((S.profile || {}).phone || "").replace(/\D/g, "");
      const phone = rawPhone.length === 11 && rawPhone.startsWith("509") ? rawPhone.slice(3) : rawPhone;
      if (phone.length !== 8) {
        message = "Ajoutez un numéro haïtien valide de 8 chiffres dans votre profil avant de payer.";
        paint();
        return;
      }
      if (!S.user.email) {
        message = "Votre compte doit posséder une adresse email valide pour payer.";
        paint();
        return;
      }

      const ordersPayload = ids.map(function (id) {
        const state = states[id];
        return {
          shop_id: id,
          items: groups[id].items.map(function (variant) {
            return { variant_id: variant.id, qty: cartQuantity(variant) };
          }),
          pickup: Boolean(state.pickup),
          relay_id: state.relay || null,
          note: String(state.note || "").trim().slice(0, 300) || null
        };
      });
      const button = $("#kobara-place");
      if (button) { button.disabled = true; button.textContent = "Préparation du paiement…"; }
      try {
        const key = idempotencyKey(cartSnapshot);
        const { data: groupData, error: groupError } = await sb.rpc("checkout_place_order_group", {
          p_orders: ordersPayload,
          p_address: needsAddress ? address.id : null,
          p_method: method,
          p_idempotency_key: key
        });
        if (groupError) throw groupError;
        const group = Array.isArray(groupData) ? groupData[0] : groupData;
        if (!group || !group.checkout_group_id) throw new Error("Le serveur n'a pas retourné le groupe de paiement.");

        const pending = {
          userId: S.user.id,
          groupId: group.checkout_group_id,
          amountCents: Number(group.amount_cents || 0),
          method: method,
          orders: group.orders || [],
          cart: cartSnapshot,
          createdAt: new Date().toISOString()
        };
        writeStorage(PENDING_KEY, pending);

        const payment = await sb.functions.invoke("valex-kobara", {
          body: {
            action: "create",
            checkout_group_id: group.checkout_group_id,
            method: method,
            success_url: PRIMARY_ORIGIN + "/#/paiement-retour/" + encodeURIComponent(group.checkout_group_id),
            cancel_url: PRIMARY_ORIGIN + "/#/paiement-annule/" + encodeURIComponent(group.checkout_group_id)
          }
        });
        if (payment.error) throw payment.error;
        if (!payment.data || !payment.data.checkout_url) {
          throw new Error((payment.data && payment.data.error) || "Kobara n'a pas retourné de lien de paiement.");
        }
        window.location.assign(payment.data.checkout_url);
      } catch (error) {
        message = checkoutError(error, "La session de paiement n'a pas pu être créée.");
        paint();
      }
    };

    paint();
  };

  V.paymentReturn = async function (groupId, canceled) {
    topbar("back", { title: "Paiement VAlex" });
    const id = String(groupId || "").split("?")[0];
    const host = document.getElementById("view");
    if (!S.user || !id) {
      this.set('<div class="card"><div class="card__b"><h2 class="t-h2">Paiement VAlex</h2><p class="t-small">Connectez-vous pour retrouver votre paiement.</p><a class="btn btn--pri" href="#/compte">Mon compte</a></div></div>');
      return;
    }
    const pending = readStorage(PENDING_KEY);
    const owned = pending && pending.userId === S.user.id && pending.groupId === id ? pending : null;
    let checking = false;

    const render = (state, detail) => {
      const paid = state === "paid";
      const failed = state === "failed" || state === "expired";
      const title = paid ? "Paiement confirmé" : failed ? "Paiement non confirmé" : "Paiement en attente";
      const intro = paid
        ? "Kobara a confirmé le paiement. Vos commandes sont enregistrées dans VAlex."
        : failed
          ? "Aucun paiement réussi n'a été confirmé. Votre panier peut être réutilisé."
          : canceled
            ? "Le checkout Kobara a été quitté. Vérifiez le statut avant de recommencer : un paiement peut encore être en cours."
            : "Nous attendons la confirmation serveur de Kobara. Ne payez pas une deuxième fois pendant cette vérification.";
      this.set('<div class="phead enter"><div class="phead__t"><h1>' + title + '</h1><p class="t-sub">' + intro + '</p></div></div>' +
        '<section class="card enter"><div class="card__b">' +
        '<div class="sumline"><span>Référence VAlex</span><b style="font-size:12px;word-break:break-all">' + esc(id) + '</b></div>' +
        (owned ? '<div class="sumline" style="margin-top:8px"><span>Montant</span><b>' + gds(owned.amountCents) + '</b></div>' : "") +
        '<p class="t-small" style="margin-top:10px">' + esc(detail || (state === "paid" ? "Les fonds restent bloqués par VAlex jusqu'à la confirmation de réception." : "Le statut définitif vient du serveur, jamais du simple retour du navigateur.")) + '</p>' +
        (paid && owned && owned.orders && owned.orders.length ? '<div style="margin-top:12px">' +
          owned.orders.map(function (order) {
            return '<div class="lrow"><span><strong>' + esc(order.order_number || "Commande") + '</strong><em>' +
              esc(order.shop_name || "Boutique") + ' · ' + gds(order.total_cents) + '</em></span></div>';
          }).join("") + '</div>' : "") +
        (state === "paid" ? '<a class="btn btn--pri btn--wide" href="#/mes-commandes" style="margin-top:14px">Voir mes commandes</a>' :
          '<button class="btn btn--pri btn--wide" id="kobara-check-status" style="margin-top:14px"' +
          (checking ? " disabled" : "") + '>' + (checking ? "Vérification…" : "Vérifier le paiement") + '</button>' +
          (failed ? '<a class="btn btn--wide" href="#/panier" style="margin-top:8px">Retourner au panier</a>' : "")) +
        '</div></section>');
      const check = $("#kobara-check-status");
      if (check) check.onclick = checkStatus;
    };

    const clearPaidCart = function () {
      if (owned && Array.isArray(owned.cart)) {
        owned.cart.forEach(function (line) {
          const existing = S.cart.find(function (x) { return x.variantId === line.variantId; });
          if (!existing) return;
          existing.qty = Math.max(0, (Number(existing.qty) || 0) - (Number(line.qty) || 1));
        });
        S.cart = S.cart.filter(function (x) { return x.qty > 0; });
        saveCart();
        paintTabbar();
      }
      removeStorage(PENDING_KEY);
      removeStorage(IDEM_KEY);
    };

    async function checkStatus() {
      if (checking) return;
      checking = true;
      render("pending", "Vérification du statut auprès du serveur VAlex…");
      try {
        const { data, error } = await sb.functions.invoke("valex-kobara", {
          body: { action: "status", checkout_group_id: id }
        });
        if (error) throw error;
        const status = String(data && data.status || "pending");
        if (status === "paid" || (data && data.paid === true)) {
          clearPaidCart();
          checking = false;
          render("paid", "Paiement confirmé par le webhook signé Kobara. Les fonds du vendeur restent bloqués jusqu'à la réception.");
          return;
        }
        if (status === "failed" || status === "expired") {
          removeStorage(PENDING_KEY);
          removeStorage(IDEM_KEY);
          checking = false;
          render(status, "Le serveur a confirmé que cette session n'a pas abouti. Le stock est rétabli et aucun vendeur n'est à livrer.");
          return;
        }
        if (status === "review") {
          checking = false;
          render("review", "Le paiement est en vérification. Contactez le support VAlex avant toute nouvelle tentative.");
          return;
        }
        checking = false;
        render("pending", "Le statut est toujours en attente. Vous pouvez vérifier à nouveau dans quelques instants.");
      } catch (error) {
        checking = false;
        render("pending", checkoutError(error, "Le statut n'a pas pu être vérifié. Réessayez."));
      }
    }

    render("pending", canceled ? "Retour de la page Kobara reçu ; vérification du statut serveur." : "");
    await checkStatus();
  };

})();
