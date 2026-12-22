import { SecureRandom, WebCrypto } from "effect/crypto";

/** Mints one RFC 4122 id with the platform crypto when available. */
export function newWsId(): string {
  const crypto = WebCrypto.WebCrypto.defaultValue();
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : SecureRandom.uuidV4Unsafe();
}
