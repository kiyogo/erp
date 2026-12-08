import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const srcRoot = path.join(webRoot, 'src');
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

// =========================================================================
// Full-Tree Recursive Source Discovery (NO hardcoded module file lists)
// =========================================================================
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mjs', '.mts'];

function walkWebSourceFiles(dir = srcRoot) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkWebSourceFiles(fullPath));
    } else if (
      SOURCE_EXTENSIONS.some((ext) => entry.name.endsWith(ext)) &&
      !/\.test\.(m?ts|tsx|mjs)$/.test(entry.name)
    ) {
      out.push(path.relative(webRoot, fullPath).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

// =========================================================================
// Documented, Time-Boxed Exception Allowlists
// Every entry MUST specify { file, scope, reason, owner, reviewDate }.
// Do NOT blanket-exempt folders; remove entries as Phase 2 remediations land.
// =========================================================================
const BULK_OVERWRITE_ALLOWLIST = [
  { file: 'src/services/dataService.ts', scope: 'dynamic:saveGenericData', reason: 'Legacy generic collection bulk persistence helper being phased out to record-level CRUD in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'business_org_units', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'assets', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'room_bookings', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'workflows', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'plans', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'employee_my_profile', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'admin_users', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'contract_templates', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'enterprise_contracts', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'employee_proposals', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'employee_assets', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'employee_bank_accounts', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'admin_backups', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'employee_digisigs', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'employee_passkeys', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'employee_signing_logs', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'profile_update_requests', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'enterprise_tasks', reason: 'Legacy dataService wrapper pending record-level migration in Phase 2 Sec 6.3', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
];

const CANONICAL_ID_ALLOWLIST = [
  { file: 'src/components/editor/DocxEditorModal.tsx', scope: 'Math.random', reason: 'Client-side rich-text editor transient DOM/comment anchor IDs', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/custom-ui/index.tsx', scope: 'Math.random', reason: 'Ephemeral React portal/toast instance keys inside custom-ui kit', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/features/documents/editor/components/DocumentEditor.tsx', scope: 'Math.random', reason: 'Transient document editor session/block key fallback', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/features/documents/editor/core/utils/id-generator.ts', scope: 'Math.random', reason: 'Fallback branch when crypto.randomUUID unavailable in document editor core', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/business/BusinessTravelModule.tsx', scope: 'key/Math.random', reason: 'Pre-existing fallback ID scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/chat/ChatAdminModule.tsx', scope: 'key', reason: 'Pre-existing client row key scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/documents/ContractTemplatesModule.tsx', scope: 'id/key', reason: 'Pre-existing template/field key scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/EmployeeProfileModule.tsx', scope: 'id', reason: 'Pre-existing local bank draft row ID scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/EmployeeProfileWizard.tsx', scope: 'id', reason: 'Pre-existing wizard draft family/bank row ID scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/reports/ReportsModule.tsx', scope: 'Math.random', reason: 'Pre-existing chart/export helper random ID scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/workflows/WorkflowRequestsModule.tsx', scope: 'code', reason: 'Pre-existing request code generator scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/chat/chat-config.ts', scope: 'id', reason: 'Pre-existing fallback server ID scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/EmployeeAssetsModule.tsx', scope: 'code', reason: 'Pre-existing asset request code generator scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/workflows/WorkflowSettingsModule.tsx', scope: 'key', reason: 'Pre-existing tier/rule row key scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
];

const LOCALSTORAGE_READ_LEGACY_ALLOWLIST = [
  { file: 'src/modules/chat/chat-api.ts', scope: 'minepanel_user', reason: 'Non-React service module reading current user id for per-user cache scoping', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/modules/ekyc/services/ekycService.ts', scope: 'minepanel_user', reason: 'Non-React service helper resolving active user id for scoped eKYC key', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/EmployeePersonalDigitalSignatureModule.tsx', scope: 'minepanel_user', reason: 'Pre-existing direct storage read scheduled for useAuth() migration', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/onboardingStorage.ts', scope: 'minepanel_user', reason: 'Non-React onboarding storage helper resolving active user id', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/settings/SecuritySettingsModule.tsx', scope: 'minepanel_user', reason: 'Pre-existing direct storage read scheduled for useAuth() migration', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/utils/documentViewer.ts', scope: 'minepanel_user', reason: 'Non-React document viewer utility resolving actor metadata for watermark/preview', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
];

const SILENT_WRITE_CATCH_ALLOWLIST = [
  { file: 'src/App.tsx', scope: 'adminUsageApi.recordVisit', reason: 'Best-effort non-blocking page-visit telemetry beacon', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/features/documents/editor/core/collaboration/collaboration-engine.ts', scope: 'collab-sync', reason: 'Best-effort real-time presence/collab beacon pending retry queue', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/business/BusinessTravelModule.tsx', scope: 'filesApi.remove', reason: 'Best-effort orphan file cleanup after failed submit', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/chat/components/video-renderer.tsx', scope: 'fetch', reason: 'Best-effort video metadata dimension telemetry POST', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/documents/DocumentsModule.tsx', scope: 'filesApi.remove', reason: 'Best-effort orphan file cleanup on rollback', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/EmployeeProfileWizard.tsx', scope: 'ekycApi.createSession', reason: 'Pre-existing QR session init pending honest error banner', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/IdentityVerificationPage.tsx', scope: 'ekycApi.connectSession', reason: 'Pre-existing mobile connect hook pending honest error banner', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/finance/CashCountModule.tsx', scope: 'filesApi.remove', reason: 'Best-effort orphan attachment cleanup on rollback', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'src/modules/finance/LoansModule.tsx', scope: 'filesApi.remove', reason: 'Best-effort orphan attachment cleanup on rollback', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'src/services/dataService.ts', scope: 'auditLogsApi.record/notificationsApi', reason: 'Pre-existing best-effort fire-and-forget notification/audit hooks in dataService', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
];

const EMPLOYEE_SELECT_LEGACY_ALLOWLIST = [
  { file: 'src/modules/assets/LicensesModule.tsx', scope: 'valueKey=name/omitted', reason: 'Phase 2 canonical ID migration tracked in Audit Sec 8.1.D', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/attendance/LeavePlansModule.tsx', scope: 'valueKey=name', reason: 'Phase 2 canonical ID migration tracked in Audit Sec 8.1.D', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/attendance/ShiftDetailModule.tsx', scope: 'valueKey=code', reason: 'Phase 2 canonical ID migration tracked in Audit Sec 8.1.D', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/attendance/ShiftSummaryModule.tsx', scope: 'valueKey=code', reason: 'Phase 2 canonical ID migration tracked in Audit Sec 8.1.D', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/finance/DigitalCertificateRegister.tsx', scope: 'valueKey=name', reason: 'Phase 2 canonical ID migration tracked in Audit Sec 8.1.D', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
];

const EMOJI_UI_ALLOWLIST = [
  { file: 'src/components/editor/DocxEditorModal.tsx', scope: 'editor-emoji-picker', reason: 'Intentional rich-text document editor emoji insertion palette', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/chat/components/emoji-picker.tsx', scope: 'chat-emoji-picker', reason: 'Intentional chat message emoji reaction picker', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/chat/lib/emoji-data.ts', scope: 'chat-emoji-catalog', reason: 'Intentional chat emoji dataset for reaction picker', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/chat/chat-page.tsx', scope: 'chat-reaction-defaults', reason: 'Intentional default chat reaction glyphs', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/chat/components/chat-message-item.tsx', scope: 'chat-reaction-glyph', reason: 'Intentional chat reaction glyph rendering', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/custom-ui/TimeRangePicker.tsx', scope: 'legacy-icon', reason: 'Pre-existing glyph pending Ant Design icon replacement', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/custom-ui/index.tsx', scope: 'legacy-icon', reason: 'Pre-existing glyph pending Ant Design icon replacement', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'src/features/documents/editor/components/EditorToolbar.tsx', scope: 'editor-toolbar', reason: 'Pre-existing editor toolbar glyph pending icon replacement', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/features/documents/editor/components/MenuBar.tsx', scope: 'editor-menubar', reason: 'Pre-existing editor menu glyph pending icon replacement', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/business/BusinessTravelModule.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/ekyc/components/CardScanningViewfinder.tsx', scope: 'legacy-ui', reason: 'Pre-existing eKYC viewfinder glyph scheduled for cleanup', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/ekyc/components/FaceScanningViewfinder.tsx', scope: 'legacy-ui', reason: 'Pre-existing eKYC face guide glyph scheduled for cleanup', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/EmployeeLeavesModule.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/EmployeeProfileWizard.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/employee/IdentityVerificationPage.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/insurance/InsuranceModule.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for cleanup', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/plans/PlanListModule.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/settings/TwoStepVerificationModule.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'src/modules/workflows/WorkflowSettingsModule.tsx', scope: 'legacy-ui', reason: 'Pre-existing UI emoji scheduled for Phase 2 sweep', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
];

function assertValidAllowlist(entries, listName) {
  for (const entry of entries) {
    assert.equal(typeof entry.file, 'string', `${listName}: file must be string`);
    assert.ok(entry.file.length > 0 && !entry.file.endsWith('/'), `${listName}: blanket folder exemptions forbidden (${entry.file})`);
    assert.equal(typeof entry.scope, 'string', `${listName}: scope must be string`);
    assert.ok(entry.scope.length > 0, `${listName}: scope must be non-empty`);
    assert.equal(typeof entry.reason, 'string', `${listName}: reason must be string`);
    assert.ok(entry.reason.length >= 10, `${listName}: reason must be documented`);
    assert.equal(typeof entry.owner, 'string', `${listName}: owner must be string`);
    assert.ok(entry.owner.length > 0, `${listName}: owner must be non-empty`);
    assert.match(String(entry.reviewDate || ''), /^\d{4}-\d{2}-\d{2}$/, `${listName}: reviewDate must be YYYY-MM-DD`);
  }
}

// =========================================================================
// TypeScript Compiler API (AST) Full-Tree Scanner
// =========================================================================
const GRAPHIC_EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
const ENTITY_ID_NAME_RE = /^(id|key|code|empCode|employeeCode|referenceCode|jobCode|planCode|shiftCode|assetCode|contactCode|invoiceId|recordKey|contractCode|orderCode|ticketCode)$/i;
const TEMP_PREVIEW_PREFIX_RE = /^(?:temp|local)[-_]/;
const FORBIDDEN_STORAGE_KEY_RE = /(?:^|[_.-])(2fa|totp|backup_?codes?|passkey|secret_?key|private_?key)|employee_ekyc_verified|employee_identity_history|emp_note_|minepanel_user/i;
const FAKE_PROD_DEFAULT_RE = /tung@kiyovn\.local|KIYO Internal PKI CA|24\.5 MB|Phòng Kỹ Thuật & Công Nghệ|Hà Nội, Việt Nam|^Chuyên viên cao cấp$|^NV-NEW$|^emp-import-|^NV00000$|120 Chiếc/i;
const WRITE_CALL_NAME_RE = /(?:^|\.)(save|create|update|patch|delete|remove|replace|post|put|markRead|markAllRead|clearAll|record|sync|submit|sign|approve|reject|lock|unlock|close|settle|reconcile|createSession|connectSession|ingest|upload|revoke|rotate|reset)[A-Za-z0-9_]*$/i;

function getStringValue(node) {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function getPropertyNameText(nameNode) {
  if (!nameNode) return '';
  if (ts.isIdentifier(nameNode) || ts.isStringLiteral(nameNode) || ts.isNumericLiteral(nameNode)) {
    return nameNode.text;
  }
  return '';
}

function containsCallTo(node, targetName) {
  let found = false;
  function walk(n) {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const expr = n.expression;
      if (
        (ts.isPropertyAccessExpression(expr) && `${expr.expression.getText()}.${expr.name.text}` === targetName) ||
        (ts.isIdentifier(expr) && expr.text === targetName)
      ) {
        found = true;
        return;
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(node);
  return found;
}

function isAllowedTempPreviewExpression(node) {
  if (!node) return false;
  if (ts.isTemplateExpression(node)) {
    return TEMP_PREVIEW_PREFIX_RE.test(node.head.text);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return TEMP_PREVIEW_PREFIX_RE.test(node.text);
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const leftVal = getStringValue(node.left);
    if (leftVal && TEMP_PREVIEW_PREFIX_RE.test(leftVal)) return true;
  }
  return false;
}

function isEmptyOrNoopCatchCallback(cb) {
  if (!cb) return false;
  if (!ts.isArrowFunction(cb) && !ts.isFunctionExpression(cb)) return false;
  if (ts.isBlock(cb.body)) {
    return cb.body.statements.length === 0;
  }
  if (
    cb.body.kind === ts.SyntaxKind.UndefinedKeyword ||
    cb.body.kind === ts.SyntaxKind.NullKeyword ||
    (ts.isIdentifier(cb.body) && cb.body.text === 'undefined')
  ) {
    return true;
  }
  return false;
}

function isWriteLikePromiseExpression(expr, sf) {
  if (!ts.isCallExpression(expr)) return false;
  const calleeText = expr.expression.getText(sf);
  if (WRITE_CALL_NAME_RE.test(calleeText)) return true;
  if (calleeText === 'fetch' || calleeText.endsWith('.fetch')) {
    const opts = expr.arguments[1];
    if (opts && ts.isObjectLiteralExpression(opts)) {
      for (const prop of opts.properties) {
        if (ts.isPropertyAssignment(prop) && getPropertyNameText(prop.name) === 'method') {
          const method = (getStringValue(prop.initializer) || '').toUpperCase();
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return true;
        }
      }
    }
  }
  if (/\b(?:api|client|axios)\.(?:post|put|patch|delete)\b/i.test(calleeText)) return true;
  return false;
}

function scanWebSourceAst(relPath, sourceText) {
  const scriptKind = relPath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : relPath.endsWith('.mjs')
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(relPath, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const findings = [];

  function record(rule, node, detail, scope = '') {
    findings.push({ rule, file: relPath, line: lineOf(node), detail, scope });
  }

  function visit(node) {
    // Rule 1: Canonical IDs (forbid Date.now() / Math.random() in ID/key/code assignments, Math.random(), array-index journal keys)
    if (ts.isPropertyAssignment(node)) {
      const propName = getPropertyNameText(node.name);
      if (ENTITY_ID_NAME_RE.test(propName)) {
        const hasDateNow = containsCallTo(node.initializer, 'Date.now');
        const hasMathRandom = containsCallTo(node.initializer, 'Math.random');
        if ((hasDateNow || hasMathRandom) && !isAllowedTempPreviewExpression(node.initializer)) {
          record('canonical-id', node, `${propName}: ${node.initializer.getText(sf).slice(0, 70)}`, propName);
        }
      }
      if (
        propName === 'key' &&
        (relPath.endsWith('CashTransactionsModule.tsx') || relPath.endsWith('GeneralLedgerModule.tsx'))
      ) {
        const initText = node.initializer.getText(sf).replace(/\s+/g, '');
        if (/^String\((?:index|lineIndex|idx)\)$/.test(initText)) {
          record('canonical-id', node, `array-index journal key: ${initText}`, 'journal-key');
        }
      }
      if (propName === 'ip' && getStringValue(node.initializer) === '127.0.0.1') {
        record('fabricated-production-default', node, `hardcoded audit IP 127.0.0.1`, 'ip');
      }
    }

    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const varName = node.name.text;
      if (ENTITY_ID_NAME_RE.test(varName)) {
        const hasDateNow = containsCallTo(node.initializer, 'Date.now');
        const hasMathRandom = containsCallTo(node.initializer, 'Math.random');
        if ((hasDateNow || hasMathRandom) && !isAllowedTempPreviewExpression(node.initializer)) {
          record('canonical-id', node, `const ${varName} = ${node.initializer.getText(sf).slice(0, 70)}`, varName);
        }
      }
    }

    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const leftName = ts.isIdentifier(node.left)
        ? node.left.text
        : ts.isPropertyAccessExpression(node.left)
          ? node.left.name.text
          : '';
      if (ENTITY_ID_NAME_RE.test(leftName)) {
        const hasDateNow = containsCallTo(node.right, 'Date.now');
        const hasMathRandom = containsCallTo(node.right, 'Math.random');
        if ((hasDateNow || hasMathRandom) && !isAllowedTempPreviewExpression(node.right)) {
          record('canonical-id', node, `${leftName} = ${node.right.getText(sf).slice(0, 70)}`, leftName);
        }
      }
    }

    if (ts.isCallExpression(node)) {
      const exprText = node.expression.getText(sf);

      if (exprText === 'Math.random') {
        record('canonical-id', node, `Math.random() call in production source`, 'Math.random');
      }

      // Rule 2: Unsafe bulk overwrite (collectionsApi.replace / saveGenericData)
      if (exprText === 'collectionsApi.replace' || exprText.endsWith('.collectionsApi.replace')) {
        const scopeVal = getStringValue(node.arguments[0]) || 'dynamic:saveGenericData';
        record('unsafe-bulk-overwrite', node, `collectionsApi.replace(${node.arguments[0]?.getText(sf) || ''})`, scopeVal);
      }
      if (exprText === 'saveGenericData' || exprText.endsWith('.saveGenericData')) {
        const scopeVal = getStringValue(node.arguments[0]) || 'dynamic:saveGenericData';
        record('unsafe-bulk-overwrite', node, `saveGenericData(${node.arguments[0]?.getText(sf) || ''})`, scopeVal);
      }

      // Rule 3: Plaintext security secrets or un-namespaced PII in localStorage/sessionStorage
      if (
        exprText === 'localStorage.setItem' ||
        exprText === 'window.localStorage.setItem' ||
        exprText === 'sessionStorage.setItem' ||
        exprText === 'window.sessionStorage.setItem'
      ) {
        const keyArg = node.arguments[0];
        const keyText = getStringValue(keyArg) || keyArg?.getText(sf) || '';
        if (FORBIDDEN_STORAGE_KEY_RE.test(keyText)) {
          record('localstorage-secret-or-pii', node, `${exprText}(${keyText})`, keyText);
        }
      }
      if (
        (exprText === 'localStorage.getItem' || exprText === 'window.localStorage.getItem') &&
        getStringValue(node.arguments[0]) === 'minepanel_user' &&
        !['src/context/AuthContext.tsx', 'src/api/axios.ts', 'src/services/dataService.ts'].includes(relPath)
      ) {
        record('localstorage-secret-or-pii', node, `Direct localStorage.getItem('minepanel_user') outside AuthContext`, 'minepanel_user');
      }

      // Rule 4: Silent .catch(() => {}) on write/mutation calls
      if (ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'catch') {
        const cb = node.arguments[0];
        const receiver = node.expression.expression;
        if (isEmptyOrNoopCatchCallback(cb) && isWriteLikePromiseExpression(receiver, sf)) {
          const calleeText = ts.isCallExpression(receiver) ? receiver.expression.getText(sf) : receiver.getText(sf).slice(0, 50);
          record('silent-write-catch', node, `Silent catch on write call: ${calleeText}.catch(...)`, calleeText);
        }
      }
    }

    // Rule 5: Hardcoded fake production defaults
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) {
      const text = node.text.trim();
      if (text && FAKE_PROD_DEFAULT_RE.test(text)) {
        record('fabricated-production-default', node, `Fabricated default literal: ${JSON.stringify(text.slice(0, 60))}`);
      }
      // Rule 6: Graphic emojis in UI literals / JSX text
      if (text && GRAPHIC_EMOJI_RE.test(text)) {
        record('graphic-emoji', node, `Graphic emoji in UI literal: ${JSON.stringify(text.slice(0, 40))}`);
      }
    }

    // Rule 7: EmployeeSelect must specify canonical valueKey="id"
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      if (node.tagName.getText(sf) === 'EmployeeSelect') {
        let valueKeyLiteral = null;
        let hasValueKeyAttr = false;
        for (const attr of node.attributes.properties) {
          if (ts.isJsxAttribute(attr) && attr.name.getText(sf) === 'valueKey') {
            hasValueKeyAttr = true;
            if (attr.initializer) {
              if (ts.isStringLiteral(attr.initializer)) {
                valueKeyLiteral = attr.initializer.text;
              } else if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
                valueKeyLiteral = getStringValue(attr.initializer.expression) ?? attr.initializer.expression.getText(sf);
              }
            }
          }
        }
        if (!hasValueKeyAttr || valueKeyLiteral !== 'id') {
          record(
            'employee-select-canonical-id',
            node,
            `<EmployeeSelect> must pass valueKey="id" (found: ${hasValueKeyAttr ? valueKeyLiteral : '<omitted>'})`,
            hasValueKeyAttr ? `valueKey=${valueKeyLiteral}` : 'valueKey=omitted',
          );
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return findings;
}

function extractMenuAuditAst(sourceText) {
  const sf = ts.createSourceFile('src/data/menuData.tsx', sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const groups = new Map();
  const badTitles = [];
  const emojis = [];

  function walkArray(node, groupName, paths) {
    if (ts.isPropertyAssignment(node)) {
      const propName = getPropertyNameText(node.name);
      const val = getStringValue(node.initializer);
      if (propName === 'path' && val) {
        paths.push({ path: val, line: lineOf(node) });
      }
      if ((propName === 'title' || propName === 'label') && val) {
        if (val.includes('&')) badTitles.push(`${groupName}:${lineOf(node)} "${val}"`);
        if (GRAPHIC_EMOJI_RE.test(val)) emojis.push(`${groupName}:${lineOf(node)} "${val}"`);
      }
    }
    ts.forEachChild(node, (child) => walkArray(child, groupName, paths));
  }

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer && /MENU_ITEMS$/.test(decl.name.text)) {
          const paths = [];
          walkArray(decl.initializer, decl.name.text, paths);
          groups.set(decl.name.text, paths);
        }
      }
    }
  }

  return { groups, badTitles, emojis };
}

// =========================================================================
// 1. Positive & Negative AST Self-Tests (Proves every rule catches violations)
// =========================================================================
test('Tier-3 AST guardrail positive and negative self-tests: catches every synthetic violation and avoids false positives', () => {
  const syntheticViolations = `
    import React from 'react';
    export function BadComponent() {
      const badRecord = { id: 'rec-' + Date.now(), key: String(Date.now()), code: 'C-' + Math.random().toString(36) };
      const employeeCode = \`EMP-\${Date.now()}\`;
      let recordKey = '';
      recordKey = String(Date.now());
      collectionsApi.replace('finance_cash', [badRecord]);
      dataService.saveGenericData('payroll', [badRecord]);
      localStorage.setItem('2fa_user_secret', 'JBSWY3DPEHPK3PXP');
      localStorage.setItem('backup_codes_user', '["1111-2222"]');
      localStorage.setItem('employee_ekyc_verified', '{"cccd":"001099000001"}');
      localStorage.getItem('minepanel_user');
      collectionsApi.create('tasks', badRecord).catch(() => {});
      fetch('/api/v1/tasks', { method: 'POST', body: '{}' }).catch(() => {});
      const fakeAdmin = 'tung@kiyovn.local';
      const fakeCa = 'KIYO Internal PKI CA';
      const fakeAudit = { ip: '127.0.0.1' };
      const emojiLabel = 'Thanh toán \u{1F4B5}';
      return (
        <div>
          <span>{fakeAdmin}{fakeCa}{fakeAudit.ip}{emojiLabel}</span>
          <EmployeeSelect valueKey="name" />
          <EmployeeSelect />
        </div>
      );
    }
  `;

  const findings = scanWebSourceAst('src/modules/synthetic/BadComponent.tsx', syntheticViolations);
  const rulesCaught = new Set(findings.map((f) => f.rule));

  for (const expectedRule of [
    'canonical-id',
    'unsafe-bulk-overwrite',
    'localstorage-secret-or-pii',
    'silent-write-catch',
    'fabricated-production-default',
    'graphic-emoji',
    'employee-select-canonical-id',
  ]) {
    assert.ok(
      rulesCaught.has(expectedRule),
      `Positive self-test FAILED: rule "${expectedRule}" did not trigger on synthetic violation! Found: ${JSON.stringify(findings)}`,
    );
  }

  // Verify specific counts on synthetic snippet
  assert.ok(findings.filter((f) => f.rule === 'unsafe-bulk-overwrite').length === 2);
  assert.ok(findings.filter((f) => f.rule === 'localstorage-secret-or-pii').length === 4);
  assert.ok(findings.filter((f) => f.rule === 'silent-write-catch').length === 2);
  assert.ok(findings.filter((f) => f.rule === 'employee-select-canonical-id').length === 2);

  // Negative self-test: legitimate timestamps, temp UI keys, removeItem cleanup, handled write catches, canonical EmployeeSelect
  const cleanSnippet = `
    import React from 'react';
    export function GoodComponent() {
      const startedAt = Date.now();
      const elapsedMs = Date.now() - startedAt;
      const exportFilename = \`report_\${Date.now()}.xlsx\`;
      const previewRow = { id: \`temp-\${Date.now()}\`, createdAt: Date.now(), expiresAt: Date.now() + 60000 };
      localStorage.removeItem('2fa_legacy_secret');
      localStorage.setItem('kiyovn_theme', 'light');
      collectionsApi.create('tasks', previewRow).catch((err) => console.error(err));
      loadItems().catch(() => {});
      return (
        <div>
          <span>{elapsedMs}{exportFilename}</span>
          <EmployeeSelect valueKey="id" />
        </div>
      );
    }
  `;
  const cleanFindings = scanWebSourceAst('src/modules/synthetic/GoodComponent.tsx', cleanSnippet);
  assert.deepEqual(cleanFindings, [], `Negative self-test produced false positives: ${JSON.stringify(cleanFindings)}`);

  // Positive self-test on duplicate menu paths
  const badMenu = `
    export const KIYOVN_MENU_ITEMS = [
      { key: 'a', title: 'Thu & Chi', path: '/admin/finance/cash' },
      { key: 'b', title: 'Tiền mặt \u{1F4B5}', path: '/admin/finance/cash' },
    ];
  `;
  const menuAudit = extractMenuAuditAst(badMenu);
  assert.equal(menuAudit.groups.get('KIYOVN_MENU_ITEMS').length, 2);
  assert.equal(menuAudit.badTitles.length, 1);
  assert.equal(menuAudit.emojis.length, 1);
});

// =========================================================================
// 2. Full-Tree AST Architectural Guardrails Across ALL legacy/web/src/**
// =========================================================================
test('Tier-3 full-tree AST guardrails enforce canonical IDs, bulk-overwrite allowlist, storage safety, write catches, fake defaults, emojis, and EmployeeSelect across ALL src files', () => {
  assertValidAllowlist(BULK_OVERWRITE_ALLOWLIST, 'BULK_OVERWRITE_ALLOWLIST');
  assertValidAllowlist(CANONICAL_ID_ALLOWLIST, 'CANONICAL_ID_ALLOWLIST');
  assertValidAllowlist(LOCALSTORAGE_READ_LEGACY_ALLOWLIST, 'LOCALSTORAGE_READ_LEGACY_ALLOWLIST');
  assertValidAllowlist(SILENT_WRITE_CATCH_ALLOWLIST, 'SILENT_WRITE_CATCH_ALLOWLIST');
  assertValidAllowlist(EMPLOYEE_SELECT_LEGACY_ALLOWLIST, 'EMPLOYEE_SELECT_LEGACY_ALLOWLIST');
  assertValidAllowlist(EMOJI_UI_ALLOWLIST, 'EMOJI_UI_ALLOWLIST');

  const allFiles = walkWebSourceFiles();
  assert.ok(allFiles.length >= 400, `Expected full-tree walk of >=400 web src files, got ${allFiles.length}`);

  const bulkAllowed = new Set(BULK_OVERWRITE_ALLOWLIST.map((e) => `${e.file}::${e.scope}`));
  const canonicalAllowedFiles = new Set(CANONICAL_ID_ALLOWLIST.map((e) => e.file));
  const storageReadAllowed = new Set(LOCALSTORAGE_READ_LEGACY_ALLOWLIST.map((e) => `${e.file}::${e.scope}`));
  const silentCatchAllowedFiles = new Set(SILENT_WRITE_CATCH_ALLOWLIST.map((e) => e.file));
  const empSelectAllowedFiles = new Set(EMPLOYEE_SELECT_LEGACY_ALLOWLIST.map((e) => e.file));
  const emojiAllowedFiles = new Set(EMOJI_UI_ALLOWLIST.map((e) => e.file));

  const violations = [];

  for (const rel of allFiles) {
    const findings = scanWebSourceAst(rel, read(rel));
    for (const f of findings) {
      if (f.rule === 'unsafe-bulk-overwrite' && bulkAllowed.has(`${f.file}::${f.scope}`)) continue;
      if (f.rule === 'canonical-id' && canonicalAllowedFiles.has(f.file)) continue;
      if (f.rule === 'localstorage-secret-or-pii' && f.scope === 'minepanel_user' && storageReadAllowed.has(`${f.file}::${f.scope}`)) continue;
      if (f.rule === 'silent-write-catch' && silentCatchAllowedFiles.has(f.file)) continue;
      if (f.rule === 'employee-select-canonical-id' && empSelectAllowedFiles.has(f.file)) continue;
      if (f.rule === 'graphic-emoji' && emojiAllowedFiles.has(f.file)) continue;
      violations.push(`[${f.rule}] ${f.file}:${f.line} ${f.detail}`);
    }
  }

  assert.deepEqual(violations, [], `Full-tree AST guardrail violations:\n${violations.join('\n')}`);
});

// =========================================================================
// 3. Menu Tree AST Guardrail: Zero Duplicate Paths, Zero Emojis, Zero '&'
// =========================================================================
test('menuData.tsx AST guardrail: zero duplicate menu paths, zero TaxHubModule duplicate, zero emojis, zero "&" in titles', () => {
  assert.equal(existsSync(path.join(webRoot, 'src/modules/finance/TaxHubModule.tsx')), false);

  const menuSrc = read('src/data/menuData.tsx');
  assert.doesNotMatch(menuSrc, /fin-tax-hub|\/admin\/finance\/tax\/hub/);

  const { groups, badTitles, emojis } = extractMenuAuditAst(menuSrc);
  assert.ok(groups.has('KIYOVN_MENU_ITEMS'), 'KIYOVN_MENU_ITEMS must exist in menuData.tsx');
  assert.ok(groups.has('EMPLOYEE_PORTAL_MENU_ITEMS'), 'EMPLOYEE_PORTAL_MENU_ITEMS must exist in menuData.tsx');

  for (const [groupName, entries] of groups.entries()) {
    const seen = new Map();
    const dupes = [];
    for (const item of entries) {
      if (seen.has(item.path)) {
        dupes.push(`${groupName}: duplicate path "${item.path}" at L${seen.get(item.path)} and L${item.line}`);
      } else {
        seen.set(item.path, item.line);
      }
    }
    assert.deepEqual(dupes, []);
  }

  assert.deepEqual(badTitles, [], `Forbidden "&" in menuData.tsx titles: ${badTitles.join(', ')}`);
  assert.deepEqual(emojis, [], `Forbidden graphic emojis in menuData.tsx: ${emojis.join(', ')}`);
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

  assert.equal(ktable.resolveTableRowKey(rows[0], 0, 'key'), 'rec-key-1');
  assert.equal(ktable.resolveTableRowKey(rows[1], 1, 'code'), 'CODE-B');
  assert.equal(ktable.resolveTableRowKey(rows[0], 5, 'seq'), 0);
  assert.equal(ktable.resolveTableRowKey(rows[1], 1, (r) => `fn:${r.code}`), 'fn:CODE-B');
  assert.equal(ktable.resolveTableRowKey(rows[0], 0), 'db-uuid-1');
  assert.equal(ktable.resolveTableRowKey(rows[2], 2), 'legacy-only-key');
  assert.equal(ktable.resolveTableRowKey({ name: 'Bare' }, 7), '7');

  const reordered = [rows[1], rows[0], rows[2]];
  const selectedByKey = ktable.resolveSelectedRows(reordered, ['rec-key-1'], 'key');
  assert.deepEqual(selectedByKey.map((r) => r.code), ['CODE-A']);

  const selectedByFn = ktable.resolveSelectedRows(reordered, ['fn:CODE-B'], (r) => `fn:${r.code}`);
  assert.deepEqual(selectedByFn.map((r) => r.id), ['db-uuid-2']);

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

    const nsAdmin = dsMod.buildCacheNamespace({ id: 'admin-1', role: 'ADMIN' });
    const nsStaff = dsMod.buildCacheNamespace({ id: 'staff-2', role: 'USER' });
    assert.ok(nsAdmin && nsStaff && nsAdmin !== nsStaff);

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

    const tempKey = dsMod.createTempClientKey('emp');
    assert.equal(dsMod.isTempClientKey(tempKey), true);
    assert.equal(dsMod.resolveCanonicalEntityId({ id: 'srv-uuid-1', key: tempKey }), 'srv-uuid-1');
    assert.equal(dsMod.resolveCanonicalEntityId({ id: tempKey, key: 'legacy-key-1' }), 'legacy-key-1');

    mockStorage.setItem('kiyovn_cache_u_admin__r_admin_x', '1');
    mockStorage.setItem('kiyovn_datastore_cache', '1');
    mockStorage.setItem('employee_ekyc_verified', '1');
    mockStorage.setItem('2fa_u1_secret', 'SECRET');
    mockStorage.setItem('kiyovn.chat.dms.v2.u_admin', '1');
    dsMod.purgeAllLocalStorageCaches(null);
    assert.deepEqual(mockStorage.keys(), ['unrelated_app_theme']);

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

    const ekycMod = await loadTsModule('src/modules/ekyc/services/ekycService.ts');
    mockStorage.setItem('employee_ekyc_verified', '{"idNumber":"GLOBAL_LEAK"}');
    ekycMod.writeScopedEkycVerified({ idNumber: 'USER_A_CCCD' }, 'user-a');
    assert.equal(mockStorage.getItem('employee_ekyc_verified'), null);
    assert.equal(ekycMod.readScopedEkycVerified('user-a')?.idNumber, 'USER_A_CCCD');
    assert.equal(ekycMod.readScopedEkycVerified('user-b'), null);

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
// 6. Route Safety, Role Alignment, Canonical Selectors & Domain Contracts
// =========================================================================
test('safe GenericModulePage hooks/routing, ADMIN/USER role alignment, canonical selectors, and domain truthfulness contracts', async () => {
  const genericSrc = read('src/components/generic/GenericModulePage.tsx');
  assert.doesNotMatch(genericSrc, /p\.includes\(\s*['"]digital-signature['"]\s*\)/);
  assert.match(genericSrc, /const GenericFallbackPage\b/);
  const appSrc = read('src/App.tsx');
  assert.doesNotMatch(appSrc, /SUPERADMIN|HR_MANAGER/);
  assert.doesNotMatch(genericSrc, /SUPERADMIN|HR_MANAGER/);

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
  assert.deepEqual(contactSelect.findDuplicateContactMatches(existingContacts, { name: 'Công ty ABC' }), []);
  const taxDup = contactSelect.findDuplicateContactMatches(existingContacts, { taxCode: '0100109106' });
  assert.equal(taxDup.length, 1);
  assert.equal(taxDup[0].matchedBy, 'taxCode');
  const idDup = contactSelect.findDuplicateContactMatches(existingContacts, { citizenId: '001099012345' });
  assert.equal(idDup.length, 1);
  assert.equal(idDup[0].matchedBy, 'identityNumber');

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
  assert.equal(empSelect.resolveEmployeeByValue(emps, 'Nguyễn Văn A', 'id'), undefined);

  // Domain truthfulness and canonical linkage checks
  assert.match(read('src/modules/finance/EInvoiceModule.tsx'), /Nháp nội bộ/);
  assert.match(read('src/modules/finance/SePayEInvoicePanel.tsx'), /Nháp đồng bộ API/);
  assert.match(read('src/modules/finance/SePayEInvoicePanel.tsx'), /Đã phát hành có mã CQT/);
  assert.match(read('src/modules/finance/TaxDynamicPanels.tsx'), /previousYearRevenue/);
  assert.match(read('src/modules/finance/TaxDynamicPanels.tsx'), /HTKK chính thức trước khi nộp/);
  assert.match(read('src/modules/hr/ContractsModule.tsx'), /signedSnapshot/);
  assert.match(read('src/modules/hr/EmployeeFullEditModule.tsx'), /caVerified:\s*false/);
  assert.match(read('src/modules/hr/EmployeeFullEditModule.tsx'), /clearScopedEkycVerified/);
  assert.match(read('src/modules/business/OrgUnitsModule.tsx'), /managerIds/);
  assert.match(read('src/modules/plans/TasksModule.tsx'), /resolveCanonicalEmployeeId/);
  assert.match(read('src/modules/attendance/TimesheetBoardDialog.tsx'), /Đã khóa công/);
  assert.match(read('src/modules/finance/PayrollTimesheetModule.tsx'), /Đã khóa công/);
  assert.match(read('src/modules/services/EnterpriseServicesModule.tsx'), /taxHubApi\.getPolicy/);
});
