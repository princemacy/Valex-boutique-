// Page d'un lien de défi (/d/CODE) : compte un vrai clic, puis ouvre la boutique.
// Le navigateur appelle la base directement : elle voit la vraie adresse IP et décide seule.
(() => {
  "use strict";
  const page = document.getElementById("defi");
  if (!page) return;
  const { code, target, api, key } = page.dataset;
  let gone = false;
  const open = (path) => {
    if (gone) return;
    gone = true;
    // Seulement une page de VAlex.
    location.replace(/^\/(?!\/)/.test(path || "") ? path : target || "/");
  };
  const uuid = () => crypto.randomUUID ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
      (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
  let device = "";
  try { device = localStorage.getItem("valex_defi_appareil") || ""; } catch (_) {}
  if (!/^[0-9a-f-]{36}$/.test(device)) {
    device = uuid();
    try { localStorage.setItem("valex_defi_appareil", device); } catch (_) {}
  }
  const count = () => {
    fetch(api + "/rest/v1/rpc/challenge_click", {
      method: "POST",
      keepalive: true,
      headers: { apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ p_code: code, p_device: device }),
    }).then((r) => r.ok ? r.json() : null).then((d) => open(d && d.target)).catch(() => open(target));
  };
  // Un aperçu ou une page chargée en cachette ne compte pas : il faut la voir.
  const start = () => { setTimeout(count, 600); setTimeout(() => open(target), 5000); };
  if (document.visibilityState === "visible") start();
  else document.addEventListener("visibilitychange", function seen() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", seen);
    start();
  });
})();
