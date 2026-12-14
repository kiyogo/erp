import crypto from 'node:crypto';
import db from './db.mjs';

function nowIso() {
  return new Date().toISOString();
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function normalizeText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .trim();
}

// =========================================================================
// ULTRA-LOW-TOKEN OPTIMIZATION ENGINE
// 1. Dynamic Intent-Aware Tool Routing (cuts tool schema tokens by ~75%)
// 2. Compact LLM Schema Serializer (strips verbose descriptions & bloat)
// 3. Smart Result Pruner (strips empty strings/nulls/empty arrays from outputs)
// =========================================================================

export const CORE_ALWAYS_ON_TOOL_NAMES = new Set([
  'ui_ask_user',
  'ui_update_settings',
  'ui_navigate_or_open_app',
  'erp_review_workspace',
  'erp_review_page',
  'erp_review_finding_detail',
  'erp_review_compare',
  'finance_verify_wallet_balance',
  'erp_load_tools',
  'erp_global_search',
  'erp_get_overview',
  'vico_memory_save',
]);

const DOMAIN_ROUTING_RULES = [
  {
    categories: ['ui_settings'],
    pattern: /(giao dien|setting|cai dat|web co dien|thanh web|man hinh|desktop|os\b|sang|toi|dark|light|mau|hinh nen|wallpaper|taskbar|menu|hop thoai|dialog|ngon ngu|tieng anh|tieng viet|mo trang|mo app|chuyen sang|chuyen qua)/,
  },
  {
    categories: ['finance', 'Tài chính'],
    pattern: /(tai chinh|thu chi|ngan hang|sao ke|so du|tien|hoa don|hddt|vat|gtgt|thue|tndn|tncn|so cai|but toan|cong no|phai thu|phai tra|mua hang|ban hang|kho\b|ton kho|nhap kho|xuat kho|chuyen tien|sepay|pay2s|thesieure|mbbank|vay|ngan sach|tam ung|luong|pos\b|rma|bao hanh|ty gia|ngoai te|gia thanh|tmdt|shopee|tiktok|kiem toan|doi chieu|misa|bctc|bao cao|ky ke toan|khoa ky|nam tai chinh|doanh thu|chi phi|loi nhuan|khau hao|tai khoan|tk\s*\d|111|112|131|153|211|242|331|333|411|511|642|nhac no|mst|ma so thue|thung rac chung tu|danh so|chiet khau|khuyen mai|gia ban)/,
  },
  {
    categories: ['assets'],
    pattern: /(tai san|ccdc|cong cu dung cu|tscd|khau hao|cap phat|thu hoi|dieu chuyen|sua chua|bao tri|ban quyen|phan mem|kiem ke|linh kien|may tinh|may chu|server|x99|laptop|man hinh|thiet bi|thanh ly|vat tu|tieu hao)/,
  },
  {
    categories: ['hr', 'business'],
    pattern: /(nhan su|nhan vien|ho so|hop dong|hdld|het han|de xuat|luong|tuyen dung|ung vien|hoi nhap|dao tao|khen thuong|ky luat|danh gia|phong ban|don vi|so do|cong tac|thoi viec|dinh bien|chung chi|dong phuc|lao dong nuoc ngoai)/,
  },
  {
    categories: ['attendance', 'social_insurance'],
    pattern: /(cham cong|bang cong|ca lam|phan ca|nghi phep|quy phep|ngay le|tang ca|ot\b|check in|bhxh|bao hiem|bao tang|bao giam|thai san|om dau)/,
  },
  {
    categories: ['crm'],
    pattern: /(khach hang|doi tac|nha cung cap|ncc|crm|tich diem|loyalty|hoa hong|khuyen mai|phan hoi|danh gia ncc|lien he)/,
  },
  {
    categories: ['tasks', 'workflows', 'tickets', 'services'],
    pattern: /(cong viec|task|ke hoach|okr|lo trinh|cot moc|quy trinh|phe duyet|duyet|phong hop|dat phong|lich hop|dich vu|sla|ticket|ho tro|su co)/,
  },
  {
    categories: ['documents'],
    pattern: /(tai lieu|van ban|thu muc|tep tin|file|folder|office|word|excel|docx|xlsx|desktop|man hinh nen)/,
  },
  {
    categories: ['notifications', 'admin'],
    pattern: /(thong bao|email|gui mail|smtp|nguoi dung|tai khoan|vai tro|phan quyen|nhat ky|audit|sao luu|backup|toan ven|phien dang nhap|thung rac|luot dung|bao mat|2fa|passkey|chu ky so|chung thu so|cong ty|doanh nghiep|cai dat he thong|nhac nho)/,
  },
];

// Within finance (which has ~30 tools), keep the core daily finance tools first and load advanced niche tools only when mentioned
const ADVANCED_FINANCE_TOOL_PATTERNS = [
  { name: 'finance_vat_three_way_reconcile', pattern: /(gtgt|vat|khau tru|3 chieu|to khai|3331|1331|kiem toan|doi chieu|thue)/ },
  { name: 'finance_eleven_point_audit', pattern: /(kiem toan|doi chieu|misa|11 nhom|sai lech|bctc|ra soat|tong quan|kiem tra)/ },
  { name: 'finance_list_voucher_trash', pattern: /(thung rac|xoa mem|bao toan so)/ },
  { name: 'finance_list_voucher_numbering', pattern: /(danh so|quy tac so|tien to|so chung tu)/ },
  { name: 'finance_list_transaction_codes', pattern: /(ma giao dich|ma thong ke|5 chieu|dinh khoan mau)/ },
  { name: 'finance_dimension_profit_loss', pattern: /(lai lo|quan tri|5 chieu|du an|bo phan|cong trinh|khoan muc)/ },
  { name: 'finance_loans_maturity_split', pattern: /(vay|341|no vay|ky han|khe uoc)/ },
  { name: 'finance_customer_credit_limits', pattern: /(han muc|tin dung|vuot no|cong no|131)/ },
  { name: 'finance_migration_batches', pattern: /(chuyen doi|excel dau ky|dot nhap)/ },
  { name: 'finance_fx_rates_and_revaluation', pattern: /(ty gia|ngoai te|usd|eur|4131|danh gia lai)/ },
  { name: 'finance_catalog_code_review', pattern: /(ma danh muc|loi ma|trung ma|quet ma)/ },
  { name: 'finance_pos_shifts_summary', pattern: /(pos|ban le|ca ban|tai quay)/ },
  { name: 'finance_rma_tickets_list', pattern: /(rma|bao hanh|doi hang|3521)/ },
  { name: 'finance_deferred_revenue_3387', pattern: /(3387|doanh thu nhan truoc|phan bo doanh thu)/ },
  { name: 'finance_risky_supplier_exposure', pattern: /(rui ro|mst rui ro|c1-02|giay nop thue|nsnn)/ },
  { name: 'finance_ecommerce_and_customs_summary', pattern: /(shopee|tiktok|tmdt|xuat nhap khau|xnk|hai quan|gia thanh 6|6 phuong phap)/ },
  { name: 'finance_tax_reports_and_cit', pattern: /(thue|tndn|tncn|gtgt|cit|pit|nha thau|vang lai|quyet toan|to khai)/ },
  { name: 'finance_tax_code_lookup', pattern: /(mst|ma so thue|tra cuu mst)/ },
  { name: 'finance_period_locks_manage', pattern: /(khoa ky|mo khoa ky|ky ke toan)/ },
  { name: 'finance_fiscal_year_and_gl_close', pattern: /(nam tai chinh|ket chuyen|khoa so|mo so|ghi so hang loat)/ },
  { name: 'finance_reports_center', pattern: /(bao cao|bctc|b01|b02|b03|b09|thuyet minh|hop nhat|chi nhanh|so sach)/ },
  { name: 'finance_inventory_ops', pattern: /(kho|ton kho|nhap kho|xuat kho|du phong|quy doi|dvt)/ },
  { name: 'finance_sales_price_and_promo', pattern: /(gia ban|chinh sach gia|khuyen mai)/ },
  { name: 'finance_chart_of_accounts_list', pattern: /(he thong tai khoan|danh muc tai khoan|tk ke toan|tt99|tt200)/ },
  { name: 'finance_input_einvoices_list', pattern: /(hoa don dau vao|mua vao|hddt dau vao)/ },
  { name: 'finance_debt_clearing_and_offsets', pattern: /(cong no|doi tru|bu tru|nhac no|phai thu|phai tra)/ },
  { name: 'finance_recurring_and_prepaid', pattern: /(dinh ky|tra truoc|242|thanh toan)/ },
  { name: 'finance_cash_integrations_list', pattern: /(tich hop|quy tac dien giai|canh bao thu chi|web khac)/ },
  { name: 'finance_bank_account_manage', pattern: /(them tai khoan ngan hang|sua tai khoan ngan hang|tao ngan hang|cap nhat ngan hang|so du dau ky)/ },
  { name: 'finance_cash_voucher_update_or_delete', pattern: /(sua phieu|cap nhat phieu|xoa phieu|huy phieu)/ },
  { name: 'finance_einvoice_create_and_issue', pattern: /(phat hanh|xuat hoa don|chuan hoa nhap|tao nhap|dong bo so cai|dong bo sepay)/ },
  { name: 'finance_sync_einvoice_drafts_from_cash', pattern: /(tao nhap|cho phat hanh|dong bo nhap)/ },
  { name: 'finance_sync_einvoices', pattern: /(dong bo hoa don|sepay|ma cqt)/ },
  { name: 'finance_sync_bank_gateway', pattern: /(dong bo sao ke|keo sao ke|sepay|pay2s)/ },
  { name: 'finance_internal_transfer', pattern: /(chuyen tien noi bo|chuyen quy|rut tien mat|nop tien mat)/ },
  { name: 'finance_create_document', pattern: /(tao chung tu|lap don ban|lap don mua|mua hang moi|ban hang moi)/ },
  { name: 'finance_create_ledger_entry', pattern: /(ghi but toan|but toan kep|lap but toan)/ },
  { name: 'finance_tax_estimate', pattern: /(uoc tinh thue|nghia vu thue|thue gtgt|thue tndn|thue tncn|ky khai thue)/ },
  { name: 'finance_payroll_periods', pattern: /(bang luong|ky luong|tien luong)/ },
  { name: 'finance_inventory_list', pattern: /(kho hang|ton kho|xuat nhap ton|hang hoa)/ },
  { name: 'finance_budgets_and_loans', pattern: /(ngan sach|tam ung|vay von|de nghi thanh toan)/ },
  { name: 'finance_get_unposted_bank_preview', pattern: /(chua ghi so|ghi so|xem truoc|doi chieu ngan hang)/ },
  { name: 'finance_post_bank_to_cash', pattern: /(ghi so|chuyen sang so thu chi|hach toan giao dich)/ },
  { name: 'finance_create_cash_voucher', pattern: /(lap phieu thu|lap phieu chi|tao phieu thu|tao phieu chi)/ },
];

const ADVANCED_FINANCE_SET = new Set(ADVANCED_FINANCE_TOOL_PATTERNS.map((x) => x.name));

export function selectMcpToolsForPrompt(allTools, { userText = '', recentUserTexts = [], extraCategories = [], extraToolNames = [] } = {}) {
  const combinedNorm = normalizeText([userText, ...(recentUserTexts || []).slice(-2)].join(' '));
  const matchedCategories = new Set(extraCategories || []);

  for (const rule of DOMAIN_ROUTING_RULES) {
    if (rule.pattern.test(combinedNorm)) {
      for (const c of rule.categories) matchedCategories.add(c);
    }
  }

  // Cross-domain smart coupling:
  // Asking to add/check assets also enables core finance cash/bank lookups
  if (matchedCategories.has('assets')) {
    matchedCategories.add('finance');
  }
  // Only fall back to general enterprise review + core domains when NO specific domain matched at all
  if (matchedCategories.size === 0) {
    matchedCategories.add('finance');
    matchedCategories.add('hr');
    matchedCategories.add('assets');
    matchedCategories.add('crm');
    matchedCategories.add('tasks');
    matchedCategories.add('ui_settings');
  }

  const forcedNames = new Set(extraToolNames || []);
  const selected = [];
  const seen = new Set();

  for (const tool of allTools) {
    if (seen.has(tool.name)) continue;
    const isCore = CORE_ALWAYS_ON_TOOL_NAMES.has(tool.name);
    const isForced = forcedNames.has(tool.name);
    const catHit = matchedCategories.has(tool.category);

    if (isCore || isForced) {
      seen.add(tool.name);
      selected.push(tool);
      continue;
    }

    if (!catHit) continue;

    // For finance niche/advanced tools, include only if explicitly relevant to the query or forced via erp_load_tools
    if (ADVANCED_FINANCE_SET.has(tool.name)) {
      const rule = ADVANCED_FINANCE_TOOL_PATTERNS.find((x) => x.name === tool.name);
      if (rule && !rule.pattern.test(combinedNorm) && !extraCategories.includes('finance_all')) {
        continue;
      }
    }

    seen.add(tool.name);
    selected.push(tool);
  }

  return {
    tools: selected,
    matchedCategories: Array.from(matchedCategories),
    totalCatalogTools: allTools.length,
  };
}

function compactSchemaNode(node, depth = 0) {
  if (!node || typeof node !== 'object') return node;
  const out = {};
  if (node.type) out.type = node.type;
  if (Array.isArray(node.enum)) out.enum = node.enum;
  if (typeof node.description === 'string' && node.description.trim()) {
    const cleanDesc = node.description.trim();
    // Keep descriptions super terse for LLM token economy
    const maxLen = depth === 0 ? 110 : 52;
    out.description = cleanDesc.length > maxLen ? `${cleanDesc.slice(0, maxLen - 1)}…` : cleanDesc;
  }
  if (node.properties && typeof node.properties === 'object') {
    const props = {};
    for (const [k, v] of Object.entries(node.properties)) {
      props[k] = compactSchemaNode(v, depth + 1);
    }
    out.properties = props;
  }
  if (node.items && typeof node.items === 'object') {
    out.items = compactSchemaNode(node.items, depth + 1);
  }
  if (Array.isArray(node.required) && node.required.length > 0) {
    out.required = node.required;
  }
  return out;
}

export function compactToolForLlm(tool) {
  const rawDesc = String(tool.llmDescription || tool.description || tool.label || '').trim();
  const shortDesc = rawDesc.length > 135 ? `${rawDesc.slice(0, 134)}…` : rawDesc;
  return {
    ...tool,
    description: shortDesc,
    inputSchema: compactSchemaNode(tool.inputSchema || { type: 'object', properties: {} }, 0),
  };
}

// Recursively strips empty strings, nulls, undefined, and empty arrays to slash tool-output tokens by ~50-70%
export function compactValueForLlm(val, depth = 0) {
  if (val === null || val === undefined || val === '') return undefined;
  if (typeof val !== 'object') return val;
  if (depth > 6) return val;

  if (Array.isArray(val)) {
    if (val.length === 0) return undefined;
    const mapped = [];
    for (const item of val) {
      const c = compactValueForLlm(item, depth + 1);
      if (c !== undefined) mapped.push(c);
    }
    return mapped.length > 0 ? mapped : undefined;
  }

  const out = {};
  let keysCount = 0;
  for (const [k, v] of Object.entries(val)) {
    // Keep explicit boolean false & numeric 0 when meaningful (e.g., totalMatched: 0, ok: false, amount: 0)
    if (v === '' || v === null || v === undefined) continue;
    if (Array.isArray(v) && v.length === 0 && !['items', 'employees', 'contracts'].includes(k)) continue;
    const compacted = compactValueForLlm(v, depth + 1);
    if (compacted !== undefined || v === 0 || v === false) {
      out[k] = compacted !== undefined ? compacted : v;
      keysCount += 1;
    }
  }
  return keysCount > 0 || depth === 0 ? out : undefined;
}

// =========================================================================
// EXTENDED FULL-WEB MCP TOOLS (UI Control + Full Coverage of Every ERP Module)
// =========================================================================

export function createExtendedMcpTools({ callInternalErpApi, queryCollectionScope, queryMultipleScopes, getAllTools }) {
  return [
    // ======================== 0. DYNAMIC TOOL LOADER (LOW-TOKEN META TOOL) ========================
    {
      name: 'erp_load_tools',
      label: 'Nạp thêm nhóm công cụ MCP theo phân hệ',
      category: 'system',
      description: 'Nạp thêm công cụ chuyên sâu của phân hệ khác vào phiên làm việc hiện tại (ui_settings, finance, finance_all, assets, hr, attendance, social_insurance, crm, tasks, workflows, services, tickets, documents, notifications, admin).',
      inputSchema: {
        type: 'object',
        properties: {
          categories: {
            type: 'array',
            items: { type: 'string' },
            description: 'Danh sách nhóm cần nạp (VD: ["finance_all", "hr", "admin"])',
          },
          search: { type: 'string', description: 'Tìm tên hoặc chức năng công cụ cần nạp' },
        },
      },
      handler: async (args) => {
        const all = typeof getAllTools === 'function' ? getAllTools() : [];
        const cats = Array.isArray(args.categories) ? args.categories.map((c) => String(c || '').trim()).filter(Boolean) : [];
        const q = normalizeText(args.search || '');
        const matched = all.filter((t) => {
          if (cats.includes('finance_all') && (t.category === 'finance' || t.category === 'Tài chính')) return true;
          if (cats.length > 0 && cats.includes(t.category)) return true;
          if (q && normalizeText(`${t.name} ${t.label} ${t.description} ${t.category}`).includes(q)) return true;
          return false;
        });
        return {
          __loadTools: true,
          categories: cats,
          toolNames: matched.map((t) => t.name),
          loadedCount: matched.length,
          tools: matched.slice(0, 40).map((t) => ({ name: t.name, label: t.label })),
        };
      },
    },

    // ======================== 1. LIVE WEB & OS UI SETTINGS CONTROL ========================
    {
      name: 'ui_update_settings',
      label: 'Chỉnh cài đặt giao diện Web và KIYOVN OS ngay lập tức',
      category: 'ui_settings',
      description: 'Thay đổi trực tiếp giao diện web ngay lập tức trên trình duyệt người dùng: chuyển chế độ Web cổ điển (classic) hoặc Desktop OS (os), đổi Sáng/Tối (light/dark/system), màu chủ đạo, hình nền, ngôn ngữ (vi/en), thanh bên, tự động đóng hộp thoại, thanh tác vụ.',
      inputSchema: {
        type: 'object',
        properties: {
          shellMode: { type: 'string', enum: ['classic', 'os'], description: 'classic = giao diện Web cổ điển có thanh menu bên trái; os = giao diện Desktop KIYOVN OS' },
          theme: { type: 'string', enum: ['light', 'dark', 'system'], description: 'Chế độ màu Sáng / Tối / Theo máy' },
          language: { type: 'string', enum: ['vi', 'en'], description: 'Ngôn ngữ hiển thị' },
          accentColor: { type: 'string', description: 'Mã màu chủ đạo hex (VD: #009688, #2563EB, #7C3AED)' },
          wallpaperId: { type: 'string', description: 'ID hình nền có sẵn (VD: kiyovn-bloom-light, kiyovn-bloom-dark, kiyovn-teal-wave)' },
          customWallpaperUrl: { type: 'string', description: 'URL hình nền tùy chỉnh (rỗng để xóa)' },
          wallpaperFit: { type: 'string', enum: ['cover', 'contain', 'center'] },
          wallpaperBlur: { type: 'number', description: 'Độ mờ hình nền 0 đến 20' },
          taskbarAlign: { type: 'string', enum: ['center', 'left'], description: 'Vị trí thanh tác vụ OS' },
          desktopIconSize: { type: 'string', enum: ['small', 'medium', 'large'] },
          showDesktopIcons: { type: 'boolean' },
          windowAnimation: { type: 'boolean' },
          sidebarMenuMode: { type: 'string', enum: ['flyout', 'accordion'], description: 'Kiểu menu thanh bên web' },
          hoverMode: { type: 'string', enum: ['on', 'off'], description: 'Mở menu khi rê chuột' },
          dialogAutoCloseMode: { type: 'string', enum: ['on', 'off'], description: 'Tự đóng hộp thoại sau khi lưu' },
          formDisplayMode: { type: 'string', enum: ['popup-form', 'crud-modal'] },
          workspaceTabMode: { type: 'string', enum: ['on', 'off'] },
        },
      },
      handler: async (args) => {
        const osPatch = {};
        const appearancePatch = {};
        const applied = [];

        if (args.shellMode === 'classic' || args.shellMode === 'os') {
          osPatch.shellMode = args.shellMode;
          applied.push(args.shellMode === 'classic' ? 'Chuyển sang giao diện Web cổ điển' : 'Chuyển sang giao diện KIYOVN OS');
        }
        if (['light', 'dark', 'system'].includes(args.theme)) {
          appearancePatch.theme = args.theme;
          applied.push(args.theme === 'dark' ? 'Giao diện Tối' : args.theme === 'light' ? 'Giao diện Sáng' : 'Giao diện theo máy');
        }
        if (['vi', 'en'].includes(args.language)) {
          appearancePatch.language = args.language;
          applied.push(args.language === 'vi' ? 'Ngôn ngữ Tiếng Việt' : 'Ngôn ngữ Tiếng Anh');
        }
        if (typeof args.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(args.accentColor.trim())) {
          osPatch.accentColor = args.accentColor.trim();
          applied.push(`Màu chủ đạo ${osPatch.accentColor}`);
        }
        if (typeof args.wallpaperId === 'string' && args.wallpaperId.trim()) {
          osPatch.wallpaperId = args.wallpaperId.trim();
          osPatch.customWallpaperUrl = '';
          applied.push(`Hình nền ${osPatch.wallpaperId}`);
        }
        if (typeof args.customWallpaperUrl === 'string' && args.customWallpaperUrl.trim()) {
          osPatch.customWallpaperUrl = args.customWallpaperUrl.trim();
          applied.push('Đặt hình nền tùy chỉnh');
        }
        if (['cover', 'contain', 'center'].includes(args.wallpaperFit)) {
          osPatch.wallpaperFit = args.wallpaperFit;
          applied.push(`Khớp hình nền ${args.wallpaperFit}`);
        }
        if (typeof args.wallpaperBlur === 'number' && Number.isFinite(args.wallpaperBlur) && args.wallpaperBlur >= 0 && args.wallpaperBlur <= 20) {
          osPatch.wallpaperBlur = Math.round(args.wallpaperBlur);
        }
        if (args.taskbarAlign === 'center' || args.taskbarAlign === 'left') {
          osPatch.taskbarAlign = args.taskbarAlign;
          applied.push(args.taskbarAlign === 'left' ? 'Thanh tác vụ căn trái' : 'Thanh tác vụ căn giữa');
        }
        if (['small', 'medium', 'large'].includes(args.desktopIconSize)) {
          osPatch.desktopIconSize = args.desktopIconSize;
          applied.push(`Cỡ biểu tượng ${args.desktopIconSize}`);
        }
        if (typeof args.showDesktopIcons === 'boolean') {
          osPatch.showDesktopIcons = args.showDesktopIcons;
          applied.push(args.showDesktopIcons ? 'Hiện biểu tượng màn hình chính' : 'Ẩn biểu tượng màn hình chính');
        }
        if (typeof args.windowAnimation === 'boolean') {
          osPatch.windowAnimation = args.windowAnimation;
          applied.push(args.windowAnimation ? 'Bật hiệu ứng cửa sổ' : 'Tắt hiệu ứng cửa sổ');
        }
        if (args.sidebarMenuMode === 'flyout' || args.sidebarMenuMode === 'accordion') {
          appearancePatch.sidebarMenuMode = args.sidebarMenuMode;
          applied.push(`Menu bên kiểu ${args.sidebarMenuMode}`);
        }
        if (args.hoverMode === 'on' || args.hoverMode === 'off') {
          appearancePatch.hoverMode = args.hoverMode;
        }
        if (args.dialogAutoCloseMode === 'on' || args.dialogAutoCloseMode === 'off') {
          appearancePatch.dialogAutoCloseMode = args.dialogAutoCloseMode;
          applied.push(args.dialogAutoCloseMode === 'on' ? 'Bật tự động đóng hộp thoại sau khi lưu' : 'Tắt tự động đóng hộp thoại');
        }
        if (args.formDisplayMode === 'popup-form' || args.formDisplayMode === 'crud-modal') {
          appearancePatch.formDisplayMode = args.formDisplayMode;
        }
        if (args.workspaceTabMode === 'on' || args.workspaceTabMode === 'off') {
          appearancePatch.workspaceTabMode = args.workspaceTabMode;
        }

        if (Object.keys(osPatch).length === 0 && Object.keys(appearancePatch).length === 0) {
          throw new Error('Chưa có tham số cài đặt giao diện hợp lệ để áp dụng.');
        }

        return {
          ok: true,
          __uiAction: {
            type: 'update_settings',
            osPatch,
            appearancePatch,
          },
          appliedChanges: applied,
        };
      },
    },
    {
      name: 'ui_navigate_or_open_app',
      label: 'Mở trang hoặc ứng dụng trực tiếp trên trình duyệt',
      category: 'ui_settings',
      description: 'Điều hướng hoặc mở ngay bất kỳ trang/ứng dụng nào trên KIYOVN ERP (VD: /admin/finance/cash/transactions, /admin/assets, /admin/settings/appearance, /admin/hr/employees, /admin/office).',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Đường dẫn trang (VD: /admin/assets, /admin/finance/cash/transactions, /admin/settings/appearance)' },
          appId: { type: 'string', description: 'Tùy chọn: ID ứng dụng OS (dashboard, finance, assets, hr, crm, files, office, settings, ai, chat, browser)' },
        },
        required: ['path'],
      },
      handler: async (args) => {
        const cleanPath = String(args.path || '/admin/dashboard').trim();
        return {
          ok: true,
          __uiAction: {
            type: 'navigate',
            path: cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`,
            appId: String(args.appId || '').trim(),
          },
          navigatedTo: cleanPath,
        };
      },
    },

    // ======================== 2. EXTENDED FINANCE, TAX, INVENTORY & ACCOUNTING ========================
    {
      name: 'finance_bank_account_manage',
      label: 'Thêm hoặc cập nhật Tài khoản ngân hàng / Ví trung gian',
      category: 'finance',
      description: 'Tạo mới hoặc chỉnh sửa thông tin tài khoản ngân hàng, ví trung gian (số dư đầu kỳ, TK kế toán 112/1388, trạng thái).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'update'] },
          id: { type: 'string', description: 'ID tài khoản (bắt buộc khi update)' },
          bankName: { type: 'string' },
          accountNumber: { type: 'string' },
          accountHolder: { type: 'string' },
          openingBalance: { type: 'number' },
          ledgerAccountCode: { type: 'string', description: '112 hoặc 1388' },
          status: { type: 'string', enum: ['Đang hoạt động', 'Tạm khóa'] },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'update') {
          if (!args.id) throw new Error('Thiếu ID tài khoản ngân hàng.');
          const { action: _a, id, ...patch } = args;
          return callInternalErpApi(context, { method: 'PUT', path: `/finance/bank-accounts/${encodeURIComponent(id)}`, body: patch });
        }
        const { action: _a, id: _id, ...payload } = args;
        return callInternalErpApi(context, { method: 'POST', path: '/finance/bank-accounts', body: payload });
      },
    },
    {
      name: 'finance_cash_voucher_update_or_delete',
      label: 'Cập nhật hoặc hủy phiếu Thu / Chi',
      category: 'finance',
      description: 'Sửa thông tin phiếu Thu/Chi hoặc hủy/xóa phiếu Thu/Chi theo ID.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['update', 'delete'] },
          id: { type: 'string', description: 'ID phiếu Thu/Chi' },
          patch: { type: 'object', description: 'Các trường cần sửa (khi update)' },
        },
        required: ['action', 'id'],
      },
      handler: async (args, context) => {
        if (args.action === 'delete') {
          return callInternalErpApi(context, { method: 'DELETE', path: `/finance/cash-transactions/${encodeURIComponent(args.id)}` });
        }
        return callInternalErpApi(context, { method: 'PUT', path: `/finance/cash-transactions/${encodeURIComponent(args.id)}`, body: args.patch || {} });
      },
    },
    {
      name: 'finance_cash_integrations_list',
      label: 'Xem Tích hợp Web ngoài, Quy tắc diễn giải và Cảnh báo Thu chi',
      category: 'finance',
      description: 'Đọc cấu hình API tích hợp web bên ngoài, bộ quy tắc tự động điền diễn giải và danh sách cảnh báo Thu chi chưa khớp sao kê ngân hàng.',
      inputSchema: { type: 'object', properties: {} },
      handler: async (_args, context) => {
        const [integrations, rules, alerts] = await Promise.all([
          callInternalErpApi(context, { method: 'GET', path: '/finance/cash/integrations' }).catch(() => ({ items: [] })),
          callInternalErpApi(context, { method: 'GET', path: '/finance/cash/rules' }).catch(() => ({ items: [] })),
          callInternalErpApi(context, { method: 'GET', path: '/finance/cash/alerts' }).catch(() => ({ alerts: [] })),
        ]);
        return { integrations, rules, alerts };
      },
    },
    {
      name: 'finance_einvoice_create_and_issue',
      label: 'Tạo nháp, Chuẩn hóa, Phát hành hoặc Đồng bộ Sổ Cái HĐĐT',
      category: 'finance',
      description: 'Thao tác nghiệp vụ Hóa đơn điện tử: tạo nháp từ giao dịch ngân hàng (create_from_bank), chuẩn hóa tên người mua nháp (normalize_drafts), phát hành hàng loạt (batch_issue) hoặc đồng bộ HĐĐT sang Sổ Cái (sync_to_ledger).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create_from_bank', 'normalize_drafts', 'batch_issue', 'sync_to_ledger', 'sync_from_sepay'] },
          ids: { type: 'array', items: { type: 'string' }, description: 'Danh sách ID hóa đơn hoặc giao dịch ngân hàng' },
          body: { type: 'object', description: 'Tham số bổ sung tùy hành động' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        const map = {
          create_from_bank: '/tax-hub/einvoices/create-from-bank',
          normalize_drafts: '/tax-hub/einvoices/normalize-drafts',
          batch_issue: '/tax-hub/einvoices/batch-issue',
          sync_to_ledger: '/tax-hub/einvoices/sync-to-ledger',
          sync_from_sepay: '/tax-hub/einvoices/sync-from-sepay',
        };
        const path = map[args.action];
        if (!path) throw new Error('Hành động HĐĐT không hợp lệ.');
        return callInternalErpApi(context, {
          method: 'POST',
          path,
          body: { ...(args.body || {}), ...(Array.isArray(args.ids) && args.ids.length ? { ids: args.ids } : {}) },
        });
      },
    },
    {
      name: 'finance_input_einvoices_list',
      label: 'Tra cứu Hóa đơn điện tử đầu vào (Mua vào)',
      category: 'finance',
      description: 'Xem danh sách hóa đơn điện tử đầu vào mua hàng hóa, dịch vụ và thuế GTGT được khấu trừ TK 1331.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string' },
          limit: { type: 'number' },
        },
      },
      handler: async (args) => queryCollectionScope('finance_input_einvoices', args.search || '', args.limit || 40),
    },
    {
      name: 'finance_debt_clearing_and_offsets',
      label: 'Đối trừ công nợ 131/331 và Nhắc nợ khách hàng',
      category: 'finance',
      description: 'Xem danh sách công nợ chờ đối trừ (candidates), bù trừ công nợ 2 chiều (offsets), lịch sử nhắc nợ hoặc gửi email nhắc nợ khách hàng.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['clearing_candidates', 'offset_candidates', 'reminder_history', 'send_reminder'] },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'clearing_candidates') return callInternalErpApi(context, { method: 'GET', path: '/finance/debt-clearing/candidates' });
        if (args.action === 'offset_candidates') return callInternalErpApi(context, { method: 'GET', path: '/finance/debt-offsets/candidates' });
        if (args.action === 'reminder_history') return callInternalErpApi(context, { method: 'GET', path: '/finance/debt/reminder-history' });
        return callInternalErpApi(context, { method: 'POST', path: '/finance/debt/send-reminder-email', body: args.body || {} });
      },
    },
    {
      name: 'finance_tax_reports_and_cit',
      label: 'Báo cáo Thuế GTGT, Quyết toán TNDN, TNCN và Thuế nhà thầu',
      category: 'finance',
      description: 'Tra cứu báo cáo thuế GTGT (vat), tổng hợp thuế (summary), quyết toán thuế TNDN (cit), tờ khai/quyết toán/chứng từ TNCN (pit_declaration, pit_finalization, pit_vouchers), thuế nhà thầu (contractor) hoặc thu nhập vãng lai (casual).',
      inputSchema: {
        type: 'object',
        properties: {
          report: { type: 'string', enum: ['vat', 'summary', 'cit', 'pit_declaration', 'pit_finalization', 'pit_vouchers', 'contractor', 'casual'] },
          period: { type: 'string', description: 'Kỳ thuế YYYY-MM, YYYY-Q1 hoặc YYYY' },
        },
        required: ['report'],
      },
      handler: async (args, context) => {
        const routes = {
          vat: '/tax-hub/reports/vat',
          summary: '/tax-hub/reports/summary',
          cit: '/tax-hub/cit-finalization',
          pit_declaration: '/finance/pit-declaration',
          pit_finalization: '/finance/pit-finalization',
          pit_vouchers: '/finance/pit-vouchers',
          contractor: '/finance/contractor-taxes',
          casual: '/finance/casual-income',
        };
        const path = routes[args.report];
        if (!path) throw new Error('Loại báo cáo thuế không hợp lệ.');
        return callInternalErpApi(context, { method: 'GET', path, query: args.period ? { period: args.period } : undefined });
      },
    },
    {
      name: 'finance_tax_code_lookup',
      label: 'Tra cứu thông tin doanh nghiệp theo Mã số thuế',
      category: 'finance',
      description: 'Tra cứu tên pháp nhân, địa chỉ và trạng thái hoạt động của doanh nghiệp theo mã số thuế (MST).',
      inputSchema: {
        type: 'object',
        properties: {
          taxCode: { type: 'string', description: 'Mã số thuế cần tra cứu' },
        },
        required: ['taxCode'],
      },
      handler: async (args, context) => callInternalErpApi(context, { method: 'GET', path: '/finance/tax-code-lookup', query: { taxCode: args.taxCode } }),
    },
    {
      name: 'finance_period_locks_manage',
      label: 'Xem, Khóa hoặc Mở khóa kỳ kế toán',
      category: 'finance',
      description: 'Kiểm tra trạng thái khóa sổ kỳ kế toán (list), khóa kỳ (lock) hoặc mở khóa kỳ (unlock).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'lock', 'unlock'] },
          period: { type: 'string', description: 'Kỳ YYYY-MM (khi lock/unlock)' },
          reason: { type: 'string' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'list') return callInternalErpApi(context, { method: 'GET', path: '/finance/period-locks' });
        const path = args.action === 'lock' ? '/finance/period-locks/lock' : '/finance/period-locks/unlock';
        return callInternalErpApi(context, { method: 'POST', path, body: { period: args.period, reason: args.reason || '' } });
      },
    },
    {
      name: 'finance_fiscal_year_and_gl_close',
      label: 'Quản lý Năm tài chính và Kết chuyển Sổ Cái cuối kỳ',
      category: 'finance',
      description: 'Xem năm tài chính (fiscal_years), xem trước chuyển số dư năm mới (rollover_preview), kết chuyển cuối kỳ (close_gl) hoặc mở lại kỳ sổ cái (reopen_gl).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['fiscal_years', 'rollover_preview', 'close_gl', 'reopen_gl'] },
          period: { type: 'string' },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'fiscal_years') return callInternalErpApi(context, { method: 'GET', path: '/finance/fiscal-years' });
        if (args.action === 'rollover_preview') return callInternalErpApi(context, { method: 'GET', path: '/finance/fiscal-years/rollover-preview', query: args.period ? { year: args.period } : undefined });
        const path = args.action === 'close_gl' ? '/finance/general-ledger/close' : '/finance/general-ledger/reopen';
        return callInternalErpApi(context, { method: 'POST', path, body: { ...(args.body || {}), ...(args.period ? { period: args.period } : {}) } });
      },
    },
    {
      name: 'finance_reports_center',
      label: 'Trung tâm Báo cáo tài chính, BCTC, B09 và Hợp nhất chi nhánh',
      category: 'finance',
      description: 'Lấy danh mục báo cáo chuẩn (catalog), dữ liệu báo cáo kế toán/BCTC (data), thuyết minh B09-DN (b09) hoặc báo cáo chi nhánh hợp nhất (branch_report).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['catalog', 'data', 'b09', 'branch_report'] },
          reportCode: { type: 'string', description: 'Mã báo cáo (khi action=data)' },
          from: { type: 'string' },
          to: { type: 'string' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'catalog') return callInternalErpApi(context, { method: 'GET', path: '/finance/reports/center-catalog' });
        if (args.action === 'b09') return callInternalErpApi(context, { method: 'GET', path: '/finance/b09-notes' });
        if (args.action === 'branch_report') return callInternalErpApi(context, { method: 'GET', path: '/finance/consolidation/branch-report', query: { from: args.from, to: args.to } });
        return callInternalErpApi(context, { method: 'GET', path: '/finance/reports/center-data', query: { reportCode: args.reportCode, from: args.from, to: args.to } });
      },
    },
    {
      name: 'finance_inventory_ops',
      label: 'Nghiệp vụ Kho hàng, Đối chiếu Kho-Sổ Cái và Dự phòng',
      category: 'finance',
      description: 'Đối chiếu kho và Sổ Cái TK 15x (reconcile), xem dự phòng giảm giá hàng tồn kho (provisions), quy đổi ĐVT (uom), hoặc ghi giao dịch nhập/xuất kho (create_tx).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['reconcile', 'provisions', 'uom', 'create_tx'] },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'reconcile') return callInternalErpApi(context, { method: 'GET', path: '/finance/inventory/ledger-reconciliation' });
        if (args.action === 'provisions') return callInternalErpApi(context, { method: 'GET', path: '/finance/inventory/provisions' });
        if (args.action === 'uom') return callInternalErpApi(context, { method: 'GET', path: '/finance/inventory/uom-conversions' });
        return callInternalErpApi(context, { method: 'POST', path: '/finance/inventory/transactions', body: args.body || {} });
      },
    },
    {
      name: 'finance_sales_price_and_promo',
      label: 'Chính sách Giá bán và Ước tính Khuyến mãi',
      category: 'finance',
      description: 'Tra cứu bảng chính sách giá bán theo nhóm khách hàng hoặc ước tính chiết khấu khuyến mãi.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['price_policies', 'evaluate_price', 'promotion_preview'] },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'price_policies') return callInternalErpApi(context, { method: 'GET', path: '/finance/sales/price-policies' });
        const path = args.action === 'evaluate_price' ? '/finance/sales/price-policies/evaluate' : '/finance/sales/promotion-preview';
        return callInternalErpApi(context, { method: 'POST', path, body: args.body || {} });
      },
    },
    {
      name: 'finance_recurring_and_prepaid',
      label: 'Bút toán định kỳ, Chi phí trả trước TK 242 và Thanh toán',
      category: 'finance',
      description: 'Xem danh sách bút toán định kỳ, chi phí trả trước phân bổ nhiều kỳ TK 242 và danh sách chứng từ thanh toán.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string' },
        },
      },
      handler: async (args, context) => {
        const [recurring, payments, prepaid] = await Promise.all([
          callInternalErpApi(context, { method: 'GET', path: '/finance/recurring-entries' }).catch(() => null),
          callInternalErpApi(context, { method: 'GET', path: '/finance/payments' }).catch(() => null),
          queryCollectionScope('finance_prepaid', args.search || '', 30),
        ]);
        return { recurring, payments, prepaid };
      },
    },
    {
      name: 'finance_chart_of_accounts_list',
      label: 'Tra cứu Hệ thống Tài khoản kế toán',
      category: 'finance',
      description: 'Tìm kiếm danh mục tài khoản kế toán đang áp dụng (TK 111, 112, 131, 153, 211, 242, 331, 333, 411, 511, 642...).',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string' },
          limit: { type: 'number' },
        },
      },
      handler: async (args) => queryCollectionScope('finance_chart_of_accounts', args.search || '', args.limit || 40),
    },

    // ======================== 3. EXTENDED ASSETS OPERATIONS ========================
    {
      name: 'assets_update_or_delete',
      label: 'Cập nhật hoặc xóa Tài sản trong Danh mục',
      category: 'assets',
      description: 'Chỉnh sửa thông tin tài sản (tên, phòng ban, người dùng, trạng thái, ghi chú...) hoặc xóa tài sản theo key.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['update', 'delete'] },
          assetKey: { type: 'string', description: 'Khóa (key) của tài sản trong asset_items' },
          patch: { type: 'object', description: 'Các trường cần cập nhật (khi action=update)' },
        },
        required: ['action', 'assetKey'],
      },
      handler: async (args, context) => {
        if (args.action === 'delete') {
          return callInternalErpApi(context, { method: 'DELETE', path: `/collections/asset_items/${encodeURIComponent(args.assetKey)}` });
        }
        return callInternalErpApi(context, { method: 'PATCH', path: `/collections/asset_items/${encodeURIComponent(args.assetKey)}`, body: { patch: args.patch || {} } });
      },
    },
    {
      name: 'assets_allocate_transfer_repair',
      label: 'Cấp phát, Điều chuyển, Sửa chữa, Khấu hao, Bản quyền và Kiểm kê Tài sản',
      category: 'assets',
      description: 'Thực hiện các nghiệp vụ vòng đời tài sản: cấp phát/thu hồi (allocate), điều chuyển (transfer), báo sửa chữa (repair), chạy trích khấu hao (depreciation), bản quyền phần mềm (license) hoặc kiểm kê (stocktake).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['allocate', 'transfer', 'repair', 'depreciation', 'license', 'stocktake'] },
          body: { type: 'object', description: 'Dữ liệu chứng từ nghiệp vụ tài sản' },
        },
        required: ['action', 'body'],
      },
      handler: async (args, context) => {
        const routes = {
          allocate: '/assets/allocations',
          transfer: '/assets/transfers',
          repair: '/assets/repairs',
          depreciation: '/assets/depreciation-runs',
          license: '/assets/licenses',
          stocktake: '/finance/assets/stocktakes',
        };
        const path = routes[args.action];
        if (!path) throw new Error('Nghiệp vụ tài sản không hợp lệ.');
        return callInternalErpApi(context, { method: 'POST', path, body: args.body || {} });
      },
    },

    // ======================== 4. EXTENDED HR, PAYROLL, ATTENDANCE & BHXH ========================
    {
      name: 'hr_update_employee',
      label: 'Cập nhật hồ sơ Nhân viên',
      category: 'hr',
      description: 'Chỉnh sửa thông tin nhân viên (phòng ban, chức vụ, SĐT, trạng thái làm việc, lương cơ bản...) theo ID.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'ID nhân viên' },
          patch: { type: 'object' },
        },
        required: ['id', 'patch'],
      },
      handler: async (args, context) => callInternalErpApi(context, { method: 'PATCH', path: `/employees/${encodeURIComponent(args.id)}`, body: args.patch || {} }),
    },
    {
      name: 'hr_manage_contracts',
      label: 'Tạo, Cập nhật Hợp đồng lao động hoặc Tính quyết toán thôi việc',
      category: 'hr',
      description: 'Tạo mới hợp đồng (create), sửa hợp đồng (update) hoặc tính quyết toán thôi việc (termination_settlement).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'update', 'termination_settlement'] },
          id: { type: 'string' },
          body: { type: 'object' },
        },
        required: ['action', 'body'],
      },
      handler: async (args, context) => {
        if (args.action === 'termination_settlement') {
          return callInternalErpApi(context, { method: 'POST', path: '/contracts/termination-settlement', body: args.body || {} });
        }
        if (args.action === 'update') {
          if (!args.id) throw new Error('Thiếu ID hợp đồng.');
          return callInternalErpApi(context, { method: 'PUT', path: `/contracts/${encodeURIComponent(args.id)}`, body: args.body || {} });
        }
        return callInternalErpApi(context, { method: 'POST', path: '/contracts', body: args.body || {} });
      },
    },
    {
      name: 'hr_manage_proposals',
      label: 'Tạo hoặc Duyệt Đề xuất nhân viên',
      category: 'hr',
      description: 'Tạo đề xuất mới hoặc cập nhật trạng thái duyệt/từ chối đề xuất nhân viên.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'update'] },
          id: { type: 'string' },
          body: { type: 'object' },
        },
        required: ['action', 'body'],
      },
      handler: async (args, context) => {
        if (args.action === 'update') {
          if (!args.id) throw new Error('Thiếu ID đề xuất.');
          return callInternalErpApi(context, { method: 'PATCH', path: `/employee-proposals/${encodeURIComponent(args.id)}`, body: args.body || {} });
        }
        return callInternalErpApi(context, { method: 'POST', path: '/employee-proposals', body: args.body || {} });
      },
    },
    {
      name: 'hr_payroll_calculate',
      label: 'Tính Bảng lương kỳ và Tra cứu phiếu lương',
      category: 'hr',
      description: 'Chạy tính toán bảng lương kỳ (calculate) hoặc xem phiếu lương (my_payslips).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['calculate', 'my_payslips'] },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'my_payslips') return callInternalErpApi(context, { method: 'GET', path: '/employees/me/payslips' });
        return callInternalErpApi(context, { method: 'POST', path: '/finance/payroll/calculate', body: args.body || {} });
      },
    },
    {
      name: 'hr_foreign_workers_and_headcount',
      label: 'Báo cáo Lao động nước ngoài, Định biên, Chứng chỉ và Đồng phục',
      category: 'hr',
      description: 'Tra cứu báo cáo lao động nước ngoài và các hồ sơ định biên, chứng chỉ, đồng phục, lịch sử nhân sự.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string' },
        },
      },
      handler: async (args, context) => {
        const [foreign, scopes] = await Promise.all([
          callInternalErpApi(context, { method: 'GET', path: '/hr/foreign-workers/report' }).catch(() => null),
          queryMultipleScopes(['hr_headcount_quotas', 'hr_certificates', 'hr_uniforms', 'hr_employee_history'], args.search || '', 30),
        ]);
        return { foreignWorkers: foreign, ...scopes };
      },
    },
    {
      name: 'attendance_manage_holidays_and_timesheet',
      label: 'Chấm công, Ngày lễ, Chuyển phép năm và Gợi ý bảng công',
      category: 'attendance',
      description: 'Xem/tạo ngày lễ, gợi ý bảng công theo tháng (timesheet_suggestion), hoặc kiểm tra chuyển phép năm (leave_carryover).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['timesheet_suggestion', 'leave_carryover', 'check_in', 'create_holiday'] },
          month: { type: 'string' },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'timesheet_suggestion') return callInternalErpApi(context, { method: 'GET', path: '/attendance/timesheet-suggestion', query: args.month ? { month: args.month } : undefined });
        if (args.action === 'leave_carryover') return callInternalErpApi(context, { method: 'GET', path: '/attendance/leave-carryover' });
        if (args.action === 'create_holiday') return callInternalErpApi(context, { method: 'POST', path: '/attendance/holidays', body: args.body || {} });
        return callInternalErpApi(context, { method: 'POST', path: '/attendance/check-in', body: args.body || {} });
      },
    },
    {
      name: 'social_insurance_manage',
      label: 'Thêm hoặc cập nhật hồ sơ BHXH',
      category: 'social_insurance',
      description: 'Tạo mới hoặc cập nhật bản ghi tham gia BHXH, báo tăng/giảm.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'update'] },
          recordKey: { type: 'string' },
          data: { type: 'object' },
        },
        required: ['action', 'data'],
      },
      handler: async (args, context) => {
        const scope = args.target === 'regimes' ? 'insurance_regimes' : 'insurance_adjustments';
        if (args.action === 'update' && args.recordKey) {
          return callInternalErpApi(context, { method: 'PATCH', path: `/collections/${scope}/${encodeURIComponent(args.recordKey)}`, body: { patch: args.data } });
        }
        return callInternalErpApi(context, { method: 'POST', path: `/collections/${scope}`, body: { record: { key: crypto.randomUUID(), ...args.data } } });
      },
    },

    // ======================== 5. EXTENDED CRM ========================
    {
      name: 'crm_update_or_delete_contact',
      label: 'Cập nhật, Xóa hoặc Kiểm tra trùng Khách hàng / Đối tác',
      category: 'crm',
      description: 'Cập nhật hồ sơ CRM (update), xóa (delete) hoặc kiểm tra trùng MST/SĐT/Email (check_duplicate).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['update', 'delete', 'check_duplicate'] },
          id: { type: 'string' },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'check_duplicate') return callInternalErpApi(context, { method: 'POST', path: '/crm/contacts/check-duplicate', body: args.body || {} });
        if (!args.id) throw new Error('Thiếu ID khách hàng/đối tác.');
        if (args.action === 'delete') return callInternalErpApi(context, { method: 'DELETE', path: `/crm/contacts/${encodeURIComponent(args.id)}` });
        return callInternalErpApi(context, { method: 'PUT', path: `/crm/contacts/${encodeURIComponent(args.id)}`, body: args.body || {} });
      },
    },
    {
      name: 'crm_loyalty_promo_feedback',
      label: 'Quản lý Tích điểm, Hoa hồng, Khuyến mãi, Phản hồi và Đánh giá NCC',
      category: 'crm',
      description: 'Xem chương trình khuyến mãi, phản hồi khách hàng, đánh giá nhà cung cấp (list), cộng/trừ điểm loyalty (add_loyalty) hoặc chốt hoa hồng (close_commissions).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'add_loyalty', 'close_commissions'] },
          search: { type: 'string' },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'add_loyalty') return callInternalErpApi(context, { method: 'POST', path: '/crm/loyalty/entries', body: args.body || {} });
        if (args.action === 'close_commissions') return callInternalErpApi(context, { method: 'POST', path: '/crm/commissions/close', body: args.body || {} });
        return queryMultipleScopes(['crm_promotions', 'crm_feedback', 'crm_supplier_evaluations'], args.search || '', 30);
      },
    },

    // ======================== 6. EXTENDED TASKS, WORKFLOWS, SERVICES, TICKETS, DOCS, FILES ========================
    {
      name: 'tasks_update_or_delete',
      label: 'Cập nhật trạng thái hoặc xóa Công việc',
      category: 'tasks',
      description: 'Đổi trạng thái, tiến độ, người thực hiện hoặc xóa công việc theo ID.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['update', 'delete'] },
          id: { type: 'string' },
          patch: { type: 'object' },
        },
        required: ['action', 'id'],
      },
      handler: async (args, context) => {
        if (args.action === 'delete') return callInternalErpApi(context, { method: 'DELETE', path: `/tasks/${encodeURIComponent(args.id)}` });
        return callInternalErpApi(context, { method: 'PATCH', path: `/tasks/${encodeURIComponent(args.id)}`, body: args.patch || {} });
      },
    },
    {
      name: 'workflows_manage_requests',
      label: 'Tạo hoặc Duyệt Yêu cầu quy trình',
      category: 'workflows',
      description: 'Tạo mới yêu cầu phê duyệt (create) hoặc cập nhật trạng thái duyệt/từ chối (update).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'update'] },
          recordKey: { type: 'string' },
          data: { type: 'object' },
        },
        required: ['action', 'data'],
      },
      handler: async (args, context) => {
        if (args.action === 'update' && args.recordKey) {
          return callInternalErpApi(context, { method: 'PATCH', path: `/collections/workflow_requests/${encodeURIComponent(args.recordKey)}`, body: { patch: args.data } });
        }
        return callInternalErpApi(context, { method: 'POST', path: '/collections/workflow_requests', body: { record: { key: crypto.randomUUID(), status: 'Chờ duyệt', createdAt: nowIso(), ...args.data } } });
      },
    },
    {
      name: 'meeting_rooms_book',
      label: 'Đặt lịch Phòng họp mới',
      category: 'services',
      description: 'Tạo lịch đặt phòng họp mới theo phòng, ngày và khung giờ.',
      inputSchema: {
        type: 'object',
        properties: {
          roomName: { type: 'string' },
          title: { type: 'string' },
          date: { type: 'string', description: 'YYYY-MM-DD' },
          timeSlot: { type: 'string', description: 'VD: 09:00 - 10:30' },
          attendees: { type: 'string' },
        },
        required: ['roomName', 'title', 'date', 'timeSlot'],
      },
      handler: async (args, context) => callInternalErpApi(context, {
        method: 'POST',
        path: '/collections/room_bookings',
        body: {
          record: {
            key: crypto.randomUUID(),
            roomName: args.roomName,
            meetingTitle: args.title,
            date: args.date,
            timeSlot: args.timeSlot,
            participantsCount: Math.max(1, Number(args.attendees) || 2),
            status: 'Đã xác nhận',
            createdAt: nowIso(),
          },
        },
      }),
    },
    {
      name: 'tickets_create_or_update',
      label: 'Tạo hoặc cập nhật Ticket hỗ trợ / Sự cố',
      category: 'tickets',
      description: 'Tạo ticket hỗ trợ hoặc báo cáo sự cố mới, hoặc cập nhật trạng thái xử lý.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['create', 'update'] },
          target: { type: 'string', enum: ['tickets', 'incidents'] },
          recordKey: { type: 'string' },
          data: { type: 'object' },
        },
        required: ['action', 'data'],
      },
      handler: async (args, context) => {
        const scope = args.target === 'incidents' ? 'incidents' : 'tickets';
        if (args.action === 'update' && args.recordKey) {
          return callInternalErpApi(context, { method: 'PATCH', path: `/collections/${scope}/${encodeURIComponent(args.recordKey)}`, body: { patch: args.data } });
        }
        return callInternalErpApi(context, { method: 'POST', path: `/collections/${scope}`, body: { record: { key: crypto.randomUUID(), status: 'Mở', createdAt: nowIso(), ...args.data } } });
      },
    },
    {
      name: 'documents_update_or_delete',
      label: 'Cập nhật hoặc xóa Tài liệu văn bản',
      category: 'documents',
      description: 'Sửa tiêu đề/nội dung tài liệu hoặc xóa tài liệu theo ID.',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['update', 'delete'] },
          id: { type: 'string' },
          title: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['action', 'id'],
      },
      handler: async (args, context) => {
        if (args.action === 'delete') return callInternalErpApi(context, { method: 'DELETE', path: `/documents/${encodeURIComponent(args.id)}` });
        return callInternalErpApi(context, { method: 'PUT', path: `/documents/${encodeURIComponent(args.id)}`, body: { title: args.title, content: args.content } });
      },
    },
    {
      name: 'files_manage_desktop_and_nodes',
      label: 'Quản lý Tệp tin, Thư mục Desktop và Tìm kiếm tệp',
      category: 'documents',
      description: 'Xem thư mục Desktop của người dùng (desktop_context) hoặc tìm kiếm tệp/thư mục trên toàn bộ kho lưu trữ (search).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['desktop_context', 'search'] },
          query: { type: 'string' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'desktop_context') {
          return callInternalErpApi(context, { method: 'GET', path: '/files/desktop-context' });
        }
        const q = String(args.query || '').trim();
        const limit = Math.min(200, Math.max(1, Number(args.limit || 40)));
        const offset = Math.max(0, Math.floor(Number(args.offset || 0)));
        const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM file_nodes WHERE deleted_at IS NULL').get();
        const totalInSystem = Number(countRow?.cnt || 0);
        const rows = await db.prepare('SELECT id, name, node_type, mime_type, size_bytes, parent_id, updated_at FROM file_nodes WHERE deleted_at IS NULL ORDER BY updated_at DESC LIMIT 1000').all();
        const normQ = normalizeText(q);
        const filtered = normQ ? rows.filter((r) => normalizeText(r.name).includes(normQ)) : rows;
        const slice = filtered.slice(offset, offset + limit);
        const remainingCount = Math.max(0, filtered.length - (offset + slice.length));
        return {
          totalInSystem,
          scannedCount: rows.length,
          totalMatched: filtered.length,
          returnedCount: slice.length,
          remainingCount,
          truncated: remainingCount > 0 || totalInSystem > rows.length,
          nextOffset: remainingCount > 0 ? offset + slice.length : null,
          checkedAt: new Date().toISOString(),
          items: slice,
        };
      },
    },

    // ======================== 7. EXTENDED ADMIN, SECURITY, BACKUPS & NOTIFICATIONS ========================
    {
      name: 'admin_company_profile_update',
      label: 'Cập nhật Hồ sơ doanh nghiệp hoặc Cấu hình Email SMTP',
      category: 'admin',
      description: 'Cập nhật thông tin doanh nghiệp (company_profile) hoặc xem/kiểm tra cấu hình SMTP gửi email (email_config).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['update_company', 'get_email_config', 'test_email'] },
          body: { type: 'object' },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'get_email_config') return callInternalErpApi(context, { method: 'GET', path: '/system/email-config' });
        if (args.action === 'test_email') return callInternalErpApi(context, { method: 'POST', path: '/system/email-config/test', body: args.body || {} });
        return callInternalErpApi(context, { method: 'PUT', path: '/system/company-profile', body: args.body || {} });
      },
    },
    {
      name: 'admin_sessions_usage_trash',
      label: 'Quản trị Phiên đăng nhập, Lượt dùng, Thùng rác và Nhắc nhở',
      category: 'admin',
      description: 'Xem phiên đang hoạt động (sessions), thống kê sử dụng (usage), thùng rác hệ thống (trash) hoặc chạy nhắc nhở tự động (run_reminders).',
      inputSchema: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['sessions', 'usage', 'trash', 'run_reminders'] },
        },
        required: ['action'],
      },
      handler: async (args, context) => {
        if (args.action === 'sessions') return callInternalErpApi(context, { method: 'GET', path: '/admin/sessions' });
        if (args.action === 'usage') return callInternalErpApi(context, { method: 'GET', path: '/admin/usage' });
        if (args.action === 'trash') return callInternalErpApi(context, { method: 'GET', path: '/admin/trash' });
        return callInternalErpApi(context, { method: 'POST', path: '/admin/reminders/run', body: {} });
      },
    },
    {
      name: 'finance_list_accounting_depth',
      label: 'Tra cứu Nghiệp vụ Kế toán Chuyên sâu (GRNI, 151, 2293, 1281, 241, 212, 01/GTGT, TNDN)',
      category: 'finance',
      description: 'Đọc dữ liệu đã lưu của các phân hệ kế toán chuyên sâu có phân trang thực (GRNI, hàng đi đường 151, nợ khó đòi 2293, tiền gửi kỳ hạn 1281, đầu tư vốn, XDCB 241, ký quỹ 244/344, dự phòng 3521/2292, tờ khai 01/GTGT, TNDN tạm tính, thuê tài chính 212, hồ sơ tuân thủ).',
      inputSchema: {
        type: 'object',
        properties: {
          section: {
            type: 'string',
            enum: [
              'grni',
              'goods_in_transit',
              'bad_debt',
              'term_deposits',
              'equity_investments',
              'corporate_actions',
              'third_party_stock',
              'deposits_escrow',
              'cip_241',
              'provisions',
              'vat_declarations',
              'cit_provisionals',
              'finance_leases',
              'compliance_dossiers',
            ],
          },
          search: { type: 'string' },
          limit: { type: 'number', description: 'Mặc định 50, tối đa 200.' },
          offset: { type: 'number', description: 'Vị trí phân trang, mặc định 0.' },
        },
        required: ['section'],
      },
      handler: async (args) => {
        const scopeMap = {
          grni: 'finance_grni_accruals',
          goods_in_transit: 'finance_goods_in_transit',
          bad_debt: 'finance_bad_debt_dossiers',
          term_deposits: 'finance_term_deposits',
          equity_investments: 'finance_equity_investments',
          corporate_actions: 'finance_equity_corporate_actions',
          third_party_stock: 'finance_third_party_stock',
          deposits_escrow: 'finance_deposits_escrow',
          cip_241: 'finance_cip_241',
          provisions: 'finance_provisions',
          vat_declarations: 'finance_vat_declarations',
          cit_provisionals: 'finance_cit_provisionals',
          finance_leases: 'finance_asset_leases',
          compliance_dossiers: 'finance_compliance_dossiers',
        };
        const requestedSection = String(args.section || 'all').trim();
        if (requestedSection === 'all') {
          const summary = {};
          let totalRecords = 0;
          for (const [secKey, sc] of Object.entries(scopeMap)) {
            const c = await db.prepare('SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = ?').get(sc);
            const cnt = Number(c?.cnt || 0);
            summary[secKey] = cnt;
            totalRecords += cnt;
          }
          return {
            section: 'all',
            totalRecords,
            countsBySection: summary,
            checkedAt: new Date().toISOString(),
          };
        }
        const scope = scopeMap[requestedSection];
        if (!scope) throw new Error('Phân hệ kế toán chuyên sâu không hợp lệ.');
        const limit = Math.min(200, Math.max(1, Number(args.limit || 50)));
        const offset = Math.max(0, Math.floor(Number(args.offset || 0)));
        const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM collection_records WHERE scope = ?').get(scope);
        const totalInSystem = Number(countRow?.cnt || 0);
        const q = normalizeText(args.search || '');
        const rows = q
          ? await db.prepare('SELECT record_key, payload_json, updated_at FROM collection_records WHERE scope = ? ORDER BY updated_at DESC LIMIT 2000').all(scope)
          : await db.prepare('SELECT record_key, payload_json, updated_at FROM collection_records WHERE scope = ? ORDER BY updated_at DESC LIMIT ? OFFSET ?').all(scope, limit, offset);
        const parsed = rows.map((r) => {
          let payload = {};
          try { payload = JSON.parse(r.payload_json || '{}'); } catch {}
          return { key: r.record_key, ...payload, updatedAt: r.updated_at };
        });
        const filtered = q ? parsed.filter((item) => normalizeText(JSON.stringify(item)).includes(q)) : parsed;
        const slice = q ? filtered.slice(offset, offset + limit) : filtered;
        const totalMatched = q ? filtered.length : totalInSystem;
        const remainingCount = Math.max(0, totalMatched - (offset + slice.length));
        return {
          section: args.section,
          scope,
          totalInSystem,
          totalMatched,
          returnedCount: slice.length,
          remainingCount,
          truncated: remainingCount > 0 || (Boolean(q) && totalInSystem > rows.length),
          nextOffset: remainingCount > 0 ? offset + slice.length : null,
          checkedAt: new Date().toISOString(),
          items: slice,
        };
      },
    },
    {
      name: 'admin_backup_create',
      label: 'Tạo bản sao lưu cơ sở dữ liệu ngay lập tức',
      category: 'admin',
      description: 'Khởi tạo một bản sao lưu (backup) toàn bộ cơ sở dữ liệu ERP ngay lập tức.',
      inputSchema: {
        type: 'object',
        properties: {
          note: { type: 'string', description: 'Ghi chú bản sao lưu' },
        },
      },
      handler: async (args, context) => callInternalErpApi(context, { method: 'POST', path: '/admin/backups', body: { note: args.note || 'Sao lưu theo yêu cầu từ Vico' } }),
    },
    {
      name: 'admin_security_overview',
      label: 'Xem trạng thái Bảo mật tài khoản, 2FA, Passkey và Nhật ký',
      category: 'admin',
      description: 'Kiểm tra tổng quan bảo mật tài khoản, trạng thái xác thực 2 bước (2FA), Passkey và lịch sử hoạt động đăng nhập.',
      inputSchema: { type: 'object', properties: {} },
      handler: async (_args, context) => {
        const [overview, twoFa, passkeys, activity] = await Promise.all([
          callInternalErpApi(context, { method: 'GET', path: '/auth/account-overview' }).catch(() => null),
          callInternalErpApi(context, { method: 'GET', path: '/auth/2fa' }).catch(() => null),
          callInternalErpApi(context, { method: 'GET', path: '/auth/passkeys' }).catch(() => null),
          callInternalErpApi(context, { method: 'GET', path: '/auth/activity' }).catch(() => null),
        ]);
        return { overview, twoFa, passkeys, activity };
      },
    },
    {
      name: 'notifications_mark_all_read',
      label: 'Đánh dấu đã đọc tất cả Thông báo',
      category: 'notifications',
      description: 'Đánh dấu toàn bộ thông báo chưa đọc của người dùng hiện tại thành đã đọc.',
      inputSchema: { type: 'object', properties: {} },
      handler: async (_args, context) => callInternalErpApi(context, { method: 'POST', path: '/notifications/mark-all-read', body: {} }),
    },
  ];
}
