import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

let loadCounter = 0;

async function loadDataServiceModule(apiStub) {
  const source = readFileSync(new URL('../src/services/dataService.ts', import.meta.url), 'utf8');
  let { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  });
  outputText = outputText.replace(
    /import\s*\{([^}]+)\}\s*from ['"]\.\.\/api\/endpoints['"];?/,
    (_, names) => `const {${names}} = globalThis.__p2ConcurrencyTestApi;`,
  );
  globalThis.__p2ConcurrencyTestApi = apiStub;
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}#p2-${loadCounter++}`);
}

async function loadCanonicalIdModule() {
  const source = readFileSync(new URL('../src/utils/canonicalId.ts', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}#cid-${loadCounter++}`);
}

test('canonicalId utility enforces server-owned UUIDs and temp_ stripping', async () => {
  const cid = await loadCanonicalIdModule();
  assert.equal(cid.CANONICAL_ID_CONTRACT.idField, 'id');
  assert.equal(cid.CANONICAL_ID_CONTRACT.collectionKeyField, 'key');
  assert.equal(cid.CANONICAL_ID_CONTRACT.tempPrefix, 'temp_');

  const uuid = cid.generateEntityUuid();
  assert.equal(cid.isCanonicalUuid(uuid), true);
  assert.equal(cid.isCanonicalUuid('not-a-uuid'), false);

  const tempKey = cid.createTempClientKey('task');
  assert.equal(cid.isTempClientKey(tempKey), true);
  assert.equal(cid.resolveCanonicalEntityId({ id: tempKey, key: 'srv-key-1' }), 'srv-key-1');
  assert.equal(cid.resolveCollectionRecordKey({ id: 'row-1', key: 'rec-key-1' }), 'rec-key-1');

  const cleaned = cid.stripTempKeysForPersistence({ id: tempKey, key: tempKey, name: 'Valid' });
  assert.deepEqual(cleaned, { name: 'Valid' });
  assert.equal(cid.matchesRecordIdentifier({ id: 'u1', key: 'k1', code: 'C1' }, 'k1'), true);
});

test('dataService uses record-level CRUD with expectedUpdatedAt and rolls back on 409 conflict', async () => {
  const calls = [];
  let rejectUpdateWith409 = false;

  const apiStub = {
    collectionsApi: {
      get: async (scope) => ({
        data: {
          data: scope === 'business_org_units'
            ? [{ id: 'row-1', key: 'unit-1', code: 'DV-1', name: 'Khoi 1', status: 'Đang hoạt động' }]
            : [],
          versions: scope === 'business_org_units' ? { 'unit-1': '2026-12-08T10:00:00.000Z' } : {},
          maxUpdatedAt: '2026-12-08T10:00:00.000Z',
          pagination: { totalPages: 1 },
        },
      }),
      replace: async () => {
        calls.push({ op: 'replace' });
        throw new Error('replace must NOT be called for single-record CRUD');
      },
      create: async (scope, record) => {
        calls.push({ op: 'create', scope, record });
        return {
          data: {
            record: { ...record, id: 'server-uuid-new' },
            meta: { id: 'server-uuid-new', key: record.key, updatedAt: '2026-12-08T10:05:00.000Z' },
          },
        };
      },
      update: async (scope, recordKey, patch, options) => {
        calls.push({ op: 'update', scope, recordKey, patch, options });
        if (rejectUpdateWith409) {
          throw Object.assign(new Error('Conflict'), {
            response: { status: 409, data: { code: 'CONFLICT_STALE_RECORD', message: 'Bản ghi đã bị thay đổi bởi phiên khác.' } },
          });
        }
        return {
          data: {
            record: { id: 'row-1', key: recordKey, code: 'DV-1', ...patch },
            meta: { id: 'row-1', key: recordKey, updatedAt: '2026-12-08T10:06:00.000Z' },
          },
        };
      },
      remove: async (scope, recordKey) => {
        calls.push({ op: 'remove', scope, recordKey });
        return { data: { deleted: true } };
      },
    },
    auditLogsApi: { record: async () => ({}) },
  };

  try {
    const { dataService } = await loadDataServiceModule(apiStub);
    await dataService.refreshGenericData('business_org_units');
    const failures = [];
    dataService.onSaveFailure((msg) => failures.push(msg));

    // Create org unit -> must use POST create, NOT PUT replace
    dataService.addOrgUnit({ code: 'DV-2', name: 'Khoi 2', manager: '', headcount: 0, location: '', status: 'Đang hoạt động' });
    await new Promise((r) => setImmediate(r));
    assert.equal(calls.some((c) => c.op === 'create' && c.scope === 'business_org_units'), true);
    assert.equal(calls.some((c) => c.op === 'replace'), false);

    // Update org unit -> must pass expectedUpdatedAt from server versions map
    dataService.updateOrgUnit('unit-1', { name: 'Khoi 1 Updated' });
    await new Promise((r) => setImmediate(r));
    const updateCall = calls.find((c) => c.op === 'update' && c.recordKey === 'unit-1');
    assert.ok(updateCall);
    assert.equal(updateCall.options?.expectedUpdatedAt, '2026-12-08T10:00:00.000Z');

    // Simulate 409 conflict on next update -> must roll back cache and emit failure
    rejectUpdateWith409 = true;
    dataService.updateOrgUnit('unit-1', { name: 'Stale Overwrite' });
    await new Promise((r) => setImmediate(r));
    const currentUnit = dataService.getOrgUnits().find((u) => u.key === 'unit-1');
    assert.equal(currentUnit?.name, 'Khoi 1 Updated', 'cache must roll back on 409 conflict');
    assert.equal(failures.length, 1);
    assert.match(failures[0], /phiên khác/);

    // Delete org unit -> must use DELETE remove, NOT PUT replace
    dataService.deleteOrgUnit('unit-1');
    await new Promise((r) => setImmediate(r));
    assert.equal(calls.some((c) => c.op === 'remove' && c.recordKey === 'unit-1'), true);
    assert.equal(calls.some((c) => c.op === 'replace'), false);
  } finally {
    delete globalThis.__p2ConcurrencyTestApi;
  }
});

test('sessionEpoch guard discards stale in-flight responses after mid-flight user switch or logout', async () => {
  let resolveSlowFetch;
  const slowFetchPromise = new Promise((resolve) => {
    resolveSlowFetch = resolve;
  });

  const apiStub = {
    collectionsApi: {
      get: async () => slowFetchPromise,
    },
    auditLogsApi: { record: async () => ({}) },
  };

  try {
    const { dataService } = await loadDataServiceModule(apiStub);
    dataService.activateUserSession({ id: 'user-A', role: 'USER' });
    const epochA = dataService.getSessionEpoch();

    // Start in-flight refresh for User A
    const inflightA = dataService.refreshGenericData('business_org_units');

    // Mid-flight: switch to User B (increments sessionEpoch and clears caches)
    dataService.activateUserSession({ id: 'user-B', role: 'USER' });
    assert.ok(dataService.getSessionEpoch() > epochA);

    // User A's slow network response finally resolves after User B is active
    resolveSlowFetch({
      data: {
        data: [{ id: 'secret-a', key: 'secret-a', name: 'User A Private Data' }],
        versions: { 'secret-a': '2026-12-08T10:00:00.000Z' },
        pagination: { totalPages: 1 },
      },
    });
    const staleResult = await inflightA;
    assert.deepEqual(staleResult, [], 'stale in-flight fetch must return empty array');
    assert.deepEqual(
      dataService.getGenericData('business_org_units'),
      [],
      'User A stale response must NEVER populate User B cache',
    );
  } finally {
    delete globalThis.__p2ConcurrencyTestApi;
  }
});
