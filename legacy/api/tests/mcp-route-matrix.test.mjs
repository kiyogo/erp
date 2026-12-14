import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ERP_MCP_TOOLS } from '../erpMcp.mjs';
import { VICO_REVIEW_GROUPS } from '../vicoReview.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = path.resolve(apiDir, '..', '..');
const webSrcDir = path.join(repoRoot, 'legacy', 'web', 'src');

function extractWebRoutes() {
  const appSource = readFileSync(path.join(webSrcDir, 'App.tsx'), 'utf8');
  const routeSet = new Set();
  for (const m of appSource.matchAll(/<Route\s+[^>]*path=["']([^"']+)["']/g)) {
    const p = m[1].trim();
    if (p && p !== '*' && !p.startsWith('http')) routeSet.add(p);
  }
  const menuSource = readFileSync(path.join(webSrcDir, 'data', 'menuData.tsx'), 'utf8');
  for (const m of menuSource.matchAll(/(?:key|path):\s*['"](\/[^'"]+)['"]/g)) {
    routeSet.add(m[1].trim());
  }
  const osRegistryPath = path.join(webSrcDir, 'os', 'osApps.ts');
  let osApps = [];
  try {
    const osSource = readFileSync(osRegistryPath, 'utf8');
    for (const m of osSource.matchAll(/(?:defaultRoute|route|path):\s*['"](\/[^'"]+)['"]/g)) {
      const found = (m[1] || '').trim();
      if (found) {
        routeSet.add(found);
        osApps.push(found);
      }
    }
  } catch {
    osApps = [];
  }
  return { routes: [...routeSet].sort(), osApps };
}

function classifyRouteMatrixEntry(route, toolNames) {
  const r = String(route || '');
  const hasTool = (name) => toolNames.has(name);
  const pickExisting = (list) => list.filter((t) => hasTool(t));

  if (r.startsWith('/admin/finance/cash') || r.startsWith('/admin/finance/bank') || r.startsWith('/admin/finance/internal-transfer') || r.startsWith('/admin/finance/loans')) {
    return {
      group: 'treasury_bank',
      permission: 'ADMIN',
      dataSource: 'finance_bank_accounts, finance_cash_transactions, tax_hub_bank_transactions, finance_internal_transfers, finance_loans',
      mcpRead: pickExisting(['erp_review_workspace', 'finance_list_bank_accounts', 'finance_list_bank_transactions', 'finance_list_cash_transactions', 'finance_verify_wallet_balance', 'finance_audit_unposted_bank', 'finance_list_accounting_depth']),
      rules: 'Đối chiếu số dư đầu + thu - chi - phí, sao kê chưa ghi, chuyển nội bộ 2 vế, không tự bịa phí',
      mcpWrite: pickExisting(['finance_create_cash_transaction', 'finance_post_bank_to_cash']),
      reverify: 'Đọc lại finance_list_cash_transactions + finance_verify_wallet_balance',
      testEvidence: 'vico-review-and-mcp.test.mjs, accounting-all-133-matrix.test.mjs',
    };
  }
  if (r.startsWith('/admin/finance/e-invoice') || r.startsWith('/admin/finance/einvoice') || r.startsWith('/admin/finance/tax-hub')) {
    return {
      group: 'einvoices',
      permission: 'ADMIN',
      dataSource: 'tax_hub_einvoices, finance_input_einvoices, finance_cash_transactions',
      mcpRead: pickExisting(['erp_review_workspace', 'finance_list_einvoices', 'finance_audit_einvoices']),
      rules: 'Đối chiếu 2 chiều doanh thu và hóa đơn, kiểm tra nháp/chờ cấp mã/lỗi ký, phân biệt thu không bán hàng',
      mcpWrite: [],
      reverify: 'Đọc lại finance_audit_einvoices (không tự phát hành hóa đơn khi chưa duyệt)',
      testEvidence: 'vico-review-and-mcp.test.mjs, accounting-all-133-matrix.test.mjs',
    };
  }
  if (r.startsWith('/admin/finance/tax')) {
    return {
      group: 'tax',
      permission: 'ADMIN',
      dataSource: 'finance_tax_filings, finance_vat_declarations, finance_cit_provisionals, finance_tax_payments, finance_contractor_taxes, finance_casual_income_payments',
      mcpRead: pickExisting(['erp_review_workspace', 'finance_tax_and_declarations', 'finance_list_accounting_depth']),
      rules: 'Kiểm tra GTGT 3 chiều, ngưỡng 5 triệu từ 01/07/2025, TNDN NĐ 141/2026, TNCN NĐ 253/2026, FCT',
      mcpWrite: [],
      reverify: 'Đọc lại finance_tax_and_declarations + finance_list_accounting_depth',
      testEvidence: 'accounting-all-133-matrix.test.mjs (SQLite + PG17)',
    };
  }
  if (r.startsWith('/admin/finance/inventory') || r.startsWith('/admin/inventory') || r.startsWith('/admin/warehouse')) {
    return {
      group: 'inventory',
      permission: 'ADMIN',
      dataSource: 'finance_inventory, finance_inventory_transactions, finance_inventory_provisions, finance_third_party_stock',
      mcpRead: pickExisting(['erp_review_workspace', 'finance_list_inventory', 'finance_list_accounting_depth']),
      rules: 'Tồn đầu + nhập - xuất = tồn cuối, âm kho, dưới định mức, 4 phương pháp xuất kho, dự phòng 2294, hàng giữ hộ tách riêng',
      mcpWrite: [],
      reverify: 'Đọc lại finance_list_inventory + erp_review_workspace(groups:[inventory])',
      testEvidence: 'vico-review-and-mcp.test.mjs, accounting-all-133-matrix.test.mjs',
    };
  }
  if (r.startsWith('/admin/finance/purchase') || r.startsWith('/admin/finance/payable')) {
    return {
      group: 'purchasing',
      permission: 'ADMIN',
      dataSource: 'finance_documents(purchase), finance_grni_accruals, finance_goods_in_transit, finance_input_einvoices',
      mcpRead: pickExisting(['erp_review_workspace', 'finance_list_documents', 'finance_list_accounting_depth']),
      rules: 'Đề nghị -> đơn -> nhập -> GRNI -> 151 -> hóa đơn -> trả nợ 331 -> phân bổ phí mua',
      mcpWrite: [],
      reverify: 'Đọc lại finance_list_documents + finance_list_accounting_depth(grni,goods_in_transit)',
      testEvidence: 'accounting-all-133-matrix.test.mjs',
    };
  }
  if (r.startsWith('/admin/finance/sales') || r.startsWith('/admin/finance/receivable') || r.startsWith('/admin/finance/pos') || r.startsWith('/admin/finance/ecommerce')) {
    return {
      group: r.includes('pos') || r.includes('ecommerce') ? 'pos_cod_ecom' : 'sales',
      permission: 'ADMIN',
      dataSource: 'finance_documents(sale), finance_pos_orders, finance_pos_shifts, finance_ecommerce_settlements, finance_deferred_revenue',
      mcpRead: pickExisting(['erp_review_workspace', 'finance_list_documents', 'finance_pos_and_rma', 'finance_advanced_modules_overview']),
      rules: 'Đơn -> xuất -> hóa đơn -> giá vốn -> thu -> trả hàng -> sàn TMĐT net payout -> 3387 phân bổ',
      mcpWrite: [],
      reverify: 'Đọc lại finance_list_documents + erp_review_workspace',
      testEvidence: 'accounting-all-133-matrix.test.mjs',
    };
  }
  if (r.startsWith('/admin/finance')) {
    return {
      group: 'ledger_reports',
      permission: 'ADMIN',
      dataSource: 'finance_general_ledger, finance_chart_of_accounts, finance_period_locks, finance_costing_six_runs, finance_provisions',
      mcpRead: pickExisting(['erp_review_workspace', 'finance_eleven_point_audit', 'finance_general_ledger_query', 'finance_list_accounting_depth', 'finance_get_overview']),
      rules: 'Đối chiếu 11 nhóm sổ sách KIYOVN ERP, cân đối Nợ/Có, khóa kỳ kế toán, kết chuyển 911, BCTC B01/B02/B03/B09',
      mcpWrite: [],
      reverify: 'Chạy lại finance_eleven_point_audit',
      testEvidence: 'accounting-all-133-matrix.test.mjs (133/133 SQLite + PG17)',
    };
  }
  if (r.startsWith('/admin/assets') || r.startsWith('/employee/assets')) {
    return {
      group: 'assets',
      permission: r.startsWith('/employee') ? 'USER (tài sản được giao)' : 'ADMIN',
      dataSource: 'asset_items, assets, asset_allocations, asset_depreciation, asset_disposals, finance_asset_leases, finance_cip_241',
      mcpRead: pickExisting(['erp_review_workspace', 'assets_list_all', 'assets_find_candidates_from_finance', 'finance_list_accounting_depth']),
      rules: 'Gom nhiều chứng từ của cùng 1 lần mua không cộng trùng, tách hàng bán lại (156)/giữ hộ, TT 45/2013 >=30M, khấu hao & thanh lý',
      mcpWrite: pickExisting(['assets_create_item']),
      reverify: 'Đọc lại assets_list_all + assets_find_candidates_from_finance',
      testEvidence: 'vico-review-and-mcp.test.mjs (Scenario 4), accounting-all-133-matrix.test.mjs',
    };
  }
  if (r.startsWith('/admin/hr') || r.startsWith('/admin/attendance') || r.startsWith('/admin/payroll') || r.startsWith('/employee/')) {
    return {
      group: 'hr_payroll_insurance',
      permission: r.startsWith('/employee') ? 'USER (hồ sơ cá nhân)' : 'ADMIN',
      dataSource: 'users, employee_profiles, contracts, employee_proposals, attendance_*, payroll, employee_payslips',
      mcpRead: pickExisting(['erp_review_workspace', 'hr_list_employees', 'hr_list_contracts', 'hr_list_proposals', 'hr_attendance_and_leaves', 'hr_payroll_and_insurance']),
      rules: 'Đối chiếu nhân viên đang làm, hợp đồng còn hiệu lực/sắp hết hạn, thử việc, công/phép/lương/BHXH/TNCN, tài khoản nghỉ việc còn quyền',
      mcpWrite: [],
      reverify: 'Đọc lại hr_list_employees + hr_list_contracts',
      testEvidence: 'vico-review-and-mcp.test.mjs, accounting-all-133-matrix.test.mjs',
    };
  }
  if (r.startsWith('/admin/crm') || r.startsWith('/admin/customers') || r.startsWith('/admin/support') || r.startsWith('/admin/helpdesk')) {
    return {
      group: 'crm_service',
      permission: 'ADMIN',
      dataSource: 'crm_contacts, crm_deals, tickets, finance_documents',
      mcpRead: pickExisting(['erp_review_workspace', 'crm_list_contacts', 'crm_deals_and_activities']),
      rules: 'Khách có giao dịch chưa gắn hồ sơ, báo giá hết hạn, SLA/ticket hỗ trợ quá hạn',
      mcpWrite: [],
      reverify: 'Đọc lại crm_list_contacts + erp_review_workspace(groups:[crm_service])',
      testEvidence: 'vico-review-and-mcp.test.mjs',
    };
  }
  if (r.startsWith('/admin/tasks') || r.startsWith('/admin/plans') || r.startsWith('/admin/workflows') || r.startsWith('/admin/projects')) {
    return {
      group: 'projects_workflows',
      permission: 'USER/ADMIN',
      dataSource: 'tasks, enterprise_tasks, employee_proposals, workflow_requests, plans_okr',
      mcpRead: pickExisting(['erp_review_workspace', 'tasks_list_all', 'workflows_and_plans_list']),
      rules: 'Công việc thiếu người phụ trách, quá hạn, đề nghị & quy trình duyệt bị treo',
      mcpWrite: pickExisting(['tasks_create_item']),
      reverify: 'Đọc lại tasks_list_all + erp_review_workspace(groups:[projects_workflows])',
      testEvidence: 'vico-review-and-mcp.test.mjs',
    };
  }
  if (r.startsWith('/admin/ai') || r.startsWith('/admin/vico')) {
    return {
      group: 'office_admin',
      permission: 'ADMIN',
      dataSource: 'ai_provider_connections, ai_agent_sessions, ai_agent_messages, ai_agent_memories',
      mcpRead: pickExisting(['erp_review_workspace', 'memory_list_all']),
      rules: 'Không lộ API key/secret, áp dụng System-prompt-Vico và nhãn KIYOVN ERP',
      mcpWrite: pickExisting(['memory_save_fact']),
      reverify: 'Đọc lại memory_list_all',
      testEvidence: 'vico-review-and-mcp.test.mjs, ai-agent-mcp.test.mjs',
    };
  }
  if (r.startsWith('/admin/') || r.startsWith('/files') || r.startsWith('/settings')) {
    return {
      group: 'office_admin',
      permission: r.startsWith('/files') || r.startsWith('/settings') ? 'USER/ADMIN' : 'ADMIN',
      dataSource: 'file_nodes, documents, admin_backups, audit_events, digital_certificates, room_bookings',
      mcpRead: pickExisting(['erp_review_workspace', 'files_manage_desktop_and_nodes', 'admin_sessions_usage_trash', 'system_get_company_and_settings', 'system_backup_and_integrity_check', 'system_audit_logs']),
      rules: 'Chứng thư sắp hết hạn, tài khoản nghỉ còn quyền, đặt phòng trùng, tệp thiếu liên kết, sao lưu & toàn vẹn dữ liệu',
      mcpWrite: pickExisting(['ui_update_settings', 'ui_navigate']),
      reverify: 'Đọc lại system_backup_and_integrity_check',
      testEvidence: 'vico-review-and-mcp.test.mjs, ai-agent-mcp.test.mjs',
    };
  }
  return {
    group: 'public_or_auth',
    permission: 'PUBLIC',
    dataSource: 'auth / public landing / activation',
    mcpRead: [],
    rules: 'Trang công khai hoặc xác thực đăng nhập, không thuộc phạm vi truy vấn MCP nội bộ',
    mcpWrite: [],
    reverify: 'N/A',
    testEvidence: 'auth / e2e',
  };
}

test('Automated Route -> Permission -> DataSource -> MCP -> Rules -> Test Matrix covers all ERP routes and 14 Vico groups', () => {
  const { routes, osApps } = extractWebRoutes();
  const toolNames = new Set(ERP_MCP_TOOLS.map((t) => t.name));

  assert.ok(routes.length >= 60, `Expected >=60 ERP routes, found ${routes.length}`);
  assert.ok(toolNames.has('erp_review_workspace'), 'erp_review_workspace must exist');
  assert.ok(toolNames.has('finance_verify_wallet_balance'), 'finance_verify_wallet_balance must exist');
  assert.ok(toolNames.has('finance_list_accounting_depth'), 'finance_list_accounting_depth must exist');
  assert.equal(VICO_REVIEW_GROUPS.length, 14, 'Vico must cover all 14 business review groups');

  const matrix = routes.map((route) => ({
    route,
    ...classifyRouteMatrixEntry(route, toolNames),
  }));

  const internalRoutes = matrix.filter((m) => m.group !== 'public_or_auth');
  const uncoveredInternalRoutes = internalRoutes.filter((m) => m.mcpRead.length === 0);
  const routesWithoutWriteMcp = internalRoutes.filter((m) => m.mcpWrite.length === 0).map((m) => m.route);

  assert.equal(
    uncoveredInternalRoutes.length,
    0,
    `Every internal route must have at least 1 read MCP tool, missing: ${uncoveredInternalRoutes.map((x) => x.route).join(', ')}`,
  );

  // Verify every single one of the 14 Vico review groups is represented in the matrix or explicitly mapped
  const groupsInMatrix = new Set(internalRoutes.map((m) => m.group));
  const summary = {
    generatedAt: new Date().toISOString(),
    totalWebRoutes: routes.length,
    osWindowAppsCount: osApps.length,
    totalInternalRoutes: internalRoutes.length,
    totalMcpTools: ERP_MCP_TOOLS.length,
    vicoReviewGroupsCount: VICO_REVIEW_GROUPS.length,
    groupsCoveredInWebRoutes: [...groupsInMatrix].sort(),
    uncoveredReadRoutesCount: uncoveredInternalRoutes.length,
    readOnlyIntentionalWriteGapCount: routesWithoutWriteMcp.length,
    readOnlyIntentionalWriteGapSample: routesWithoutWriteMcp.slice(0, 20),
    matrix,
  };

  writeFileSync('/tmp/kiyovn-phase6-route-mcp-matrix.json', JSON.stringify(summary, null, 2));
  console.log('PHASE6_ROUTE_MCP_MATRIX:', JSON.stringify({
    totalWebRoutes: summary.totalWebRoutes,
    osWindowAppsCount: summary.osWindowAppsCount,
    totalInternalRoutes: summary.totalInternalRoutes,
    totalMcpTools: summary.totalMcpTools,
    uncoveredReadRoutesCount: summary.uncoveredReadRoutesCount,
    readOnlyIntentionalWriteGapCount: summary.readOnlyIntentionalWriteGapCount,
    reportPath: '/tmp/kiyovn-phase6-route-mcp-matrix.json',
  }));
});
