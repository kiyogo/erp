import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure local .env is loaded before resolving KIYOVN_DATA_DIR / master key even if node was invoked without --env-file=.env.
if (
  !process.env.KIYOVN_DATA_DIR
  && !process.env.JWT_SECRET
  && !process.env.NODE_TEST_CONTEXT
  && process.env.NODE_ENV !== 'test'
) {
  const envFile = path.join(__dirname, '.env');
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

const DATA_DIR = path.resolve(process.env.KIYOVN_DATA_DIR || path.join(__dirname, '../data'));

const DEFAULT_KEY_VERSION = process.env.KIYOVN_KEY_VERSION || 'v1';

/**
 * Get or load Master Key (256-bit CSPRNG).
 * Never hardcoded. Loaded from environment or secure local store in dev.
 */
export async function getMasterKey() {
  const envKey = process.env.KIYOVN_MASTER_KEY?.trim();
  if (envKey) {
    if (/^[0-9a-fA-F]{64}$/.test(envKey)) {
      return Buffer.from(envKey, 'hex');
    }
    if (/^[A-Za-z0-9_-]{43,44}$/.test(envKey)) {
      return Buffer.from(envKey, 'base64url');
    }
    return createHash('sha256').update(envKey).digest();
  }

  const keyPath = path.join(DATA_DIR, '.kiyovn-master.key');
  try {
    const raw = (await readFile(keyPath, 'utf8')).trim();
    if (raw.length === 64) return Buffer.from(raw, 'hex');
  } catch {}

  // Generate 256-bit CSPRNG key for local dev if not present
  const generated = randomBytes(32);
  try {
    await writeFile(keyPath, `${generated.toString('hex')}\n`, { encoding: 'utf8', mode: 0o600 });
  } catch {}
  return generated;
}

const masterKeyBuffer = await getMasterKey();

/**
 * Derive domain-specific subkeys using standard HKDF-SHA256 (RFC 5869).
 * Compromising one domain key does NOT compromise other domains or the master key.
 */
export function deriveSubkey(domain, version = DEFAULT_KEY_VERSION) {
  const info = `KIYOVN-Secure-Envelope-${domain}-${version}`;
  const salt = Buffer.from(`kiyovn-salt-${version}`, 'utf8');
  const derived = hkdfSync('sha256', masterKeyBuffer, salt, Buffer.from(info, 'utf8'), 32);
  return Buffer.from(derived);
}

// Pre-derived domain subkeys for performance
const DOMAIN_SUBKEYS = {
  employee: deriveSubkey('employee-data'),
  profile: deriveSubkey('user-profile'),
  salary: deriveSubkey('salary-data'),
  contract: deriveSubkey('contract-data'),
  finance: deriveSubkey('finance-data'),
  crm: deriveSubkey('crm-data'),
  document: deriveSubkey('document-data'),
  system: deriveSubkey('system-data'),
  blind_index: deriveSubkey('blind-index'),
};

/**
 * Standard AES-256-GCM Encryption with fresh 12-byte IV for every encryption.
 * Returns KIYOVN Secure Envelope v1 structure.
 */
export function encryptField(plainText, domain = 'employee', version = DEFAULT_KEY_VERSION) {
  if (plainText === null || plainText === undefined || plainText === '') return plainText;
  const str = String(plainText);
  const key = DOMAIN_SUBKEYS[domain] || deriveSubkey(domain, version);
  const iv = randomBytes(12); // 96-bit IV standard for AES-GCM

  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope = {
    v: 1,
    kid: `${domain}-${version}`,
    alg: 'A256GCM',
    iv: iv.toString('base64url'),
    ciphertext: encrypted.toString('base64url'),
    tag: tag.toString('base64url'),
  };

  return `ENC:${JSON.stringify(envelope)}`;
}

/**
 * Standard AES-256-GCM Decryption with Authentication Tag verification (fail-closed for secrets).
 */
export function decryptSecretStrict(encryptedString, domain = 'employee') {
  if (encryptedString === null || encryptedString === undefined || encryptedString === '') return '';
  const str = String(encryptedString);
  if (!isEncrypted(str)) {
    if (/^(enc:|ENC:)/i.test(str) || str.trim().startsWith('{')) {
      throw new Error('Dữ liệu mã hóa không đúng định dạng phong bì bảo mật.');
    }
    return str;
  }

  const rawJson = str.startsWith('ENC:') ? str.slice(4) : str;
  const envelope = JSON.parse(rawJson);

  if (!envelope || envelope.alg !== 'A256GCM' || !envelope.iv || !envelope.ciphertext || !envelope.tag) {
    throw new Error('Phong bì mã hóa AES-256-GCM không hợp lệ.');
  }

  const keyDomain = envelope.kid ? String(envelope.kid).split('-')[0] : domain;
  const keyVersion = envelope.kid ? String(envelope.kid).split('-')[1] || 'v1' : 'v1';
  const key = DOMAIN_SUBKEYS[keyDomain] || deriveSubkey(keyDomain, keyVersion);

  const iv = Buffer.from(envelope.iv, 'base64url');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64url');
  const tag = Buffer.from(envelope.tag, 'base64url');

  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Safely inspect & decrypt a secret field without throwing on corrupt ciphertexts.
 */
export function tryDecryptSecret(encryptedString, domain = 'finance') {
  if (encryptedString === null || encryptedString === undefined || encryptedString === '') {
    return { value: '', error: false };
  }
  try {
    return { value: decryptSecretStrict(encryptedString, domain), error: false };
  } catch {
    return { value: '', error: true };
  }
}

/**
 * Standard AES-256-GCM Decryption with Authentication Tag verification.
 */
export function decryptField(encryptedString, domain = 'employee') {
  if (!isEncrypted(encryptedString)) return encryptedString;

  try {
    return decryptSecretStrict(encryptedString, domain);
  } catch {
    // Non-secret legacy display fields fall back when explicitly calling decryptField; use decryptSecretStrict for credentials/secrets.
    return encryptedString;
  }
}

/**
 * Check if string is formatted as an encrypted envelope.
 */
export function isEncrypted(value) {
  if (typeof value !== 'string') return false;
  return /^ENC:\s*\{/i.test(value) || value.startsWith('enc:v1:') || (value.startsWith('{"v":1,"kid":') && value.includes('"alg":"A256GCM"'));
}

/**
 * Blind Index for exact search without revealing plaintext.
 * Uses HMAC-SHA256 with domain-isolated search key.
 */
export function computeBlindIndex(value, fieldName = 'phone') {
  if (!value) return '';
  const normalized = String(value).trim().toLowerCase().replace(/[\s.-]/g, '');
  const blindKey = deriveSubkey(`blind-${fieldName}`);
  return createHmac('sha256', blindKey).update(normalized).digest('hex');
}

export default {
  getMasterKey,
  deriveSubkey,
  encryptField,
  decryptField,
  decryptSecretStrict,
  tryDecryptSecret,
  isEncrypted,
  computeBlindIndex,
};
