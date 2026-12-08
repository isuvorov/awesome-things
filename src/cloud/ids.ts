import { createHash, randomBytes } from 'node:crypto';

/**
 * Things Cloud ids are 16 random bytes in Base58 (Bitcoin alphabet) — the same strings
 * AppleScript hands back as `id`, so an id copied from one backend works in the other.
 */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function encodeBase58(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = '';
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  return '1'.repeat(zeros) + out;
}

/** A Base58 string that decodes to exactly 16 bytes. */
export function isCloudId(s: string): boolean {
  if (!s) return false;
  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;
  let n = 0n;
  for (let i = zeros; i < s.length; i++) {
    const idx = B58.indexOf(s[i] as string);
    if (idx < 0) return false;
    n = n * 58n + BigInt(idx);
  }
  let len = 0;
  while (n > 0n) {
    len++;
    n >>= 8n;
  }
  return zeros + len === 16;
}

/** A fresh id, shaped as a v4 UUID like the ones the Things apps mint. */
export function newCloudId(): string {
  const b = new Uint8Array(randomBytes(16));
  b[6] = ((b[6] as number) & 0x0f) | 0x40;
  b[8] = ((b[8] as number) & 0x3f) | 0x80;
  return encodeBase58(b);
}

/**
 * Accounts older than Things 3.4 still carry `Task3`-era records whose ids are plain
 * UUID strings. The apps address them by SHA-1 of that string (first 16 bytes, Base58);
 * a recurring instance (`<uuid>-YYYYMMDD`) hashes the uuid part first and appends the suffix.
 */
export function legacyCloudId(id: string): string {
  if (!id || isCloudId(id)) return id;
  const sha1 = (data: Uint8Array | string) =>
    new Uint8Array(createHash('sha1').update(data).digest());
  const m = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(-\d{8})$/i.exec(id);
  let input: Uint8Array | string = id;
  if (m) {
    const suffix = new TextEncoder().encode(m[2]);
    const joined = new Uint8Array(16 + suffix.length);
    joined.set(sha1(m[1] as string).slice(0, 16), 0);
    joined.set(suffix, 16);
    input = joined;
  }
  return encodeBase58(sha1(input).slice(0, 16));
}
