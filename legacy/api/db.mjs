import pg from 'pg';
import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

const { Pool } = pg;
const asyncLocalStorage = new AsyncLocalStorage();

const DATA_DIR = path.resolve(process.env.KIYOVN_DATA_DIR || 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.resolve(process.env.KIYOVN_DB_PATH || path.join(DATA_DIR, 'kiyovn.sqlite'));

let isPg = false;
let pool = null;
let sqliteDb = null;
let sqliteQueue = Promise.resolve();

function withSqliteConnection(callback) {
  if (asyncLocalStorage.getStore()?.sqliteTransaction) return callback();
  const pending = sqliteQueue.then(callback);
  sqliteQueue = pending.catch(() => {});
  return pending;
}

function tryInitPostgres() {
  if (process.env.USE_SQLITE === 'true') return null;
  const isSsl = process.env.PGSSL === 'true' || (process.env.DATABASE_URL && process.env.DATABASE_URL.includes('sslmode=require'));
  const config = process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: isSsl ? { rejectUnauthorized: false } : false,
        max: Number(process.env.PGMAX || 20),
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 3000,
      }
    : {
        host: process.env.PGHOST || '127.0.0.1',
        port: Number(process.env.PGPORT || 5432),
        database: process.env.PGDATABASE || 'appdnt',
        user: process.env.PGUSER || 'postgres',
        password: process.env.PGPASSWORD || 'postgres',
        ssl: isSsl ? { rejectUnauthorized: false } : false,
        max: Number(process.env.PGMAX || 20),
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 3000,
      };

  return new Pool(config);
}

const testPool = tryInitPostgres();
if (testPool) {
  try {
    const client = await testPool.connect();
    client.release();
    pool = testPool;
    isPg = true;
    console.log('[Database] Connected successfully to PostgreSQL.');
  } catch (err) {
    await testPool.end();
    if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL || process.env.PGHOST || process.env.USE_SQLITE === 'false') {
      throw new Error(`PostgreSQL không sẵn sàng (${err.code || 'CONNECTION_FAILED'}). Dừng khởi động để tránh ghi nhầm sổ vào SQLite.`);
    }
    console.warn(`[Database] PostgreSQL not available (${err.code || 'CONNECTION_FAILED'}). Falling back to SQLite at ${DB_PATH}`);
    pool = null;
    isPg = false;
  }
}

if (!isPg) {
  sqliteDb = new DatabaseSync(DB_PATH);
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  console.log(`[Database] Using SQLite storage: ${DB_PATH}`);
}

export { pool };

function getClient() {
  const store = asyncLocalStorage.getStore();
  return store?.client || pool;
}

export function convertSql(sql) {
  let index = 1;
  let inString = false;
  let stringChar = '';
  let result = '';
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    if (!inString && (char === "'" || char === '"')) {
      inString = true;
      stringChar = char;
      result += char;
    } else if (inString && char === stringChar) {
      if (sql[i + 1] === stringChar) {
        result += char + sql[i + 1];
        i++;
      } else {
        inString = false;
        result += char;
      }
    } else if (!inString && char === '?') {
      result += `$${index++}`;
    } else {
      result += char;
    }
  }
  return result
    .replace(/COLLATE\s+NOCASE/gi, '')
    .replace(/json_extract\s*\(\s*([a-zA-Z0-9_]+)\s*,\s*'\$\.([^']+)'\s*\)/gi, (_m, col, pathStr) => {
      if (!pathStr.includes('.')) return `(${col}::jsonb->>'${pathStr}')`;
      const parts = pathStr.split('.').map((p) => p.trim()).filter(Boolean);
      return `(${col}::jsonb#>>'{${parts.join(',')}}')`;
    });
}

export async function query(sql, params = []) {
  if (isPg) {
    const runner = getClient();
    const converted = convertSql(sql);
    return await runner.query(converted, params);
  }
  return withSqliteConnection(() => {
    const info = sqliteDb.prepare(sql).run(...params);
    return { rowCount: Number(info.changes || 0), rows: [] };
  });
}

export async function queryOne(sql, params = []) {
  if (isPg) {
    const runner = getClient();
    const converted = convertSql(sql);
    const result = await runner.query(converted, params);
    return result.rows[0] || null;
  }
  return withSqliteConnection(() => sqliteDb.prepare(sql).get(...params) || null);
}

export async function queryAll(sql, params = []) {
  if (isPg) {
    const runner = getClient();
    const converted = convertSql(sql);
    const result = await runner.query(converted, params);
    return result.rows;
  }
  return withSqliteConnection(() => sqliteDb.prepare(sql).all(...params));
}

export async function exec(sql) {
  if (isPg) {
    const runner = getClient();
    return await runner.query(sql);
  }
  return withSqliteConnection(() => sqliteDb.exec(sql));
}

export function prepare(sql) {
  return {
    get: async (...params) => {
      const flattened = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
      return await queryOne(sql, flattened);
    },
    all: async (...params) => {
      const flattened = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
      return await queryAll(sql, flattened);
    },
    run: async (...params) => {
      const flattened = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
      const res = await query(sql, flattened);
      return { changes: res.rowCount, rowCount: res.rowCount };
    },
  };
}

const quoteIdent = (name) => `"${String(name).replace(/"/g, '""')}"`;

function sortTablesByForeignKeys(tableNames, edges) {
  const allowed = new Set(tableNames);
  const deps = new Map(tableNames.map((name) => [name, new Set()]));
  const dependents = new Map(tableNames.map((name) => [name, new Set()]));
  for (const { child, parent } of edges) {
    if (!allowed.has(child) || !allowed.has(parent) || child === parent) continue;
    deps.get(child).add(parent);
    dependents.get(parent).add(child);
  }
  const ready = tableNames.filter((name) => deps.get(name).size === 0).sort();
  const ordered = [];
  while (ready.length) {
    const current = ready.shift();
    ordered.push(current);
    for (const child of [...dependents.get(current)].sort()) {
      deps.get(child).delete(current);
      if (deps.get(child).size === 0) ready.push(child);
    }
    ready.sort();
  }
  for (const name of tableNames) if (!ordered.includes(name)) ordered.push(name);
  return ordered;
}

function orderSelfReferencingRows(rows, selfEdges) {
  if (!selfEdges.length || rows.length <= 1) return rows;
  const edge = selfEdges[0];
  const byKey = new Map();
  for (const row of rows) {
    const key = row[edge.parentColumn];
    if (key !== null && key !== undefined) byKey.set(String(key), row);
  }
  const placed = new Set();
  const ordered = [];
  const visit = (row, trail = new Set()) => {
    const id = row[edge.parentColumn];
    const idKey = id === null || id === undefined ? null : String(id);
    if (idKey !== null && placed.has(idKey)) return;
    const parentVal = row[edge.childColumn];
    const parentKey = parentVal === null || parentVal === undefined ? null : String(parentVal);
    if (parentKey !== null && parentKey !== idKey && byKey.has(parentKey) && !placed.has(parentKey) && !trail.has(parentKey)) {
      if (idKey !== null) trail.add(idKey);
      visit(byKey.get(parentKey), trail);
    }
    if (idKey !== null) placed.add(idKey);
    ordered.push(row);
  };
  for (const row of rows) visit(row);
  return ordered;
}

export async function backupTo(destination) {
  if (isPg) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const tableResult = await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY table_name"
      );
      const tables = {};
      for (const { table_name: tableName } of tableResult.rows) {
        const colResult = await client.query(
          'SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position',
          [tableName]
        );
        const columns = colResult.rows.map((row) => row.column_name);
        const dataResult = await client.query(`SELECT ${columns.map(quoteIdent).join(', ')} FROM ${quoteIdent(tableName)}`);
        tables[tableName] = { columns, rows: dataResult.rows };
      }
      await client.query('COMMIT');
      const snapshot = {
        format: 'KIYOVN_PG_SNAPSHOT_V1',
        version: 1,
        exportedAt: new Date().toISOString(),
        tables,
      };
      await fs.promises.writeFile(destination, JSON.stringify(snapshot), { encoding: 'utf8', mode: 0o600 });
      return;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* ignore rollback errors */ }
      throw error;
    } finally {
      client.release();
    }
  }
  return withSqliteConnection(() => backup(sqliteDb, destination));
}

/**
 * Thay toàn bộ dữ liệu bằng một bản chụp đã được kiểm tra, trong một giao dịch duy nhất (hỗ trợ cả SQLite và PostgreSQL).
 * Mọi truy vấn khác phải chờ nên không ai thấy trạng thái nửa chừng. Bảng trong keepTables giữ nguyên (nhật ký kiểm toán),
 * các dòng trong keepRows được lấy ra trước và ghi lại sau nếu chủ sở hữu còn tồn tại (giữ phiên của người đang khôi phục).
 * beforeCommit chạy khi dữ liệu mới đã vào nhưng chưa chốt; ném lỗi ở đó thì mọi thứ được hoàn lại.
 */
export async function restoreFromSnapshot(snapshotPath, { keepTables = [], keepRows = [], beforeCommit } = {}) {
  if (isPg) {
    const raw = await fs.promises.readFile(snapshotPath, 'utf8');
    let snapshot;
    try {
      snapshot = JSON.parse(raw);
    } catch {
      throw new Error('Tệp bản chụp PostgreSQL không hợp lệ.');
    }
    if (!snapshot || snapshot.format !== 'KIYOVN_PG_SNAPSHOT_V1' || !snapshot.tables || typeof snapshot.tables !== 'object') {
      throw new Error('Định dạng bản chụp PostgreSQL không hợp lệ.');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const liveTableRes = await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY table_name"
      );
      const liveTables = liveTableRes.rows.map((row) => row.table_name);
      const liveTableSet = new Set(liveTables);
      const snapshotTableNames = Object.keys(snapshot.tables);
      const unknown = snapshotTableNames.filter((name) => !liveTableSet.has(name));
      if (unknown.length) throw new Error(`Bản sao lưu có bảng mà phiên bản hiện tại không có: ${unknown.join(', ')}.`);

      const colRes = await client.query(
        'SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema() ORDER BY table_name, ordinal_position'
      );
      const liveColumnsByTable = new Map();
      for (const row of colRes.rows) {
        if (!liveColumnsByTable.has(row.table_name)) liveColumnsByTable.set(row.table_name, []);
        liveColumnsByTable.get(row.table_name).push(row.column_name);
      }

      const fkRes = await client.query(`
        SELECT
          child_tbl.relname AS child_table,
          child_col.attname AS child_column,
          parent_tbl.relname AS parent_table,
          parent_col.attname AS parent_column
        FROM pg_constraint con
        JOIN pg_class child_tbl ON child_tbl.oid = con.conrelid
        JOIN pg_namespace child_ns ON child_ns.oid = child_tbl.relnamespace
        JOIN pg_class parent_tbl ON parent_tbl.oid = con.confrelid
        JOIN LATERAL unnest(con.conkey, con.confkey) AS cols(child_attnum, parent_attnum) ON true
        JOIN pg_attribute child_col ON child_col.attrelid = con.conrelid AND child_col.attnum = cols.child_attnum
        JOIN pg_attribute parent_col ON parent_col.attrelid = con.confrelid AND parent_col.attnum = cols.parent_attnum
        WHERE con.contype = 'f' AND child_ns.nspname = current_schema()
      `);
      const edges = fkRes.rows.map((row) => ({ child: row.child_table, parent: row.parent_table }));
      const selfEdgesByTable = new Map();
      for (const row of fkRes.rows) {
        if (row.child_table !== row.parent_table) continue;
        if (!selfEdgesByTable.has(row.child_table)) selfEdgesByTable.set(row.child_table, []);
        selfEdgesByTable.get(row.child_table).push({ childColumn: row.child_column, parentColumn: row.parent_column });
      }

      const restoring = sortTablesByForeignKeys(
        liveTables.filter((name) => !keepTables.includes(name)),
        edges
      );

      const preserved = [];
      for (const spec of keepRows) {
        const whereSql = convertSql(spec.where);
        const rowsRes = await client.query(`SELECT * FROM ${quoteIdent(spec.table)} WHERE ${whereSql}`, spec.params || []);
        preserved.push({ spec, rows: rowsRes.rows });
      }

      let savedAuditActors = [];
      if (keepTables.includes('audit_events') && liveTableSet.has('audit_events')) {
        const auditRes = await client.query('SELECT id, actor_id, details_json FROM "audit_events" WHERE actor_id IS NOT NULL');
        savedAuditActors = auditRes.rows;
        if (savedAuditActors.length) {
          await client.query('UPDATE "audit_events" SET actor_id = NULL WHERE actor_id IS NOT NULL');
        }
      }

      for (const table of [...restoring].reverse()) {
        await client.query(`DELETE FROM ${quoteIdent(table)}`);
      }

      const restored = {};
      for (const table of restoring) {
        const entry = snapshot.tables[table];
        if (!entry || !Array.isArray(entry.rows) || entry.rows.length === 0) {
          restored[table] = 0;
          continue;
        }
        const snapshotCols = new Set(Array.isArray(entry.columns) ? entry.columns : Object.keys(entry.rows[0] || {}));
        const common = (liveColumnsByTable.get(table) || []).filter((name) => snapshotCols.has(name));
        if (!common.length) {
          restored[table] = 0;
          continue;
        }
        const rowsToInsert = orderSelfReferencingRows(entry.rows, selfEdgesByTable.get(table) || []);
        const maxRowsPerBatch = Math.max(1, Math.min(200, Math.floor(60000 / common.length)));
        const colList = common.map(quoteIdent).join(', ');
        let inserted = 0;
        for (let offset = 0; offset < rowsToInsert.length; offset += maxRowsPerBatch) {
          const batch = rowsToInsert.slice(offset, offset + maxRowsPerBatch);
          const params = [];
          const placeholders = batch.map((row) => {
            const slots = common.map((col) => {
              params.push(row[col] === undefined ? null : row[col]);
              return `$${params.length}`;
            });
            return `(${slots.join(', ')})`;
          });
          const res = await client.query(`INSERT INTO ${quoteIdent(table)} (${colList}) VALUES ${placeholders.join(', ')}`, params);
          inserted += Number(res.rowCount || 0);
        }
        restored[table] = inserted;
      }

      for (const { spec, rows } of preserved) {
        for (const row of rows) {
          if (spec.requires) {
            const existsRes = await client.query(
              `SELECT 1 FROM ${quoteIdent(spec.requires.table)} WHERE ${quoteIdent(spec.requires.column)} = $1`,
              [row[spec.requires.ownerColumn]]
            );
            if (!existsRes.rows.length) continue;
          }
          const names = Object.keys(row);
          const placeholders = names.map((_, idx) => `$${idx + 1}`).join(', ');
          await client.query(
            `INSERT INTO ${quoteIdent(spec.table)} (${names.map(quoteIdent).join(', ')}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
            names.map((name) => row[name])
          );
        }
      }

      if (savedAuditActors.length) {
        const survivingUsersRes = await client.query('SELECT id FROM "users"');
        const survivingUsers = new Set(survivingUsersRes.rows.map((row) => row.id));
        for (const item of savedAuditActors) {
          if (survivingUsers.has(item.actor_id)) {
            await client.query('UPDATE "audit_events" SET actor_id = $1 WHERE id = $2', [item.actor_id, item.id]);
          } else {
            let parsedDetails = {};
            try {
              parsedDetails = item.details_json ? JSON.parse(item.details_json) : {};
              if (!parsedDetails || typeof parsedDetails !== 'object' || Array.isArray(parsedDetails)) parsedDetails = {};
            } catch {
              parsedDetails = {};
            }
            parsedDetails.actorId = item.actor_id;
            await client.query('UPDATE "audit_events" SET details_json = $1 WHERE id = $2', [JSON.stringify(parsedDetails), item.id]);
          }
        }
      }

      if (beforeCommit) await beforeCommit(restored);
      await client.query('COMMIT');
      return restored;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* ignore rollback errors */ }
      throw error;
    } finally {
      client.release();
    }
  }
  const quote = (name) => '"' + String(name).replace(/"/g, '""') + '"';
  return withSqliteConnection(async () => {
    // Tắt kiểm tra khóa ngoại trong lúc thay dữ liệu để xóa không kéo theo cascade vào bảng đã nạp; kiểm tra lại trước khi chốt.
    sqliteDb.exec('PRAGMA foreign_keys = OFF;');
    sqliteDb.prepare('ATTACH DATABASE ? AS snapshot').run(snapshotPath);
    try {
      const tables = (schema) => sqliteDb.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all().map((row) => row.name);
      const columns = (schema, table) => sqliteDb.prepare(`PRAGMA ${schema}.table_info(${quote(table)})`).all().map((row) => row.name);
      const liveTables = tables('main');
      const snapshotTables = new Set(tables('snapshot'));
      const unknown = [...snapshotTables].filter((name) => !liveTables.includes(name));
      if (unknown.length) throw new Error(`Bản sao lưu có bảng mà phiên bản hiện tại không có: ${unknown.join(', ')}.`);
      const restoring = liveTables.filter((name) => !keepTables.includes(name));
      const preserved = keepRows.map((spec) => ({ spec, rows: sqliteDb.prepare(`SELECT * FROM main.${quote(spec.table)} WHERE ${spec.where}`).all(...(spec.params || [])) }));
      sqliteDb.exec('BEGIN IMMEDIATE;');
      try {
        for (const table of restoring) sqliteDb.exec(`DELETE FROM main.${quote(table)}`);
        const restored = {};
        for (const table of restoring) {
          if (!snapshotTables.has(table)) { restored[table] = 0; continue; }
          const snapshotColumns = new Set(columns('snapshot', table));
          const common = columns('main', table).filter((name) => snapshotColumns.has(name)).map(quote).join(', ');
          const info = sqliteDb.prepare(`INSERT INTO main.${quote(table)} (${common}) SELECT ${common} FROM snapshot.${quote(table)}`).run();
          restored[table] = Number(info.changes);
        }
        for (const { spec, rows } of preserved) {
          for (const row of rows) {
            if (spec.requires && !sqliteDb.prepare(`SELECT 1 FROM main.${quote(spec.requires.table)} WHERE ${quote(spec.requires.column)} = ?`).get(row[spec.requires.ownerColumn])) continue;
            const names = Object.keys(row);
            sqliteDb.prepare(`INSERT OR IGNORE INTO main.${quote(spec.table)} (${names.map(quote).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...names.map((name) => row[name]));
          }
        }
        // Bảng được giữ nguyên có thể trỏ tới người dùng không còn trong bản khôi phục: giữ dấu vết nhưng bỏ liên kết.
        if (keepTables.includes('audit_events')) {
          sqliteDb.exec("UPDATE main.audit_events SET details_json = json_set(details_json, '$.actorId', actor_id), actor_id = NULL WHERE actor_id IS NOT NULL AND actor_id NOT IN (SELECT id FROM main.users)");
        }
        const violations = sqliteDb.prepare('PRAGMA main.foreign_key_check').all().filter((row) => !keepTables.includes(row.table));
        if (violations.length) throw new Error(`Dữ liệu khôi phục vi phạm ${violations.length} ràng buộc liên kết ở bảng ${[...new Set(violations.map((row) => row.table))].join(', ')}.`);
        if (beforeCommit) await beforeCommit(restored);
        sqliteDb.exec('COMMIT;');
        return restored;
      } catch (error) {
        sqliteDb.exec('ROLLBACK;');
        throw error;
      }
    } finally {
      try { sqliteDb.exec('DETACH DATABASE snapshot;'); } catch { /* đã tách */ }
      sqliteDb.exec('PRAGMA foreign_keys = ON;');
    }
  });
}

export async function transaction(callback) {
  if (isPg) {
    const existingStore = asyncLocalStorage.getStore();
    if (existingStore?.client) {
      return await callback();
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await asyncLocalStorage.run({ client }, async () => {
        return await callback();
      });
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // ignore rollback errors
      }
      throw error;
    } finally {
      client.release();
    }
  } else {
    if (asyncLocalStorage.getStore()?.sqliteTransaction) return callback();
    return withSqliteConnection(() => asyncLocalStorage.run({ sqliteTransaction: true }, async () => {
      sqliteDb.exec('BEGIN TRANSACTION;');
      try {
        const result = await callback();
        sqliteDb.exec('COMMIT;');
        return result;
      } catch (err) {
        sqliteDb.exec('ROLLBACK;');
        throw err;
      }
    }));
  }
}

export async function close() {
  if (pool) await pool.end().catch(() => {});
  if (sqliteDb) await withSqliteConnection(() => sqliteDb.close());
}

export async function initDatabaseSchema() {
  await exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      employee_code TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'USER')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS users_email_lower_idx ON users(LOWER(email));
    CREATE INDEX IF NOT EXISTS users_code_lower_idx ON users(LOWER(employee_code));

    CREATE TABLE IF NOT EXISTS google_login_aliases (
      email TEXT PRIMARY KEY CHECK (email = LOWER(TRIM(email))),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      google_subject TEXT UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS google_alias_user_idx ON google_login_aliases(user_id);

    CREATE TABLE IF NOT EXISTS file_nodes (
      id TEXT PRIMARY KEY,
      parent_id TEXT REFERENCES file_nodes(id) ON DELETE RESTRICT,
      employee_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
      owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      node_type TEXT NOT NULL CHECK (node_type IN ('dir', 'file')),
      mime_type TEXT NOT NULL DEFAULT '',
      size BIGINT NOT NULL DEFAULT 0 CHECK (size >= 0),
      storage_key TEXT UNIQUE,
      origin_module TEXT NOT NULL DEFAULT 'files',
      is_hidden INTEGER NOT NULL DEFAULT 0 CHECK (is_hidden IN (0, 1)),
      is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
      is_protected INTEGER NOT NULL DEFAULT 0 CHECK (is_protected IN (0, 1)),
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS file_nodes_parent_name_idx
      ON file_nodes(parent_id, LOWER(name)) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS file_nodes_parent_idx ON file_nodes(parent_id, deleted_at, name);
    CREATE INDEX IF NOT EXISTS file_nodes_employee_idx ON file_nodes(employee_id, deleted_at, created_at DESC);

    CREATE TABLE IF NOT EXISTS file_shares (
      id TEXT PRIMARY KEY,
      file_id TEXT NOT NULL REFERENCES file_nodes(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS file_shares_file_idx ON file_shares(file_id);
    CREATE INDEX IF NOT EXISTS file_shares_token_idx ON file_shares(token);

    CREATE TABLE IF NOT EXISTS finance_cash_transactions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      transaction_type TEXT NOT NULL CHECK (transaction_type IN ('Thu', 'Chi')),
      source TEXT NOT NULL CHECK (source IN ('bank', 'petty')),
      category TEXT NOT NULL,
      amount BIGINT NOT NULL CHECK (amount > 0),
      transaction_date TEXT NOT NULL,
      counterparty TEXT NOT NULL,
      account_name TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Đã hoàn thành', 'Chờ duyệt', 'Đã hủy')),
      note TEXT NOT NULL DEFAULT '',
      journal_lines_json TEXT NOT NULL DEFAULT '[]',
      attachments_json TEXT NOT NULL DEFAULT '[]',
      voucher_date TEXT,
      currency TEXT NOT NULL DEFAULT 'VND',
      reference TEXT NOT NULL DEFAULT '',
      staff_employee_code TEXT NOT NULL DEFAULT '',
      payer_name TEXT NOT NULL DEFAULT '',
      counterparty_address TEXT NOT NULL DEFAULT '',
      attachment_count INTEGER NOT NULL DEFAULT 0,
      source_document TEXT NOT NULL DEFAULT '',
      department TEXT,
      employee_code TEXT,
      employee_id TEXT,
      staff_employee_id TEXT,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_cash_transactions_date_idx ON finance_cash_transactions(transaction_date DESC, created_at DESC);
    CREATE INDEX IF NOT EXISTS finance_cash_transactions_source_idx ON finance_cash_transactions(source, transaction_type, status);
    CREATE INDEX IF NOT EXISTS finance_cash_transactions_source_doc_idx ON finance_cash_transactions(source_document);
    CREATE INDEX IF NOT EXISTS finance_cash_transactions_code_idx ON finance_cash_transactions(LOWER(code));

    CREATE TABLE IF NOT EXISTS finance_cash_categories (
      id TEXT PRIMARY KEY,
      transaction_type TEXT NOT NULL CHECK (transaction_type IN ('Thu', 'Chi')),
      name TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      UNIQUE(transaction_type, name)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS finance_cash_categories_name_lower_idx
      ON finance_cash_categories(transaction_type, LOWER(name));

    CREATE TABLE IF NOT EXISTS finance_documents (
      id TEXT PRIMARY KEY,
      document_type TEXT NOT NULL CHECK (document_type IN ('sale', 'purchase', 'invoice')),
      code TEXT NOT NULL UNIQUE,
      subtype TEXT NOT NULL,
      partner_name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      amount BIGINT NOT NULL CHECK (amount > 0),
      paid_amount BIGINT NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
      document_date TEXT NOT NULL,
      due_date TEXT,
      status TEXT NOT NULL,
      tax_code TEXT NOT NULL DEFAULT '',
      vat_rate INTEGER NOT NULL DEFAULT 0,
      vat_amount BIGINT NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_documents_type_idx ON finance_documents(document_type, subtype, document_date DESC);
    CREATE INDEX IF NOT EXISTS finance_documents_partner_idx ON finance_documents(LOWER(partner_name));
    CREATE INDEX IF NOT EXISTS finance_documents_code_idx ON finance_documents(LOWER(code));

    CREATE TABLE IF NOT EXISTS finance_bank_accounts (
      id TEXT PRIMARY KEY,
      bank_name TEXT NOT NULL,
      account_number TEXT NOT NULL UNIQUE,
      account_holder TEXT NOT NULL,
      branch TEXT NOT NULL DEFAULT '',
      bank_code TEXT NOT NULL DEFAULT '',
      legal_entity TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'VND',
      ledger_account_code TEXT NOT NULL DEFAULT '',
      opened_at TEXT NOT NULL DEFAULT '',
      closed_at TEXT NOT NULL DEFAULT '',
      manager TEXT NOT NULL DEFAULT '',
      owning_unit TEXT NOT NULL DEFAULT '',
      provider TEXT NOT NULL DEFAULT 'manual',
      managers_json TEXT NOT NULL DEFAULT '[]',
      intermediary_config_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT NOT NULL DEFAULT '',
      opening_balance BIGINT NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
      status TEXT NOT NULL DEFAULT 'Đang hoạt động',
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_bank_accounts_bank_idx ON finance_bank_accounts(LOWER(bank_name));
    CREATE INDEX IF NOT EXISTS finance_bank_accounts_acc_idx ON finance_bank_accounts(LOWER(account_number));

    CREATE TABLE IF NOT EXISTS crm_contacts (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      contact_type TEXT NOT NULL CHECK (contact_type IN ('customer', 'supplier', 'partner')),
      roles_json TEXT NOT NULL DEFAULT '[]',
      tax_code TEXT NOT NULL DEFAULT '',
      industry TEXT NOT NULL DEFAULT '',
      contact_person TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      bank_account TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '',
      credit_limit BIGINT NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
      total_value BIGINT NOT NULL DEFAULT 0 CHECK (total_value >= 0),
      debt_balance BIGINT NOT NULL DEFAULT 0 CHECK (debt_balance >= 0),
      tier TEXT NOT NULL DEFAULT 'Tiêu chuẩn',
      account_manager TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Đang hoạt động',
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS crm_contacts_type_idx ON crm_contacts(contact_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS crm_contacts_name_idx ON crm_contacts(LOWER(name));
    CREATE INDEX IF NOT EXISTS crm_contacts_code_idx ON crm_contacts(LOWER(code));

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      project_name TEXT NOT NULL DEFAULT '',
      assignee_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      priority TEXT NOT NULL CHECK (priority IN ('Khẩn cấp', 'Cao', 'Trung bình', 'Thấp')),
      due_date TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
      status TEXT NOT NULL DEFAULT 'Chưa bắt đầu' CHECK (status IN ('Chưa bắt đầu', 'Đang thực hiện', 'Chờ nghiệm thu', 'Hoàn thành', 'Tạm dừng')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON tasks(assignee_id, status, due_date);
    CREATE INDEX IF NOT EXISTS tasks_due_date_idx ON tasks(due_date, status);
    CREATE INDEX IF NOT EXISTS tasks_code_idx ON tasks(LOWER(code));

    CREATE TABLE IF NOT EXISTS task_due_date_history (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      previous_due_date TEXT NOT NULL,
      new_due_date TEXT NOT NULL,
      changed_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      changed_at TEXT NOT NULL,
      is_postponement INTEGER NOT NULL CHECK (is_postponement IN (0, 1))
    );
    CREATE INDEX IF NOT EXISTS task_due_date_history_task_idx ON task_due_date_history(task_id, changed_at);

    CREATE TABLE IF NOT EXISTS task_collaborators (
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      collaborator_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      added_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      added_at TEXT NOT NULL,
      PRIMARY KEY (task_id, collaborator_id)
    );
    CREATE INDEX IF NOT EXISTS task_collaborators_user_idx ON task_collaborators(collaborator_id, task_id);

    CREATE TABLE IF NOT EXISTS task_checklist_items (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      is_completed INTEGER NOT NULL DEFAULT 0 CHECK (is_completed IN (0, 1)),
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS task_checklist_items_task_idx ON task_checklist_items(task_id, sort_order);

    CREATE TABLE IF NOT EXISTS task_comments (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS task_comments_task_idx ON task_comments(task_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS task_activities (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS task_activities_task_idx ON task_activities(task_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS task_reports (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      content TEXT NOT NULL DEFAULT '',
      attachments_json TEXT NOT NULL DEFAULT '[]',
      progress INTEGER NOT NULL CHECK (progress >= 0 AND progress <= 100),
      status TEXT NOT NULL CHECK (status IN ('Chưa bắt đầu', 'Đang thực hiện', 'Chờ nghiệm thu', 'Hoàn thành', 'Tạm dừng')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS task_reports_task_idx ON task_reports(task_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS employee_proposals (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      proposal_type TEXT NOT NULL,
      estimated_amount BIGINT NOT NULL DEFAULT 0 CHECK (estimated_amount >= 0),
      content TEXT NOT NULL,
      submitter_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'Chờ duyệt' CHECK (status IN ('Chờ duyệt', 'Đã duyệt', 'Từ chối')),
      reviewer_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
      review_note TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS employee_proposals_submitter_idx ON employee_proposals(submitter_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS employee_proposals_status_idx ON employee_proposals(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS employee_proposals_code_idx ON employee_proposals(LOWER(code));

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      title TEXT NOT NULL,
      current_revision INTEGER NOT NULL DEFAULT 1,
      settings_json TEXT NOT NULL DEFAULT '{}',
      deleted_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS documents_owner_idx ON documents(owner_id, deleted_at, updated_at DESC);

    CREATE TABLE IF NOT EXISTS document_members (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'commenter', 'viewer')),
      created_at TEXT NOT NULL,
      UNIQUE(document_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS ai_provider_connections (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      auth_type TEXT NOT NULL DEFAULT 'apikey',
      name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      base_url TEXT NOT NULL DEFAULT '',
      default_model TEXT NOT NULL DEFAULT '',
      api_key_enc TEXT NOT NULL DEFAULT '',
      access_token_enc TEXT NOT NULL DEFAULT '',
      refresh_token_enc TEXT NOT NULL DEFAULT '',
      id_token_enc TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL DEFAULT '',
      provider_meta_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active',
      priority INTEGER NOT NULL DEFAULT 100,
      usage_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT NOT NULL DEFAULT '',
      last_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_provider_connections_owner_idx ON ai_provider_connections(owner_id, priority ASC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS ai_provider_connections_provider_idx ON ai_provider_connections(provider, status);

    CREATE TABLE IF NOT EXISTS ai_agent_sessions (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      connection_id TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      auto_fallback INTEGER NOT NULL DEFAULT 1,
      system_prompt TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_agent_sessions_owner_idx ON ai_agent_sessions(owner_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS ai_agent_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES ai_agent_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
      content TEXT NOT NULL DEFAULT '',
      tool_calls_json TEXT NOT NULL DEFAULT '[]',
      attachments_json TEXT NOT NULL DEFAULT '[]',
      ui_cards_json TEXT NOT NULL DEFAULT '[]',
      provider TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      tokens_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_agent_messages_session_idx ON ai_agent_messages(session_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS ai_agent_memories (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'business_rule',
      memory_key TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      confidence INTEGER NOT NULL DEFAULT 85,
      source_session_id TEXT NOT NULL DEFAULT '',
      use_count INTEGER NOT NULL DEFAULT 0,
      last_used_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_agent_memories_owner_idx ON ai_agent_memories(owner_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS ai_agent_memories_key_idx ON ai_agent_memories(owner_id, memory_key);

    CREATE TABLE IF NOT EXISTS ai_mcp_api_keys (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      scopes_json TEXT NOT NULL DEFAULT '["*"]',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_mcp_api_keys_owner_idx ON ai_mcp_api_keys(owner_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS document_members_doc_idx ON document_members(document_id);
    CREATE INDEX IF NOT EXISTS document_members_user_idx ON document_members(user_id);

    CREATE TABLE IF NOT EXISTS document_snapshots (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(document_id, revision)
    );
    CREATE INDEX IF NOT EXISTS document_snapshots_doc_idx ON document_snapshots(document_id, revision DESC);

    CREATE TABLE IF NOT EXISTS document_operations (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL,
      client_id TEXT NOT NULL,
      transaction_id TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(document_id, transaction_id)
    );
    CREATE INDEX IF NOT EXISTS document_operations_doc_idx ON document_operations(document_id, revision ASC);

    CREATE TABLE IF NOT EXISTS document_comments (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      anchor_data TEXT NOT NULL,
      body TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS document_comments_doc_idx ON document_comments(document_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS employee_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      phone TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      position TEXT NOT NULL DEFAULT '',
      employment_status TEXT NOT NULL DEFAULT 'Chính thức',
      join_date TEXT NOT NULL DEFAULT '',
      salary_base BIGINT NOT NULL DEFAULT 0,
      avatar_url TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS employee_profiles_department_idx ON employee_profiles(department, employment_status);

    CREATE TABLE IF NOT EXISTS activation_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      issued_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      first_opened_at TEXT,
      session_expires_at TEXT,
      used_at TEXT
    );
    CREATE INDEX IF NOT EXISTS activation_tokens_user_idx ON activation_tokens(user_id, issued_at DESC);

    CREATE TABLE IF NOT EXISTS system_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS kv_store (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS outbound_mail_log (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      status TEXT NOT NULL,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'system',
      link TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id, is_read, created_at DESC);

    CREATE TABLE IF NOT EXISTS system_broadcasts (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      type TEXT NOT NULL,
      target_type TEXT NOT NULL CHECK (target_type IN ('all', 'employee', 'unit')),
      target_ids_json TEXT NOT NULL DEFAULT '[]',
      target_audience TEXT NOT NULL,
      channels_json TEXT NOT NULL DEFAULT '[]',
      sender_label TEXT NOT NULL,
      created_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      status TEXT NOT NULL CHECK (status IN ('Nháp', 'Đang xử lý', 'Đã gửi', 'Gửi một phần', 'Gửi thất bại')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS system_broadcasts_created_idx ON system_broadcasts(created_at DESC, id);
    CREATE INDEX IF NOT EXISTS system_broadcasts_status_idx ON system_broadcasts(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS system_broadcast_recipients (
      id TEXT PRIMARY KEY,
      broadcast_id TEXT NOT NULL REFERENCES system_broadcasts(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      recipient_name TEXT NOT NULL,
      recipient_email TEXT NOT NULL,
      employee_code TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      in_app_status TEXT NOT NULL DEFAULT 'not_requested',
      email_status TEXT NOT NULL DEFAULT 'not_requested',
      email_error TEXT NOT NULL DEFAULT '',
      email_attempted_at TEXT,
      email_sent_at TEXT,
      notification_id TEXT REFERENCES notifications(id) ON DELETE SET NULL,
      read_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(broadcast_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS system_broadcast_recipients_broadcast_idx ON system_broadcast_recipients(broadcast_id, recipient_name);
    CREATE INDEX IF NOT EXISTS system_broadcast_recipients_user_idx ON system_broadcast_recipients(user_id, broadcast_id);

    CREATE TABLE IF NOT EXISTS contracts (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      contract_category TEXT NOT NULL DEFAULT 'labor',
      contract_template TEXT NOT NULL DEFAULT 'Hợp đồng lao động chính thức',
      party_b_type TEXT NOT NULL DEFAULT 'employee',
      party_b_name TEXT NOT NULL DEFAULT '',
      party_b_tax_code TEXT NOT NULL DEFAULT '',
      party_b_representative TEXT NOT NULL DEFAULT '',
      party_b_position TEXT NOT NULL DEFAULT '',
      party_b_id_number TEXT NOT NULL DEFAULT '',
      party_b_phone TEXT NOT NULL DEFAULT '',
      party_b_email TEXT NOT NULL DEFAULT '',
      party_b_bank TEXT NOT NULL DEFAULT '',
      party_b_address TEXT NOT NULL DEFAULT '',
      employee_code TEXT NOT NULL DEFAULT '',
      employee_name TEXT NOT NULL DEFAULT '',
      employee_id_number TEXT NOT NULL DEFAULT '',
      employee_phone TEXT NOT NULL DEFAULT '',
      employee_email TEXT NOT NULL DEFAULT '',
      employee_bank TEXT NOT NULL DEFAULT '',
      employee_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      contract_type TEXT NOT NULL DEFAULT 'Hợp đồng lao động chính thức',
      position TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      job_level TEXT NOT NULL DEFAULT '',
      work_location TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL DEFAULT '',
      end_date TEXT NOT NULL DEFAULT '',
      probation_months INTEGER NOT NULL DEFAULT 0,
      probation_days INTEGER NOT NULL DEFAULT 0,
      probation_category TEXT NOT NULL DEFAULT '',
      probation_salary BIGINT NOT NULL DEFAULT 0,
      contract_value BIGINT NOT NULL DEFAULT 0,
      salary BIGINT NOT NULL DEFAULT 0,
      allowance BIGINT NOT NULL DEFAULT 0,
      stock_shares_percent TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT '',
      payment_day INTEGER NOT NULL DEFAULT 5,
      working_hours TEXT NOT NULL DEFAULT '',
      annual_leave_days INTEGER NOT NULL DEFAULT 12,
      insurance_type TEXT NOT NULL DEFAULT '',
      nda_clause INTEGER NOT NULL DEFAULT 1,
      non_compete_clause INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Chờ ký',
      employee_sign_status TEXT NOT NULL DEFAULT 'Chưa ký',
      employee_sign_date TEXT,
      employee_sign_method TEXT,
      employee_cert_name TEXT,
      employee_signed_file_name TEXT,
      company_sign_status TEXT NOT NULL DEFAULT 'Chưa ký',
      company_sign_date TEXT,
      company_sign_method TEXT,
      company_cert_name TEXT,
      company_signed_file_name TEXT,
      signer_name TEXT NOT NULL DEFAULT '',
      signer_position TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      custom_field_values_json TEXT NOT NULL DEFAULT '{}',
      file_node_id TEXT REFERENCES file_nodes(id) ON DELETE SET NULL,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS contracts_code_idx ON contracts(LOWER(code));
    CREATE INDEX IF NOT EXISTS contracts_employee_code_idx ON contracts(LOWER(employee_code));
    CREATE INDEX IF NOT EXISTS contracts_employee_user_id_idx ON contracts(employee_user_id);
    CREATE INDEX IF NOT EXISTS contracts_status_idx ON contracts(status);

    CREATE TABLE IF NOT EXISTS collection_records (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      record_key TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(scope, record_key, owner_id)
    );
    CREATE INDEX IF NOT EXISTS collection_records_scope_idx
      ON collection_records(scope, updated_at DESC, record_key);
    CREATE INDEX IF NOT EXISTS collection_records_owner_idx
      ON collection_records(owner_id, scope, updated_at DESC);

    CREATE TABLE IF NOT EXISTS trash_items (
      id TEXT PRIMARY KEY,
      original_id TEXT NOT NULL,
      scope TEXT NOT NULL,
      record_key TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      deleted_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS trash_items_deleted_idx ON trash_items(deleted_at DESC, scope, record_key);
    CREATE INDEX IF NOT EXISTS trash_items_owner_idx ON trash_items(owner_id, deleted_at DESC);

    CREATE TABLE IF NOT EXISTS audit_events (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource_scope TEXT NOT NULL,
      resource_id TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS audit_events_created_idx ON audit_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS audit_events_actor_idx ON audit_events(actor_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS tax_hub_apps (
      id TEXT PRIMARY KEY,
      app_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      api_key_hash TEXT NOT NULL,
      api_key_prefix TEXT NOT NULL DEFAULT '',
      scopes_json TEXT NOT NULL DEFAULT '[]',
      webhook_url TEXT NOT NULL DEFAULT '',
      webhook_secret_enc TEXT NOT NULL DEFAULT '',
      default_service_code TEXT NOT NULL DEFAULT 'HOSTING_SERVER',
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      last_used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tax_hub_apps_code_idx ON tax_hub_apps(LOWER(app_code));

    CREATE TABLE IF NOT EXISTS tax_hub_events (
      id TEXT PRIMARY KEY,
      app_code TEXT NOT NULL,
      external_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      event_type TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      service_code TEXT NOT NULL DEFAULT 'HOSTING_SERVER',
      payment_channel TEXT NOT NULL DEFAULT 'sepay',
      payment_code TEXT NOT NULL DEFAULT '',
      gateway_tx_id TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'VND',
      gross_amount BIGINT NOT NULL DEFAULT 0,
      subtotal_amount BIGINT NOT NULL DEFAULT 0,
      vat_rate INTEGER NOT NULL DEFAULT 0,
      vat_amount BIGINT NOT NULL DEFAULT 0,
      gateway_fee BIGINT NOT NULL DEFAULT 0,
      net_proceeds BIGINT NOT NULL DEFAULT 0,
      marketplace_category TEXT NOT NULL DEFAULT '',
      marketplace_vat_withheld BIGINT NOT NULL DEFAULT 0,
      marketplace_pit_withheld BIGINT NOT NULL DEFAULT 0,
      seller_net_amount BIGINT NOT NULL DEFAULT 0,
      buyer_json TEXT NOT NULL DEFAULT '{}',
      seller_json TEXT NOT NULL DEFAULT '{}',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      bank_tx_id TEXT,
      einvoice_id TEXT,
      reconcile_status TEXT NOT NULL DEFAULT 'unmatched',
      policy_version INTEGER NOT NULL DEFAULT 1,
      business_nature TEXT NOT NULL DEFAULT 'service_prepayment',
      customer_credit_amount BIGINT NOT NULL DEFAULT 0,
      escrow_liability_amount BIGINT NOT NULL DEFAULT 0,
      refund_amount BIGINT NOT NULL DEFAULT 0,
      platform_fee_amount BIGINT NOT NULL DEFAULT 0,
      fee_invoice_status TEXT NOT NULL DEFAULT 'not_applicable',
      fee_invoice_ref TEXT NOT NULL DEFAULT '',
      invoice_timing TEXT NOT NULL DEFAULT 'on_payment',
      journal_lines_json TEXT NOT NULL DEFAULT '[]',
      ledger_sync_status TEXT NOT NULL DEFAULT 'pending',
      ledger_entry_key TEXT NOT NULL DEFAULT '',
      tax_excluded_reason TEXT NOT NULL DEFAULT '',
      original_event_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(app_code, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS tax_hub_events_occurred_idx ON tax_hub_events(occurred_at DESC);
    CREATE INDEX IF NOT EXISTS tax_hub_events_app_ext_idx ON tax_hub_events(app_code, external_id);
    CREATE INDEX IF NOT EXISTS tax_hub_events_payment_code_idx ON tax_hub_events(payment_code);
    CREATE INDEX IF NOT EXISTS tax_hub_events_reconcile_idx ON tax_hub_events(reconcile_status, occurred_at DESC);

    CREATE TABLE IF NOT EXISTS tax_hub_intermediary_settlement_allocations (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      settlement_bank_tx_id TEXT,
      settlement_event_id TEXT,
      receivable_event_id TEXT NOT NULL,
      allocated_amount BIGINT NOT NULL CHECK (allocated_amount > 0),
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tax_hub_is_alloc_bank_idx ON tax_hub_intermediary_settlement_allocations(settlement_bank_tx_id);
    CREATE INDEX IF NOT EXISTS tax_hub_is_alloc_recv_idx ON tax_hub_intermediary_settlement_allocations(receivable_event_id);
    CREATE INDEX IF NOT EXISTS tax_hub_is_alloc_ev_idx ON tax_hub_intermediary_settlement_allocations(settlement_event_id);

    CREATE TABLE IF NOT EXISTS tax_hub_intermediary_statements (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      request_id TEXT NOT NULL,
      serial TEXT NOT NULL DEFAULT '',
      telco TEXT NOT NULL DEFAULT '',
      declared_amount BIGINT NOT NULL DEFAULT 0,
      actual_amount BIGINT NOT NULL DEFAULT 0,
      fee_percent REAL NOT NULL DEFAULT 0,
      penalty_percent REAL NOT NULL DEFAULT 0,
      fee_amount BIGINT NOT NULL DEFAULT 0,
      net_amount BIGINT NOT NULL DEFAULT 0,
      status_code TEXT NOT NULL DEFAULT '1',
      occurred_at TEXT NOT NULL DEFAULT '',
      matched_event_id TEXT,
      fee_document_id TEXT,
      raw_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(provider, request_id)
    );
    CREATE INDEX IF NOT EXISTS tax_hub_intermediary_stmt_provider_idx ON tax_hub_intermediary_statements(provider, status_code);
    CREATE INDEX IF NOT EXISTS tax_hub_intermediary_stmt_event_idx ON tax_hub_intermediary_statements(matched_event_id);

    CREATE TABLE IF NOT EXISTS tax_hub_bank_transactions (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      provider_tx_id TEXT NOT NULL,
      bank_account_id TEXT NOT NULL DEFAULT '',
      bank_brand TEXT NOT NULL DEFAULT '',
      account_number TEXT NOT NULL DEFAULT '',
      transaction_date TEXT NOT NULL,
      transfer_type TEXT NOT NULL CHECK (transfer_type IN ('in', 'out')),
      amount BIGINT NOT NULL DEFAULT 0,
      reference_code TEXT NOT NULL DEFAULT '',
      payment_code TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      probable_app TEXT NOT NULL DEFAULT '',
      matched_event_id TEXT,
      reconcile_status TEXT NOT NULL DEFAULT 'unmatched',
      flags_json TEXT NOT NULL DEFAULT '[]',
      raw_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(provider, provider_tx_id)
    );
    CREATE INDEX IF NOT EXISTS tax_hub_bank_tx_date_idx ON tax_hub_bank_transactions(transaction_date DESC);
    CREATE INDEX IF NOT EXISTS tax_hub_bank_tx_code_idx ON tax_hub_bank_transactions(payment_code);
    CREATE INDEX IF NOT EXISTS tax_hub_bank_tx_reconcile_idx ON tax_hub_bank_transactions(reconcile_status, transaction_date DESC);
    CREATE INDEX IF NOT EXISTS tax_hub_bank_tx_acc_num_idx ON tax_hub_bank_transactions(account_number, transaction_date DESC);

    CREATE TABLE IF NOT EXISTS tax_hub_einvoices (
      id TEXT PRIMARY KEY,
      event_id TEXT,
      app_code TEXT NOT NULL DEFAULT '',
      external_id TEXT NOT NULL DEFAULT '',
      reference_code TEXT NOT NULL UNIQUE,
      provider TEXT NOT NULL DEFAULT 'sepay',
      environment TEXT NOT NULL DEFAULT 'sandbox',
      provider_account_id TEXT NOT NULL DEFAULT '',
      template_code TEXT NOT NULL DEFAULT '1',
      invoice_series TEXT NOT NULL DEFAULT 'C26M',
      invoice_number TEXT NOT NULL DEFAULT '',
      cqt_code TEXT NOT NULL DEFAULT '',
      issued_date TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT 'VND',
      subtotal_amount BIGINT NOT NULL DEFAULT 0,
      vat_rate INTEGER NOT NULL DEFAULT 8,
      vat_amount BIGINT NOT NULL DEFAULT 0,
      total_amount BIGINT NOT NULL DEFAULT 0,
      buyer_json TEXT NOT NULL DEFAULT '{}',
      items_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'draft',
      tracking_code TEXT NOT NULL DEFAULT '',
      pdf_url TEXT NOT NULL DEFAULT '',
      xml_url TEXT NOT NULL DEFAULT '',
      parent_einvoice_id TEXT,
      adjustment_type TEXT NOT NULL DEFAULT '',
      last_error TEXT NOT NULL DEFAULT '',
      provider_response_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tax_hub_einvoices_status_idx ON tax_hub_einvoices(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS tax_hub_einvoices_app_ext_idx ON tax_hub_einvoices(app_code, external_id);
    CREATE INDEX IF NOT EXISTS tax_hub_einvoices_event_idx ON tax_hub_einvoices(event_id);

    CREATE TABLE IF NOT EXISTS finance_input_einvoices (
      id TEXT PRIMARY KEY,
      dedup_key TEXT NOT NULL UNIQUE,
      template_code TEXT NOT NULL DEFAULT '1',
      invoice_series TEXT NOT NULL DEFAULT '',
      invoice_number TEXT NOT NULL DEFAULT '',
      invoice_date TEXT NOT NULL DEFAULT '',
      cqt_code TEXT NOT NULL DEFAULT '',
      lookup_code TEXT NOT NULL DEFAULT '',
      seller_tax_code TEXT NOT NULL DEFAULT '',
      seller_name TEXT NOT NULL DEFAULT '',
      seller_address TEXT NOT NULL DEFAULT '',
      buyer_tax_code TEXT NOT NULL DEFAULT '',
      buyer_name TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'CK',
      currency TEXT NOT NULL DEFAULT 'VND',
      subtotal_amount BIGINT NOT NULL DEFAULT 0,
      vat_rate INTEGER NOT NULL DEFAULT 10,
      vat_amount BIGINT NOT NULL DEFAULT 0,
      total_amount BIGINT NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT 'xml_upload',
      has_digital_signature INTEGER NOT NULL DEFAULT 0 CHECK (has_digital_signature IN (0, 1)),
      non_cash_required INTEGER NOT NULL DEFAULT 0 CHECK (non_cash_required IN (0, 1)),
      non_cash_compliant INTEGER NOT NULL DEFAULT 1 CHECK (non_cash_compliant IN (0, 1)),
      deductible_vat INTEGER NOT NULL DEFAULT 1 CHECK (deductible_vat IN (0, 1)),
      compliance_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'verified',
      bank_tx_id TEXT NOT NULL DEFAULT '',
      cash_transaction_id TEXT NOT NULL DEFAULT '',
      gl_entry_key TEXT NOT NULL DEFAULT '',
      expense_account TEXT NOT NULL DEFAULT '6427',
      vat_account TEXT NOT NULL DEFAULT '1331',
      payable_account TEXT NOT NULL DEFAULT '331',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_input_einvoices_date_idx ON finance_input_einvoices(invoice_date DESC);
    CREATE INDEX IF NOT EXISTS finance_input_einvoices_seller_idx ON finance_input_einvoices(seller_tax_code, invoice_date DESC);
    CREATE INDEX IF NOT EXISTS finance_input_einvoices_status_idx ON finance_input_einvoices(status, invoice_date DESC);

    CREATE TABLE IF NOT EXISTS finance_cash_web_integrations (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      website_url TEXT NOT NULL DEFAULT '',
      api_key_hash TEXT NOT NULL,
      api_key_prefix TEXT NOT NULL DEFAULT '',
      api_key_plain TEXT NOT NULL DEFAULT '',
      webhook_secret_enc TEXT NOT NULL DEFAULT '',
      pull_url TEXT NOT NULL DEFAULT '',
      pull_auth_header_enc TEXT NOT NULL DEFAULT '',
      payment_code_prefixes_json TEXT NOT NULL DEFAULT '[]',
      default_bank_account_id TEXT NOT NULL DEFAULT '',
      default_income_category TEXT NOT NULL DEFAULT 'Thu tiền gửi ngân hàng',
      default_expense_category TEXT NOT NULL DEFAULT 'Chi tiền gửi ngân hàng',
      default_income_credit_account TEXT NOT NULL DEFAULT '131',
      default_expense_debit_account TEXT NOT NULL DEFAULT '331',
      description_template TEXT NOT NULL DEFAULT '{{category}} - {{customerName}} ({{orderCode}})',
      voucher_defaults_json TEXT NOT NULL DEFAULT '{}',
      auto_post_to_cash INTEGER NOT NULL DEFAULT 0 CHECK (auto_post_to_cash IN (0, 1)),
      skip_einvoice_draft INTEGER NOT NULL DEFAULT 0 CHECK (skip_einvoice_draft IN (0, 1)),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      last_sync_at TEXT,
      last_error TEXT NOT NULL DEFAULT '',
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_cash_web_int_code_idx ON finance_cash_web_integrations(LOWER(code));
    CREATE INDEX IF NOT EXISTS finance_cash_web_int_active_idx ON finance_cash_web_integrations(is_active, updated_at DESC);

    CREATE TABLE IF NOT EXISTS finance_cash_external_transactions (
      id TEXT PRIMARY KEY,
      integration_id TEXT NOT NULL REFERENCES finance_cash_web_integrations(id) ON DELETE CASCADE,
      integration_code TEXT NOT NULL DEFAULT '',
      external_tx_id TEXT NOT NULL,
      order_code TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL DEFAULT 'in' CHECK (direction IN ('in', 'out')),
      amount BIGINT NOT NULL DEFAULT 0,
      fee_amount BIGINT NOT NULL DEFAULT 0,
      net_amount BIGINT NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'VND',
      occurred_at TEXT NOT NULL DEFAULT '',
      customer_name TEXT NOT NULL DEFAULT '',
      customer_contact TEXT NOT NULL DEFAULT '',
      service_name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      suggested_category TEXT NOT NULL DEFAULT '',
      bank_account_number TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'paid',
      reconcile_status TEXT NOT NULL DEFAULT 'unmatched',
      bank_tx_id TEXT,
      cash_transaction_id TEXT,
      raw_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(integration_id, external_tx_id)
    );
    CREATE INDEX IF NOT EXISTS finance_cash_ext_tx_int_idx ON finance_cash_external_transactions(integration_id, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS finance_cash_ext_tx_order_idx ON finance_cash_external_transactions(order_code);
    CREATE INDEX IF NOT EXISTS finance_cash_ext_tx_reconcile_idx ON finance_cash_external_transactions(reconcile_status, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS finance_cash_ext_tx_bank_idx ON finance_cash_external_transactions(bank_tx_id);

    CREATE TABLE IF NOT EXISTS finance_cash_auto_rules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      transfer_type TEXT NOT NULL DEFAULT 'in' CHECK (transfer_type IN ('in', 'out', 'all')),
      bank_account_id TEXT NOT NULL DEFAULT '',
      integration_id TEXT NOT NULL DEFAULT '',
      match_field TEXT NOT NULL DEFAULT 'content' CHECK (match_field IN ('content', 'counterparty', 'reference', 'any')),
      match_mode TEXT NOT NULL DEFAULT 'contains' CHECK (match_mode IN ('contains', 'starts_with', 'exact', 'regex')),
      keywords TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      counter_account_code TEXT NOT NULL DEFAULT '',
      counterparty_template TEXT NOT NULL DEFAULT '',
      description_template TEXT NOT NULL DEFAULT '{{category}} - {{counterparty}}',
      voucher_defaults_json TEXT NOT NULL DEFAULT '{}',
      skip_einvoice_draft INTEGER NOT NULL DEFAULT 0 CHECK (skip_einvoice_draft IN (0, 1)),
      auto_post_to_cash INTEGER NOT NULL DEFAULT 0 CHECK (auto_post_to_cash IN (0, 1)),
      priority INTEGER NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_cash_auto_rules_pri_idx ON finance_cash_auto_rules(is_active, priority ASC, created_at ASC);

    CREATE TABLE IF NOT EXISTS shop_sources (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL DEFAULT '',
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      channel_type TEXT NOT NULL DEFAULT 'web' CHECK (channel_type IN ('web', 'marketplace', 'pos', 'b2b', 'other')),
      platform TEXT NOT NULL DEFAULT '',
      default_cash_account TEXT NOT NULL DEFAULT '',
      default_bank_account_id TEXT NOT NULL DEFAULT '',
      default_revenue_account TEXT NOT NULL DEFAULT '511',
      default_receivable_account TEXT NOT NULL DEFAULT '131',
      payment_code_prefix TEXT NOT NULL DEFAULT '',
      payment_code_suffix_from INTEGER NOT NULL DEFAULT 3,
      payment_code_suffix_to INTEGER NOT NULL DEFAULT 10,
      payment_code_suffix_type TEXT NOT NULL DEFAULT 'digits',
      tax_mode TEXT NOT NULL DEFAULT 'enterprise_vat',
      allowed_user_ids_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS shop_sources_code_lower_idx ON shop_sources(LOWER(code));
    CREATE INDEX IF NOT EXISTS shop_sources_company_idx ON shop_sources(company_id, status);

    CREATE TABLE IF NOT EXISTS shop_source_products (
      id TEXT PRIMARY KEY,
      shop_id TEXT NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      unit TEXT NOT NULL DEFAULT 'Lần',
      unit_price BIGINT NOT NULL DEFAULT 0,
      vat_rate REAL NOT NULL DEFAULT 10,
      image_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      api_sku TEXT NOT NULL DEFAULT '',
      payment_code_prefix TEXT NOT NULL DEFAULT '',
      payment_code_suffix_from INTEGER NOT NULL DEFAULT 3,
      payment_code_suffix_to INTEGER NOT NULL DEFAULT 10,
      payment_code_suffix_type TEXT NOT NULL DEFAULT 'digits',
      is_default INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS shop_source_products_shop_idx ON shop_source_products(shop_id, status);
    CREATE UNIQUE INDEX IF NOT EXISTS shop_source_products_code_uniq ON shop_source_products(shop_id, LOWER(code));

    CREATE TABLE IF NOT EXISTS document_links (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL DEFAULT '',
      shop_id TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL CHECK (direction IN ('in', 'out', 'internal')),
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      link_type TEXT NOT NULL,
      allocated_amount BIGINT NOT NULL DEFAULT 0 CHECK (allocated_amount >= 0),
      currency TEXT NOT NULL DEFAULT 'VND',
      exchange_rate REAL NOT NULL DEFAULT 1,
      certainty TEXT NOT NULL DEFAULT 'confirmed' CHECK (certainty IN ('confirmed', 'suggested', 'unverified', 'superseded')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unlinked', 'superseded')),
      match_rule TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      metadata_json TEXT NOT NULL DEFAULT '{}',
      confirmed_by TEXT NOT NULL DEFAULT '',
      confirmed_at TEXT NOT NULL DEFAULT '',
      unlinked_by TEXT NOT NULL DEFAULT '',
      unlinked_at TEXT NOT NULL DEFAULT '',
      unlink_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS document_links_src_idx ON document_links(source_type, source_id, status);
    CREATE INDEX IF NOT EXISTS document_links_tgt_idx ON document_links(target_type, target_id, status);
    CREATE INDEX IF NOT EXISTS document_links_scope_idx ON document_links(company_id, shop_id, status);
    CREATE INDEX IF NOT EXISTS document_links_type_idx ON document_links(link_type, status);
    CREATE UNIQUE INDEX IF NOT EXISTS document_links_active_uniq ON document_links(source_type, source_id, target_type, target_id, link_type) WHERE status = 'active';

    CREATE TABLE IF NOT EXISTS domain_events (
      id TEXT PRIMARY KEY,
      cursor_seq BIGINT NOT NULL UNIQUE,
      event_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      company_id TEXT NOT NULL DEFAULT '',
      shop_id TEXT NOT NULL DEFAULT '',
      affected_modules_json TEXT NOT NULL DEFAULT '[]',
      payload_json TEXT NOT NULL DEFAULT '{}',
      idempotency_key TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'dispatched', 'processed', 'failed', 'dead_letter')),
      retry_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT NOT NULL DEFAULT '',
      actor_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      processed_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS domain_events_cursor_idx ON domain_events(cursor_seq ASC);
    CREATE INDEX IF NOT EXISTS domain_events_entity_idx ON domain_events(entity_type, entity_id, cursor_seq DESC);
    CREATE INDEX IF NOT EXISTS domain_events_status_idx ON domain_events(status, cursor_seq ASC);
    CREATE UNIQUE INDEX IF NOT EXISTS domain_events_idem_uniq ON domain_events(idempotency_key) WHERE idempotency_key <> '';

    CREATE TABLE IF NOT EXISTS contextual_alerts (
      id TEXT PRIMARY KEY,
      alert_code TEXT NOT NULL,
      rule_key TEXT NOT NULL UNIQUE,
      company_id TEXT NOT NULL DEFAULT '',
      shop_id TEXT NOT NULL DEFAULT '',
      module_key TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'error', 'blocker')),
      surface_level TEXT NOT NULL DEFAULT 'row' CHECK (surface_level IN ('field', 'row', 'banner', 'center')),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      action_type TEXT NOT NULL DEFAULT 'open_link_inspector',
      action_payload_json TEXT NOT NULL DEFAULT '{}',
      expected_amount BIGINT NOT NULL DEFAULT 0,
      actual_amount BIGINT NOT NULL DEFAULT 0,
      variance_amount BIGINT NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'auto_closed', 'resolved', 'dismissed', 'excepted')),
      exception_id TEXT NOT NULL DEFAULT '',
      resolved_by TEXT NOT NULL DEFAULT '',
      resolved_at TEXT NOT NULL DEFAULT '',
      resolve_note TEXT NOT NULL DEFAULT '',
      detected_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS contextual_alerts_status_idx ON contextual_alerts(status, severity, updated_at DESC);
    CREATE INDEX IF NOT EXISTS contextual_alerts_module_idx ON contextual_alerts(module_key, status);
    CREATE INDEX IF NOT EXISTS contextual_alerts_scope_idx ON contextual_alerts(company_id, shop_id, status);

    CREATE TABLE IF NOT EXISTS alert_exceptions (
      id TEXT PRIMARY KEY,
      alert_id TEXT NOT NULL DEFAULT '',
      rule_key TEXT NOT NULL,
      alert_code TEXT NOT NULL,
      company_id TEXT NOT NULL DEFAULT '',
      shop_id TEXT NOT NULL DEFAULT '',
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
      created_at TEXT NOT NULL,
      revoked_by TEXT NOT NULL DEFAULT '',
      revoked_at TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS alert_exceptions_rule_idx ON alert_exceptions(rule_key, status, expires_at);

    CREATE TABLE IF NOT EXISTS alert_evidence_attachments (
      id TEXT PRIMARY KEY,
      alert_id TEXT NOT NULL DEFAULT '',
      alert_code TEXT NOT NULL DEFAULT '',
      entity_type TEXT NOT NULL DEFAULT '',
      entity_id TEXT NOT NULL DEFAULT '',
      evidence_type TEXT NOT NULL DEFAULT 'supporting_document',
      document_number TEXT NOT NULL DEFAULT '',
      file_name TEXT NOT NULL DEFAULT '',
      stored_path TEXT NOT NULL DEFAULT '',
      mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
      file_size BIGINT NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_by TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS alert_evidence_entity_idx ON alert_evidence_attachments(entity_type, entity_id);
    CREATE INDEX IF NOT EXISTS alert_evidence_code_idx ON alert_evidence_attachments(alert_code, created_at DESC);

    CREATE TABLE IF NOT EXISTS hr_applicants (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      cccd TEXT NOT NULL DEFAULT '',
      skills_json TEXT NOT NULL DEFAULT '[]',
      experience_summary TEXT NOT NULL DEFAULT '',
      education_summary TEXT NOT NULL DEFAULT '',
      consent_basis TEXT NOT NULL DEFAULT '',
      consent_at TEXT NOT NULL DEFAULT '',
      retention_until TEXT NOT NULL DEFAULT '',
      purged_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS hr_applicants_email_idx ON hr_applicants(email);
    CREATE INDEX IF NOT EXISTS hr_applicants_phone_idx ON hr_applicants(phone);

    CREATE TABLE IF NOT EXISTS ats_connections (
      id TEXT PRIMARY KEY,
      provider_code TEXT NOT NULL,
      provider_name TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'mock' CHECK (mode IN ('mock', 'sandbox', 'live')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'error')),
      config_json TEXT NOT NULL DEFAULT '{}',
      field_mapping_json TEXT NOT NULL DEFAULT '{}',
      webhook_secret TEXT NOT NULL DEFAULT '',
      sync_cursor TEXT NOT NULL DEFAULT '',
      last_sync_at TEXT NOT NULL DEFAULT '',
      last_error TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ats_sync_logs (
      id TEXT PRIMARY KEY,
      connection_id TEXT NOT NULL,
      trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'webhook', 'poll')),
      mode TEXT NOT NULL DEFAULT 'mock',
      status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'partial', 'error')),
      imported_count INTEGER NOT NULL DEFAULT 0,
      duplicate_count INTEGER NOT NULL DEFAULT 0,
      error_count INTEGER NOT NULL DEFAULT 0,
      cursor_before TEXT NOT NULL DEFAULT '',
      cursor_after TEXT NOT NULL DEFAULT '',
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ats_sync_logs_conn_idx ON ats_sync_logs(connection_id, created_at DESC);
  `);

  const bankTxColumnNames = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'tax_hub_bank_transactions' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(tax_hub_bank_transactions)')).map(row => row.name));
  if (!bankTxColumnNames.has('bank_account_id')) {
    await exec(`ALTER TABLE tax_hub_bank_transactions ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}bank_account_id TEXT NOT NULL DEFAULT ''`);
  }
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_bank_tx_bank_acc_idx ON tax_hub_bank_transactions(bank_account_id, transaction_date DESC)');

  const einvoiceColumnNames = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'tax_hub_einvoices' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(tax_hub_einvoices)')).map(row => row.name));

  const cashAutoRuleCols = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'finance_cash_auto_rules' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(finance_cash_auto_rules)')).map(row => row.name));
  if (!cashAutoRuleCols.has('counterparty_template')) {
    await exec(`ALTER TABLE finance_cash_auto_rules ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}counterparty_template TEXT NOT NULL DEFAULT ''`);
  }
  if (!cashAutoRuleCols.has('voucher_defaults_json')) {
    await exec(`ALTER TABLE finance_cash_auto_rules ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}voucher_defaults_json TEXT NOT NULL DEFAULT '{}'`);
  }
  const cashWebIntCols = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'finance_cash_web_integrations' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(finance_cash_web_integrations)')).map(row => row.name));
  if (!cashWebIntCols.has('voucher_defaults_json')) {
    await exec(`ALTER TABLE finance_cash_web_integrations ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}voucher_defaults_json TEXT NOT NULL DEFAULT '{}'`);
  }
  if (isPg) {
    // Allow match_field = 'reference' on existing PostgreSQL tables created earlier (ignore PG17+ NOT NULL check constraints)
    const mfCheck = await queryOne(`
      SELECT tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.check_constraints cc
        ON tc.constraint_name = cc.constraint_name AND tc.constraint_schema = cc.constraint_schema
      WHERE tc.table_schema = current_schema()
        AND tc.table_name = 'finance_cash_auto_rules'
        AND tc.constraint_type = 'CHECK'
        AND cc.check_clause LIKE '%match_field%'
        AND cc.check_clause LIKE '%content%'
        AND cc.check_clause NOT LIKE '%reference%'
      LIMIT 1
    `).catch(() => null);
    if (mfCheck?.constraint_name) {
      await exec(`ALTER TABLE finance_cash_auto_rules DROP CONSTRAINT IF EXISTS "${mfCheck.constraint_name}"`);
      await exec('ALTER TABLE finance_cash_auto_rules DROP CONSTRAINT IF EXISTS finance_cash_auto_rules_match_field_check');
      await exec("ALTER TABLE finance_cash_auto_rules ADD CONSTRAINT finance_cash_auto_rules_match_field_check CHECK (match_field IN ('content', 'counterparty', 'reference', 'any'))");
    }
  }

  const aiMsgColumnNames = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'ai_agent_messages' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(ai_agent_messages)')).map(row => row.name));
  if (!aiMsgColumnNames.has('attachments_json')) {
    await exec("ALTER TABLE ai_agent_messages ADD COLUMN attachments_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!aiMsgColumnNames.has('ui_cards_json')) {
    await exec(`ALTER TABLE ai_agent_messages ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}ui_cards_json TEXT NOT NULL DEFAULT '[]'`);
  }
  for (const [name, definition] of [
    ['bank_tx_id', "TEXT NOT NULL DEFAULT ''"],
    ['cash_transaction_id', "TEXT NOT NULL DEFAULT ''"],
  ]) {
    if (einvoiceColumnNames.has(name)) continue;
    await exec(`ALTER TABLE tax_hub_einvoices ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}${name} ${definition}`);
  }
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_einvoices_bank_tx_idx ON tax_hub_einvoices(bank_tx_id)');
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_einvoices_cash_tx_idx ON tax_hub_einvoices(cash_transaction_id)');

  // Vai trò ủy quyền theo module (khác ADMIN và USER); rỗng nghĩa là không có.
  const userColumnNames = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'users' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(users)')).map(row => row.name));
  if (!userColumnNames.has('role_code')) await exec("ALTER TABLE users ADD COLUMN role_code TEXT NOT NULL DEFAULT ''");

  // Thử việc theo Bộ luật Lao động 2019 Điều 25 và 26: số ngày, loại công việc quyết định giới hạn, và lương thử việc.
  const contractColumnNames = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'contracts' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(contracts)')).map(row => row.name));
  for (const [name, definition] of [['probation_days', 'INTEGER NOT NULL DEFAULT 0'], ['probation_category', "TEXT NOT NULL DEFAULT ''"], ['probation_salary', 'BIGINT NOT NULL DEFAULT 0']]) {
    if (!contractColumnNames.has(name)) await exec(`ALTER TABLE contracts ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}${name} ${definition}`);
  }

  const bankAccountColumnNames = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'finance_bank_accounts' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(finance_bank_accounts)')).map(row => row.name));
  for (const [name, definition] of [
    ['bank_code', "TEXT NOT NULL DEFAULT ''"],
    ['legal_entity', "TEXT NOT NULL DEFAULT ''"],
    ['currency', "TEXT NOT NULL DEFAULT 'VND'"],
    ['ledger_account_code', "TEXT NOT NULL DEFAULT ''"],
    ['opened_at', "TEXT NOT NULL DEFAULT ''"],
    ['closed_at', "TEXT NOT NULL DEFAULT ''"],
    ['manager', "TEXT NOT NULL DEFAULT ''"],
    ['owning_unit', "TEXT NOT NULL DEFAULT ''"],
    ['provider', "TEXT NOT NULL DEFAULT 'manual'"],
    ['managers_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['intermediary_config_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['notes', "TEXT NOT NULL DEFAULT ''"],
  ]) {
    if (bankAccountColumnNames.has(name)) continue;
    await exec(`ALTER TABLE finance_bank_accounts ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}${name} ${definition}`);
  }
  await exec("UPDATE finance_bank_accounts SET legal_entity = account_holder WHERE legal_entity = ''");

  // Migrate legacy <!--KIYO_BANK_META:...--> stored inside notes into dedicated columns and clean notes
  const legacyMetaBanks = await queryAll("SELECT id, notes, provider, owning_unit, managers_json, intermediary_config_json FROM finance_bank_accounts WHERE notes LIKE '%KIYO_BANK_META%'");
  for (const row of legacyMetaBanks) {
    const rawNotes = String(row.notes || '');
    const blocks = [...rawNotes.matchAll(/<!--KIYO_BANK_META:([\s\S]*?)-->/g)];
    let parsed = null;
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      try { parsed = JSON.parse(blocks[i][1]); break; } catch {}
    }
    const cleanNotes = rawNotes
      .replace(/<!--KIYO_BANK_META:[\s\S]*?(?:-->|$)/g, '')
      .replace(/^"?:\s*"(?:sepay|pay2s|manual)"\s*\}-->/i, '')
      .trim();
    const nextProvider = (parsed?.provider === 'sepay' || parsed?.provider === 'pay2s')
      ? parsed.provider
      : (row.provider && row.provider !== 'manual' ? row.provider : 'manual');
    const nextOwningUnit = String(parsed?.owningUnit || row.owning_unit || '').trim();
    const nextManagersJson = Array.isArray(parsed?.managers) && parsed.managers.length > 0
      ? JSON.stringify(parsed.managers)
      : (row.managers_json || '[]');
    const nextIntermediaryJson = parsed?.intermediaryConfig && typeof parsed.intermediaryConfig === 'object' && Object.keys(parsed.intermediaryConfig).length > 0
      ? JSON.stringify(parsed.intermediaryConfig)
      : (row.intermediary_config_json || '{}');
    await prepare('UPDATE finance_bank_accounts SET provider = ?, owning_unit = ?, managers_json = ?, intermediary_config_json = ?, notes = ? WHERE id = ?')
      .run(nextProvider, nextOwningUnit, nextManagersJson, nextIntermediaryJson, cleanNotes, row.id);
  }

  const cashColumnNames = isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'finance_cash_transactions' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(finance_cash_transactions)')).map(row => row.name);
  const cashColumns = new Set(cashColumnNames);
  for (const [name, definition] of [
    ['source_account_id', 'TEXT'],
    ['counterparty_type', "TEXT NOT NULL DEFAULT 'other'"],
    ['counterparty_contact_id', 'TEXT'],
    ['journal_lines_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['attachments_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['voucher_date', 'TEXT'],
    ['currency', "TEXT NOT NULL DEFAULT 'VND'"],
    ['reference', "TEXT NOT NULL DEFAULT ''"],
    ['staff_employee_code', "TEXT NOT NULL DEFAULT ''"],
    ['payer_name', "TEXT NOT NULL DEFAULT ''"],
    ['counterparty_address', "TEXT NOT NULL DEFAULT ''"],
    ['attachment_count', 'INTEGER NOT NULL DEFAULT 0'],
    ['source_document', "TEXT NOT NULL DEFAULT ''"],
    ['employee_id', 'TEXT'],
    ['staff_employee_id', 'TEXT'],
  ]) {
    if (cashColumns.has(name)) continue;
    await exec(`ALTER TABLE finance_cash_transactions ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}${name} ${definition}`);
  }
  await exec('CREATE INDEX IF NOT EXISTS finance_cash_transactions_account_idx ON finance_cash_transactions(source_account_id)');
  await exec('CREATE INDEX IF NOT EXISTS finance_cash_transactions_contact_idx ON finance_cash_transactions(counterparty_contact_id)');
  const crmColumns = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'crm_contacts' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(crm_contacts)')).map(row => row.name));
  if (!crmColumns.has('details_json')) await exec(`ALTER TABLE crm_contacts ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}details_json TEXT NOT NULL DEFAULT ''`);
  if (!crmColumns.has('roles_json')) await exec(`ALTER TABLE crm_contacts ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}roles_json TEXT NOT NULL DEFAULT '[]'`);
  await exec('CREATE INDEX IF NOT EXISTS crm_contacts_tax_code_idx ON crm_contacts(LOWER(tax_code))');
  // Hàng trả lại, giảm giá: chứng từ điều chỉnh trỏ về chứng từ gốc để tính công nợ, doanh số bằng SQL.
  const documentColumns = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'finance_documents' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(finance_documents)')).map(row => row.name));
  if (!documentColumns.has('adjusts_document_id')) await exec(`ALTER TABLE finance_documents ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}adjusts_document_id TEXT`);
  await exec('CREATE INDEX IF NOT EXISTS finance_documents_adjusts_idx ON finance_documents(adjusts_document_id)');

  // Bo sung cot ban chat nghiep vu, phi trung gian, cong no thu ho va dong bo so cai cho tax_hub_events.
  const taxHubEventColumns = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'tax_hub_events' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(tax_hub_events)')).map(row => row.name));
  for (const [name, definition] of [
    ['business_nature', "TEXT NOT NULL DEFAULT 'service_prepayment'"],
    ['customer_credit_amount', 'BIGINT NOT NULL DEFAULT 0'],
    ['escrow_liability_amount', 'BIGINT NOT NULL DEFAULT 0'],
    ['refund_amount', 'BIGINT NOT NULL DEFAULT 0'],
    ['platform_fee_amount', 'BIGINT NOT NULL DEFAULT 0'],
    ['fee_invoice_status', "TEXT NOT NULL DEFAULT 'not_applicable'"],
    ['fee_invoice_ref', "TEXT NOT NULL DEFAULT ''"],
    ['invoice_timing', "TEXT NOT NULL DEFAULT 'on_payment'"],
    ['journal_lines_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['ledger_sync_status', "TEXT NOT NULL DEFAULT 'pending'"],
    ['ledger_entry_key', "TEXT NOT NULL DEFAULT ''"],
    ['tax_excluded_reason', "TEXT NOT NULL DEFAULT ''"],
    ['original_event_id', 'TEXT'],
  ]) {
    if (taxHubEventColumns.has(name)) continue;
    await exec(`ALTER TABLE tax_hub_events ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}${name} ${definition}`);
  }
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_events_nature_idx ON tax_hub_events(business_nature, occurred_at DESC)');
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_events_ledger_idx ON tax_hub_events(ledger_sync_status)');
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_events_orig_event_idx ON tax_hub_events(original_event_id)');

  // Bao ve du lieu ke toan va nghiep vu khoi bi xoa theo day chuyen khi xoa tai khoan nguoi dung.
  if (isPg) {
    for (const table of ['collection_records', 'trash_items']) {
      const fk = await queryOne(`
        SELECT tc.constraint_name, rc.delete_rule
        FROM information_schema.table_constraints tc
        JOIN information_schema.referential_constraints rc
          ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.constraint_schema
        JOIN information_schema.key_column_usage kcu
          ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
        WHERE tc.table_schema = current_schema()
          AND tc.table_name = $1
          AND tc.constraint_type = 'FOREIGN KEY'
          AND kcu.column_name = 'owner_id'
        LIMIT 1
      `, [table]);
      if (fk && fk.delete_rule === 'CASCADE') {
        await exec(`ALTER TABLE ${table} DROP CONSTRAINT "${fk.constraint_name}"`);
        await exec(`ALTER TABLE ${table} ADD CONSTRAINT "${fk.constraint_name}" FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE RESTRICT`);
      }
    }
  } else {
    await exec(`
      CREATE TRIGGER IF NOT EXISTS prevent_user_delete_with_collection_records
      BEFORE DELETE ON users
      FOR EACH ROW
      WHEN EXISTS (SELECT 1 FROM collection_records WHERE owner_id = OLD.id AND scope <> 'admin_sessions')
      BEGIN
        SELECT RAISE(ABORT, 'Không thể xóa tài khoản đang sở hữu dữ liệu nghiệp vụ hoặc kế toán');
      END;
    `);
    await exec(`
      CREATE TRIGGER IF NOT EXISTS prevent_user_delete_with_trash_items
      BEFORE DELETE ON users
      FOR EACH ROW
      WHEN EXISTS (SELECT 1 FROM trash_items WHERE owner_id = OLD.id)
      BEGIN
        SELECT RAISE(ABORT, 'Không thể xóa tài khoản đang sở hữu dữ liệu thùng rác');
      END;
    `);
  }

  const cashWebIntColumns = new Set(isPg
    ? (await queryAll("SELECT column_name FROM information_schema.columns WHERE table_name = 'finance_cash_web_integrations' AND table_schema = current_schema()")).map(row => row.column_name)
    : (await queryAll('PRAGMA table_info(finance_cash_web_integrations)')).map(row => row.name));
  if (!cashWebIntColumns.has('api_key_plain')) {
    await exec(`ALTER TABLE finance_cash_web_integrations ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}api_key_plain TEXT NOT NULL DEFAULT ''`);
  }

  for (const [tblName, cols] of [
    ['finance_cash_transactions', [['company_id', "TEXT NOT NULL DEFAULT ''"], ['shop_id', "TEXT NOT NULL DEFAULT ''"], ['allocations_json', "TEXT NOT NULL DEFAULT '[]'"], ['purchase_purpose', "TEXT NOT NULL DEFAULT ''"]]],
    ['finance_documents', [['company_id', "TEXT NOT NULL DEFAULT ''"], ['shop_id', "TEXT NOT NULL DEFAULT ''"], ['bank_tx_id', "TEXT NOT NULL DEFAULT ''"]]],
    ['tax_hub_einvoices', [['company_id', "TEXT NOT NULL DEFAULT ''"], ['shop_id', "TEXT NOT NULL DEFAULT ''"], ['bank_tx_id', "TEXT NOT NULL DEFAULT ''"], ['cash_transaction_id', "TEXT NOT NULL DEFAULT ''"]]],
    ['tax_hub_bank_transactions', [['company_id', "TEXT NOT NULL DEFAULT ''"], ['shop_id', "TEXT NOT NULL DEFAULT ''"]]],
    ['tax_hub_events', [['company_id', "TEXT NOT NULL DEFAULT ''"], ['shop_id', "TEXT NOT NULL DEFAULT ''"]]],
    ['finance_bank_accounts', [['company_id', "TEXT NOT NULL DEFAULT ''"], ['default_shop_id', "TEXT NOT NULL DEFAULT ''"]]],
    ['finance_input_einvoices', [
      ['company_id', "TEXT NOT NULL DEFAULT ''"],
      ['shop_id', "TEXT NOT NULL DEFAULT ''"],
      ['vat_groups_json', "TEXT NOT NULL DEFAULT '[]'"],
      ['vat_deduction_status', "TEXT NOT NULL DEFAULT 'pending_verification'"],
      ['declared_period', "TEXT NOT NULL DEFAULT ''"],
      ['requires_supplementary', 'INTEGER NOT NULL DEFAULT 0'],
      ['verification_note', "TEXT NOT NULL DEFAULT ''"],
    ]],
    ['finance_cash_auto_rules', [['company_id', "TEXT NOT NULL DEFAULT ''"], ['shop_id', "TEXT NOT NULL DEFAULT ''"]]],
    ['shop_sources', [
      ['effective_from', "TEXT NOT NULL DEFAULT ''"],
      ['effective_to', "TEXT NOT NULL DEFAULT ''"],
      ['org_unit_id', "TEXT NOT NULL DEFAULT ''"],
      ['org_unit_name', "TEXT NOT NULL DEFAULT ''"],
      ['default_item_name', "TEXT NOT NULL DEFAULT ''"],
      ['default_item_code', "TEXT NOT NULL DEFAULT ''"],
      ['default_unit', "TEXT NOT NULL DEFAULT 'Lần'"],
      ['default_vat_rate', 'REAL NOT NULL DEFAULT 10'],
      ['default_buyer_name', "TEXT NOT NULL DEFAULT 'Bán cho người tiêu dùng'"],
      ['default_buyer_tax_code', "TEXT NOT NULL DEFAULT ''"],
      ['default_buyer_address', "TEXT NOT NULL DEFAULT ''"],
      ['default_buyer_email', "TEXT NOT NULL DEFAULT ''"],
      ['buyer_name_template', "TEXT NOT NULL DEFAULT ''"],
      ['item_name_template', "TEXT NOT NULL DEFAULT ''"],
      ['payment_code_prefix', "TEXT NOT NULL DEFAULT ''"],
      ['payment_code_suffix_from', 'INTEGER NOT NULL DEFAULT 3'],
      ['payment_code_suffix_to', 'INTEGER NOT NULL DEFAULT 10'],
      ['payment_code_suffix_type', "TEXT NOT NULL DEFAULT 'digits'"],
    ]],
    ['shop_source_products', [
      ['payment_code_prefix', "TEXT NOT NULL DEFAULT ''"],
      ['payment_code_suffix_from', 'INTEGER NOT NULL DEFAULT 3'],
      ['payment_code_suffix_to', 'INTEGER NOT NULL DEFAULT 10'],
      ['payment_code_suffix_type', "TEXT NOT NULL DEFAULT 'digits'"],
    ]],
  ]) {
    const existingCols = new Set(isPg
      ? (await queryAll(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND table_schema = current_schema()`, [tblName])).map(r => r.column_name)
      : (await queryAll(`PRAGMA table_info(${tblName})`)).map(r => r.name));
    for (const [colName, colDef] of cols) {
      if (existingCols.has(colName)) continue;
      await exec(`ALTER TABLE ${tblName} ADD COLUMN ${isPg ? 'IF NOT EXISTS ' : ''}${colName} ${colDef}`);
    }
  }
  await exec('CREATE INDEX IF NOT EXISTS finance_cash_tx_shop_idx ON finance_cash_transactions(company_id, shop_id, transaction_date DESC)');
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_einvoices_shop_idx ON tax_hub_einvoices(company_id, shop_id, issued_date DESC)');
  await exec('CREATE INDEX IF NOT EXISTS tax_hub_bank_tx_shop_idx ON tax_hub_bank_transactions(company_id, shop_id, transaction_date DESC)');
  await exec('CREATE INDEX IF NOT EXISTS shop_source_products_prefix_idx ON shop_source_products(LOWER(payment_code_prefix), status)');

  // Accounting Compiler, Supplier Wallet, Server Node BOM, Daily/Monthly Prepaid Schedules, Versioned Tax Rules & Adjustment Preview Ledger
  await exec(`
    CREATE TABLE IF NOT EXISTS finance_supplier_wallet_ledger (
      id TEXT PRIMARY KEY,
      supplier_tax_code TEXT NOT NULL DEFAULT '',
      supplier_name TEXT NOT NULL DEFAULT '',
      entry_date TEXT NOT NULL,
      entry_type TEXT NOT NULL CHECK (entry_type IN ('opening', 'topup', 'refund', 'usage', 'withdrawal')),
      amount BIGINT NOT NULL DEFAULT 0,
      cash_transaction_id TEXT NOT NULL DEFAULT '',
      finance_document_id TEXT NOT NULL DEFAULT '',
      input_invoice_id TEXT NOT NULL DEFAULT '',
      reference_code TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL UNIQUE,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fin_sup_wallet_supplier_idx ON finance_supplier_wallet_ledger(supplier_tax_code, entry_date);

    CREATE TABLE IF NOT EXISTS finance_asset_components (
      id TEXT PRIMARY KEY,
      parent_asset_key TEXT NOT NULL DEFAULT '',
      component_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Linh kiện máy chủ',
      serial_number TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      supplier_name TEXT NOT NULL DEFAULT '',
      purchase_doc_id TEXT NOT NULL DEFAULT '',
      invoice_ref TEXT NOT NULL DEFAULT '',
      purchase_date TEXT NOT NULL DEFAULT '',
      received_date TEXT NOT NULL DEFAULT '',
      in_use_date TEXT NOT NULL DEFAULT '',
      manager_name TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      node_name TEXT NOT NULL DEFAULT '',
      original_cost BIGINT NOT NULL DEFAULT 0,
      vat_amount BIGINT NOT NULL DEFAULT 0,
      allocation_months INTEGER NOT NULL DEFAULT 0,
      allocated_amount BIGINT NOT NULL DEFAULT 0,
      remaining_amount BIGINT NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Đang sử dụng',
      history_json TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fin_asset_comp_parent_idx ON finance_asset_components(parent_asset_key);

    CREATE TABLE IF NOT EXISTS finance_prepaid_schedules (
      id TEXT PRIMARY KEY,
      prepaid_key TEXT NOT NULL,
      period TEXT NOT NULL,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      days_in_slice INTEGER NOT NULL DEFAULT 0,
      mode TEXT NOT NULL DEFAULT 'monthly' CHECK (mode IN ('daily', 'monthly')),
      amount BIGINT NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'posted', 'cancelled')),
      gl_entry_key TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fin_prepaid_sched_key_idx ON finance_prepaid_schedules(prepaid_key, period);

    CREATE TABLE IF NOT EXISTS finance_tax_rule_versions (
      id TEXT PRIMARY KEY,
      rule_code TEXT NOT NULL,
      domain TEXT NOT NULL,
      title TEXT NOT NULL,
      legal_document TEXT NOT NULL,
      article TEXT NOT NULL DEFAULT '',
      source_url TEXT NOT NULL DEFAULT '',
      effective_from TEXT NOT NULL,
      effective_to TEXT NOT NULL DEFAULT '',
      conditions_json TEXT NOT NULL DEFAULT '{}',
      parameters_json TEXT NOT NULL DEFAULT '{}',
      version INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(rule_code, version)
    );
    CREATE INDEX IF NOT EXISTS fin_tax_rules_domain_idx ON finance_tax_rule_versions(domain, effective_from);

    CREATE TABLE IF NOT EXISTS finance_accounting_adjustments (
      id TEXT PRIMARY KEY,
      batch_code TEXT NOT NULL,
      adjustment_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'approved', 'applied', 'rolled_back')),
      summary TEXT NOT NULL DEFAULT '',
      before_snapshot_json TEXT NOT NULL DEFAULT '{}',
      after_snapshot_json TEXT NOT NULL DEFAULT '{}',
      journal_preview_json TEXT NOT NULL DEFAULT '[]',
      created_by TEXT NOT NULL DEFAULT '',
      approved_by TEXT NOT NULL DEFAULT '',
      applied_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS fin_acct_adj_status_idx ON finance_accounting_adjustments(status, created_at DESC);
  `);

  // Migrate any legacy shop-level payment_code_prefix onto the shop's default/first product
  const shopsWithLegacyPrefix = await queryAll(
    "SELECT id, payment_code_prefix, payment_code_suffix_from, payment_code_suffix_to, payment_code_suffix_type FROM shop_sources WHERE COALESCE(payment_code_prefix, '') <> ''",
  );
  for (const sh of shopsWithLegacyPrefix) {
    const existingProdWithPrefix = await queryOne(
      "SELECT id FROM shop_source_products WHERE shop_id = ? AND COALESCE(payment_code_prefix, '') <> '' LIMIT 1",
      [sh.id],
    );
    if (existingProdWithPrefix) {
      await run('UPDATE shop_sources SET payment_code_prefix = ? WHERE id = ?', ['', sh.id]);
      continue;
    }
    const targetProd = await queryOne(
      "SELECT id FROM shop_source_products WHERE shop_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 1",
      [sh.id],
    );
    if (targetProd) {
      const prefixDup = await queryOne(
        "SELECT id FROM shop_source_products WHERE LOWER(COALESCE(payment_code_prefix, '')) = LOWER(?) AND id <> ? AND status = 'active' LIMIT 1",
        [sh.payment_code_prefix, targetProd.id],
      );
      if (!prefixDup) {
        await run(
          "UPDATE shop_source_products SET payment_code_prefix = ?, payment_code_suffix_from = ?, payment_code_suffix_to = ?, payment_code_suffix_type = ? WHERE id = ? AND COALESCE(payment_code_prefix, '') = ''",
          [
            String(sh.payment_code_prefix || '').trim().toUpperCase(),
            Number(sh.payment_code_suffix_from ?? 3) || 3,
            Number(sh.payment_code_suffix_to ?? 10) || 10,
            sh.payment_code_suffix_type || 'digits',
            targetProd.id,
          ],
        );
      }
      await run('UPDATE shop_sources SET payment_code_prefix = ? WHERE id = ?', ['', sh.id]);
    }
  }

  // Go bo hoan toan cac bang va du lieu tinh nang Chat cu (chuyen sang chat.kiyo.vn).
  for (const legacyChatTable of [
    'chat_channel_read_states',
    'chat_reactions',
    'chat_messages',
    'chat_channel_members',
    'chat_channels',
  ]) {
    await exec(`DROP TABLE IF EXISTS ${legacyChatTable}`);
  }
  await query("DELETE FROM collection_records WHERE lower(scope) LIKE '%chat%' OR lower(scope) LIKE '%discord%'");
  await query("DELETE FROM kv_store WHERE lower(key) LIKE '%chat%' OR lower(key) LIKE '%discord%'");

}

/**
 * Immutable DB Identity Contract:
 * - Dedicated SQL tables (`users`, `crm_contacts`, `contracts`, `finance_*`, `tasks`, `tax_hub_*`)
 *   use `id TEXT PRIMARY KEY` (server-generated UUID) as canonical entity ID.
 * - `collection_records` uses `id TEXT PRIMARY KEY` (row UUID) + `record_key TEXT NOT NULL` (logical key unique per `(scope, record_key, owner_id)`).
 *   `payload_json` must never override DB-owned `id` or `record_key` on read or write.
 */
export const DB_IDENTITY_CONTRACT = Object.freeze({
  primaryKeyColumn: 'id',
  collectionKeyColumn: 'record_key',
  concurrencyColumn: 'updated_at',
  collectionUniqueTuple: Object.freeze(['scope', 'record_key', 'owner_id']),
});

const db = {
  pool,
  query,
  queryOne,
  queryAll,
  exec,
  prepare,
  transaction,
  backupTo,
  restoreFromSnapshot,
  close,
  initDatabaseSchema,
  DB_IDENTITY_CONTRACT,
};

export default db;
