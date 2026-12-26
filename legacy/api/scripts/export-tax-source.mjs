// Chạy trong thư mục của ứng dụng nguồn, dùng trình điều khiển và quyền đọc của chính ứng dụng đó.
import { createRequire } from 'node:module';
import { rename, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { dailySourceRows } from '../taxSourceReport.mjs';

const localRequire = createRequire(path.resolve('package.json'));

async function kiyomc() {
  const mysql = localRequire('mysql2/promise');
  const env = process.env;
  const db = await mysql.createConnection({
    host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USERNAME,
    password: env.DB_PASSWORD, database: env.DB_DATABASE, connectTimeout: 8000,
  });
  try {
    // KiyoMC ghi giờ Việt Nam, cộng dồn phí vào một dòng cho mỗi máy chủ trong giờ.
    await db.query("SET time_zone = '+07:00'");
    await db.query('START TRANSACTION READ ONLY');
    const [rows] = await db.query(`
      SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, type AS kind, COUNT(*) AS count,
        CASE WHEN SUM(CASE WHEN (type = 'monthly_refund' AND amount > 0)
          OR (type <> 'monthly_refund' AND amount < 0) THEN 0 ELSE 1 END) = 0
          THEN -SUM(amount) END AS amount
      FROM wallet_transactions WHERE type IN ('monthly_purchase', 'monthly_switch', 'monthly_refund', 'hourly_charge')
      GROUP BY day, type
      UNION ALL
      SELECT DATE_FORMAT(paid_at, '%Y-%m-%d') AS day,
        CASE payment_method WHEN 'sepay' THEN 'topup_bank' WHEN 'thesieure' THEN 'topup_card'
          WHEN 'admin_manual' THEN 'topup_manual' ELSE 'topup_other' END AS kind,
        COUNT(*) AS count, CASE WHEN MIN(amount) > 0 THEN SUM(amount) END AS amount
      FROM wallet_topups WHERE status = 'paid' GROUP BY day, kind`);
    return rows;
  } finally {
    await db.end();
  }
}

async function kishop() {
  const { Client } = localRequire('pg');
  const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8000 });
  await db.connect();
  try {
    await db.query('BEGIN READ ONLY');
    await db.query('SET LOCAL statement_timeout = 20000');
    // KiShop lưu giờ UTC qua Prisma. Đối chiếu theo ngày biến động ví tại Việt Nam.
    const { rows } = await db.query(`
      WITH movements AS (
        SELECT to_char(t.created + interval '7 hours', 'YYYY-MM-DD') AS day, t.type, t.amount,
          t.data->>'method' AS method, t.after - t.before AS credited, p.data->>'payment_flow' AS flow, p.data->>'refunded_to_wallet' AS returned,
          o.status AS order_status, count(*) OVER (PARTITION BY t.type, t.data->>'order_code') AS occurrences,
          (t.data->>'gross_amount')::numeric AS gross, (t.data->>'fee_amount')::numeric AS fee,
          (t.data->>'net_amount')::numeric AS seller
        FROM "transaction" t
        LEFT JOIN payment p ON t.type IN ('deposit-bank','deposit-bank-refund') AND p.id::text = t.data->>'payment_id'
          AND p.method = 'bank' AND lower(p.status) IN ('success','completed') AND p.amount = t.amount
        LEFT JOIN "order" o ON t.type = 'seller_order_revenue' AND o.code = t.data->>'order_code'
        WHERE (t.status = 'completed' AND t.type IN ('seller_order_revenue','purchase','order_cancel_refund','refund','deposit'))
          OR (t.status = 'paid' AND t.type IN ('deposit-card','deposit-bank','deposit-bank-refund'))
      ), classified AS (
        SELECT *, CASE
          WHEN type = 'seller_order_revenue' THEN CASE WHEN order_status = 'completed' AND occurrences = 1
            AND gross = fee + seller AND seller = amount AND seller >= 0 AND fee >= 0 THEN 'platform_fee'
            ELSE 'settlement_review' END
          WHEN type = 'deposit-bank-refund' OR returned = 'true' THEN 'late_refund'
          WHEN type = 'deposit-bank' AND flow IN ('wallet_deposit','checkout_payment') THEN flow
          WHEN type = 'deposit' AND method = 'bank' AND credited = amount AND amount > 0 THEN 'wallet_deposit'
          WHEN type = 'deposit-card' THEN 'deposit_card'
          WHEN type IN ('purchase','order_cancel_refund','refund') THEN type
          ELSE 'unclassified' END AS kind
        FROM movements
      )
      SELECT day, kind, count(*) AS count,
        CASE WHEN bool_and(CASE WHEN kind = 'purchase' THEN amount < 0 ELSE amount >= 0 END)
          THEN sum(CASE WHEN kind = 'platform_fee' THEN fee WHEN kind IN ('purchase','order_cancel_refund','refund')
            THEN -amount ELSE amount END) END AS amount,
        sum(gross) FILTER (WHERE kind = 'platform_fee') AS gross,
        sum(seller) FILTER (WHERE kind = 'platform_fee') AS seller
      FROM classified GROUP BY day, kind`);
    return rows;
  } finally {
    await db.end();
  }
}

const [source, directory] = process.argv.slice(2);
if (!['kiyomc', 'kishop'].includes(source) || !path.isAbsolute(directory || '')) {
  throw new Error('Chỉ định kiyomc hoặc kishop và thư mục đầu ra tuyệt đối của nguồn.');
}
const asOf = new Date().toISOString();
const rows = dailySourceRows(source, await (source === 'kiyomc' ? kiyomc() : kishop()));
const temp = path.join(directory, randomUUID() + '.tmp');
try {
  await writeFile(temp, JSON.stringify({ source, asOf, rows }), { flag: 'wx', mode: 0o640 });
  await rename(temp, path.join(directory, 'snapshot.json'));
} finally {
  await rm(temp, { force: true });
}
