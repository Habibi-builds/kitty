/**
 * Checking a Stellar wallet address (G…) without loading the Stellar SDK, so
 * pages can validate as people type and still load fast.
 *
 * An address is base32 text that decodes to 35 bytes: a version byte (6 << 3
 * for a public key), the 32-byte key, and a 2-byte CRC16-XModem checksum.
 * Checking the checksum catches typos, like the SDK's StrKey does.
 */

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const PUBLIC_KEY_VERSION = 6 << 3; // "G"

function base32Decode(s: string): Uint8Array | null {
  const out: number[] = [];
  let bits = 0;
  let value = 0;
  for (const ch of s) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  // Leftover bits must be zero padding.
  if (bits > 0 && (value & ((1 << bits) - 1)) !== 0) return null;
  return Uint8Array.from(out);
}

function crc16xmodem(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** True for a well-formed Stellar public address (G…, 56 characters, valid checksum). */
export function isWalletAddress(text: string): boolean {
  if (!/^G[A-Z2-7]{55}$/.test(text)) return false;
  const bytes = base32Decode(text);
  if (!bytes || bytes.length !== 35 || bytes[0] !== PUBLIC_KEY_VERSION) return false;
  const body = bytes.subarray(0, 33);
  const sum = bytes[33] | (bytes[34] << 8); // little-endian
  return crc16xmodem(body) === sum;
}
