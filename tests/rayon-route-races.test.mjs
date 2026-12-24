import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");

test("une réponse Rayon ne peut pas remplacer une route arrivée après elle", () => {
  const start = html.indexOf("async rayon(slug){");
  const end = html.indexOf("async search(q){", start);
  assert.ok(start >= 0 && end > start, "vue Rayon trouvée");
  const method = html.slice(start, end);

  assert.match(method, /const routeToken=location\.hash/,
    "la vue doit mémoriser la route qui a lancé la requête");
  assert.match(method, /const resultNode=\$\('#res'\)/,
    "la vue doit conserver son propre conteneur de résultat");
  assert.match(method, /let paintToken=0/,
    "les changements rapides de filtres doivent être ordonnés");
  assert.match(method, /if\(location\.hash!==routeToken\|\|!resultNode(?:\?\.|\.)isConnected\|\|currentPaint!==paintToken\)return;/,
    "une réponse d'une ancienne route ou d'un ancien filtre doit être ignorée");
  assert.match(method, /resultNode\.innerHTML=/,
    "le rendu doit cibler le conteneur capturé, jamais un #res global réutilisé");
});
