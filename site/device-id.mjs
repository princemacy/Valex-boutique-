// Stable per-browser-installation VAlex device identifier.
// Stored in IndexedDB so Chat V2 and push subscriptions share the same identity.
const DB_NAME = "valex-device-registry-v1";
const STORE_NAME = "identity";
const RECORD_KEY = "device_id";

function makeUuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== "function") {
    throw new Error("Identifiant d’appareil sécurisé indisponible.");
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" +
    hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Stockage de l’appareil indisponible."));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Écriture de l’appareil impossible."));
    transaction.onabort = () => reject(transaction.error || new Error("Écriture de l’appareil annulée."));
  });
}

export async function getVAlexDeviceId() {
  if (typeof indexedDB === "undefined") {
    throw new Error("Ce navigateur ne permet pas d’enregistrer l’identité de l’appareil.");
  }

  const request = indexedDB.open(DB_NAME, 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME, { keyPath: "key" });
    }
  };
  const db = await requestResult(request);
  try {
    const read = db.transaction(STORE_NAME, "readonly");
    const existing = await requestResult(read.objectStore(STORE_NAME).get(RECORD_KEY));
    if (existing && typeof existing.value === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(existing.value)) {
      return existing.value;
    }

    const value = makeUuid();
    const write = db.transaction(STORE_NAME, "readwrite");
    write.objectStore(STORE_NAME).put({ key: RECORD_KEY, value });
    await transactionDone(write);
    return value;
  } finally {
    db.close();
  }
}
