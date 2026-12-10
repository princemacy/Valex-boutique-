/* VAlex loading animations — transforme les spinners de boutons en sac animé. */
(() => {
  "use strict";
  const HANDLE = "M404 262V192C412 105 466 54 540 54C614 54 666 108 678 200L681 262";
  const BODY = "M310 212C298 225 292 250 280 300L232 560Q222 610 262 640C320 665 640 620 750 590Q808 575 801 525L763 258Q755 215 710 211L398 198Q330 192 310 212Z";
  const CHECK = "M375 312L540 548L705 312";
  const common = 'fill="none" stroke="#F2AB07" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"';
  function svg(mode) {
    let content = "";
    if (mode === "draw") {
      content = [HANDLE, BODY, CHECK].map(d =>
        '<path class="fond" d="' + d + '" pathLength="1" ' + common + '/>' +
        '<path class="trace" d="' + d + '" pathLength="1" ' + common + '/>'
      ).join("");
    } else if (mode === "fill") {
      content =
        '<circle class="parcel parcel-1" cx="540" cy="40" r="34" fill="#171614"/>' +
        '<rect class="parcel parcel-2" x="508" y="8" width="64" height="64" rx="12" fill="#F2AB07"/>' +
        '<path class="parcel parcel-3" d="M540 2L580 72H500Z" fill="#171614"/>' +
        '<g class="bag"><path d="' + BODY + '" fill="#FFFCF7"/>' +
        '<path d="' + HANDLE + '" ' + common + '/><path d="' + BODY + '" ' + common + '/>' +
        '<path d="' + CHECK + '" ' + common + '/></g>';
    } else {
      content = '<g class="bag"><path d="' + HANDLE + '" ' + common + '/>' +
        '<path d="' + BODY + '" ' + common + '/><path d="' + CHECK + '" ' + common + '/></g>';
    }
    const svgEl = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svgEl.setAttribute("viewBox", "180 -60 660 750");
    svgEl.setAttribute("role", "img");
    svgEl.setAttribute("aria-label", mode === "fill" ? "Traitement de la commande" : "Chargement VAlex");
    svgEl.innerHTML = content;
    return svgEl;
  }
  function mark(mode) {
    const wrap = document.createElement("span");
    wrap.className = "va-loading-mark va-loading-mark--" + mode;
    wrap.setAttribute("aria-hidden", "true");
    wrap.appendChild(svg(mode));
    return wrap;
  }
  function enhance(button) {
    if (!(button instanceof HTMLButtonElement)) return;
    const isOrder = button.id === "kobara-place" && /préparation du paiement/i.test(button.textContent || "");
    const spinner = button.querySelector(".spin");
    if (!isOrder && !spinner) {
      if (!button.disabled) { delete button.dataset.vaLoading; button.classList.remove("va-is-loading"); }
      return;
    }
    if (button.dataset.vaLoading === "1") return;
    const label = isOrder ? "Préparation du paiement…" :
      (button.textContent || "").replace(/\s+/g, " ").trim() || "Chargement…";
    const isLogin = button.id === "liGo" || button.id === "gIn" || /connexion/i.test(label);
    const mode = isOrder ? "fill" : isLogin ? "draw" : "swing";
    button.dataset.vaLoading = "1";
    button.classList.add("va-is-loading");
    button.replaceChildren(mark(mode));
    const text = document.createElement("span");
    text.textContent = label;
    button.appendChild(text);
  }
  function scan(root) {
    if (root instanceof HTMLButtonElement) enhance(root);
    if (root && root.querySelectorAll) root.querySelectorAll("button").forEach(enhance);
  }

  function replaceBootLogo() {
    const logo = document.querySelector(".boot__logo");
    if (!logo || logo.dataset.vaLoginAnimation === "1") return;
    const wrap = document.createElement("div");
    wrap.className = "va-boot-login";
    wrap.setAttribute("role", "img");
    wrap.setAttribute("aria-label", "VAlex — préparation");
    wrap.innerHTML = '<svg viewBox="180 -60 660 750" aria-hidden="true" focusable="false">' +
      '<path class="va-boot-wave va-boot-wave-1" d="M236 444C190 474 167 520 168 562C170 630 245 665 342 663C480 661 660 626 782 590C650 614 470 643 340 642C260 641 197 610 196 547C196 508 211 478 236 444Z"/>' +
      '<path class="va-boot-wave va-boot-wave-2" d="M555 689C690 628 890 557 1040 555C1085 555 1118 561 1141 571C1095 567 1055 566 1000 573C855 592 695 640 555 689Z"/>' +
      '<g class="va-boot-bag"><path class="va-boot-trace" d="M404 262V192C412 105 466 54 540 54C614 54 666 108 678 200L681 262"/>' +
      '<path class="va-boot-trace" d="M310 212C298 225 292 250 280 300L232 560Q222 610 262 640C320 665 640 620 750 590Q808 575 801 525L763 258Q755 215 710 211L398 198Q330 192 310 212Z"/>' +
      '<path class="va-boot-trace" d="M375 312L540 548L705 312"/></g></svg>' +
      '<span class="va-boot-word">VAlex</span>';
    logo.replaceWith(wrap);
  }

  replaceBootLogo();
  scan(document);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "childList") {
        if (record.target instanceof HTMLButtonElement) enhance(record.target);
        record.addedNodes.forEach(node => {
          if (node.nodeType === 1) scan(node);
        });
      }
    }
  });
  observer.observe(document.documentElement, {subtree:true, childList:true});
  document.addEventListener("click", event => {
    const button = event.target.closest && event.target.closest("#gIn");
    if (!button || button.disabled) return;
    const original = button.innerHTML;
    button.dataset.vaLoading = "1";
    button.dataset.vaGooglePending = "1";
    button.classList.add("va-is-loading");
    button.replaceChildren(mark("draw"));
    const text = document.createElement("span");
    text.textContent = "Connexion à Google…";
    button.appendChild(text);
    window.setTimeout(() => {
      if (button.isConnected && button.dataset.vaGooglePending === "1") {
        button.innerHTML = original;
        delete button.dataset.vaGooglePending;
        delete button.dataset.vaLoading;
        button.classList.remove("va-is-loading");
      }
    }, 10000);
  }, true);
})();
