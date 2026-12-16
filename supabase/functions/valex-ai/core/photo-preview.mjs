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

/**
 * Keep every source RGB channel; use only the segmentation alpha channel.
 * This prevents a cutout model from repainting product colours or details.
 * Both bitmaps must describe the exact same canvas; no resize is attempted.
 */
export function restoreOriginalRgbWithSegmentationAlpha(sourcePixels, mattePixels) {
  if (!sourcePixels || !mattePixels || sourcePixels.length !== mattePixels.length ||
      sourcePixels.length === 0 || sourcePixels.length % 4 !== 0) {
    throw new Error("Image et masque incompatibles : dimensions différentes.");
  }
  const output = Uint8Array.from(sourcePixels);
  for (let offset = 0; offset < output.length; offset += 4) {
    output[offset + 3] = mattePixels[offset + 3];
  }
  return output;
}
