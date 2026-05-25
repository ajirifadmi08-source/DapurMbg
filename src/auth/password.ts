import crypto from "node:crypto";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 64;

export type PasswordHash = {
  algorithm: "scrypt";
  salt: string;
  hash: string;
};

export function hashPassword(password: string): PasswordHash {
  const salt = crypto.randomBytes(16).toString("base64url");
  const derived = crypto.scryptSync(password, salt, KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 128 * 1024 * 1024,
  });

  return { algorithm: "scrypt", salt, hash: derived.toString("base64url") };
}

export function verifyPassword(password: string, stored: PasswordHash): boolean {
  if (stored.algorithm !== "scrypt") return false;
  const derived = crypto.scryptSync(password, stored.salt, KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 128 * 1024 * 1024,
  });

  const a = Buffer.from(stored.hash, "base64url");
  const b = derived;
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
