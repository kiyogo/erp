/**
 * Canonical Identity Contract for KIYOVN ERP Frontend.
 *
 * Rules:
 * - Server-owned `id` (UUID) is the single canonical relational key across entities.
 * - For `/collections/:scope/:key`, `key` maps to DB `record_key` (distinct from row UUID `id`).
 * - Client-only optimistic items MUST carry a `temp_` prefix and MUST strip `temp_` IDs/keys before persistence.
 * - Never generate entity IDs with `Date.now()` or `Math.random()`.
 */

export const CANONICAL_ID_CONTRACT = Object.freeze({
  idField: 'id',
  collectionKeyField: 'key',
  tempPrefix: 'temp_',
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let clientIdCounter = 0;

export function isCanonicalUuid(value: unknown): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function generateEntityUuid(): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  clientIdCounter += 1;
  return `client-uuid-${clientIdCounter}`;
}

export function generateShortCode(length = 8): string {
  return generateEntityUuid().replace(/-/g, '').slice(0, Math.max(4, length)).toUpperCase();
}

export function createTempClientKey(prefix = 'rec'): string {
  const safePrefix = String(prefix || 'rec').replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || 'rec';
  return `${CANONICAL_ID_CONTRACT.tempPrefix}${safePrefix}_${generateEntityUuid()}`;
}

export function isTempClientKey(value: unknown): boolean {
  return typeof value === 'string' && value.trim().startsWith(CANONICAL_ID_CONTRACT.tempPrefix);
}

/**
 * Resolve the canonical entity ID (`id` first, then `key`), ignoring client temporary keys when a server ID exists.
 */
export function resolveCanonicalEntityId(record: Record<string, any> | null | undefined): string {
  if (!record || typeof record !== 'object') return '';
  const id = record.id !== undefined && record.id !== null ? String(record.id).trim() : '';
  if (id && !isTempClientKey(id)) return id;
  const key = record.key !== undefined && record.key !== null ? String(record.key).trim() : '';
  if (key && !isTempClientKey(key)) return key;
  return id || key || '';
}

/**
 * Resolve the logical collection record_key (`key` first, then `id`) for `/collections/:scope/:key` calls.
 */
export function resolveCollectionRecordKey(record: Record<string, any> | null | undefined): string {
  if (!record || typeof record !== 'object') return '';
  const key = record.key !== undefined && record.key !== null ? String(record.key).trim() : '';
  if (key && !isTempClientKey(key)) return key;
  const id = record.id !== undefined && record.id !== null ? String(record.id).trim() : '';
  if (id && !isTempClientKey(id)) return id;
  return '';
}

/**
 * Strip temporary client-generated `temp_*` keys before sending payloads to backend APIs.
 */
export function stripTempKeysForPersistence<T extends Record<string, any>>(record: T): Record<string, any> {
  const next: Record<string, any> = { ...record };
  if (isTempClientKey(next.id)) delete next.id;
  if (isTempClientKey(next.key)) delete next.key;
  return next;
}

/**
 * Match a record against an identifier (`id`, `key`, or legacy `code`).
 */
export function matchesRecordIdentifier(item: any, targetKey: string): boolean {
  if (!item || typeof item !== 'object' || !targetKey) return false;
  const normalizedTarget = String(targetKey).trim();
  if (!normalizedTarget) return false;
  const candidates = [item.id, item.key, item.code]
    .filter((val) => val !== undefined && val !== null && String(val).trim() !== '')
    .map((val) => String(val).trim());
  return candidates.includes(normalizedTarget);
}
