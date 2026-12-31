// Các luồng tạo tài khoản và thêm email Google cùng giữ khóa đến hết giao dịch.
export async function checkEmailAvailable(db, email) {
  if (db.pool) await db.prepare("SELECT pg_advisory_xact_lock(hashtext('user-admin-lifecycle'))").get();
  if (await db.prepare('SELECT 1 FROM google_login_aliases WHERE email = LOWER(?)').get(email)) {
    throw Object.assign(new Error('Email đã được dùng để đăng nhập Google.'), { status: 409 });
  }
}

export async function googleAliases(db, userId) {
  const rows = await db.prepare('SELECT email FROM google_login_aliases WHERE user_id = ? ORDER BY email').all(userId);
  return rows.map(row => row.email);
}
