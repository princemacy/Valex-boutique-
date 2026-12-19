export function normalizeAmbassadorProfile(platform, rawUrl) {
  const key = String(platform || "").trim().toLowerCase();
  const raw = String(rawUrl || "").trim();
  if (!raw) return { ok: false, reason: "Ajoutez le lien public de votre profil." };
  const candidate = /^https?:\/\//i.test(raw) ? raw : "https://" + raw.replace(/^\/+/, "");
  let parsed;
  try { parsed = new URL(candidate); }
  catch { return { ok: false, reason: "Le lien ne peut pas être lu. Collez l’adresse de votre profil public." }; }
  if (!["https:", "http:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    return { ok: false, reason: "Utilisez un lien public HTTPS, sans identifiant ni mot de passe dans l’adresse." };
  }
  const host = parsed.hostname.toLowerCase();
  const domains = {
    tiktok: ["tiktok.com"], instagram: ["instagram.com"], youtube: ["youtube.com"],
    facebook: ["facebook.com", "fb.com"], twitch: ["twitch.tv"], x: ["x.com", "twitter.com"]
  };
  const allowed = domains[key] || [];
  if (!allowed.some(domain => host === domain || host.endsWith("." + domain))) {
    return { ok: false, reason: "Ce lien ne correspond pas à la plateforme sélectionnée. Vérifiez le réseau social et le lien de votre profil." };
  }
  let path;
  try { path = decodeURIComponent(parsed.pathname).replace(/\/+$/, "") || "/"; }
  catch { return { ok: false, reason: "Le chemin de ce lien est invalide." }; }
  const segments = path.split("/").filter(Boolean);
  const first = segments[0] || "";
  const reserved = {
    instagram: ["accounts","about","explore","reels","stories","direct","p","ar","developer","legal"],
    facebook: ["share","watch","photo","photos","groups","events","marketplace","login","help","privacy","reel","story","posts"],
    x: ["home","explore","search","notifications","messages","i","settings","compose","intent"]
  };
  let handle = "";
  if (key === "tiktok" && /^@[A-Za-z0-9._]{1,100}$/.test(first)) {
    handle = first.slice(1);
  } else if (key === "instagram" && /^[A-Za-z0-9._]{1,30}$/.test(first) &&
      !reserved.instagram.includes(first.toLowerCase()) && segments.length === 1) {
    handle = first;
  } else if (key === "youtube") {
    const channel = path.match(/^\/(?:@([A-Za-z0-9._-]{1,100})|(?:channel|c|user)\/([A-Za-z0-9._-]{1,100}))(?:\/(?:videos|shorts|featured))?$/i);
    if (channel) handle = channel[1] || channel[2] || "";
  } else if (key === "facebook") {
    if (/^\/profile\.php$/i.test(path)) handle = new URLSearchParams(parsed.search).get("id") || "";
    else if (/^[A-Za-z0-9.]{3,100}$/.test(first) && !reserved.facebook.includes(first.toLowerCase()) && segments.length === 1) handle = first;
  } else if (key === "twitch" && /^[A-Za-z0-9_]{1,25}$/.test(first) && segments.length === 1) {
    handle = first;
  } else if (key === "x" && /^[A-Za-z0-9_]{1,15}$/.test(first) &&
      !reserved.x.includes(first.toLowerCase()) && segments.length === 1) {
    handle = first;
  }
  if (!handle) {
    return { ok: false, reason: "Ce lien semble mener à une vidéo, une publication ou une page secondaire, pas directement à votre profil public." };
  }
  const canonicalHost = parsed.hostname.toLowerCase();
  const canonicalPath = path === "/" ? "" : path;
  const canonicalQuery = key === "facebook" && /^\/profile\.php$/i.test(path)
    ? "?id=" + encodeURIComponent(handle) : "";
  return { ok: true, url: "https://" + canonicalHost + canonicalPath + canonicalQuery, handle };
}
