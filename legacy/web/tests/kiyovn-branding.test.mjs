import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');
const apiRoot = path.resolve(webRoot, '..', 'api');

function walkFiles(dir, exts, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.git', 'tests', 'genoffice'].includes(entry.name)) continue;
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

const FORBIDDEN_BRAND_PATTERNS = [
  /chuẩn\s*MISA/i,
  /theo\s*MISA/i,
  /giống\s*MISA/i,
  /MISA\s*AMIS/i,
  /AMIS\s*Kế\s*toán/i,
  /Kích hoạt tài khoản MISA/i,
  /GLUReconcileData/i,
];

test('Zero competitor marketing/comparison branding (chuẩn MISA, MISA AMIS, etc.) in web UI and API MCP labels', () => {
  const files = [
    ...walkFiles(path.join(webRoot, 'src'), ['.ts', '.tsx', '.css']),
    ...walkFiles(apiRoot, ['.mjs']),
  ];
  const violations = [];
  for (const f of files) {
    const rel = path.relative(path.resolve(webRoot, '..'), f);
    // Allow normalization regexes in aiAgent.mjs & AiAgentModule.tsx that specifically scrub legacy historical labels
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      if (rel.endsWith('aiAgent.mjs') || rel.endsWith('AiAgentModule.tsx')) {
        if (/\.replace\(|\/chuẩn\\s\*misa/i.test(line)) return;
      }
      for (const re of FORBIDDEN_BRAND_PATTERNS) {
        if (re.test(line)) {
          violations.push(`${rel}:${idx + 1}: ${line.trim().slice(0, 140)}`);
        }
      }
    });
  }
  assert.deepEqual(violations, [], `Found forbidden competitor branding:\n${violations.join('\n')}`);
});

test('Real legal e-invoice and CA provider catalogs preserve factual provider entries', () => {
  const einvCatalog = fs.readFileSync(path.join(webRoot, 'src/data/einvoiceProviderCatalog.json'), 'utf8');
  assert.ok(einvCatalog.includes('0101243150'), 'Must keep factual licensed e-invoice provider catalog entry');
  const verifier = fs.readFileSync(path.join(webRoot, 'src/utils/digitalSignatureVerifier.ts'), 'utf8');
  assert.ok(verifier.includes('MISA-CA'), 'Must keep factual CA OCSP/CRL verification entry');
});

test('MCP finance_eleven_point_audit uses official KIYOVN ERP brand label', () => {
  const erpMcp = fs.readFileSync(path.join(apiRoot, 'erpMcp.mjs'), 'utf8');
  assert.ok(
    erpMcp.includes("label: 'Đối chiếu 11 nhóm sổ sách của KIYOVN ERP'"),
    'finance_eleven_point_audit must use KIYOVN ERP label',
  );
  const onboarding = fs.readFileSync(path.join(webRoot, 'src/modules/hr/OnboardingModule.tsx'), 'utf8');
  assert.ok(onboarding.includes("'Kích hoạt tài khoản KIYOVN ERP'"), 'Onboarding must activate KIYOVN ERP account');
});
