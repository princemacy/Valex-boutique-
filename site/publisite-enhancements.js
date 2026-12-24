/* VAlex Publisite UI enhancements. No payment or form submission is handled here. */
(() => {
  "use strict";

  const view = () => document.getElementById("view") || document.body;

  function enhancePriceTables() {
    const root = view();
    if (!root.querySelector("#adFile")) return;

    root.querySelectorAll("table.measure-tab").forEach((table) => {
      if (table.dataset.valexAccordion === "true") return;
      const rows = Array.from(table.querySelectorAll("tr"));
      if (rows.length < 2) return;

      const header = Array.from(rows[0].querySelectorAll("th,td"))
        .map((cell) => cell.textContent.trim().toLocaleLowerCase("fr"));
      const durationIndex = header.findIndex((value) => value.includes("durée"));
      const standardIndex = header.findIndex((value) => value.includes("standard"));
      const premiumIndex = header.findIndex((value) => value.includes("premium"));
      if (durationIndex < 0 || standardIndex < 0 || premiumIndex < 0) return;

      const list = document.createElement("div");
      list.className = "ad-rate-list";

      rows.slice(1).forEach((row, index) => {
        const cells = Array.from(row.querySelectorAll("th,td"))
          .map((cell) => cell.textContent.trim());
        const values = [
          { label: "Standard", value: cells[standardIndex] },
          { label: "Premium", value: cells[premiumIndex] },
        ];
        if (!cells[durationIndex] || values.some((item) => !item.value)) return;

        const details = document.createElement("details");
        details.className = "card ad-rate-item";
        if (index === 0) details.open = true;

        const summary = document.createElement("summary");
        summary.className = "card__h";
        summary.textContent = cells[durationIndex];

        const body = document.createElement("div");
        body.className = "card__b";
        const prices = document.createElement("div");
        prices.className = "ad-rate-item__prices";

        values.forEach((item) => {
          const price = document.createElement("div");
          price.className = "ad-rate-item__price";
          const label = document.createElement("span");
          label.className = "t-small";
          label.textContent = item.label;
          const amount = document.createElement("strong");
          amount.textContent = item.value;
          price.append(label, amount);
          prices.append(price);
        });

        body.append(prices);
        details.append(summary, body);
        list.append(details);
      });

      if (list.children.length) {
        table.replaceWith(list);
        list.dataset.valexAccordion = "true";
      }
    });
  }

  function enhanceFileField() {
    const root = view();
    const fileInput = root.querySelector("#adFile");
    if (!fileInput) return;

    const imageInput = root.querySelector("#adImg");
    let status = root.querySelector("#adFileName");
    if (!status) {
      status = document.createElement("div");
      status.id = "adFileName";
      status.className = "hint";
      status.setAttribute("aria-live", "polite");
      status.textContent = "Aucun fichier sélectionné.";
      fileInput.insertAdjacentElement("afterend", status);
    }

    if (fileInput.dataset.vaFileFeedbackBound !== "true") {
      fileInput.addEventListener("change", () => {
        const file = fileInput.files && fileInput.files[0];
        if (file) {
          if (imageInput) imageInput.value = "";
          status.textContent = "Fichier sélectionné : " + file.name;
        } else {
          status.textContent = "Aucun fichier sélectionné.";
        }
      });
      fileInput.dataset.vaFileFeedbackBound = "true";
    }

    if (imageInput && imageInput.dataset.vaFileFeedbackBound !== "true") {
      imageInput.addEventListener("input", () => {
        if (imageInput.value.trim()) {
          fileInput.value = "";
          status.textContent = "Aucun fichier sélectionné.";
        }
      });
      imageInput.dataset.vaFileFeedbackBound = "true";
    }

    const destinationLabel = root.querySelector('label[for="adUrl"]');
    if (destinationLabel && !destinationLabel.textContent.includes("Page VAlex")) {
      destinationLabel.textContent = "Page VAlex de destination (facultatif)";
    }

    if (!root.querySelector("#adDestinationHelp")) {
      const destinationInput = root.querySelector("#adUrl");
      if (destinationInput) {
        const help = document.createElement("div");
        help.id = "adDestinationHelp";
        help.className = "hint";
        help.textContent = "Indiquez une page interne VAlex, par exemple /boutique/ma-boutique. Laissez vide pour ne pas ajouter de lien.";
        destinationInput.insertAdjacentElement("afterend", help);
      }
    }
  }

  function enhance() {
    enhancePriceTables();
    enhanceFileField();
  }

  enhance();
  if (document.body && typeof MutationObserver === "function") {
    const observer = new MutationObserver(enhance);
    observer.observe(document.body, { childList: true, subtree: true });
  }
})();
