import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serializeCollectionRecord } from '../serializers.mjs';

const require = createRequire(import.meta.url);
const ts = require('../../web/node_modules/typescript');

const apiRoot = fileURLToPath(new URL('..', import.meta.url));
const readApi = (rel) => readFileSync(path.join(apiRoot, rel), 'utf8');

// =========================================================================
// Recursive Production .mjs Discovery Across ALL legacy/api/
// =========================================================================
function walkApiSourceFiles(dir = apiRoot) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'tests' || entry.name === 'scripts') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkApiSourceFiles(fullPath));
    } else if (entry.name.endsWith('.mjs')) {
      out.push(path.relative(apiRoot, fullPath).replace(/\\/g, '/'));
    }
  }
  return out.sort();
}

// =========================================================================
// Documented, Time-Boxed Allowlists (Every entry carries full metadata)
// =========================================================================
const PUBLIC_ROUTES_ALLOWLIST = [
  { file: 'index.mjs', method: 'GET', pathPattern: '/health', reason: 'Unauthenticated liveness and database health probe', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'GET', pathPattern: '/public/recruitment/jobs', reason: 'Public career portal open job listings', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'GET', pathPattern: 'publicRecruitmentJobMatch', reason: 'Public career portal job detail page', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: 'publicRecruitmentApplicationMatch', reason: 'Public job application endpoint protected by enforcePublicApplicationLimit rate limiter', owner: 'p2-hr-ops-web', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/auth/login', reason: 'Primary credential login entry point', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'GET', pathPattern: '/auth/google/config', reason: 'Public Google OAuth client configuration for login screen', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/auth/google', reason: 'Google ID token sign-in verification entry point', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/auth/2fa/login', reason: 'Two-factor login completion gated by server-issued challengeToken', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/auth/passkeys/login/options', reason: 'WebAuthn passkey authentication challenge generator', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/auth/passkeys/login/verify', reason: 'WebAuthn passkey assertion verification entry point', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/auth/activation/authorize', reason: 'Employee invite activation gated by signed single-use activation token', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/ekyc/session/:token/verify', reason: 'Mobile QR eKYC verification gated by short-lived liveEkycSession token', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'POST', pathPattern: '/ekyc/session/:token/connect', reason: 'Mobile QR eKYC handshake gated by short-lived liveEkycSession token', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'GET', pathPattern: 'publicFileShareMatch', reason: 'Shared file metadata gated by cryptographically random share token', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'index.mjs', method: 'GET', pathPattern: 'publicFileShareDownloadMatch', reason: 'Shared file download gated by cryptographically random share token', owner: 'p2-data-platform', reviewDate: '2026-12-31' },
  { file: 'taxHub.mjs', method: 'GET', pathPattern: '/tax-hub/openapi.json', reason: 'Public OpenAPI v1 specification document for Tax Hub integrators', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
];

const TAX_RULE_MODULE_ALLOWLIST = [
  { file: 'taxPolicyEngine.mjs', scope: 'central-tax-policy-engine', reason: 'Authoritative centralized statutory tax rate and accounting policy engine', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'taxRules.mjs', scope: 'filing-deadlines-and-cit-vat-helpers', reason: 'Dedicated statutory tax calendar and deadline rule module', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'vatRules.mjs', scope: 'vat-rate-allowlist', reason: 'Dedicated statutory VAT rate validation module', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'contractorTaxRules.mjs', scope: 'fct-statutory-table', reason: 'Dedicated Foreign Contractor Tax (Circular 103) rate table module', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'casualIncomeRules.mjs', scope: 'pit-casual-withholding', reason: 'Dedicated 10%/20% casual income withholding rule module', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'payrollRules.mjs', scope: 'pit-brackets-and-deductions', reason: 'Dedicated statutory PIT progressive brackets and personal/dependent deduction module', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'pitDeclarationRules.mjs', scope: 'pit-declaration-rules', reason: 'Dedicated PIT declaration aggregation rule module', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
  { file: 'pitFinalizationRules.mjs', scope: 'pit-finalization-rules', reason: 'Dedicated annual PIT finalization rule module', owner: 'p2-finance-legal', reviewDate: '2026-12-31' },
];

function assertValidMetadata(entries, name, keyField) {
  for (const entry of entries) {
    assert.equal(typeof entry.file, 'string', `${name}: file required`);
    assert.ok(entry.file.length > 0 && !entry.file.endsWith('/'), `${name}: no blanket folder exemption`);
    assert.ok(typeof entry[keyField] === 'string' && entry[keyField].length > 0, `${name}: ${keyField} required`);
    assert.ok(typeof entry.reason === 'string' && entry.reason.length >= 10, `${name}: reason required`);
    assert.ok(typeof entry.owner === 'string' && entry.owner.length > 0, `${name}: owner required`);
    assert.match(String(entry.reviewDate || ''), /^\d{4}-\d{2}-\d{2}$/, `${name}: reviewDate must be YYYY-MM-DD`);
  }
}

// =========================================================================
// AST Scanners for Backend Guardrails
// =========================================================================
const AUTH_GUARD_FUNCTIONS = new Set([
  'requireAdmin',
  'requireUser',
  'requireAuth',
  'requireCollectionActor',
  'requireActivationSession',
  'authenticateOpenApi',
  'verifySePayWebhook',
  'verifyPay2SWebhook',
  'verifyEInvoiceWebhookAuth',
  'verifyWebhookSignature',
  'requireDocumentAccess',
  'requireFileAccess',
  'requireDelegatedAccess',
  'requireDelegatedPermission',
  'requireUserOrDelegate',
]);

const BARRIER_AUTH_FUNCTIONS = new Set([
  'requireAdmin',
  'requireUser',
  'requireAuth',
  'authenticateOpenApi',
]);

const STATUTORY_TAX_NUMBERS = new Set([0.08, 0.1, 0.15, 0.17, 0.2, 11000000, 15500000, 4400000, 6200000]);
const TAX_CONTEXT_RE = /(?:^|[^a-z])(vat|cit|pit|tax|tndn|gtgt|tncn|fct|deduct|khau.?tru|gia.?canh|thue|withhold)/i;
const SECRET_VAR_NAME_RE = /(SECRET|API_KEY|PRIVATE_KEY|JWT_SECRET|WEBHOOK_SECRET|DB_PASSWORD|MASTER_KEY|ENCRYPTION_KEY)$/i;
const SECRET_LITERAL_RE = /-----BEGIN [A-Z ]*PRIVATE KEY-----|sk_live_[A-Za-z0-9]{12,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|tung@kiyovn\.local/i;

function getCalleeName(expr) {
  if (!expr) return '';
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return '';
}

function collectDirectAuthCalls(node, helperAuthMap = new Map()) {
  const found = new Set();
  function walk(n) {
    if (ts.isCallExpression(n)) {
      const name = getCalleeName(n.expression);
      if (AUTH_GUARD_FUNCTIONS.has(name)) {
        found.add(name);
      } else if (helperAuthMap.has(name)) {
        for (const authName of helperAuthMap.get(name)) found.add(`via:${name}:${authName}`);
      }
    }
    ts.forEachChild(n, walk);
  }
  walk(node);
  return [...found];
}

function buildHelperAuthMap(sf) {
  const map = new Map();
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name && stmt.body) {
      const fnName = stmt.name.text;
      if (fnName === 'handleRequest' || fnName === 'handleTaxHubRequest') continue;
      const calls = collectDirectAuthCalls(stmt.body);
      if (calls.length > 0) map.set(fnName, calls);
    }
  }
  return map;
}

function isRouteCondition(condNode, sf) {
  const text = condNode.getText(sf).replace(/\s+/g, ' ');
  if (
    /^request\.method\s*===\s*['"]OPTIONS['"]$/.test(text) ||
    /^resource\.startsWith\(API_PREFIX\)$/.test(text) ||
    /^!resource\.startsWith\(['"]\/['"]\)$/.test(text) ||
    /^resource\.length\s*>\s*1\s*&&\s*resource\.endsWith\(['"]\/['"]\)$/.test(text) ||
    /^!resource\.startsWith\(['"]\/tax-hub['"]\)/.test(text)
  ) {
    return false;
  }
  let hasPath = false;
  let hasMethod = false;
  function walk(n) {
    if (ts.isPropertyAccessExpression(n) && n.name.text === 'method') hasMethod = true;
    if (ts.isIdentifier(n)) {
      if (n.text === 'method') hasMethod = true;
      if (n.text === 'resource' || n.text === 'pathname' || /Match$|Route$/.test(n.text)) hasPath = true;
    }
    ts.forEachChild(n, walk);
  }
  walk(condNode);
  return hasPath && (hasMethod || /resource\s*===|pathname\s*===|Match\b|Route\b/.test(text));
}

function matchesPublicAllowlist(relPath, condText) {
  for (const entry of PUBLIC_ROUTES_ALLOWLIST) {
    if (entry.file !== relPath) continue;
    if (!condText.includes(`'${entry.method}'`) && !condText.includes(`"${entry.method}"`)) continue;
    if (entry.pathPattern === '/ekyc/session/:token/verify') {
      if (condText.includes("'/ekyc/session/'") && condText.includes("'/verify'")) return true;
    } else if (entry.pathPattern === '/ekyc/session/:token/connect') {
      if (condText.includes("'/ekyc/session/'") && condText.includes("'/connect'")) return true;
    } else if (condText.includes(entry.pathPattern)) {
      return true;
    }
  }
  return false;
}

function scanApiRoutesAst(relPath, sourceText) {
  const sf = ts.createSourceFile(relPath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const helperAuthMap = buildHelperAuthMap(sf);
  const findings = [];
  let inspectedRoutes = 0;

  // 1. Native HTTP router functions (handleRequest / handleTaxHubRequest)
  for (const stmt of sf.statements) {
    if (!ts.isFunctionDeclaration(stmt) || !stmt.name || !stmt.body) continue;
    if (!['handleRequest', 'handleTaxHubRequest'].includes(stmt.name.text)) continue;

    let activeBarrier = null;
    for (const bodyStmt of stmt.body.statements) {
      if (!ts.isIfStatement(bodyStmt)) {
        const directCalls = collectDirectAuthCalls(bodyStmt, helperAuthMap);
        if (directCalls.some((c) => BARRIER_AUTH_FUNCTIONS.has(c))) {
          activeBarrier = directCalls.join(',');
        }
        continue;
      }
      if (!isRouteCondition(bodyStmt.expression, sf)) continue;
      inspectedRoutes++;
      if (activeBarrier) continue;

      const condText = bodyStmt.expression.getText(sf).replace(/\s+/g, ' ');
      const authCalls = collectDirectAuthCalls(bodyStmt.thenStatement, helperAuthMap);
      if (authCalls.length === 0 && !matchesPublicAllowlist(relPath, condText)) {
        findings.push({
          rule: 'route-auth-coverage',
          file: relPath,
          line: lineOf(bodyStmt),
          detail: `Unauthenticated route missing auth guard and not in PUBLIC_ROUTES_ALLOWLIST: ${condText.slice(0, 120)}`,
        });
      }
    }
  }

  // 2. Express-style app/router route registrations (app.get/post/put/patch/delete)
  function visitExpress(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const obj = node.expression.expression.getText(sf);
      const method = node.expression.name.text;
      if (/^(app|router)$/.test(obj) && /^(get|post|put|patch|delete|all)$/.test(method) && node.arguments.length >= 2) {
        const pathArg = node.arguments[0];
        if (ts.isStringLiteral(pathArg) || ts.isNoSubstitutionTemplateLiteral(pathArg)) {
          inspectedRoutes++;
          const handlerArgs = node.arguments.slice(1);
          const hasMiddlewareAuth = handlerArgs.some((arg) => {
            if (ts.isIdentifier(arg) && AUTH_GUARD_FUNCTIONS.has(arg.text)) return true;
            return collectDirectAuthCalls(arg, helperAuthMap).length > 0;
          });
          const condText = `'${method.toUpperCase()}' '${pathArg.text}'`;
          if (!hasMiddlewareAuth && !matchesPublicAllowlist(relPath, condText)) {
            findings.push({
              rule: 'route-auth-coverage',
              file: relPath,
              line: lineOf(node),
              detail: `Unauthenticated Express route ${method.toUpperCase()} ${pathArg.text}`,
            });
          }
        }
      }
    }
    ts.forEachChild(node, visitExpress);
  }
  visitExpress(sf);

  return { findings, inspectedRoutes };
}

function scanApiSourceAst(relPath, sourceText) {
  const sf = ts.createSourceFile(relPath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const findings = [];
  const taxAllowedFiles = new Set(TAX_RULE_MODULE_ALLOWLIST.map((e) => e.file));

  function visit(node) {
    // Rule 2: No hardcoded secrets/credentials
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (SECRET_LITERAL_RE.test(node.text)) {
        findings.push({
          rule: 'hardcoded-secret',
          file: relPath,
          line: lineOf(node),
          detail: `Hardcoded credential/key literal detected: ${node.text.slice(0, 40)}`,
        });
      }
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (
        SECRET_VAR_NAME_RE.test(node.name.text) &&
        (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) &&
        node.initializer.text.trim().length >= 8
      ) {
        findings.push({
          rule: 'hardcoded-secret',
          file: relPath,
          line: lineOf(node),
          detail: `Hardcoded secret variable ${node.name.text}`,
        });
      }
    }
    if (ts.isPropertyAssignment(node)) {
      const propName = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : '';
      if (
        SECRET_VAR_NAME_RE.test(propName) &&
        (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) &&
        node.initializer.text.trim().length >= 8
      ) {
        findings.push({
          rule: 'hardcoded-secret',
          file: relPath,
          line: lineOf(node),
          detail: `Hardcoded secret property ${propName}`,
        });
      }
    }

    // Rule 3: Tax rates/rules centralized in taxPolicyEngine.mjs (+ authorized pure statutory rule modules)
    if (!taxAllowedFiles.has(relPath) && ts.isNumericLiteral(node)) {
      const numVal = Number(node.text);
      if (STATUTORY_TAX_NUMBERS.has(numVal)) {
        const parentText = node.parent?.getText(sf) || '';
        const grandParentText = node.parent?.parent?.getText(sf) || '';
        const ctx = `${parentText} ${grandParentText}`.replace(/\s+/g, ' ');
        if (
          TAX_CONTEXT_RE.test(ctx) &&
          (ts.isBinaryExpression(node.parent) || ts.isPropertyAssignment(node.parent) || ts.isVariableDeclaration(node.parent))
        ) {
          findings.push({
            rule: 'tax-policy-centralization',
            file: relPath,
            line: lineOf(node),
            detail: `Ad-hoc hardcoded statutory tax constant (${numVal}) outside taxPolicyEngine.mjs: ${parentText.slice(0, 80)}`,
          });
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return findings;
}

function scanSerializerCanonicalIdAst(relPath, sourceText) {
  const sf = ts.createSourceFile(relPath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const lineOf = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const findings = [];

  for (const stmt of sf.statements) {
    if (!ts.isFunctionDeclaration(stmt) || stmt.name?.text !== 'serializeCollectionRecord' || !stmt.body) continue;

    function checkReturns(node) {
      if (ts.isReturnStatement(node) && node.expression && ts.isObjectLiteralExpression(node.expression)) {
        let lastSpreadIdx = -1;
        let idIdx = -1;
        let keyIdx = -1;
        node.expression.properties.forEach((prop, idx) => {
          if (ts.isSpreadAssignment(prop)) lastSpreadIdx = idx;
          if (ts.isPropertyAssignment(prop)) {
            const pName = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : '';
            if (pName === 'id') idIdx = idx;
            if (pName === 'key') keyIdx = idx;
          }
        });
        if (lastSpreadIdx !== -1) {
          if (idIdx === -1 || idIdx < lastSpreadIdx) {
            findings.push({
              rule: 'db-serializer-canonical-id',
              file: relPath,
              line: lineOf(node),
              detail: 'serializeCollectionRecord spreads payload AFTER or without DB-owned id: row.id',
            });
          }
          if (keyIdx === -1 || keyIdx < lastSpreadIdx) {
            findings.push({
              rule: 'db-serializer-canonical-id',
              file: relPath,
              line: lineOf(node),
              detail: 'serializeCollectionRecord spreads payload AFTER or without DB-owned key: row.record_key',
            });
          }
        }
      }
      ts.forEachChild(node, checkReturns);
    }
    checkReturns(stmt.body);
  }

  return findings;
}

// =========================================================================
// 1. Positive & Negative Self-Tests (Proves every backend rule catches violations)
// =========================================================================
test('Backend AST guardrails positive and negative self-tests: catches synthetic violations and avoids false positives', () => {
  // Synthetic unauthenticated native HTTP route + Express route
  const badRouter = `
    async function handleRequest(request, response) {
      if (request.method === 'POST' && resource === '/admin/danger-unprotected') {
        sendJson(response, 200, { ok: true });
        return;
      }
      if (request.method === 'GET' && resource === '/admin/protected') {
        const actor = await requireAdmin(request);
        sendJson(response, 200, { actor });
        return;
      }
    }
    app.post('/api/v1/unprotected-express', (req, res) => res.json({ ok: true }));
    app.post('/api/v1/protected-express', requireAdmin, (req, res) => res.json({ ok: true }));
  `;
  const routeScan = scanApiRoutesAst('synthetic-router.mjs', badRouter);
  assert.equal(routeScan.inspectedRoutes, 4);
  assert.equal(routeScan.findings.length, 2, `Expected 2 route-auth violations, got: ${JSON.stringify(routeScan.findings)}`);
  assert.ok(routeScan.findings.every((f) => f.rule === 'route-auth-coverage'));

  // Synthetic hardcoded secret & ad-hoc tax math outside taxPolicyEngine.mjs
  const badApiModule = `
    const JWT_SECRET = 'hardcoded-prod-jwt-secret-999999';
    const pem = '-----BEGIN PRIVATE KEY-----\\nMIIEvQIBADAN...';
    const fakeEmail = 'tung@kiyovn.local';
    function computeInvoice(subtotal, profit) {
      const vatAmount = subtotal * 0.08;
      const citTax = profit * 0.2;
      const pitPersonal = 11000000;
      return { vatAmount, citTax, pitPersonal };
    }
  `;
  const apiFindings = scanApiSourceAst('index.mjs', badApiModule);
  assert.equal(apiFindings.filter((f) => f.rule === 'hardcoded-secret').length, 3);
  assert.equal(apiFindings.filter((f) => f.rule === 'tax-policy-centralization').length, 3);

  // Clean backend snippet -> zero false positives
  const cleanApiModule = `
    const JWT_SECRET = process.env.JWT_SECRET || '';
    function computeOrder(subtotal, policy) {
      const split = policy.evaluateTax(subtotal);
      const discount = subtotal * 0.1;
      return { split, discount };
    }
  `;
  assert.deepEqual(scanApiSourceAst('index.mjs', cleanApiModule), []);

  // Synthetic serializer payload ID overwrite regression
  const badSerializer = `
    export function serializeCollectionRecord(row) {
      const payload = JSON.parse(row.payload_json);
      return { id: row.id, key: row.record_key, ...payload };
    }
  `;
  const serFindings = scanSerializerCanonicalIdAst('serializers.mjs', badSerializer);
  assert.equal(serFindings.length, 2);
  assert.ok(serFindings.every((f) => f.rule === 'db-serializer-canonical-id'));

  const goodSerializer = `
    export function serializeCollectionRecord(row) {
      const payload = JSON.parse(row.payload_json);
      return { ...payload, id: row.id, key: row.record_key };
    }
  `;
  assert.deepEqual(scanSerializerCanonicalIdAst('serializers.mjs', goodSerializer), []);
});

// =========================================================================
// 2. Full-Tree Backend Route Auth Middleware Guardrail
// =========================================================================
test('Backend full-tree route auth guardrail: every HTTP route in index.mjs and taxHub.mjs has explicit auth or documented public allowlist entry', () => {
  assertValidMetadata(PUBLIC_ROUTES_ALLOWLIST, 'PUBLIC_ROUTES_ALLOWLIST', 'pathPattern');

  const apiFiles = walkApiSourceFiles();
  assert.ok(apiFiles.length >= 50, `Expected >=50 legacy/api .mjs files, got ${apiFiles.length}`);

  let totalRoutes = 0;
  const violations = [];
  for (const rel of apiFiles) {
    const { findings, inspectedRoutes } = scanApiRoutesAst(rel, readApi(rel));
    totalRoutes += inspectedRoutes;
    for (const f of findings) {
      violations.push(`[${f.rule}] ${f.file}:${f.line} ${f.detail}`);
    }
  }

  assert.ok(totalRoutes >= 250, `Expected >=250 inspected backend routes, got ${totalRoutes}`);
  assert.deepEqual(violations, [], `Backend route auth violations:\n${violations.join('\n')}`);
});

// =========================================================================
// 3. Full-Tree Backend Secrets & Tax Policy Centralization Guardrail
// =========================================================================
test('Backend full-tree source guardrail: zero hardcoded secrets and tax rates centralized in taxPolicyEngine.mjs across ALL .mjs files', () => {
  assertValidMetadata(TAX_RULE_MODULE_ALLOWLIST, 'TAX_RULE_MODULE_ALLOWLIST', 'scope');

  const apiFiles = walkApiSourceFiles();
  const violations = [];
  for (const rel of apiFiles) {
    const findings = scanApiSourceAst(rel, readApi(rel));
    for (const f of findings) {
      violations.push(`[${f.rule}] ${f.file}:${f.line} ${f.detail}`);
    }
  }

  assert.deepEqual(violations, [], `Backend source guardrail violations:\n${violations.join('\n')}`);

  // Verify taxHub.mjs actively delegates to taxPolicyEngine.mjs
  const taxHubSrc = readApi('taxHub.mjs');
  assert.match(taxHubSrc, /from\s+['"]\.\/taxPolicyEngine\.mjs['"]/, 'taxHub.mjs must import statutory rules from taxPolicyEngine.mjs');
});

// =========================================================================
// 4. db.mjs & serializers.mjs Canonical ID Ownership Guardrail (AST + Runtime)
// =========================================================================
test('db.mjs and serializers.mjs canonical ID guardrail: payload_json can never overwrite DB-owned id/key and users role CHECK stays ADMIN/USER', () => {
  const serSrc = readApi('serializers.mjs');
  const serViolations = scanSerializerCanonicalIdAst('serializers.mjs', serSrc);
  assert.deepEqual(serViolations, []);

  // Runtime proof: malicious payload_json trying to spoof id and key is neutralized
  const serialized = serializeCollectionRecord({
    id: 'db-uuid-authoritative-1',
    record_key: 'db-record-key-1',
    payload_json: JSON.stringify({
      id: 'forged-client-id',
      key: 'forged-client-key',
      title: 'Canonical Record',
    }),
  });
  assert.equal(serialized.id, 'db-uuid-authoritative-1');
  assert.equal(serialized.key, 'db-record-key-1');
  assert.equal(serialized.title, 'Canonical Record');

  // Verify db.mjs preserves strict ADMIN/USER role constraint and collection_records schema
  const dbSrc = readApi('db.mjs');
  assert.match(dbSrc, /CHECK\s*\(\s*role\s+IN\s*\(\s*'ADMIN'\s*,\s*'USER'\s*\)\s*\)/, 'users.role CHECK must enforce ADMIN/USER only');
  assert.match(dbSrc, /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+collection_records/i);
  assert.match(dbSrc, /record_key\s+TEXT\s+NOT\s+NULL/i);
});
