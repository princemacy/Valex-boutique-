(() => {
  "use strict";

  const NOTICE_ID = "vx-shop-create-notice";
  const REQUIRED_FIELDS = [
    {
      selector: "#f_sn",
      label: "Nom de la boutique",
      message: "Saisissez un nom comprenant au moins 2 caractères.",
      valid: (value) => String(value || "").trim().length >= 2,
    },
    {
      selector: "#f_ac",
      label: "Activité de la boutique",
      message: "Décrivez ce que vous vendez en au moins 4 caractères.",
      valid: (value) => String(value || "").trim().length >= 4,
    },
    {
      selector: "#f_sd",
      label: "Département",
      message: "Sélectionnez le département où se trouve la boutique.",
      valid: (value) => Boolean(String(value || "").trim()),
    },
    {
      selector: "#f_sc",
      label: "Ville",
      message: "Sélectionnez la ville de la boutique.",
      valid: (value) => Boolean(String(value || "").trim()),
    },
    {
      selector: "#f_sp",
      label: "Numéro de contact",
      message: "Saisissez les 8 chiffres du numéro de contact haïtien.",
      valid: (value) => /^\d{8}$/.test(String(value || "").trim()),
    },
  ];

  function installStyles() {
    if (document.getElementById("vx-shop-create-validation-css")) return;
    const style = document.createElement("style");
    style.id = "vx-shop-create-validation-css";
    style.textContent = [
      ".vx-shop-create-notice{display:block;margin:0 0 18px;padding:13px 14px;border:1px solid #fda4af;border-left:5px solid #dc2626;border-radius:12px;background:#fff1f2;color:#881337;scroll-margin-top:100px;box-shadow:0 5px 18px rgba(190,18,60,.12)}",
      ".vx-shop-create-notice[hidden]{display:none!important}",
      ".vx-shop-create-notice:focus{outline:3px solid rgba(220,38,38,.22);outline-offset:3px}",
      ".vx-shop-create-notice strong{display:block;font-size:14px;font-weight:800;line-height:1.35}",
      ".vx-shop-create-notice p{margin:5px 0 0;font-size:12.5px;line-height:1.5;color:#9f1239}",
      ".vx-shop-create-notice ul{margin:8px 0 0;padding-left:19px;display:grid;gap:5px}",
      ".vx-shop-create-notice li{font-size:12.5px;line-height:1.45;color:#881337}",
      ".vx-shop-create-notice li strong{display:inline;font-size:inherit}",
      ".wiz .field.is-bad input,.wiz .field.is-bad select,.wiz .field.is-bad textarea,.wiz .field.is-bad .tel{border-color:#e11d48!important;background:#fff1f2!important;box-shadow:0 0 0 2px rgba(225,29,72,.10)}",
      "@media(prefers-reduced-motion:no-preference){.vx-shop-create-notice{animation:vxShopCreateNoticeIn .24s ease-out}}",
      "@keyframes vxShopCreateNoticeIn{from{opacity:0;transform:translateY(-5px)}to{opacity:1;transform:none}}"
    ].join("\n");
    document.head.appendChild(style);
  }

  function activeShopCard() {
    const wizard = document.getElementById("wiz");
    const card = document.getElementById("wizCard");
    if (!wizard || !wizard.classList.contains("on") || !card) return null;
    const heading = card.querySelector(".wiz__head h2");
    const headingText = String(heading && heading.textContent || "").trim().toLowerCase();
    const hasShopField = Boolean(card.querySelector("#f_sn, #f_ac, #f_sd, #f_sc, #f_sp"));
    return hasShopField || headingText.includes("boutique") || headingText.includes("boutik") ? card : null;
  }

  function markField(field, valid, message) {
    const wrapper = field && field.closest(".field");
    if (wrapper) {
      wrapper.classList.toggle("is-bad", !valid);
      const error = wrapper.querySelector(".err");
      if (error && message) error.textContent = message;
    }
    if (field) {
      if (valid) field.removeAttribute("aria-invalid");
      else field.setAttribute("aria-invalid", "true");
    }
  }

  function collectIssues(card) {
    const issues = [];
    let firstInvalid = null;

    for (const rule of REQUIRED_FIELDS) {
      const field = card.querySelector(rule.selector);
      if (!field) {
        issues.push({
          label: rule.label,
          message: "Ce champ n’a pas été chargé correctement. Rechargez cette étape et réessayez.",
          element: null,
        });
        continue;
      }

      const valid = rule.valid(field.value);
      markField(field, valid, rule.message);
      if (!valid) {
        issues.push({ label: rule.label, message: rule.message, element: field });
        if (!firstInvalid) firstInvalid = field;
      }
    }

    const ageField = card.querySelector("#f_shop_age");
    if (ageField) {
      const ageValue = String(ageField.value || "").trim();
      const ageValid = /^\d{1,3}$/.test(ageValue) && Number(ageValue) >= 18 && Number(ageValue) <= 120;
      const ageConsent = card.querySelector("#f_shop_age_confirm");
      const consentValid = Boolean(ageConsent && ageConsent.checked);
      const ageWrapper = ageField.closest(".field");
      if (ageWrapper) {
        ageWrapper.classList.toggle("is-bad", !ageValid || !consentValid);
        const error = ageWrapper.querySelector(".err");
        if (error) error.textContent = "Confirmez un âge compris entre 18 et 120 ans.";
      }
      if (ageValid) ageField.removeAttribute("aria-invalid");
      else ageField.setAttribute("aria-invalid", "true");
      if (ageConsent) {
        if (consentValid) ageConsent.removeAttribute("aria-invalid");
        else ageConsent.setAttribute("aria-invalid", "true");
      }
      if (!ageValid) {
        issues.push({
          label: "Âge",
          message: "Indiquez un âge compris entre 18 et 120 ans.",
          element: ageField,
        });
        if (!firstInvalid) firstInvalid = ageField;
      }
      if (!ageConsent) {
        issues.push({
          label: "Confirmation de l’âge",
          message: "La case de confirmation n’a pas été chargée. Rechargez cette étape.",
          element: null,
        });
      } else {
        if (consentValid) ageConsent.removeAttribute("aria-invalid");
        else ageConsent.setAttribute("aria-invalid", "true");
        if (!consentValid) {
          issues.push({
            label: "Confirmation de l’âge",
            message: "Cochez la case confirmant que vous avez au moins 18 ans.",
            element: ageConsent,
          });
          if (!firstInvalid) firstInvalid = ageConsent;
        }
      }
    }

    const underageNotice = card.querySelector(".notice--warning");
    if (underageNotice && /âge inférieur|moins de 18|18 ans/i.test(underageNotice.textContent || "")) {
      issues.push({
        label: "Âge minimum",
        message: "Le profil indique un âge inférieur à 18 ans. L’ouverture d’une boutique n’est pas autorisée.",
        element: null,
      });
    }

    const referral = card.querySelector("#f_ref");
    if (referral) {
      const value = String(referral.value || "").trim().toUpperCase();
      const valid = value === "" || /^[A-HJ-NP-Z2-9]{8}$/.test(value);
      markField(
        referral,
        valid,
        "Le code doit contenir 8 caractères autorisés, sans I, O, 0 ni 1."
      );
      if (!valid) {
        issues.push({
          label: "Code de parrainage",
          message: "Saisissez 8 lettres ou chiffres autorisés, ou laissez ce champ vide.",
          element: referral,
        });
        if (!firstInvalid) firstInvalid = referral;
      }
    }

    return { issues, firstInvalid };
  }

  function ensureNotice(card) {
    let notice = card.querySelector("#" + NOTICE_ID);
    if (notice) return notice;

    notice = document.createElement("section");
    notice.id = NOTICE_ID;
    notice.className = "vx-shop-create-notice";
    notice.setAttribute("role", "alert");
    notice.setAttribute("aria-live", "assertive");
    notice.setAttribute("aria-atomic", "true");
    notice.tabIndex = -1;

    const title = document.createElement("strong");
    title.className = "vx-shop-create-notice__title";
    const description = document.createElement("p");
    description.className = "vx-shop-create-notice__description";
    const list = document.createElement("ul");
    list.className = "vx-shop-create-notice__items";
    notice.append(title, description, list);

    const heading = card.querySelector(".wiz__head");
    if (heading) heading.insertAdjacentElement("afterend", notice);
    else card.prepend(notice);

    return notice;
  }

  function renderNotice(card, config) {
    const notice = ensureNotice(card);
    notice.dataset.kind = config.kind;
    notice.querySelector(".vx-shop-create-notice__title").textContent = config.title;
    notice.querySelector(".vx-shop-create-notice__description").textContent = config.description;

    const list = notice.querySelector(".vx-shop-create-notice__items");
    list.replaceChildren();
    for (const issue of config.issues) {
      const item = document.createElement("li");
      const label = document.createElement("strong");
      label.textContent = issue.label + " : ";
      const message = document.createTextNode(issue.message);
      item.append(label, message);
      list.appendChild(item);
    }

    notice.hidden = false;
    return notice;
  }

  function removeValidationNotice(card) {
    const notice = card.querySelector("#" + NOTICE_ID);
    if (notice && notice.dataset.kind === "validation") notice.remove();
    delete card.dataset.vxShopValidationAttempted;
  }

  function showValidationNotice(card, result, shouldFocus) {
    card.dataset.vxShopValidationAttempted = "1";
    const count = result.issues.length;
    const notice = renderNotice(card, {
      kind: "validation",
      title: "Boutique non créée : des champs sont à compléter.",
      description: count + " point" + (count > 1 ? "s" : "") + " à corriger. Les champs concernés sont encadrés en rouge.",
      issues: result.issues,
    });

    if (!shouldFocus) return;
    const target = result.firstInvalid;
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => {
        try { target.focus({ preventScroll: true }); }
        catch (_) { target.focus(); }
      }, 180);
    } else {
      notice.scrollIntoView({ behavior: "smooth", block: "center" });
      notice.focus({ preventScroll: true });
    }
  }

  document.addEventListener("click", (event) => {
    const target = event.target && typeof event.target.closest === "function"
      ? event.target.closest("#wiz #nx")
      : null;
    if (!target) return;

    const card = activeShopCard();
    if (!card) return;

    const result = collectIssues(card);
    if (result.issues.length) {
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") event.stopImmediatePropagation();
      showValidationNotice(card, result, true);
      return;
    }

    removeValidationNotice(card);
  }, true);

  function refreshVisibleValidation() {
    const card = activeShopCard();
    if (!card || card.dataset.vxShopValidationAttempted !== "1") return;
    const notice = card.querySelector("#" + NOTICE_ID);
    if (!notice || notice.dataset.kind !== "validation") return;

    const result = collectIssues(card);
    if (!result.issues.length) {
      notice.remove();
      delete card.dataset.vxShopValidationAttempted;
      return;
    }

    renderNotice(card, {
      kind: "validation",
      title: "Boutique non créée : des champs sont à compléter.",
      description: result.issues.length + " point" + (result.issues.length > 1 ? "s" : "") + " à corriger. Les champs concernés sont encadrés en rouge.",
      issues: result.issues,
    });
  }

  document.addEventListener("input", refreshVisibleValidation, true);
  document.addEventListener("change", refreshVisibleValidation, true);

  const toastText = document.getElementById("toastTxt");
  if (toastText) {
    const observer = new MutationObserver(() => {
      const message = String(toastText.textContent || "").trim();
      if (!message || /^boutique créée/i.test(message)) return;
      if (!/(erreur|corrigez|obligatoire|requis|déjà|deja|impossible|réessay|reessay|suspendu|18 ans|connexion difficile|n['’]a pas pu|échoué|echec|pas autorisée|autorisée|8 chiffres|code vx-)/i.test(message)) return;

      const card = activeShopCard();
      if (!card) return;

      renderNotice(card, {
        kind: "server",
        title: "VAlex n’a pas pu terminer la création.",
        description: "Le formulaire a reçu le message suivant. Corrigez le point indiqué puis réessayez.",
        issues: [{ label: "Message de VAlex", message }],
      });
    });
    observer.observe(toastText, { childList: true, subtree: true, characterData: true });
  }

  installStyles();
  document.documentElement.dataset.vxShopCreateValidation = "ready";
})();