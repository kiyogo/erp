import type { ReactNode } from 'react';
import { generateShortCode } from './canonicalId';

/**
 * Chuẩn sinh mã hiển thị duy nhất toàn hệ thống KIYOVN ERP:
 *   <PREFIX>-<YYYYMMDD>-<8HEX>
 * Khớp 100% với hàm `nextUniqueCode(prefix, ...)` phía Backend (`legacy/api/index.mjs`).
 *
 * Quy tắc:
 * - Các mã bên ngoài / mã chuẩn Nhà nước & Kế toán nằm trong `REFERENCE_OR_EXTERNAL_CODES`
 *   KHÔNG bị tự điền và KHÔNG bị khóa readOnly.
 * - Mọi mã nghiệp vụ nội bộ còn lại dùng 1 định dạng duy nhất `<PREFIX>-<YYYYMMDD>-<8HEX>`.
 */

const REFERENCE_OR_EXTERNAL_CODES = new Set([
  'taxcode',
  'buyertaxcode',
  'sellertaxcode',
  'suppliertaxcode',
  'companytaxcode',
  'partnertaxcode',
  'parentcode',
  'invoicecode',
  'originalcode',
  'trackingcode',
  'costcentercode',
  'ledgeraccountcode',
  'accountcode',
  'counteraccountcode',
  'templatecode',
  'einvoicetemplatecode',
  'defaultitemcode',
  'lotcode',
  'serialcode',
  'currencycode',
  'appcode',
  'servicecode',
  'cqtcode',
  'referencecode',
  'paymentcode',
]);

const PREFIX_BY_FIELD: Record<string, string> = {
  // Nhân sự & Chấm công
  employeecode: 'NV',
  empcode: 'NV',
  nvcode: 'NV',
  rolecode: 'ROLE',
  shiftcode: 'SFT',
  coursecode: 'CRS',
  rewardcode: 'RWD',
  jobcode: 'JOB',
  positioncode: 'POS',
  certcode: 'CERT',
  feedbackcode: 'FDB',
  evalcode: 'DG',
  travelcode: 'TRV',
  d02code: 'D02',
  claimcode: 'CLM',

  // Tài chính, Kế toán & Ngân hàng
  bankcode: 'NH',
  vouchercode: 'PT',
  costingcode: 'GT',
  draftcode: 'HDN',
  contractcode: 'HD',
  shareholdercode: 'SHR',

  // Công việc, Quy trình & Tài liệu
  taskcode: 'TASK',
  ticketcode: 'TKT',
  slacode: 'SLA',
  workflowcode: 'WF',
  plancode: 'PLN',
  okrcode: 'OKR',
  notecode: 'NOTE',
  doccode: 'DOC',
  channelcode: 'CHN',

  // Tài sản & Kho
  auditcode: 'AUD',
  maintcode: 'MNT',
  disposalcode: 'DSP',
  materialcode: 'MAT',
  repaircode: 'RPR',
  licensecode: 'LIC',
  itemcode: 'SKU',
  transfercode: 'TRF',
  alertcode: 'ALT',
  barcode: 'BAR',
};

const prefixFromLabel = (label?: ReactNode) => {
  const value = typeof label === 'string' ? label.toLocaleLowerCase('vi-VN') : '';
  if (value.includes('nhân viên') || value.includes('nhân sự')) return 'NV';
  if (value.includes('ngân hàng') || value.includes('trung gian')) return 'NH';
  if (value.includes('hóa đơn nháp') || value.includes('bản nháp')) return 'HDN';
  if (value.includes('hợp đồng')) return 'HD';
  if (value.includes('khách hàng')) return 'KH';
  if (value.includes('nhà cung cấp')) return 'NCC';
  if (value.includes('nhiệm vụ') || value.includes('công việc')) return 'TASK';
  if (value.includes('tài sản')) return 'AST';
  if (value.includes('kế hoạch')) return 'PLN';
  if (value.includes('văn bản') || value.includes('tài liệu')) return 'DOC';
  if (value.includes('phiếu thu')) return 'PT';
  if (value.includes('phiếu chi')) return 'PC';
  if (value.includes('phiếu') || value.includes('chứng từ')) return 'VCH';
  if (value.includes('đánh giá')) return 'DG';
  if (value.includes('giá thành')) return 'GT';
  if (value.includes('đề xuất') || value.includes('kiến nghị')) return 'KNG';
  if (value.includes('thuế')) return 'KT';
  return 'SYS';
};

export const isSystemGeneratedCodeField = (name?: string, force?: boolean, label?: ReactNode) => {
  if (force) return true;
  if (!name) return false;
  const normalized = name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  if (REFERENCE_OR_EXTERNAL_CODES.has(normalized) || normalized.includes('taxcode')) return false;
  if (typeof label === 'string') {
    const labelNorm = label.toLocaleLowerCase('vi-VN');
    if (labelNorm.includes('tài khoản') || labelNorm.includes('mã số thuế') || /\bmst\b/.test(labelNorm)) {
      return false;
    }
  }
  return normalized === 'code' || normalized.endsWith('code') || normalized === 'barcode';
};

function todayYyyymmdd(): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
  return parts.replace(/-/g, '');
}

export const formatStandardCode = (prefix: string): string => {
  const cleanPrefix = String(prefix || 'SYS').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'SYS';
  return `${cleanPrefix}-${todayYyyymmdd()}-${generateShortCode(8)}`;
};

export const createSystemCode = (name: string, label?: ReactNode) => {
  const normalized = name.replace(/[^a-z0-9]/gi, '').toLowerCase();
  const prefix = PREFIX_BY_FIELD[normalized] || prefixFromLabel(label);
  return formatStandardCode(prefix);
};
