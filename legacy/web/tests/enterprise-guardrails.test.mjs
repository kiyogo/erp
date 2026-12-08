import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(path.join(webRoot, rel), 'utf8');

let moduleCounter = 0;

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [String(k), String(v)]));
  return {
    get length() {
      return store.size;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key) {
      return store.has(String(key)) ? store.get(String(key)) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    keys() {
      return Array.from(store.keys());
    },
  };
}

async function loadTsModule(relPath, { jsx = false, rewriteImports = (code) => code } = {}) {
  const source = read(relPath);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ES2022,
      ...(jsx ? { jsx: ts.JsxEmit.React } : {}),
    },
  });
  const transformed = rewriteImports(outputText);
  return import(`data:text/javascript;base64,${Buffer.from(transformed).toString('base64')}#guardrail-${moduleCounter++}`);
}

const SHARED_UI_CORE_FILES = [
  'src/components/KTable.tsx',
  'src/api/axios.ts',
  'src/context/AuthContext.tsx',
  'src/services/dataService.ts',
  'src/api/endpoints.ts',
  'src/modules/hr/EmployeeQuickCreateDialog.tsx',
  'src/modules/hr/EmployeeSelect.tsx',
  'src/modules/crm/ContactSelect.tsx',
  'src/utils/twoFactorAuth.ts',
  'src/modules/settings/TwoStepVerificationModule.tsx',
  'src/modules/chat/chat-api.ts',
  'src/modules/chat/chat-page.tsx',
  'src/components/generic/GenericModulePage.tsx',
  'src/App.tsx',
  'src/data/menuData.tsx',
  'src/modules/ekyc/services/ekycService.ts',
  'src/modules/employee/IdentityVerificationPage.tsx',
  'src/modules/employee/IdentityVerificationSuccessPage.tsx',
];

const FINANCE_CRM_FILES = [
  'src/modules/finance/BankGatewayPanel.tsx',
  'src/modules/finance/BudgetModule.tsx',
  'src/modules/finance/CashTransactionsModule.tsx',
  'src/modules/finance/CasualIncomeModule.tsx',
  'src/modules/finance/ContractorTaxModule.tsx',
  'src/modules/finance/EInvoiceModule.tsx',
  'src/modules/finance/GeneralLedgerModule.tsx',
  'src/modules/finance/InternalTransferModule.tsx',
  'src/modules/finance/InventoryModule.tsx',
  'src/modules/finance/InvoicesModule.tsx',
  'src/modules/finance/PayrollModule.tsx',
  'src/modules/finance/PitDeclarationModule.tsx',
  'src/modules/finance/PurchasingModule.tsx',
  'src/modules/finance/SalesModule.tsx',
  'src/modules/finance/SePayEInvoicePanel.tsx',
  'src/modules/finance/TaxDynamicPanels.tsx',
  'src/modules/finance/TaxModule.tsx',
  'src/modules/crm/AiMarketingModule.tsx',
  'src/modules/crm/CRMContactsModule.tsx',
  'src/modules/crm/CRMOverviewModule.tsx',
  'src/modules/crm/CustomerFeedbackModule.tsx',
  'src/modules/crm/LoyaltyModule.tsx',
  'src/modules/crm/crmContactExports.ts',
];

const HR_ASSETS_OPS_FILES = [
  'src/modules/hr/CertificatesModule.tsx',
  'src/modules/hr/ContractsModule.tsx',
  'src/modules/hr/EmployeeFullEditModule.tsx',
  'src/modules/hr/EmployeeHistoryModule.tsx',
  'src/modules/hr/EmployeesModule.tsx',
  'src/modules/hr/HROverviewModule.tsx',
  'src/modules/hr/HeadcountModule.tsx',
  'src/modules/hr/OnboardingModule.tsx',
  'src/modules/hr/PerformanceReviewModule.tsx',
  'src/modules/hr/RecruitmentModule.tsx',
  'src/modules/hr/RewardsModule.tsx',
  'src/modules/hr/TrainingModule.tsx',
  'src/modules/hr/UniformsModule.tsx',
  'src/modules/business/OrgUnitsModule.tsx',
  'src/modules/plans/TasksModule.tsx',
  'src/modules/attendance/AttendanceAlertsModule.tsx',
  'src/modules/attendance/LeavePlansModule.tsx',
  'src/modules/attendance/LeaveRequestsModule.tsx',
  'src/modules/attendance/OvertimeModule.tsx',
  'src/modules/attendance/ShiftAssignmentModule.tsx',
  'src/modules/attendance/ShiftDetailModule.tsx',
  'src/modules/attendance/ShiftRegistrationModule.tsx',
  'src/modules/attendance/ShiftsModule.tsx',
  'src/modules/attendance/TimesheetBoardDialog.tsx',
  'src/modules/attendance/TimesheetModule.tsx',
  'src/modules/attendance/TimesheetRawDataModule.tsx',
  'src/modules/attendance/TimesheetSummaryModule.tsx',
  'src/modules/attendance/attendanceRules.ts',
  'src/modules/finance/PayrollTimesheetModule.tsx',
  'src/modules/assets/AssetAllocationModule.tsx',
  'src/modules/assets/AssetAuditModule.tsx',
  'src/modules/assets/AssetDisposalModule.tsx',
  'src/modules/assets/AssetMaintenanceModule.tsx',
  'src/modules/assets/AssetMaterialsModule.tsx',
  'src/modules/assets/AssetOverviewModule.tsx',
  'src/modules/assets/AssetRepairsModule.tsx',
  'src/modules/assets/AssetSystemModule.tsx',
  'src/modules/assets/AssetTodoModule.tsx',
  'src/modules/assets/AssetTransferModule.tsx',
  'src/modules/assets/AssetsModule.tsx',
  'src/modules/assets/ConsumablesModule.tsx',
  'src/modules/assets/assetAuditRules.ts',
  'src/modules/services/EnterpriseServicesModule.tsx',
];

// =========================================================================
// 1. Tier-3 ID Guardrail: No Date.now() / Math.random() entity ID creation
// =========================================================================
test('Tier-3 ID guardrail: zero forbidden Date.now()/Math.random() entity ID creation across all remediated web files', () => {
  const targetFiles = [...SHARED_UI_CORE_FILES, ...FINANCE_CRM_FILES, ...HR_ASSETS_OPS_FILES];
  const violations = [];

  // Smart pattern: flags assigning id/key/code/referenceCode directly from Date.now() or Math.random(),
  // while permitting legitimate timestamps (expiresAt, createdAt, diff calculations, download filenames)
  // and explicitly prefixed unsaved UI preview keys (`temp-` / `temp_` / `local-`).
  const forbiddenIdAssignRe = /\b(id|key|code|empCode|employeeCode|referenceCode|jobCode|planCode|shiftCode)\s*[:=]\s*[^\n;,]*\b(Date\.now|Math\.random)\s*\(/;
  const allowedTempPreviewRe = /\b(id|key)\s*[:=]\s*`(?:temp|local)[-_]/;
  const forbiddenMathRandomRe = /\bMath\.random\s*\(/;
  const arrayIndexJournalKeyRe = /key\s*:\s*String\(\s*(index|lineIndex|idx)\s*\)/;

  for (const rel of targetFiles) {
    const lines = read(rel).split('\n');
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (forbiddenIdAssignRe.test(line) && !allowedTempPreviewRe.test(line)) {
        violations.push(`${rel}:${idx + 1} forbidden Date.now()/Math.random() entity ID: ${trimmed}`);
      }
      if (forbiddenMathRandomRe.test(line)) {
        violations.push(`${rel}:${idx + 1} forbidden Math.random(): ${trimmed}`);
      }
      if (
        (rel.endsWith('CashTransactionsModule.tsx') || rel.endsWith('GeneralLedgerModule.tsx')) &&
        arrayIndexJournalKeyRe.test(line)
      ) {
        violations.push(`${rel}:${idx + 1} forbidden array-index journal key: ${trimmed}`);
      }
    });
  }

  assert.deepEqual(violations, []);
});

// =========================================================================
// 2. Forbidden Fabricated Defaults, Mock Data & Silent Bulk Overwrites
// =========================================================================
test('Tier-3 data truthfulness guardrail: zero fabricated defaults in dataService, chat-api, and finance/CRM modules', () => {
  const ds = read('src/services/dataService.ts');
  assert.doesNotMatch(ds, /tung@kiyovn\.local/i, 'Hardcoded personal admin email must not exist');
  assert.doesNotMatch(ds, /24\.5 MB/, 'Fabricated backup size must not exist');
  assert.doesNotMatch(ds, /ip:\s*['"]127\.0\.0\.1['"]/, 'Hardcoded audit IP must not exist');
  assert.doesNotMatch(ds, /'Phòng Kỹ Thuật'/, 'Fabricated default org unit fallback must not exist in dataService');

  const chatApi = read('src/modules/chat/chat-api.ts');
  assert.doesNotMatch(chatApi, /collectionsApi\.replace\s*\(/, 'chat-api must not bulk-overwrite chat_messages');
  assert.doesNotMatch(chatApi, /\.catch\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/, 'chat-api must not swallow persistence errors');

  const budget = read('src/modules/finance/BudgetModule.tsx');
  assert.doesNotMatch(budget, /budget-\$\{Date\.now\(\)\}/);
  assert.doesNotMatch(budget, /500000000/);

  const gl = read('src/modules/finance/GeneralLedgerModule.tsx');
  assert.doesNotMatch(gl, /localStorage\.getItem\(\s*['"]minepanel_user['"]\s*\)/, 'GeneralLedgerModule must use useAuth()');

  for (const rel of FINANCE_CRM_FILES) {
    const src = read(rel);
    assert.doesNotMatch(src, /\.catch\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/, `${rel} must not silently swallow errors`);
  }
});

// =========================================================================
// 3. AGENTS.md & WEB_UI_GUIDELINES.md UI Guardrails Across Remediated Modules
// =========================================================================
test('AGENTS.md UI guardrails: zero size="small", unauthorized bold, emojis, &, or format hints across verified modules', () => {
  const uiStrictFiles = [
    ...FINANCE_CRM_FILES,
    'src/modules/hr/EmployeeQuickCreateDialog.tsx',
    'src/modules/hr/EmployeeSelect.tsx',
    'src/modules/crm/ContactSelect.tsx',
    'src/modules/admin/OpenApiConnectorsPanel.tsx',
    'src/data/menuData.tsx',
  ];

  const violations = [];
  const graphicEmojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
  const labelBadHintRe = /(?:label|title)="[^"]*(?:&|\(VNĐ\)|\(%\)|\(DD\/MM\/YYYY\)|\(HH:mm|\(YYYY-MM-DD\))/;

  for (const rel of uiStrictFiles) {
    const lines = read(rel).split('\n');
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (/size=["']small["']/.test(line)) {
        violations.push(`${rel}:${idx + 1} forbidden size="small"`);
      }
      if (rel !== 'src/data/menuData.tsx') {
        if (/fontWeight\s*:\s*['"]?(500|600|700|800|900|bold)/i.test(line)) {
          violations.push(`${rel}:${idx + 1} unauthorized bold fontWeight`);
        }
        if (/<(b|strong)\b/i.test(line)) {
          violations.push(`${rel}:${idx + 1} unauthorized <b>/<strong> tag`);
        }
        if (/[\u2794\u2192\u2713]/.test(line)) {
          violations.push(`${rel}:${idx + 1} forbidden arrow/check glyph`);
        }
      }
      if (graphicEmojiRe.test(line)) {
        violations.push(`${rel}:${idx + 1} forbidden emoji`);
      }
      if (labelBadHintRe.test(line)) {
        violations.push(`${rel}:${idx + 1} forbidden & or format/unit hint in label/title: ${trimmed}`);
      }
    });
  }

  // menuData.tsx must also not have & in title strings
  const menuSrc = read('src/data/menuData.tsx');
  assert.doesNotMatch(menuSrc, /title:\s*['"][^'"]*&[^'"]*['"]/, 'menuData.tsx must not use & in menu titles');

  assert.deepEqual(violations, []);
});

// =========================================================================
// 4. KTable & custom-ui Table rowKey Contract (Runtime + Static Verification)
// =========================================================================
test('KTable resolveTableRowKey and resolveSelectedRows honor string rowKey, function rowKey, falsy 0, and canonical id/key', async () => {
  const ktable = await loadTsModule('src/components/KTable.tsx', {
    jsx: true,
    rewriteImports: (code) => code
      .replace(/import\s+React[\s\S]*?from\s+['"]react['"];?/, 'const React = { startTransition: (fn) => fn(), createElement: () => null }; const useState = () => [null, () => {}]; const useEffect = () => {}; const useRef = () => ({ current: null }); const useMemo = (fn) => fn(); const useCallback = (fn) => fn;')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/custom-ui['"];?/, 'const Table = () => null; const Empty = { PRESENTED_IMAGE_SIMPLE: null };')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\/smart-table\/[^'"]+['"];?/g, ''),
  });

  const rows = [
    { id: 'db-uuid-1', key: 'rec-key-1', code: 'CODE-A', seq: 0, name: 'Row 1' },
    { id: 'db-uuid-2', key: 'rec-key-2', code: 'CODE-B', seq: 1, name: 'Row 2' },
    { key: 'legacy-only-key', name: 'Row 3' },
  ];

  // String rowKey="key" MUST return record.key even when record.id differs (DB-owned id vs key!)
  assert.equal(ktable.resolveTableRowKey(rows[0], 0, 'key'), 'rec-key-1');
  // String rowKey="code" MUST return record.code
  assert.equal(ktable.resolveTableRowKey(rows[1], 1, 'code'), 'CODE-B');
  // String rowKey resolving falsy numeric 0 MUST return 0 (never fall back to id/index)
  assert.equal(ktable.resolveTableRowKey(rows[0], 5, 'seq'), 0);
  // Function rowKey MUST be respected
  assert.equal(ktable.resolveTableRowKey(rows[1], 1, (r) => `fn:${r.code}`), 'fn:CODE-B');
  // Default (no rowKey) prefers canonical id -> key -> String(index)
  assert.equal(ktable.resolveTableRowKey(rows[0], 0), 'db-uuid-1');
  assert.equal(ktable.resolveTableRowKey(rows[2], 2), 'legacy-only-key');
  assert.equal(ktable.resolveTableRowKey({ name: 'Bare' }, 7), '7');

  // resolveSelectedRows works identically for string rowKey, function rowKey, and reordered rows
  const reordered = [rows[1], rows[0], rows[2]];
  const selectedByKey = ktable.resolveSelectedRows(reordered, ['rec-key-1'], 'key');
  assert.deepEqual(selectedByKey.map((r) => r.code), ['CODE-A']);

  const selectedByFn = ktable.resolveSelectedRows(reordered, ['fn:CODE-B'], (r) => `fn:${r.code}`);
  assert.deepEqual(selectedByFn.map((r) => r.id), ['db-uuid-2']);

  // Static contract: KTable uses resolveSelectedRows for export & bulk delete; custom-ui Table preserves originalIndex & Form stops submit bubbling
  const ktableSrc = read('src/components/KTable.tsx');
  assert.match(ktableSrc, /resolveSelectedRows\(sourceRows,\s*rowSelection\?\.selectedRowKeys,\s*rest\.rowKey\)/);
  const customUiSrc = read('src/custom-ui/index.tsx');
  assert.match(customUiSrc, /e\?\.stopPropagation\(\)/);
  assert.match(customUiSrc, /processedEntries\s*=\s*dataSource\.map\(\(record,\s*originalIndex\)/);
});

// =========================================================================
// 5. LocalStorage Cache Isolation, Sensitive Scope Exclusion & Logout/401 Purge
// =========================================================================
test('localStorage cache isolation, sensitive scope exclusion, 2FA/eKYC safety, and full logout/401 purge', async () => {
  const mockStorage = createMemoryStorage({
    kiyovn_cache_legacy_payroll: '[{"net":50000000}]',
    kiyovn_cache_u_admin__r_admin_business_org_units: '[{"name":"AdminUnit"}]',
    kiyovn_datastore_cache: '{"employees":[{"salaryBase":99000000}]}',
    kiyovn_datastore_cache_u_admin__r_admin: '{"orgUnits":[{"name":"A"}]}',
    employee_ekyc_verified: '{"idNumber":"001099012345"}',
    employee_identity_history: '[{"cccd":"001099012345"}]',
    ekyc_token_abc: '1',
    ekyc_verified_admin1: '{"idNumber":"001099012345"}',
    emp_note_123: 'secret note',
    '2fa_admin_secret': 'PLAINTEXTSECRET',
    kiyovn_2sv_enabled: 'true',
    'kiyovn.chat.messages.v2': '[{"content":"private"}]',
    unrelated_app_theme: 'light',
  });

  const prevWindow = globalThis.window;
  const prevLocalStorage = globalThis.localStorage;
  const listeners = new Map();
  globalThis.window = {
    localStorage: mockStorage,
    location: { pathname: '/admin/overview', href: '' },
    addEventListener: (name, fn) => {
      const list = listeners.get(name) || [];
      list.push(fn);
      listeners.set(name, list);
    },
    removeEventListener: () => {},
    dispatchEvent: (evt) => {
      for (const fn of listeners.get(evt?.type) || []) fn(evt);
    },
  };
  globalThis.localStorage = mockStorage;

  const stubApi = {
    collectionsApi: { get: async () => ({ data: { data: [], pagination: { totalPages: 0 } } }) },
    documentNotesApi: {},
    attendanceApi: {},
    employeesApi: { getAll: async () => ({ data: { data: [] } }) },
    contractsApi: {},
    tasksApi: {},
    employeeProposalsApi: {},
    financeCashApi: {},
    financeBankAccountsApi: {},
    financeDocumentsApi: {},
    notificationsApi: {},
    auditLogsApi: { record: async () => ({}) },
    crmContactsApi: {},
  };
  globalThis.__guardrailTestEndpoints = stubApi;

  try {
    const dsMod = await loadTsModule('src/services/dataService.ts', {
      rewriteImports: (code) => code.replace(
        /import\s*\{([^}]+)\}\s*from\s*['"]\.\.\/api\/endpoints['"];?/,
        (_, names) => `const {${names}} = globalThis.__guardrailTestEndpoints;`,
      ),
    });

    // User/role cache namespacing
    const nsAdmin = dsMod.buildCacheNamespace({ id: 'admin-1', role: 'ADMIN' });
    const nsStaff = dsMod.buildCacheNamespace({ id: 'staff-2', role: 'USER' });
    assert.ok(nsAdmin && nsStaff && nsAdmin !== nsStaff);

    // Sensitive scopes MUST NEVER be persisted to localStorage
    for (const sensitiveScope of [
      'employees',
      'payroll',
      'employee_payslips',
      'employee_bank_accounts',
      'employee_digisigs',
      'finance_bank_accounts',
      'finance_cash_transactions',
      'contracts',
      'admin_audit_logs',
      'ekyc_sessions',
    ]) {
      assert.equal(dsMod.isSensitiveCacheScope(sensitiveScope), true, `${sensitiveScope} must be classified sensitive`);
    }
    assert.equal(dsMod.isSensitiveCacheScope('business_org_units'), false);

    // Temp client keys vs canonical server IDs
    const tempKey = dsMod.createTempClientKey('emp');
    assert.equal(dsMod.isTempClientKey(tempKey), true);
    assert.equal(dsMod.resolveCanonicalEntityId({ id: 'srv-uuid-1', key: tempKey }), 'srv-uuid-1');
    assert.equal(dsMod.resolveCanonicalEntityId({ id: tempKey, key: 'legacy-key-1' }), 'legacy-key-1');

    // Re-seed dirty keys and verify purgeAllLocalStorageCaches(null) wipes ALL sensitive/cache keys while keeping unrelated prefs
    mockStorage.setItem('kiyovn_cache_u_admin__r_admin_x', '1');
    mockStorage.setItem('kiyovn_datastore_cache', '1');
    mockStorage.setItem('employee_ekyc_verified', '1');
    mockStorage.setItem('2fa_u1_secret', 'SECRET');
    mockStorage.setItem('kiyovn.chat.dms.v2.u_admin', '1');
    dsMod.purgeAllLocalStorageCaches(null);
    assert.deepEqual(mockStorage.keys(), ['unrelated_app_theme']);

    // Verify twoFactorAuth.ts never writes secrets/backup codes to localStorage
    const tfaMod = await loadTsModule('src/utils/twoFactorAuth.ts');
    mockStorage.setItem('2fa_victim_secret', 'LEAKED');
    mockStorage.setItem('kiyovn_2sv_enabled', 'true');
    tfaMod.saveUser2FAState('victim', { isEnabled: true, secretKey: 'SHOULD_NOT_STORE', backupCodes: ['AAAA-BBBB'] });
    const state = tfaMod.getUser2FAState('victim');
    assert.equal(state.isEnabled, false);
    assert.equal(state.secretKey, '');
    assert.deepEqual(state.backupCodes, []);
    assert.equal(mockStorage.getItem('2fa_victim_secret'), null);
    assert.equal(mockStorage.getItem('kiyovn_2sv_enabled'), null);

    // Verify ekycService.ts isolates per-user verification keys and removes legacy global key
    const ekycMod = await loadTsModule('src/modules/ekyc/services/ekycService.ts');
    mockStorage.setItem('employee_ekyc_verified', '{"idNumber":"GLOBAL_LEAK"}');
    ekycMod.writeScopedEkycVerified({ idNumber: 'USER_A_CCCD' }, 'user-a');
    assert.equal(mockStorage.getItem('employee_ekyc_verified'), null);
    assert.equal(ekycMod.readScopedEkycVerified('user-a')?.idNumber, 'USER_A_CCCD');
    assert.equal(ekycMod.readScopedEkycVerified('user-b'), null);

    // Static check on AuthContext.tsx & axios.ts logout/401 cache purge hooks
    const authCtx = read('src/context/AuthContext.tsx');
    assert.match(authCtx, /clearPasskeyProof\(\)/);
    assert.match(authCtx, /purgeStoredSessionCaches\(\)/);
    assert.match(authCtx, /dataService\.clearAllCaches\(\)/);
    assert.match(authCtx, /dataService\.activateUserSession\(/);

    const axiosSrc = read('src/api/axios.ts');
    assert.match(axiosSrc, /clearPasskeyProof\(\)/);
    assert.match(axiosSrc, /purgeStoredSessionCaches\(\)/);
    assert.match(axiosSrc, /kiyovn:session-cleared/);
  } finally {
    delete globalThis.__guardrailTestEndpoints;
    globalThis.window = prevWindow;
    globalThis.localStorage = prevLocalStorage;
  }
});

// =========================================================================
// 6. Zero Duplicate TaxHubModule/Menus, Route Safety & Canonical Selectors
// =========================================================================
test('zero duplicate TaxHubModule or menu paths, safe GenericModulePage hooks/routing, and canonical selectors', async () => {
  // Zero TaxHubModule duplicate
  assert.equal(existsSync(path.join(webRoot, 'src/modules/finance/TaxHubModule.tsx')), false);

  // Zero duplicate paths in KIYOVN_MENU_ITEMS
  const menuSrc = read('src/data/menuData.tsx');
  assert.doesNotMatch(menuSrc, /fin-tax-hub|\/admin\/finance\/tax\/hub/);
  const kiyovnMenuBlock = menuSrc.split('export const EMPLOYEE_PORTAL_MENU_ITEMS')[0];
  const pathMatches = [...kiyovnMenuBlock.matchAll(/path:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const seen = new Set();
  const duplicatePaths = [];
  for (const p of pathMatches) {
    if (seen.has(p)) duplicatePaths.push(p);
    seen.add(p);
  }
  assert.deepEqual(duplicatePaths, [], `Duplicate menu paths found in KIYOVN_MENU_ITEMS: ${duplicatePaths.join(', ')}`);

  // GenericModulePage: Rules of Hooks fixed (GenericFallbackPage extracted), no broad .includes('digital-signature') hijack, ADMIN role aligned
  const genericSrc = read('src/components/generic/GenericModulePage.tsx');
  assert.doesNotMatch(genericSrc, /p\.includes\(\s*['"]digital-signature['"]\s*\)/);
  assert.match(genericSrc, /const GenericFallbackPage\b/);
  const appSrc = read('src/App.tsx');
  assert.doesNotMatch(appSrc, /SUPERADMIN|HR_MANAGER/);
  assert.doesNotMatch(genericSrc, /SUPERADMIN|HR_MANAGER/);

  // Runtime check on ContactSelect.findDuplicateContactMatches: NEVER auto-matches by name alone!
  const contactSelect = await loadTsModule('src/modules/crm/ContactSelect.tsx', {
    jsx: true,
    rewriteImports: (code) => code
      .replace(/import\s+React[\s\S]*?from\s+['"]react['"];?/, 'const React = { createElement: () => null };')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]@ant-design\/icons['"];?/, 'const PlusOutlined = () => null;')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/custom-ui['"];?/, '')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/api\/endpoints['"];?/, '')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/context\/AuthContext['"];?/, '')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/services\/dataService['"];?/, 'const dataService = {}; const isTempClientKey = (v) => String(v || "").startsWith("temp_"); const resolveCanonicalEntityId = (r) => String(r?.id || r?.key || "");'),
  });

  const existingContacts = [
    { id: 'c-1', key: 'c-1', code: 'KH-01', name: 'Công ty ABC', type: 'customer', roles: ['customer', 'supplier'], taxCode: '0100109106', phone: '0901234567', email: 'abc@example.test', details: { citizenId: '001099012345' } },
  ];
  // Same name only -> ZERO matches (never silently merges by name)
  assert.deepEqual(
    contactSelect.findDuplicateContactMatches(existingContacts, { name: 'Công ty ABC' }),
    [],
  );
  // Same taxCode -> hard taxCode match
  const taxDup = contactSelect.findDuplicateContactMatches(existingContacts, { taxCode: '0100109106' });
  assert.equal(taxDup.length, 1);
  assert.equal(taxDup[0].matchedBy, 'taxCode');
  // Same citizenId -> hard identityNumber match
  const idDup = contactSelect.findDuplicateContactMatches(existingContacts, { citizenId: '001099012345' });
  assert.equal(idDup.length, 1);
  assert.equal(idDup[0].matchedBy, 'identityNumber');

  // Runtime check on EmployeeSelect.resolveEmployeeByValue: canonical ID authoritative, never guesses on duplicate names
  const empSelect = await loadTsModule('src/modules/hr/EmployeeSelect.tsx', {
    jsx: true,
    rewriteImports: (code) => code
      .replace(/import\s+React[\s\S]*?from\s+['"]react['"];?/, 'const React = { createElement: () => null };')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]@ant-design\/icons['"];?/, '')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/custom-ui['"];?/, '')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/api\/endpoints['"];?/, '')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/context\/AuthContext['"];?/, '')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\.\/\.\.\/services\/dataService['"];?/, 'const dataService = {}; const isTempClientKey = (v) => String(v || "").startsWith("temp_"); const resolveCanonicalEntityId = (r) => String(r?.id || r?.key || "");')
      .replace(/import\s+\{[^}]*\}\s+from\s+['"]\.\/EmployeeQuickCreateDialog['"];?/, ''),
  });

  const emps = [
    { id: 'emp-uuid-1', code: 'NV-001', employeeCode: 'NV-001', name: 'Nguyễn Văn A' },
    { id: 'emp-uuid-2', code: 'NV-002', employeeCode: 'NV-002', name: 'Nguyễn Văn A' },
  ];
  assert.equal(empSelect.resolveEmployeeByValue(emps, 'emp-uuid-2', 'id')?.id, 'emp-uuid-2');
  assert.equal(empSelect.resolveEmployeeByValue(emps, 'Nguyễn Văn A', 'id'), undefined, 'Must not guess when display name is ambiguous');

  // E-Invoice truthful status & HTKK disclaimer guardrails
  const einvSrc = read('src/modules/finance/EInvoiceModule.tsx');
  const sepayInvSrc = read('src/modules/finance/SePayEInvoicePanel.tsx');
  assert.match(einvSrc, /Nháp nội bộ/);
  assert.match(sepayInvSrc, /Nháp đồng bộ API/);
  assert.match(sepayInvSrc, /Nháp không xuất/);
  assert.match(sepayInvSrc, /Đã phát hành có mã CQT/);

  const taxPanelSrc = read('src/modules/finance/TaxDynamicPanels.tsx');
  assert.match(taxPanelSrc, /previousYearRevenue/);
  assert.match(taxPanelSrc, /getCompanyProfile/);
  assert.match(taxPanelSrc, /HTKK chính thức trước khi nộp/);
});

// =========================================================================
// 7. HR, Org, Attendance/Payroll Timesheet, Assets, Tasks & Services Guardrails
// =========================================================================
test('HR, Org, Timesheet, Assets, Tasks and Services enforce zero fabricated defaults, truthful digisig, canonical IDs, and UI guardrails', () => {
  // ContractsModule: zero fabricated defaults, canonical employeeId & immutable signedSnapshot
  const contractsSrc = read('src/modules/hr/ContractsModule.tsx');
  assert.doesNotMatch(contractsSrc, /Hà Nội, Việt Nam/, 'ContractsModule must not fabricate partyBAddress');
  assert.doesNotMatch(contractsSrc, /Phòng Kỹ Thuật & Công Nghệ/, 'ContractsModule must not fabricate department');
  assert.doesNotMatch(contractsSrc, /Chuyên viên cao cấp/, 'ContractsModule must not fabricate position');
  assert.match(contractsSrc, /signedSnapshot/);
  assert.match(contractsSrc, /employeeId/);

  // EmployeeFullEditModule: truthful internal registration metadata (caVerified: false), scoped eKYC clear, canonical employeeId
  const empFullSrc = read('src/modules/hr/EmployeeFullEditModule.tsx');
  assert.doesNotMatch(empFullSrc, /Đã cấp chứng thư số.*thành công/i);
  assert.doesNotMatch(empFullSrc, /localStorage\.removeItem\(\s*['"]employee_ekyc_verified['"]\s*\)/);
  assert.match(empFullSrc, /clearScopedEkycVerified/);
  assert.match(empFullSrc, /caVerified:\s*false/);
  assert.match(empFullSrc, /canonicalEmployeeId/);

  // EmployeesModule, HROverviewModule & OrgUnitsModule: zero hardcoded admin emails, zero fake default org units, zero bulk notes replace
  const employeesSrc = read('src/modules/hr/EmployeesModule.tsx');
  assert.doesNotMatch(employeesSrc, /tung@kiyovn\.local/i);
  assert.doesNotMatch(employeesSrc, /defaultDepartments/);
  assert.doesNotMatch(employeesSrc, /emp_note_/);
  assert.doesNotMatch(employeesSrc, /collectionsApi\.replace\s*\(\s*['"]employee_notes['"]/);

  const hrOverviewSrc = read('src/modules/hr/HROverviewModule.tsx');
  assert.doesNotMatch(hrOverviewSrc, /tung@kiyovn\.local/i);

  const orgSrc = read('src/modules/business/OrgUnitsModule.tsx');
  assert.doesNotMatch(orgSrc, /tung@kiyovn\.local/i);
  assert.doesNotMatch(orgSrc, /key:\s*['"]ou-3['"]/);
  assert.match(orgSrc, /managerIds/);

  // EmployeeHistoryModule & UniformsModule: zero un-namespaced eKYC localStorage or fabricated codes/KPIs
  const historySrc = read('src/modules/hr/EmployeeHistoryModule.tsx');
  assert.doesNotMatch(historySrc, /employee_ekyc_verified|employee_identity_history/);

  const uniformsSrc = read('src/modules/hr/UniformsModule.tsx');
  assert.doesNotMatch(uniformsSrc, /['"]NV-NEW['"]|emp-import-|NV00000|120 Chiếc/);

  // Assets, Tasks, Timesheet SSoT & EnterpriseServices canonical linkage
  const assetsSrc = read('src/modules/assets/AssetsModule.tsx');
  assert.doesNotMatch(assetsSrc, /localStorage\.getItem\(\s*['"]minepanel_user['"]\s*\)/);
  assert.match(read('src/modules/assets/AssetAllocationModule.tsx'), /assetId/);
  assert.match(read('src/modules/assets/AssetTransferModule.tsx'), /assetId/);
  assert.match(read('src/modules/assets/AssetRepairsModule.tsx'), /assetId/);
  assert.match(read('src/modules/assets/AssetMaintenanceModule.tsx'), /assetId/);
  assert.match(read('src/modules/assets/AssetAuditModule.tsx'), /auditorLeaderId/);
  assert.match(read('src/modules/plans/TasksModule.tsx'), /resolveCanonicalEmployeeId/);
  assert.match(read('src/modules/attendance/TimesheetBoardDialog.tsx'), /Đã khóa công/);
  assert.match(read('src/modules/attendance/TimesheetBoardDialog.tsx'), /snapshotLocked/);
  assert.match(read('src/modules/finance/PayrollTimesheetModule.tsx'), /Đã khóa công/);
  assert.match(read('src/modules/services/EnterpriseServicesModule.tsx'), /taxHubApi\.getPolicy/);
  assert.match(read('src/modules/services/EnterpriseServicesModule.tsx'), /serviceCatalog/);

  // All 43 HR/Org/Attendance/Assets/Tasks/Services files: zero emojis, zero arrow glyphs, zero empty .catch(() => {})
  const violations = [];
  const graphicEmojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
  for (const rel of HR_ASSETS_OPS_FILES) {
    const lines = read(rel).split('\n');
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) return;
      if (graphicEmojiRe.test(line)) violations.push(`${rel}:${idx + 1} forbidden emoji`);
      if (/[\u2794\u2192]/.test(line)) violations.push(`${rel}:${idx + 1} forbidden arrow glyph`);
      if (/\.catch\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/.test(line)) {
        violations.push(`${rel}:${idx + 1} forbidden empty .catch(() => {})`);
      }
    });
  }
  assert.deepEqual(violations, []);
});

