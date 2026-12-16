export function photoActionFor(text) {
  const value = String(text || "").toLowerCase();
  if (/(fond blanc|white background|fond studio blanc)/.test(value)) return "pro_background";
  if (/(supprimer|retirer|enlever|effacer|détourer).{0,40}(fond|arrière-plan)|remove background/.test(value)) return "remove_background";
  if (/(trois|3).{0,20}(variantes|versions)|three variants/.test(value)) return "three_variants";
  if (/(nouveau décor|new scene|mise en scène|ambiance)/.test(value)) return "new_scene";
  if (/(retouche avancée|retouche précise)/.test(value)) return "protected_retouch";
  return "light_enhance";
}

export function photoActionsFor(isProSeller) {
  const actions = [
    {
      action: "light_enhance",
      label: "Améliorer doucement",
      prompt: "Améliore légèrement la luminosité et la netteté de cette photo sans changer les dimensions, la forme, la taille relative, les couleurs distinctives, les inscriptions ni les détails du produit."
    },
    {
      action: "remove_background",
      label: "Détourer le fond",
      prompt: "Retire uniquement l’arrière-plan. Conserve le produit original, sa forme, ses proportions, sa taille dans l’image, ses couleurs, ses inscriptions et ses détails."
    },
    {
      action: "new_scene",
      label: "Nouveau décor",
      prompt: "Crée un décor commercial adapté autour du produit. Le produit doit provenir de la photo originale et ne doit pas être redessiné, agrandi, réduit ou déformé."
    }
  ];
  if (isProSeller) {
    actions.push({
      action: "pro_background",
      label: "Fond blanc studio",
      prompt: "Place le produit détouré sur un fond blanc de studio. Ne redessine pas le produit et ne change pas sa taille, sa forme ni ses proportions."
    });
  }
  return actions;
}

export function imagePreviewItems(metadata = {}) {
  const source = Array.isArray(metadata.images) ? metadata.images : [];
  const items = source.map((item) => {
    if (typeof item === "string") return { url: item, path: null };
    if (!item || typeof item !== "object") return null;
    return {
      url: typeof item.url === "string" ? item.url : "",
      path: typeof item.path === "string" ? item.path : null
    };
  }).filter((item) => item && item.url);

  if (!items.length && typeof metadata.image === "string" && metadata.image) {
    items.push({ url: metadata.image, path: typeof metadata.image_path === "string" ? metadata.image_path : null });
  }

  const seen = new Set();
  return items.filter((item) => {
    const key = item.path || item.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}

export function privatePreviewPaths(messages) {
  const paths = new Set();
  for (const message of Array.isArray(messages) ? messages : []) {
    const metadata = message?.metadata || {};
    for (const item of Array.isArray(metadata.images) ? metadata.images : []) {
      if (item && typeof item === "object" && typeof item.path === "string" && item.path) {
        paths.add(item.path);
      }
    }
    if (typeof metadata.image_path === "string" && metadata.image_path) paths.add(metadata.image_path);
  }
  return [...paths].slice(0, 12);
}

export function applyPrivatePreviewUrls(messages, refreshed) {
  const byPath = new Map();
  for (const item of Array.isArray(refreshed) ? refreshed : []) {
    if (item && typeof item.path === "string" && typeof item.url === "string" && item.url) {
      byPath.set(item.path, item.url);
    }
  }
  for (const message of Array.isArray(messages) ? messages : []) {
    const metadata = message?.metadata;
    if (!metadata || typeof metadata !== "object") continue;
    if (Array.isArray(metadata.images)) {
      metadata.images = metadata.images.map((item) => {
        if (!item || typeof item !== "object" || typeof item.path !== "string") return item;
        const url = byPath.get(item.path);
        return url ? { ...item, url } : item;
      });
      const first = metadata.images.find((item) => item && typeof item === "object" && item.url);
      if (first?.url) metadata.image = first.url;
    }
    if (typeof metadata.image_path === "string" && byPath.has(metadata.image_path)) {
      metadata.image = byPath.get(metadata.image_path);
    }
  }
  return messages;
}
