(() => {
  "use strict";
  const button = document.getElementById("install-app");
  const status = document.getElementById("install-status");
  const name = document.body && document.body.dataset.appName || "VAlex";
  if (!button || !status) return;

  let deferredPrompt = null;
  const isStandalone = () =>
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    navigator.standalone === true;

  if (isStandalone()) {
    button.hidden = true;
    status.textContent = name + " est déjà ouvert en mode application.";
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event;
    button.hidden = false;
    status.textContent = "L’installation directe est disponible sur cet appareil.";
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    button.hidden = true;
    status.textContent = name + " a été installé sur cet appareil.";
  });

  button.addEventListener("click", async () => {
    if (!deferredPrompt) {
      status.textContent = "Utilisez le menu du navigateur pour ajouter cette application à l’écran d’accueil.";
      return;
    }
    const promptEvent = deferredPrompt;
    deferredPrompt = null;
    button.disabled = true;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      status.textContent = choice && choice.outcome === "accepted"
        ? "Installation acceptée. L’icône apparaîtra sur votre appareil."
        : "Installation non confirmée. Vous pouvez réessayer depuis le menu du navigateur.";
    } catch (_) {
      status.textContent = "Le navigateur n’a pas confirmé l’installation. Utilisez son menu pour réessayer.";
    } finally {
      button.disabled = false;
      button.hidden = true;
    }
  });

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      if (!isStandalone()) {
        status.textContent = "L’installation nécessite une connexion sécurisée. Ouvrez cette page sur valexboutique.store.";
      }
    });
  }
})();
