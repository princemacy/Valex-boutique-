(() => {
  "use strict";
  const button = document.getElementById("install");
  const status = document.getElementById("status");
  const help = document.getElementById("help");
  const instructions = document.getElementById("instructions");
  if (!button || !status) return;
  let deferredPrompt = null;
  const ua = navigator.userAgent || "";
  const ios = /iphone|ipad|ipod/i.test(ua);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

  if ("serviceWorker" in navigator && window.isSecureContext) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(registration => registration.update().catch(() => {}))
        .catch(() => {
          status.textContent = "L’installation est possible, mais la préparation hors ligne n’a pas été confirmée.";
        });
    }, { once: true });
  }

  if (standalone) {
    button.hidden = true;
    status.textContent = "VAlex Gestion des accès est déjà ouverte en mode installé.";
  } else if (ios) {
    help.hidden = false;
    instructions.textContent = "Dans Safari, touchez Partager, puis « Sur l’écran d’accueil », et confirmez avec « Ajouter ».";
    button.textContent = "Voir les étapes d’installation";
  } else {
    help.hidden = true;
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    deferredPrompt = event;
    button.disabled = false;
    status.textContent = "L’application est prête à être installée sur cet appareil.";
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    button.hidden = true;
    status.textContent = "Installation confirmée. Ouvrez l’icône VAlex Accès depuis votre écran d’accueil.";
  });

  button.addEventListener("click", async () => {
    if (ios || !deferredPrompt) {
      help.hidden = false;
      if (!ios) instructions.textContent = "Dans Chrome, ouvrez le menu ⋮ puis choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ». Le nom affiché sera VAlex Accès.";
      status.textContent = "Suivez les étapes du navigateur pour installer l’application.";
      return;
    }
    const prompt = deferredPrompt;
    deferredPrompt = null;
    button.disabled = true;
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      status.textContent = choice && choice.outcome === "accepted"
        ? "Installation acceptée. L’application apparaîtra sur votre écran d’accueil."
        : "Installation non confirmée. Vous pourrez réessayer depuis le menu du navigateur.";
    } catch (_) {
      status.textContent = "L’installation n’a pas pu être confirmée. Utilisez le menu du navigateur pour réessayer.";
    } finally {
      button.disabled = false;
    }
  });
})();
