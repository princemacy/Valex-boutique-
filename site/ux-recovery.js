(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const route = () => String(location.hash || "#/").split("?")[0];
  const notify = (message) => {
    if (window.VAlexVideoApp && typeof window.VAlexVideoApp.toast === "function") {
      window.VAlexVideoApp.toast(message);
    } else {
      const target = $("#toastTxt");
      if (target) target.textContent = message;
    }
  };

  // Apply the saved appearance before the next route is rendered.
  const THEME_KEY = "valex_theme_mode";
  function selectedTheme() {
    try {
      return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
    } catch (_) {
      return "light";
    }
  }
  function applyTheme(mode) {
    const theme = mode === "dark" ? "dark" : "light";
    document.documentElement.dataset.valexTheme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch (_) {}
    document.querySelectorAll("[data-vx-theme]").forEach((button) => {
      const active = button.getAttribute("data-vx-theme") === theme;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
    return theme;
  }
  applyTheme(selectedTheme());

  function appearanceCard() {
    const currentRoute = route();
    if (currentRoute !== "#/reglages" && currentRoute !== "#/parametres") return;
    const view = $("#view");
    if (!view || $("#vxAppearanceCard", view)) return;

    const card = document.createElement("section");
    card.className = "card vx-settings-card";
    card.id = "vxAppearanceCard";
    card.innerHTML =
      '<div class="card__h"><h3>Apparence</h3></div>' +
      '<div class="card__b">' +
        '<p class="t-small">Choisissez le thème qui vous convient. Votre choix est conservé sur cet appareil.</p>' +
        '<div class="vx-theme-options" role="group" aria-label="Thème de l’application">' +
          '<button type="button" class="vx-theme-option" data-vx-theme="light" aria-pressed="false">Clair</button>' +
          '<button type="button" class="vx-theme-option" data-vx-theme="dark" aria-pressed="false">Sombre</button>' +
        '</div>' +
      '</div>';
    view.prepend(card);
    applyTheme(selectedTheme());

    const install = document.createElement("section");
    install.className = "card vx-settings-card";
    install.id = "vxInstallCard";
    install.innerHTML =
      '<div class="card__h"><h3>Installer VAlex</h3></div>' +
      '<div class="card__b">' +
        '<p class="t-small">Ajoutez VAlex à l’écran d’accueil pour retrouver la boutique comme une application.</p>' +
        '<button type="button" class="btn btn--pri" id="vxInstallFromSettings">Installer Valex</button>' +
        '<div class="vx-install-help" id="vxInstallHelp" hidden aria-live="polite"></div>' +
      '</div>';
    card.after(install);
  }

  function manualInstallInstructions(platform) {
    if (platform === "ios") {
      return "Sur iPhone ou iPad : ouvrez le menu Partager de Safari, puis choisissez « Sur l’écran d’accueil » et confirmez.";
    }
    if (platform === "android") {
      return "Sur Android : ouvrez le menu ⋮ de Chrome, choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil », puis confirmez.";
    }
    return "Ouvrez le menu de votre navigateur et cherchez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Cette option dépend du navigateur utilisé.";
  }

  async function installFromSettings() {
    const button = $("#vxInstallFromSettings");
    const help = $("#vxInstallHelp");
    if (button) button.disabled = true;
    if (help) { help.hidden = false; help.textContent = "Vérification de l’installation…"; }
    try {
      if (!window.VAlexPWA || typeof window.VAlexPWA.installFromSettings !== "function") {
        if (help) help.textContent = "L’installation n’est pas encore prête. Rechargez la page et réessayez.";
        return;
      }
      const result = await window.VAlexPWA.installFromSettings();
      if (!help) return;
      help.hidden = false;
      if (result.status === "installed") {
        help.textContent = "VAlex est déjà installée sur cet appareil.";
      } else if (result.status === "accepted") {
        help.textContent = "La demande d’installation a été acceptée.";
      } else if (result.status === "dismissed") {
        help.textContent = "La demande a été fermée. Vous pourrez ajouter VAlex plus tard depuis le menu du navigateur.";
      } else {
        help.textContent = manualInstallInstructions(result.platform);
      }
    } catch (_) {
      if (help) {
        help.hidden = false;
        help.textContent = "Impossible d’ouvrir l’installation automatiquement. Utilisez le menu du navigateur pour ajouter VAlex à l’écran d’accueil.";
      }
    } finally {
      if (button) button.disabled = false;
    }
  }

  document.addEventListener("click", (event) => {
    const themeButton = event.target.closest("[data-vx-theme]");
    if (themeButton) {
      event.preventDefault();
      applyTheme(themeButton.getAttribute("data-vx-theme"));
      return;
    }
    const installButton = event.target.closest("#vxInstallFromSettings");
    if (installButton) {
      event.preventDefault();
      installFromSettings();
    }
  });

  // The in-app back button must never leave the SPA through browser history.
  const routeHistory = [];
  let lastRoute = route();
  let skipNextRoute = null;
  function hashFromUrl(value) {
    try { return new URL(value, location.href).hash || "#/"; } catch (_) { return null; }
  }
  function safeBackFallback(current) {
    let state = null;
    try { state = window.VAlexVideoApp && window.VAlexVideoApp.getState ? window.VAlexVideoApp.getState() : null; } catch (_) {}
    if (state && state.partnerContext) return "#/espace-partenaires";
    if (current.startsWith("#/commande/")) return "#/mes-commandes";
    if (current === "#/commandes" || current === "#/ma-boutique" || current === "#/tableau-de-bord" ||
        current === "#/produits" || current.startsWith("#/produits/") ||
        current === "#/livraison" || current === "#/paiement" || current === "#/publicite" ||
        current === "#/statistiques" || current === "#/parametres" || current === "#/verification") {
      return "#/compte";
    }
    if (current === "#/mes-commandes" || current === "#/mes-remboursements" ||
        current === "#/profil/me" || current === "#/reglages" || current === "#/adresses") {
      return "#/compte";
    }
    return "#/";
  }
  window.addEventListener("hashchange", (event) => {
    const next = route();
    if (skipNextRoute && next === skipNextRoute) {
      skipNextRoute = null;
      lastRoute = next;
      return;
    }
    if (next !== lastRoute) {
      routeHistory.push(lastRoute);
      if (routeHistory.length > 40) routeHistory.shift();
      lastRoute = next;
    }
    if (event.oldURL && event.newURL) {
      const oldPath = hashFromUrl(event.oldURL);
      const newPath = hashFromUrl(event.newURL);
      if ((oldPath === "#/tableau-de-bord" || oldPath === "#/parrainage") && newPath !== oldPath) {
        moveReferralCardsToHolder();
      }
    }
    setTimeout(syncRouteEnhancements, 0);
  }, true);

  document.addEventListener("click", (event) => {
    const back = event.target.closest("#topbar button[aria-label='Retour'], #topbar #tbBack, .topbar button[aria-label='Retour']");
    if (!back) return;
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();

    const current = route();
    if (routeHistory.length && routeHistory[routeHistory.length - 1] === current) routeHistory.pop();
    const target = routeHistory.pop() || safeBackFallback(current);
    if (!target || target === current) return;
    skipNextRoute = target;
    lastRoute = target;
    location.hash = target;
  }, true);

  // Give slow seller routes visible feedback, while parallel reads keep the wait short.
  let transitTimer = 0;
  function showRouteTransit(message) {
    const header = $("#topbar");
    if (!header) return;
    let progress = $("#vxRouteProgress");
    if (!progress) {
      progress = document.createElement("div");
      progress.id = "vxRouteProgress";
      progress.className = "vx-route-progress";
      progress.setAttribute("role", "status");
      progress.setAttribute("aria-live", "polite");
      header.appendChild(progress);
    }
    progress.textContent = message;
    progress.hidden = false;
    clearTimeout(transitTimer);
    transitTimer = setTimeout(() => { if (progress) progress.hidden = true; }, 10000);
  }

  // Seller referral/advert-credit panels are kept out of the shop dashboard.
  // The original nodes are moved, not cloned, so their event handlers remain intact.
  let referralHolder = $("#vxReferralHolder");
  if (!referralHolder && document.body) {
    referralHolder = document.createElement("div");
    referralHolder.id = "vxReferralHolder";
    referralHolder.hidden = true;
    document.body.appendChild(referralHolder);
  }
  function moveReferralCardsToHolder() {
    const view = $("#view");
    if (!referralHolder || !view) return;
    ["pcCard", "adcCard"].forEach((id) => {
      const card = $("#" + id, view);
      if (card) referralHolder.appendChild(card);
    });
  }
  function showReferralCards() {
    const view = $("#view");
    if (!view) return;
    const cards = ["pcCard", "adcCard"].map((id) => $("#" + id, referralHolder)).filter(Boolean);
    if (!cards.length) return;
    let guide = $("#vxSellerProgramGuide", view);
    if (!guide) {
      guide = document.createElement("section");
      guide.className = "card vx-program-guide";
      guide.id = "vxSellerProgramGuide";
      guide.innerHTML =
        '<div class="card__b">' +
          '<h3>Deux codes, deux usages</h3>' +
          '<p><strong>Code partenaire :</strong> il sert à recommander VAlex à un autre commerçant. Le parrainage est comptabilisé après sa première livraison confirmée.</p>' +
          '<p><strong>Annonce gratuite :</strong> un code promotionnel donne un crédit publicitaire de 1 500 GDS à utiliser dans la section Publicités. Ce crédit n’est pas une commission de parrainage.</p>' +
        '</div>';
      const heading = view.querySelector(".phead");
      if (heading && heading.parentNode) heading.parentNode.insertBefore(guide, heading.nextSibling);
      else view.prepend(guide);
    }
    cards.forEach((card) => view.appendChild(card));
  }

  function addAssistanceGuide() {
    if (route() !== "#/assistance") return;
    const view = $("#view");
    if (!view || $("#vxAssistanceGuide", view)) return;
    const guide = document.createElement("section");
    guide.className = "card vx-assistance-guide";
    guide.id = "vxAssistanceGuide";
    guide.innerHTML =
      '<div class="card__b">' +
        '<h3>Comment obtenir de l’aide</h3>' +
        '<ol><li>Choisissez la catégorie qui correspond à votre problème.</li>' +
        '<li>Donnez un titre précis et décrivez les faits.</li>' +
        '<li>Envoyez la demande, puis suivez la réponse dans « Mes demandes ».</li></ol>' +
        '<p>Pour un problème lié à un achat précis, ouvrez d’abord la commande et utilisez « Problème ».</p>' +
        '<a class="btn btn--sm" href="#/mes-commandes">Voir mes commandes</a>' +
      '</div>';
    const body = $("#spBody", view);
    if (body && body.parentNode) body.parentNode.insertBefore(guide, body);
    else view.prepend(guide);
  }

  // Standardise uploaded ad artwork to a fixed 16:9 JPEG.
  const cropPass = new WeakSet();
  function decodeImage(file) {
    if (typeof createImageBitmap === "function") {
      return createImageBitmap(file).then((bitmap) => ({ image: bitmap, close: () => bitmap.close && bitmap.close() }));
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onload = () => resolve({ image, close: () => URL.revokeObjectURL(url) });
      image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("image_invalid")); };
      image.src = url;
    });
  }

  function cropDialog(file) {
    return new Promise(async (resolve, reject) => {
      let decoded;
      try { decoded = await decodeImage(file); } catch (_) { reject(new Error("Cette image ne peut pas être lue. Choisissez un fichier JPG, PNG ou WebP.")); return; }
      const image = decoded.image;
      const overlay = document.createElement("div");
      overlay.className = "vx-crop-overlay";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.setAttribute("aria-labelledby", "vxCropTitle");
      overlay.innerHTML =
        '<div class="vx-crop-dialog">' +
          '<div class="vx-crop-head"><div><h3 id="vxCropTitle">Ajuster l’image publicitaire</h3><p>Format final : 16:9 · 1 200 × 675 pixels</p></div><button type="button" class="vx-crop-close" data-vx-crop-cancel aria-label="Fermer">×</button></div>' +
          '<canvas class="vx-crop-preview" id="vxCropPreview" width="600" height="338"></canvas>' +
          '<div class="vx-crop-controls">' +
            '<label>Zoom <input id="vxCropZoom" type="range" min="1" max="2.5" step="0.01" value="1"></label>' +
            '<label>Position horizontale <input id="vxCropX" type="range" min="0" max="100" step="1" value="50"></label>' +
            '<label>Position verticale <input id="vxCropY" type="range" min="0" max="100" step="1" value="50"></label>' +
          '</div>' +
          '<p class="vx-crop-note">Le cadrage automatique est centré. Ajustez les curseurs pour choisir la partie de l’image à conserver.</p>' +
          '<div class="vx-crop-actions"><button type="button" class="btn" data-vx-crop-cancel>Annuler</button><button type="button" class="btn btn--pri" id="vxCropConfirm">Utiliser cette image</button></div>' +
        '</div>';
      document.body.appendChild(overlay);

      const preview = $("#vxCropPreview", overlay);
      const ctx = preview.getContext("2d");
      const zoomControl = $("#vxCropZoom", overlay);
      const xControl = $("#vxCropX", overlay);
      const yControl = $("#vxCropY", overlay);
      let settled = false;
      const draw = (canvas, context) => {
        const width = canvas.width;
        const height = canvas.height;
        const zoom = Number(zoomControl.value) || 1;
        const x = (Number(xControl.value) || 50) / 100;
        const y = (Number(yControl.value) || 50) / 100;
        const scale = Math.max(width / image.width, height / image.height) * zoom;
        const drawWidth = image.width * scale;
        const drawHeight = image.height * scale;
        const left = (width - drawWidth) * x;
        const top = (height - drawHeight) * y;
        context.clearRect(0, 0, width, height);
        context.fillStyle = "#FFFCF7";
        context.fillRect(0, 0, width, height);
        context.drawImage(image, left, top, drawWidth, drawHeight);
      };
      const paint = () => draw(preview, ctx);
      [zoomControl, xControl, yControl].forEach((input) => input.addEventListener("input", paint));
      let cancelKeydown = null;
      const close = (value) => {
        if (settled) return;
        settled = true;
        if (cancelKeydown) document.removeEventListener("keydown", cancelKeydown);
        overlay.remove();
        decoded.close();
        resolve(value);
      };
      overlay.querySelectorAll("[data-vx-crop-cancel]").forEach((button) => button.addEventListener("click", () => close(null)));
      $("#vxCropConfirm", overlay).addEventListener("click", () => {
        const output = document.createElement("canvas");
        output.width = 1200;
        output.height = 675;
        const outputContext = output.getContext("2d");
        draw(output, outputContext);
        output.toBlob((blob) => {
          if (!blob) {
            if (settled) return;
            settled = true;
            overlay.remove();
            decoded.close();
            reject(new Error("Le recadrage n’a pas pu être préparé. Réessayez avec une autre image."));
            return;
          }
          const base = String(file.name || "publicite").replace(/\.[^.]+$/, "").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 60) || "publicite";
          const result = new File([blob], base + "-16x9.jpg", { type: "image/jpeg", lastModified: Date.now() });
          close(result);
        }, "image/jpeg", 0.9);
      });
      paint();
      cancelKeydown = (event) => { if (event.key === "Escape") close(null); };
      document.addEventListener("keydown", cancelKeydown);
    });
  }

  function prepareAdFileInput(input) {
    if (!input || input.dataset.vxCropReady === "true") return;
    input.dataset.vxCropReady = "true";
    input.accept = "image/jpeg,image/png,image/webp";
    const imagePath = $("#adImg");
    if (imagePath) {
      imagePath.value = "";
      imagePath.hidden = true;
      imagePath.setAttribute("aria-hidden", "true");
      imagePath.tabIndex = -1;
    }
    const hint = input.closest(".field") && input.closest(".field").querySelector(".hint");
    if (hint) hint.textContent = "JPG, PNG ou WebP. VAlex convertit l’image au format 16:9 avant l’envoi.";
  }

  document.addEventListener("change", async (event) => {
    const input = event.target;
    if (!input || input.id !== "adFile") return;
    prepareAdFileInput(input);
    if (cropPass.has(input)) {
      cropPass.delete(input);
      return;
    }
    const file = input.files && input.files[0];
    if (!file) return;
    const extension = String(file.name || "").toLowerCase().split(".").pop();
    const accepted = ["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      (!file.type && ["jpg", "jpeg", "png", "webp"].includes(extension));
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!accepted) {
      input.value = "";
      notify("Choisissez une image JPG, PNG ou WebP.");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      input.value = "";
      notify("L’image dépasse la limite de 12 Mo.");
      return;
    }
    try {
      const cropped = await cropDialog(file);
      if (!cropped) {
        input.value = "";
        cropPass.add(input);
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      }
      const transfer = new DataTransfer();
      transfer.items.add(cropped);
      input.files = transfer.files;
      cropPass.add(input);
      input.dispatchEvent(new Event("change", { bubbles: true }));
    } catch (error) {
      input.value = "";
      notify(error && error.message ? error.message : "Le recadrage a échoué. Réessayez.");
    }
  }, true);

  const view = $("#view");
  function syncRouteEnhancements() {
    if (!view) return;
    const current = route();
    if (current === "#/reglages" || current === "#/parametres") appearanceCard();
    if (current === "#/assistance") addAssistanceGuide();
    if (current === "#/parrainage") showReferralCards();
    if (current === "#/tableau-de-bord") moveReferralCardsToHolder();
    if (current === "#/publicite") {
      const input = $("#adFile", view);
      if (input) prepareAdFileInput(input);
    }
    if (current === "#/tableau-de-bord" || current === "#/ma-boutique") {
      showRouteTransit("Ouverture de votre espace boutique…");
    }
  }

  if (view && typeof MutationObserver === "function") {
    const observer = new MutationObserver(() => {
      syncRouteEnhancements();
      const progress = $("#vxRouteProgress");
      if (progress && !progress.hidden && route() !== "#/tableau-de-bord" && route() !== "#/ma-boutique") {
        progress.hidden = true;
      }
    });
    observer.observe(view, { childList: true, subtree: true });
  }
  syncRouteEnhancements();
})();
