import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPrivatePreviewUrls,
  imagePreviewItems,
  photoActionFor,
  photoActionsFor,
  privatePreviewPaths,
} from "../site/ai-photo-core.mjs";

test("les actions rapides proposées à Luma gratuit n'exposent pas les options Pro", () => {
  const free = photoActionsFor(false);
  const pro = photoActionsFor(true);
  assert.deepEqual(free.map((item) => item.action), ["light_enhance", "remove_background", "new_scene"]);
  assert.ok(!free.some((item) => item.action === "pro_background"));
  assert.ok(pro.some((item) => item.action === "pro_background"));
});

test("les demandes en langage naturel sont routées vers la bonne action photo", () => {
  assert.equal(photoActionFor("détourer le fond"), "remove_background");
  assert.equal(photoActionFor("fond blanc studio"), "pro_background");
  assert.equal(photoActionFor("nouveau décor extérieur"), "new_scene");
  assert.equal(photoActionFor("trois variantes"), "three_variants");
  assert.equal(photoActionFor("valorise cette image"), "light_enhance");
});

test("les trois variantes enregistrées sous forme d'objets sont toutes affichées", () => {
  const items = imagePreviewItems({
    image: "https://private.example/one",
    images: [
      { url: "https://private.example/one", path: "owner/one.png" },
      { url: "https://private.example/two", path: "owner/two.png" },
      { url: "https://private.example/three", path: "owner/three.png" },
    ],
  });
  assert.deepEqual(items.map((item) => item.url), [
    "https://private.example/one",
    "https://private.example/two",
    "https://private.example/three",
  ]);
});

test("les chemins des aperçus expirés sont dédupliqués puis leurs URL sont renouvelées", () => {
  const messages = [{
    metadata: {
      image: "https://expired.example/one",
      images: [
        { url: "https://expired.example/one", path: "owner/one.png" },
        { url: "https://expired.example/two", path: "owner/two.png" },
      ],
    },
  }];
  assert.deepEqual(privatePreviewPaths(messages), ["owner/one.png", "owner/two.png"]);
  applyPrivatePreviewUrls(messages, [
    { path: "owner/one.png", url: "https://fresh.example/one" },
    { path: "owner/two.png", url: "https://fresh.example/two" },
  ]);
  assert.equal(messages[0].metadata.image, "https://fresh.example/one");
  assert.equal(messages[0].metadata.images[1].url, "https://fresh.example/two");
});
