// Page du lien privé « envoyer une vidéo » créé par le connecteur VAlex.
(() => {
  "use strict";
  const MAX = 30 * 1024 * 1024;
  const TYPES = { mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime" };
  const token = location.hash.slice(1);
  const $ = (id) => document.getElementById(id);
  let file = null, extension = "", sending = false, previewUrl = "";

  const show = (id, visible) => $(id).classList.toggle("hidden", !visible);
  const say = (text, kind = "") => { $("status").textContent = text; $("status").className = "status" + (kind ? " " + kind : "") + (text ? "" : " hidden"); };
  const call = async (step, extra = {}) => {
    const response = await fetch("/api/product/v1/video-upload/" + step, {
      method: "POST", credentials: "omit", cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, ...extra })
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error && body.error.message || "VAlex ne répond pas. Réessayez dans un instant.");
    return body;
  };
  const extensionOf = (f) => Object.keys(TYPES).find((x) => TYPES[x] === String(f.type).toLowerCase())
    || (String(f.name).toLowerCase().match(/\.(mp4|webm|mov)$/) || [])[1] || "";

  function result(info) {
    show("form", false); show("lead", false);
    if (info.status === "published") {
      $("title").textContent = "Votre vidéo est publiée";
      say("Elle est visible dans le fil VAlex.", "ok");
      if (/^https:\/\/valexboutique\.store\//.test(info.url || "")) { $("open").href = info.url; show("open", true); }
    } else if (info.status === "rejected") {
      $("title").textContent = "Vidéo refusée";
      say((info.reason || "Elle ne respecte pas les règles VAlex.") + " Demandez un nouveau lien pour en envoyer une autre.", "bad");
    } else if (info.status === "pending") {
      $("title").textContent = "Vidéo reçue, contrôle en cours";
      say("Le résultat s’affichera ici. Vous pouvez aussi fermer la page et le demander à votre assistant.");
      return true;
    } else {
      $("title").textContent = "Vidéo reçue, pas encore publiée";
      say((info.reason || "Elle demande une vérification.") + " Votre assistant peut suivre son statut.");
    }
    return false;
  }
  async function follow(info) {
    for (let i = 0; result(info) && i < 30; i++) {
      await new Promise((done) => setTimeout(done, 6000));
      try { info = await call("info"); } catch (_) { /* coupure passagère : on réessaie */ }
    }
  }
  const upload = (start) => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let idle = 0;
    const alive = () => { clearTimeout(idle); idle = setTimeout(() => xhr.abort(), 180000); };
    const broken = () => { clearTimeout(idle); reject(new Error("L’envoi a été coupé. Vérifiez votre connexion, puis réessayez.")); };
    xhr.open("POST", "/api/media/video/upload");
    xhr.setRequestHeader("Content-Type", TYPES[extension]);
    xhr.setRequestHeader("X-Valex-Video-Ticket", start.ticket);
    xhr.setRequestHeader("X-File-Size", String(file.size));
    xhr.setRequestHeader("X-Media-Kind", "post");
    xhr.setRequestHeader("X-Media-Id", start.post_id);
    xhr.upload.onprogress = (event) => {
      alive();
      const value = Math.min(100, Math.round(event.loaded / file.size * 100));
      $("progress").value = value; $("percent").textContent = value + " %";
    };
    xhr.onload = () => {
      clearTimeout(idle);
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(xhr.status === 429 ? "Trop d’envois pour le moment. Réessayez dans une minute." : "VAlex n’a pas pu enregistrer la vidéo. Réessayez."));
    };
    xhr.onerror = broken; xhr.onabort = broken;
    alive(); xhr.send(file);
  });

  $("file").addEventListener("change", () => {
    const chosen = $("file").files[0];
    if (!chosen || sending) return;
    file = null; $("send").disabled = true; say("");
    extension = extensionOf(chosen);
    if (!extension) return say("Ce fichier n’est pas une vidéo MP4, WebM ou MOV.", "bad");
    if (!chosen.size || chosen.size > MAX) return say("Cette vidéo dépasse 30 Mo. Raccourcissez-la ou réduisez sa qualité, puis choisissez-la de nouveau.", "bad");
    file = chosen;
    $("pick-text").textContent = "Choisir une autre vidéo";
    $("pick-note").textContent = chosen.name + " · " + (chosen.size / 1048576).toFixed(1).replace(".", ",") + " Mo";
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(chosen); $("preview").src = previewUrl; show("preview", true);
    $("send").disabled = false;
  });
  $("send").addEventListener("click", async () => {
    if (!file || sending) return;
    sending = true; $("send").disabled = true; $("file").disabled = true; show("progress-box", true);
    $("progress").value = 0; $("percent").textContent = "0 %";
    say("Envoi de la vidéo…");
    try {
      const start = await call("start", { extension });
      await upload(start);
      say("Vidéo reçue. Contrôle en cours, cela peut prendre une minute…");
      let info;
      try { info = await call("finish", { ticket: start.ticket }); }
      catch (error) { info = await call("info"); if (info.state !== "sent") throw error; }
      sending = false;
      await follow(info);
    } catch (error) {
      sending = false; $("send").disabled = false; $("file").disabled = false; show("progress-box", false);
      $("send").textContent = "Réessayer";
      say(error instanceof TypeError ? "Pas de connexion. Vérifiez internet, puis réessayez." : error.message, "bad");
    }
  });
  addEventListener("beforeunload", (event) => { if (sending) event.preventDefault(); });

  (async () => {
    if (!/^vvl_[A-Za-z0-9_-]{43}$/.test(token)) {
      $("lead").textContent = "Ce lien est incomplet. Demandez-en un nouveau à votre assistant."; return;
    }
    try {
      const info = await call("info");
      if (info.state === "sent") return void follow(info);
      if (info.state === "expired") { $("lead").textContent = "Ce lien a expiré. Demandez-en un nouveau à votre assistant."; return; }
      const details = [info.title && "« " + info.title + " »", info.product && "pour le produit " + info.product, info.shop && "boutique " + info.shop].filter(Boolean);
      $("lead").textContent = details.length ? details.join(", ") + "." : "Choisissez la vidéo à publier sur VAlex.";
      show("form", true);
    } catch (error) { $("lead").textContent = error instanceof TypeError ? "Pas de connexion. Rechargez la page." : error.message; }
  })();
})();
