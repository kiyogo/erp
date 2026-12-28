import { REPORT_CENTER_THEMES } from './fxAndCatalogCodeEngine.mjs';

const catalog = new Map(REPORT_CENTER_THEMES.flatMap(theme => theme.reports).map(report => [report.id, report]));
const formats = {
  csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

export function validateSchedule(item) {
  const report = catalog.get(item.reportId);
  if (!report || report.id === 'payroll_summary') throw new Error('Không thể gửi mẫu báo cáo này tự động.');
  if (!['daily', 'weekly', 'monthly', 'quarterly'].includes(item.frequency)
    || !Object.hasOwn(formats, item.format) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.sendTime)) {
    throw new Error('Tần suất, giờ gửi hoặc định dạng báo cáo không hợp lệ.');
  }
  const recipients = String(item.recipients || '').toLowerCase().split(',').map(email => email.trim());
  if (item.recipients?.length > 500 || recipients.some(email => email.length > 254 || !/^[\w.+%-]+@[\w.-]+\.[a-z]{2,}$/.test(email))) {
    throw new Error('Nhập email hợp lệ, phân cách bằng dấu phẩy.');
  }
  return { ...item, reportTitle: report.code + ' - ' + report.title, recipients: [...new Set(recipients)].join(', ') };
}

export function duePeriod(item, now) {
  if (!item.active || !item.enabledAt) return null;
  const local = new Date(now.getTime() + 7 * 3600000);
  const date = local.toISOString().slice(0, 10);
  const scheduled = new Date(date + 'T' + item.sendTime + ':00+07:00');
  if (!(scheduled <= now && scheduled >= new Date(item.enabledAt)) || item.lastSlot === date) return null;
  const { frequency } = item;
  if (frequency === 'weekly' && local.getUTCDay() !== 1) return null;
  if (['monthly', 'quarterly'].includes(frequency) && local.getUTCDate() !== 1) return null;
  if (frequency === 'quarterly' && local.getUTCMonth() % 3 !== 0) return null;
  const to = new Date(local.getTime() - 86400000).toISOString().slice(0, 10);
  if (frequency === 'monthly' || frequency === 'quarterly') local.setUTCMonth(local.getUTCMonth() - (frequency === 'monthly' ? 1 : 3));
  else local.setUTCDate(local.getUTCDate() - (frequency === 'weekly' ? 7 : 1));
  return { date, from: local.toISOString().slice(0, 10), to };
}

async function launchReportBrowser(puppeteer) {
  const noSandboxArgs = ['--no-sandbox', '--disable-setuid-sandbox'];
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    return puppeteer.launch({ headless: true, args: noSandboxArgs });
  }
  try {
    return await puppeteer.launch({ headless: true });
  } catch (error) {
    const message = String(error?.message || '');
    if (/sandbox|zygote|user namespace|apparmor/i.test(message)) {
      return puppeteer.launch({ headless: true, args: noSandboxArgs });
    }
    throw error;
  }
}

export async function reportAttachment(report, format) {
  const table = [report.headers, ...report.rows];
  let content;
  if (format === 'csv') {
    const cell = value => {
      const raw = String(value ?? '');
      const safe = typeof value === 'string' && /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    content = Buffer.from('\uFEFF' + table.map(row => row.map(cell).join(',')).join('\r\n'));
  } else if (format === 'xlsx') {
    const { default: writeExcelFile } = await import('write-excel-file/node');
    content = await writeExcelFile(table).toBuffer();
  } else if (format === 'pdf') {
    const { default: puppeteer } = await import('puppeteer');
    const browser = await launchReportBrowser(puppeteer);
    try {
      const page = await browser.newPage();
      await page.setJavaScriptEnabled(false);
      const escape = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      const row = cells => '<tr>' + cells.map(value => '<td>' + escape(value) + '</td>').join('') + '</tr>';
      await page.setContent('<meta charset="utf-8"><style>body{font:12px sans-serif}table{width:100%;border-collapse:collapse;table-layout:fixed}td{padding:4px;border:1px solid #ccc;overflow-wrap:anywhere}thead{background:#e6f5f4}tr{break-inside:avoid}</style><p>'
        + escape(report.title) + '</p><table><thead>' + row(report.headers) + '</thead><tbody>' + report.rows.map(row).join('') + '</tbody></table>');
      content = Buffer.from(await page.pdf({ format: 'A4', landscape: true, printBackground: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } }));
    } finally {
      await browser.close();
    }
  } else throw new Error('Định dạng không hợp lệ.');
  if (content.length > 15 * 1024 * 1024) throw new Error('Tệp báo cáo vượt giới hạn gửi.');
  return { content, mime: formats[format], name: report.reportId + '-' + report.to + '.' + format };
}

export async function runSchedules(db, readReport, send, now = new Date()) {
  const rows = await db.prepare("SELECT id, owner_id, payload_json FROM collection_records WHERE scope = 'finance_report_schedules'").all();
  const update = db.prepare("UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ? AND payload_json = ?");
  for (const row of rows) {
    const item = JSON.parse(row.payload_json);
    const period = duePeriod(item, now);
    if (!period) continue;
    const claimed = { ...item, lastSlot: period.date, lastRunAt: now.toISOString(), deliveryStatus: 'Đang xử lý, chưa xác nhận gửi' };
    const token = JSON.stringify(claimed);
    if (!(await update.run(token, now.toISOString(), row.id, row.payload_json)).changes) continue;
    let sent = 0;
    try {
      const schedule = validateSchedule(item);
      const report = await readReport(schedule.reportId, period.from, period.to);
      const attachment = await reportAttachment(report, schedule.format);
      for (const to of schedule.recipients.split(', ')) {
        const valid = await db.prepare("SELECT c.id FROM collection_records c JOIN users u ON c.owner_id = u.id WHERE c.id = ? AND c.payload_json = ? AND u.role = 'ADMIN' AND u.is_active = 1").get(row.id, token);
        if (!valid) throw new Error('Lịch hoặc quyền đã thay đổi.');
        const text = 'Kỳ báo cáo ' + period.from + ' đến ' + period.to + '. Báo cáo hiện trạng dùng dữ liệu lúc chạy.';
        await send({ to, subject: schedule.reportTitle, text, html: '<p>' + text + '</p>', attachment });
        sent++;
      }
      claimed.deliveryStatus = 'Máy chủ thư đã nhận ' + sent + ' thư';
    } catch {
      claimed.deliveryStatus = 'Gửi lỗi sau ' + sent + ' thư. Kiểm tra quyền, dữ liệu và cấu hình email.';
    }
    await update.run(JSON.stringify(claimed), new Date().toISOString(), row.id, token);
  }
}
