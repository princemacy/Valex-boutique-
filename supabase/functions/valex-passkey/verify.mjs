// Vérification d'une signature faite par le téléphone (WebAuthn), sans dépendance.
// Le visage et l'empreinte ne quittent jamais le téléphone.
const enc = new TextEncoder();
export const RP_ID = "valexboutique.store";
export const ORIGINS = ["https://valexboutique.store", "https://www.valexboutique.store"];

export function fromB64u(value) {
  const text = String(value || "");
  if (!/^[A-Za-z0-9_-]{1,4000}$/.test(text)) throw new Error("format");
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "="));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
export function toB64u(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const sha = async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

function checkClient(clientBytes, type, challenge, origins) {
  const client = JSON.parse(new TextDecoder().decode(clientBytes));
  if (client.type !== type) throw new Error("type");
  if (client.challenge !== challenge) throw new Error("challenge");
  if (!origins.includes(client.origin)) throw new Error("origin");
}
// 37 premiers octets : empreinte du site, indicateurs, compteur.
async function checkAuthenticator(data, rpId) {
  if (data.length < 37) throw new Error("authenticator");
  if (!same(data.slice(0, 32), await sha(enc.encode(rpId)))) throw new Error("site");
  if ((data[32] & 0x01) === 0) throw new Error("presence");
  if ((data[32] & 0x04) === 0) throw new Error("verification"); // visage, empreinte ou code du téléphone
  return new DataView(data.buffer, data.byteOffset + 33, 4).getUint32(0);
}
// Signature ECDSA : DER (téléphone) vers r||s (WebCrypto).
function derToRaw(der) {
  let i = 0;
  const need = (ok) => { if (!ok) throw new Error("signature"); };
  need(der[i++] === 0x30); need(der[i++] === der.length - 2);
  const out = new Uint8Array(64);
  for (const at of [0, 32]) {
    need(der[i++] === 0x02);
    const size = der[i++];
    let part = der.slice(i, i + size); i += size;
    need(part.length === size && size > 0);
    while (part.length > 32 && part[0] === 0) part = part.slice(1);
    need(part.length <= 32);
    out.set(part, at + 32 - part.length);
  }
  need(i === der.length);
  return out;
}
async function importKey(spki, alg) {
  if (alg === -7) return crypto.subtle.importKey("spki", spki, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  if (alg === -257) return crypto.subtle.importKey("spki", spki, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  throw new Error("alg");
}

export async function verifyRegistration(r, challenge, { rpId = RP_ID, origins = ORIGINS } = {}) {
  checkClient(fromB64u(r.clientDataJSON), "webauthn.create", challenge, origins);
  const data = fromB64u(r.authenticatorData);
  const count = await checkAuthenticator(data, rpId);
  if ((data[32] & 0x40) === 0 || data.length < 56) throw new Error("credential");
  const idSize = new DataView(data.buffer, data.byteOffset + 53, 2).getUint16(0);
  const id = fromB64u(r.id);
  if (!same(data.slice(55, 55 + idSize), id)) throw new Error("credential");
  const alg = Number(r.alg);
  await importKey(fromB64u(r.publicKey), alg);
  return { id: toB64u(id), publicKey: toB64u(fromB64u(r.publicKey)), alg, count };
}

export async function verifyAssertion(r, challenge, stored, { rpId = RP_ID, origins = ORIGINS } = {}) {
  const client = fromB64u(r.clientDataJSON);
  checkClient(client, "webauthn.get", challenge, origins);
  const data = fromB64u(r.authenticatorData);
  const count = await checkAuthenticator(data, rpId);
  const key = await importKey(fromB64u(stored.public_key), Number(stored.alg));
  const hash = await sha(client);
  const signed = new Uint8Array(data.length + hash.length);
  signed.set(data); signed.set(hash, data.length);
  const signature = fromB64u(r.signature);
  const ok = Number(stored.alg) === -7
    ? await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, derToRaw(signature), signed)
    : await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed);
  if (!ok) throw new Error("signature");
  // Un compteur qui recule signale une clé copiée. Zéro : le téléphone n'en tient pas.
  if (count !== 0 && count <= Number(stored.sign_count)) throw new Error("counter");
  return { count };
}
