import test from "node:test";
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, createHash, randomBytes } from "node:crypto";
import { RP_ID, toB64u, verifyAssertion } from "../supabase/functions/valex-passkey/verify.mjs";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const stored = { public_key: toB64u(publicKey.export({ type: "spki", format: "der" })), alg: -7, sign_count: 3 };
function sign({ challenge, origin = "https://valexboutique.store", type = "webauthn.get", flags = 0x05, count = 4, rp = RP_ID }) {
  const client = Buffer.from(JSON.stringify({ type, challenge, origin }));
  const counter = Buffer.alloc(4); counter.writeUInt32BE(count);
  const data = Buffer.concat([createHash("sha256").update(rp).digest(), Buffer.from([flags]), counter]);
  const signature = createSign("SHA256").update(Buffer.concat([data, createHash("sha256").update(client).digest()])).sign(privateKey);
  return { clientDataJSON: toB64u(client), authenticatorData: toB64u(data), signature: toB64u(signature) };
}

test("une signature du téléphone est acceptée, cent fois de suite", async () => {
  for (let i = 0; i < 100; i++) {
    const challenge = toB64u(randomBytes(32));
    assert.deepEqual(await verifyAssertion(sign({ challenge }), challenge, stored), { count: 4 });
  }
});

test("les triches sont refusées", async () => {
  const challenge = toB64u(randomBytes(32));
  const cases = { challenge: { challenge: "autre" }, origin: { challenge, origin: "https://valexboutique.store.evil.com" },
    type: { challenge, type: "webauthn.create" }, verification: { challenge, flags: 0x01 }, counter: { challenge, count: 3 }, site: { challenge, rp: "evil.com" } };
  for (const [message, options] of Object.entries(cases))
    await assert.rejects(verifyAssertion(sign(options), challenge, stored), { message });
  const good = sign({ challenge });
  await assert.rejects(verifyAssertion({ ...good, signature: sign({ challenge: "x" }).signature }, challenge, stored), { message: "signature" });
});
