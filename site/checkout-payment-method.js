// VAlex — NatCash est présélectionné pour les commandes externes.
function installNatCashCheckoutDefault() {
  const app = window.VAlexVideoApp;
  const V = app && app.V;
  const original = V && V.checkout;
  if (typeof original !== "function") return false;
  if (original.__valexNatCashDefault) return true;

  const wrapped = async function (...args) {
    const result = await original.apply(this, args);
    const view = document.getElementById("view");
    const natcash = view?.querySelector('input[name="valex-checkout-method"][value="natcash"]');

    // Le checkout garde sa logique d'origine : on déclenche simplement le sélecteur NatCash.
    if (natcash && !natcash.checked && !natcash.disabled) {
      natcash.checked = true;
      natcash.dispatchEvent(new Event("change", { bubbles: true }));
    }

    const currentView = document.getElementById("view");
    const subtitle = currentView?.querySelector(".phead__t .t-sub");
    if (subtitle) {
      subtitle.textContent = "Payez directement avec NatCash ou utilisez le solde disponible de votre Carte VAlex.";
    }

    // Le solde de la Carte VAlex se recharge par carte bancaire, notamment Mastercard.
    if (currentView) {
      const walker = document.createTreeWalker(currentView, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue && node.nodeValue.includes("Rechargez avec MonCash")) {
          node.nodeValue = node.nodeValue.replace(
            "Rechargez avec MonCash",
            "Rechargez votre Carte VAlex par carte bancaire, notamment Mastercard",
          );
        }
      }
    }
    return result;
  };

  Object.defineProperty(wrapped, "__valexNatCashDefault", { value: true });
  V.checkout = wrapped;
  return true;
}

if (!installNatCashCheckoutDefault()) {
  let attempts = 0;
  const timer = window.setInterval(() => {
    attempts += 1;
    if (installNatCashCheckoutDefault() || attempts >= 60) {
      window.clearInterval(timer);
    }
  }, 100);
}
