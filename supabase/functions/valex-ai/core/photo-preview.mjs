export function isOwnedAiPreviewPath(userId, path) {
  const owner = String(userId || "").trim();
  const candidate = String(path || "").trim();
  if (!owner || !candidate || !candidate.startsWith(owner + "/")) return false;
  const name = candidate.slice(owner.length + 1);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/i.test(name);
}

export function uniqueOwnedAiPreviewPaths(userId, paths) {
  if (!Array.isArray(paths)) return [];
  return [...new Set(paths.filter((path) => isOwnedAiPreviewPath(userId, path)))].slice(0, 12);
}
