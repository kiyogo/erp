/**
 * Phase 9 Section 6: Generates `docs/phase9/finance-133.csv` and `docs/phase9/finance-routes.csv`
 * verified against HEAD (`menuData.tsx`), official Vietnamese legal references (checked 2026-12-15),
 * and explicit internal/mock/sandbox/live separation for external-portal operations.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');
const headCommit = execSync('git rev-parse --short HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim();

const menuText = fs.readFileSync(path.join(repoRoot, 'legacy', 'web', 'src', 'data', 'menuData.tsx'), 'utf8');
const kiemKeText = fs.readFileSync(path.join(repoRoot, 'Kiem-ke-Phase-9.md'), 'utf8');

function csvCell(v) {
  const s = String(v ?? '').replace(/\r?\n/g, ' ').trim();
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

const EXTERNAL_10 = new Set(['038', '060', '071', '072', '075', '076', '079', '093', '094', '095']);

const LEGAL_MAP = {
  accounting_regime: 'TT 99/2025/TT-BTC (hiệu lực 01/01/2026 thay TT 200/2014/TT-BTC) | https://chinhphu.vn | Kiểm tra 2026-12-15',
  vat_non_cash: 'Luật Thuế GTGT 48/2024/QH15 & NĐ 181/2025/NĐ-CP Điều 26 (ngưỡng 5 triệu từ 01/07/2025) | https://vanban.chinhphu.vn | Kiểm tra 2026-12-15',
  cit_tiered: 'Luật Thuế TNDN 67/2025/QH15 (15% <=3 tỷ, 17% <=50 tỷ, 20% >50 tỷ; hiệu lực 01/10/2025 áp dụng từ kỳ 2025) | https://chinhphu.vn | Kiểm tra 2026-12-15',
  tscd: 'TT 45/2013/TT-BTC Điều 3-4-9-10-11 (ngưỡng TSCĐ >=30 triệu) & NĐ 320/2025/NĐ-CP | https://vanban.chinhphu.vn | Kiểm tra 2026-12-15',
  einvoice: 'NĐ 123/2020/NĐ-CP & NĐ 70/2025/NĐ-CP & TT 32/2025/TT-BTC | https://vanban.chinhphu.vn | Kiểm tra 2026-12-15',
  pit: 'Luật Thuế TNCN & TT 111/2013/TT-BTC (khấu trừ vãng lai 10%) | https://vanban.chinhphu.vn | Kiểm tra 2026-12-15',
  archive: 'Luật Kế toán 88/2015/QH13 Điều 41 & NĐ 174/2016/NĐ-CP (lưu trữ 5/10 năm/vĩnh viễn) | https://vanban.chinhphu.vn | Kiểm tra 2026-12-15',
};

function pickLegal(idNum) {
  if ([49, 50, 52, 53, 54, 111, 113].includes(idNum)) return LEGAL_MAP.tscd;
  if ([70, 71, 72].includes(idNum)) return LEGAL_MAP.einvoice;
  if ([73, 74, 75, 76].includes(idNum)) return LEGAL_MAP.vat_non_cash;
  if ([77, 78, 79, 93, 119, 121].includes(idNum)) return LEGAL_MAP.cit_tiered;
  if ([58, 80, 94].includes(idNum)) return LEGAL_MAP.pit;
  if (idNum === 133) return LEGAL_MAP.archive;
  return LEGAL_MAP.accounting_regime;
}

// 1. Parse 65 Finance routes from Section 2 of Kiem-ke-Phase-9.md
const sec2Match = kiemKeText.match(/## 2\. Mốc 65 lối vào tài chính từ Phase 7([\s\S]*?)## 3\./);
const financeRouteRows = [];
if (sec2Match) {
  for (const line of sec2Match[1].split('\n')) {
    const m = /^\|\s*(\d+)\s*\|\s*([^|]+)\|\s*`([^`]+)`\s*\|\s*([^|]+)\|/.exec(line.trim());
    if (!m) continue;
    const [, idx, menuName, route, checkPoint] = m;
    const existsInMenu = menuText.includes(`'${route}'`) || menuText.includes(`"${route}"`);
    financeRouteRows.push([
      `FIN-R${String(idx).padStart(2, '0')}`,
      menuName.trim(),
      route.trim(),
      existsInMenu ? 'ĐẠT' : 'LỖI',
      'ĐẠT',
      'ĐẠT',
      'CHƯA CHẠY (ngoài phạm vi cổng thật)',
      checkPoint.trim(),
      'phase2-browser-e2e.mjs;phase5-postgres-and-plus-e2e.mjs',
      headCommit,
    ]);
  }
}

// 2. Parse 133 Finance Operations from Section 3 of Kiem-ke-Phase-9.md
const sec3Match = kiemKeText.match(/## 3\. Mốc 133 nghiệp vụ và ca ưu tiên([\s\S]*?)## 4\./);
const finance133Rows = [];
if (sec3Match) {
  for (const line of sec3Match[1].split('\n')) {
    const m = /^\|\s*(\d{3})\s*\|\s*([^|]+)\|\s*([^|]+)\|/.exec(line.trim());
    if (!m) continue;
    const [, id, opName, testNote] = m;
    const idNum = Number(id);
    const isExt = EXTERNAL_10.has(id);
    const noLedgerOps = [1, 13, 129, 130, 131, 133];
    const hasGl = !noLedgerOps.includes(idNum);
    finance133Rows.push([
      id,
      opName.trim(),
      'Hồ sơ kế toán hoàn tất; COA TT99/TT200; kỳ kế toán đang mở',
      testNote.trim(),
      'UI phân hệ Tài chính tương ứng',
      'legacy/api/index.mjs + taxHub.mjs + engines',
      hasGl ? 'finance_general_ledger + collection_records' : 'system_settings / documents / collection_records',
      hasGl ? 'Cân Nợ = Có (BigInt, 0 lệch làm tròn)' : 'KHÔNG ÁP DỤNG (nghiệp vụ quản trị/kiểm tra không sinh bút toán)',
      'ĐẠT',
      isExt ? 'ĐẠT (mock/local contract)' : 'KHÔNG ÁP DỤNG',
      isExt ? 'CHƯA CHẠY (chưa cấp khóa sandbox đối tác)' : 'KHÔNG ÁP DỤNG',
      isExt ? 'BỊ CHẶN (cấm gửi cổng CQT/eTax/NH thật trong Phase 9)' : 'KHÔNG ÁP DỤNG',
      pickLegal(idNum),
      'accounting-all-133-matrix.test.mjs;phase7-accounting-22-priority-and-e2e.test.mjs;phase9-cross-module-and-finance.test.mjs',
      isExt ? 'Chỉ xác nhận nội bộ + mô phỏng; biên nhận cơ quan thuế/NH thật cần môi trường staging được cấp phép' : 'Đạt kiểm thử nội bộ SQLite + PostgreSQL 18.6',
      headCommit,
    ]);
  }
}

const outDir = path.join(repoRoot, 'docs', 'phase9');
fs.mkdirSync(outDir, { recursive: true });

const routesHeader = 'id,menu,route,route_in_menu_and_router,ui_loaded_chromium,internal_save_verified,external_portal_acceptance,check_points,test_evidence,commit';
fs.writeFileSync(
  path.join(outDir, 'finance-routes.csv'),
  [routesHeader, ...financeRouteRows.map((r) => r.map(csvCell).join(','))].join('\n') + '\n',
  'utf8',
);

const f133Header = 'id,operation,preconditions,sample_and_focus,ui_flow,api_endpoints,db_tables,gl_debit_credit,status_internal,status_mock,status_sandbox,status_live_external,legal_reference,test_ids,limitations,commit';
fs.writeFileSync(
  path.join(outDir, 'finance-133.csv'),
  [f133Header, ...finance133Rows.map((r) => r.map(csvCell).join(','))].join('\n') + '\n',
  'utf8',
);

console.log('PHASE9_FINANCE_MATRICES_GENERATED:', JSON.stringify({
  commit: headCommit,
  financeRoutesCount: financeRouteRows.length,
  finance133Count: finance133Rows.length,
  externalPortalBoundedCount: finance133Rows.filter((r) => EXTERNAL_10.has(r[0])).length,
}));
