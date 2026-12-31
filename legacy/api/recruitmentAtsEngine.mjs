import { checkEmailAvailable } from './googleAliases.mjs';
import { randomUUID } from 'node:crypto';
import { emitDomainEvent } from './documentLinksEngine.mjs';

function nowIso() {
  return new Date().toISOString();
}

function todayIso() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

function safeParseJson(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizePhone(value) {
  return String(value || '').replace(/[^\d+]/g, '').trim();
}

function addDaysIso(isoDate, days) {
  const base = new Date(`${String(isoDate || todayIso()).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return '';
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * Tìm tín hiệu trùng lặp ứng viên (không tự gộp hồ sơ).
 */
export async function findDuplicateApplicantSignals(db, { email = '', phone = '', cccd = '', excludeApplicantId = '' } = {}) {
  const normEmail = normalizeEmail(email);
  const normPhone = normalizePhone(phone);
  const normCccd = String(cccd || '').trim();
  const rows = await db.prepare("SELECT * FROM hr_applicants WHERE purged_at = '' ORDER BY updated_at DESC").all();
  const signals = [];
  for (const row of rows) {
    if (excludeApplicantId && row.id === excludeApplicantId) continue;
    const matchedBy = [];
    if (normEmail && normalizeEmail(row.email) === normEmail) matchedBy.push('email');
    if (normPhone && normalizePhone(row.phone) === normPhone) matchedBy.push('phone');
    if (normCccd && String(row.cccd || '').trim() === normCccd) matchedBy.push('cccd');
    if (matchedBy.length > 0) {
      signals.push({
        applicantId: row.id,
        fullName: row.full_name,
        email: row.email,
        phone: row.phone,
        matchedBy,
        reason: `Trùng tín hiệu ${matchedBy.join(', ')} với ứng viên ${row.full_name} (không tự gộp).`,
      });
    }
  }
  return signals;
}

/**
 * Tách hồ sơ ứng viên gốc (hr_applicants) khỏi từng lần ứng tuyển theo vị trí.
 */
export async function upsertApplicantMaster(db, payload = {}) {
  const fullName = String(payload.fullName || payload.name || '').trim();
  const email = normalizeEmail(payload.email);
  const phone = normalizePhone(payload.phone);
  const cccd = String(payload.cccd || '').trim();
  if (!fullName) {
    const err = new Error('Họ tên ứng viên là bắt buộc.');
    err.status = 422;
    throw err;
  }
  const timestamp = nowIso();
  const retentionDays = Math.max(30, Math.min(1825, Number(payload.retentionDays) || 365));
  const retentionUntil = String(payload.retentionUntil || '').slice(0, 10) || addDaysIso(todayIso(), retentionDays);
  const existingId = String(payload.applicantId || '').trim();
  let existing = existingId
    ? await db.prepare('SELECT * FROM hr_applicants WHERE id = ?').get(existingId)
    : (email ? await db.prepare("SELECT * FROM hr_applicants WHERE LOWER(email) = ? AND purged_at = '' LIMIT 1").get(email) : null);

  if (existing) {
    await db.prepare(`UPDATE hr_applicants SET
      full_name = ?, phone = ?, cccd = ?, skills_json = ?, experience_summary = ?, education_summary = ?,
      consent_basis = ?, consent_at = ?, retention_until = ?, updated_at = ?
      WHERE id = ?`).run(
      fullName || existing.full_name,
      phone || existing.phone,
      cccd || existing.cccd,
      JSON.stringify(Array.isArray(payload.skills) ? payload.skills : safeParseJson(existing.skills_json, [])),
      String(payload.experienceSummary ?? existing.experience_summary ?? ''),
      String(payload.educationSummary ?? existing.education_summary ?? ''),
      String(payload.consentBasis || existing.consent_basis || 'Đồng ý xử lý dữ liệu xét tuyển'),
      String(payload.consentAt || existing.consent_at || timestamp),
      retentionUntil || existing.retention_until,
      timestamp,
      existing.id,
    );
    const updated = await db.prepare('SELECT * FROM hr_applicants WHERE id = ?').get(existing.id);
    const duplicateSignals = await findDuplicateApplicantSignals(db, { email, phone, cccd, excludeApplicantId: existing.id });
    return { applicant: serializeApplicant(updated), created: false, duplicateSignals };
  }

  const id = `appc-${randomUUID()}`;
  await db.prepare(`INSERT INTO hr_applicants (
    id, full_name, email, phone, cccd, skills_json, experience_summary, education_summary,
    consent_basis, consent_at, retention_until, purged_at, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`).run(
    id,
    fullName,
    email,
    phone,
    cccd,
    JSON.stringify(Array.isArray(payload.skills) ? payload.skills : []),
    String(payload.experienceSummary || ''),
    String(payload.educationSummary || ''),
    String(payload.consentBasis || 'Đồng ý xử lý dữ liệu xét tuyển'),
    String(payload.consentAt || timestamp),
    retentionUntil,
    timestamp,
    timestamp,
  );
  const created = await db.prepare('SELECT * FROM hr_applicants WHERE id = ?').get(id);
  const duplicateSignals = await findDuplicateApplicantSignals(db, { email, phone, cccd, excludeApplicantId: id });
  return { applicant: serializeApplicant(created), created: true, duplicateSignals };
}

export async function purgeApplicantPrivacy(db, applicantId, { actor = null, reason = '' } = {}) {
  const existing = await db.prepare('SELECT * FROM hr_applicants WHERE id = ?').get(applicantId);
  if (!existing) {
    const err = new Error('Không tìm thấy hồ sơ ứng viên.');
    err.status = 404;
    throw err;
  }
  const timestamp = nowIso();
  await db.prepare(`UPDATE hr_applicants SET
    full_name = 'Dữ liệu cá nhân đã xóa theo chính sách',
    email = '', phone = '', cccd = '', skills_json = '[]',
    experience_summary = '', education_summary = '',
    purged_at = ?, updated_at = ?
    WHERE id = ?`).run(timestamp, timestamp, applicantId);
  await emitDomainEvent(db, {
    eventType: 'recruitment.applicant_purged',
    entityType: 'hr_applicant',
    entityId: applicantId,
    payload: { reason: String(reason || 'Hết thời hạn lưu trữ hoặc theo yêu cầu chủ thể dữ liệu'), actorId: actor?.id || '' },
  });
  return { applicantId, purgedAt: timestamp };
}

/**
 * Kiểm tra trùng phòng họp hoặc trùng người phỏng vấn trong khung giờ (mặc định 60 phút).
 */
export async function checkInterviewConflicts(db, {
  interviewAt = '',
  durationMinutes = 60,
  roomName = '',
  interviewer = '',
  excludeCandidateKey = '',
} = {}) {
  const startMs = Date.parse(String(interviewAt || ''));
  if (!Number.isFinite(startMs)) return { hasConflict: false, conflicts: [] };
  const durMs = Math.max(15, Math.min(480, Number(durationMinutes) || 60)) * 60 * 1000;
  const endMs = startMs + durMs;
  const normRoom = String(roomName || '').trim().toLowerCase();
  const normInterviewer = String(interviewer || '').trim().toLowerCase();
  if (!normRoom && !normInterviewer) return { hasConflict: false, conflicts: [] };

  const rows = await db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'hr_recruitment_candidates'").all();
  const conflicts = [];
  for (const row of rows) {
    if (excludeCandidateKey && row.record_key === excludeCandidateKey) continue;
    const item = safeParseJson(row.payload_json, {});
    if (!item.interviewAt || item.status === 'rejected') continue;
    const otherStart = Date.parse(String(item.interviewAt));
    if (!Number.isFinite(otherStart)) continue;
    const otherDur = Math.max(15, Math.min(480, Number(item.interviewDurationMinutes) || 60)) * 60 * 1000;
    const otherEnd = otherStart + otherDur;
    const overlaps = startMs < otherEnd && otherStart < endMs;
    if (!overlaps) continue;
    const otherRoom = String(item.interviewRoom || '').trim().toLowerCase();
    const otherInterviewer = String(item.interviewer || '').trim().toLowerCase();
    if (normRoom && otherRoom && normRoom === otherRoom) {
      conflicts.push({
        type: 'room',
        candidateKey: row.record_key,
        candidateName: item.name || '',
        roomName: item.interviewRoom,
        interviewAt: item.interviewAt,
        message: `Phòng phỏng vấn "${item.interviewRoom}" đã có lịch với ứng viên ${item.name || row.record_key} lúc ${item.interviewAt}.`,
      });
    }
    if (normInterviewer && otherInterviewer && normInterviewer === otherInterviewer) {
      conflicts.push({
        type: 'interviewer',
        candidateKey: row.record_key,
        candidateName: item.name || '',
        interviewer: item.interviewer,
        interviewAt: item.interviewAt,
        message: `Người phỏng vấn "${item.interviewer}" đã có lịch với ứng viên ${item.name || row.record_key} lúc ${item.interviewAt}.`,
      });
    }
  }
  return { hasConflict: conflicts.length > 0, conflicts };
}

export async function createAtsConnection(db, payload = {}, actor = null) {
  const providerCode = String(payload.providerCode || '').trim().toLowerCase() || 'mock_ats';
  const providerName = String(payload.providerName || '').trim() || 'Bộ giả lập ATS cục bộ (Mock)';
  const mode = ['mock', 'sandbox', 'live'].includes(String(payload.mode || '')) ? String(payload.mode) : 'mock';
  if (mode === 'live' && !String(payload.endpointUrl || '').trim()) {
    const err = new Error('Kết nối chế độ live yêu cầu endpointUrl chính thức được đối tác cấp phép.');
    err.status = 422;
    throw err;
  }
  const id = `ats-${randomUUID()}`;
  const timestamp = nowIso();
  const fieldMapping = payload.fieldMapping && typeof payload.fieldMapping === 'object'
    ? payload.fieldMapping
    : { jobId: 'externalJobId', candidateId: 'externalCandidateId', applicationId: 'externalApplicationId', source: 'source', appliedAt: 'appliedAt', status: 'status', cvUrl: 'cvUrl' };
  const config = {
    endpointUrl: mode === 'mock' ? '' : String(payload.endpointUrl || '').trim(),
    pollingMinutes: Math.max(5, Math.min(1440, Number(payload.pollingMinutes) || 30)),
    retryMax: Math.max(0, Math.min(5, Number(payload.retryMax) || 3)),
    defaultJobKey: String(payload.defaultJobKey || '').trim(),
    mockNotice: mode === 'mock' ? 'Adapter giả lập cục bộ phục vụ kiểm thử, không kết nối máy chủ ngoài.' : '',
  };
  await db.prepare(`INSERT INTO ats_connections (
    id, provider_code, provider_name, mode, status, config_json, field_mapping_json,
    webhook_secret, sync_cursor, last_sync_at, last_error, created_by, created_at, updated_at
  ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, '', '', '', ?, ?, ?)`).run(
    id, providerCode, providerName, mode,
    JSON.stringify(config), JSON.stringify(fieldMapping),
    String(payload.webhookSecret || ''),
    actor?.id || '', timestamp, timestamp,
  );
  const row = await db.prepare('SELECT * FROM ats_connections WHERE id = ?').get(id);
  return serializeAtsConnection(row);
}

export async function listAtsConnections(db) {
  const rows = await db.prepare('SELECT * FROM ats_connections ORDER BY created_at DESC').all();
  return rows.map(serializeAtsConnection);
}

export async function listAtsSyncLogs(db, connectionId = '', limit = 50) {
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const rows = connectionId
    ? await db.prepare('SELECT * FROM ats_sync_logs WHERE connection_id = ? ORDER BY created_at DESC LIMIT ?').all(connectionId, safeLimit)
    : await db.prepare('SELECT * FROM ats_sync_logs ORDER BY created_at DESC LIMIT ?').all(safeLimit);
  return rows.map((row) => ({
    id: row.id,
    connectionId: row.connection_id,
    triggerType: row.trigger_type,
    mode: row.mode,
    status: row.status,
    importedCount: Number(row.imported_count || 0),
    duplicateCount: Number(row.duplicate_count || 0),
    errorCount: Number(row.error_count || 0),
    cursorBefore: row.cursor_before || '',
    cursorAfter: row.cursor_after || '',
    details: safeParseJson(row.details_json, {}),
    createdAt: row.created_at,
  }));
}

/**
 * Chạy đồng bộ ATS: chế độ mock tạo dữ liệu giả lập có kiểm soát, tôn trọng cursor và chống trùng applicationId.
 * Không bịa endpoint thật khi ở chế độ mock.
 */
export async function syncAtsConnection(db, connectionId, { actor = null, triggerType = 'manual', mockItems = null } = {}) {
  const conn = await db.prepare('SELECT * FROM ats_connections WHERE id = ?').get(connectionId);
  if (!conn) {
    const err = new Error('Không tìm thấy cấu hình kết nối ATS.');
    err.status = 404;
    throw err;
  }
  const config = safeParseJson(conn.config_json, {});
  const cursorBefore = String(conn.sync_cursor || '0');
  const timestamp = nowIso();

  if (conn.mode !== 'mock') {
    const logId = `atslog-${randomUUID()}`;
    await db.prepare(`INSERT INTO ats_sync_logs (
      id, connection_id, trigger_type, mode, status, imported_count, duplicate_count, error_count,
      cursor_before, cursor_after, details_json, created_at
    ) VALUES (?, ?, ?, ?, 'error', 0, 0, 1, ?, ?, ?, ?)`).run(
      logId, conn.id, triggerType, conn.mode, cursorBefore, cursorBefore,
      JSON.stringify({ message: 'Chưa kết nối đối tác ngoài trong môi trường cô lập; sử dụng chế độ mock để kiểm thử cục bộ.' }),
      timestamp,
    );
    await db.prepare('UPDATE ats_connections SET last_error = ?, updated_at = ? WHERE id = ?').run(
      'Chưa kết nối đối tác ngoài trong môi trường cô lập.', timestamp, conn.id,
    );
    return {
      connection: serializeAtsConnection(await db.prepare('SELECT * FROM ats_connections WHERE id = ?').get(conn.id)),
      logId,
      mode: conn.mode,
      status: 'error',
      importedCount: 0,
      duplicateCount: 0,
      errorCount: 1,
    };
  }

  let targetJobKey = config.defaultJobKey || '';
  if (!targetJobKey) {
    const firstJob = await db.prepare("SELECT record_key FROM collection_records WHERE scope = 'hr_job_openings' ORDER BY updated_at DESC LIMIT 1").get();
    targetJobKey = firstJob?.record_key || '';
  }
  const sourceItems = Array.isArray(mockItems) && mockItems.length > 0
    ? mockItems
    : [
      {
        externalApplicationId: `MOCK-APP-${Number(cursorBefore) + 1}`,
        externalCandidateId: `MOCK-CAND-${Number(cursorBefore) + 1}`,
        externalJobId: targetJobKey || 'MOCK-JOB-1',
        name: 'Nguyễn Minh Anh (Mock ATS)',
        email: `mock.ats.${Number(cursorBefore) + 1}@example.test`,
        phone: '0901234567',
        source: `${conn.provider_name} (Mock)`,
        appliedAt: todayIso(),
        skills: ['TypeScript', 'Kế toán ERP'],
        experienceSummary: '3 năm kinh nghiệm triển khai hệ thống doanh nghiệp',
        educationSummary: 'Cử nhân CNTT',
      },
    ];

  const existingApps = await db.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'hr_recruitment_candidates'").all();
  const existingExtIds = new Set(existingApps.map((r) => String(safeParseJson(r.payload_json, {}).externalApplicationId || '')).filter(Boolean));
  let importedCount = 0;
  let duplicateCount = 0;
  const importedKeys = [];

  for (const item of sourceItems) {
    const extAppId = String(item.externalApplicationId || '').trim();
    if (extAppId && existingExtIds.has(extAppId)) {
      duplicateCount += 1;
      continue;
    }
    const { applicant, duplicateSignals } = await upsertApplicantMaster(db, {
      fullName: item.name,
      email: item.email,
      phone: item.phone,
      skills: item.skills || [],
      experienceSummary: item.experienceSummary || '',
      educationSummary: item.educationSummary || '',
      consentBasis: `Đồng bộ từ ${conn.provider_name} (Mock)`,
    });
    const candidateKey = `candidate-ats-${randomUUID()}`;
    const jobKey = String(item.jobKey || targetJobKey || item.externalJobId || '').trim();
    const recordPayload = {
      key: candidateKey,
      applicantId: applicant.id,
      jobKey,
      name: item.name,
      email: normalizeEmail(item.email),
      phone: normalizePhone(item.phone),
      source: item.source || `${conn.provider_name} (Mock)`,
      externalProvider: conn.provider_code,
      externalJobId: String(item.externalJobId || jobKey),
      externalCandidateId: String(item.externalCandidateId || ''),
      externalApplicationId: extAppId,
      atsMode: 'mock',
      status: 'applied',
      appliedAt: String(item.appliedAt || todayIso()).slice(0, 10),
      dataConsent: true,
      dataConsentAt: timestamp,
      duplicateSignals,
      interviewAt: '',
      interviewer: '',
      offerDate: '',
      hiredDate: '',
      notes: 'Hồ sơ nhập từ adapter giả lập ATS (Mock).',
      history: [{ status: 'applied', at: timestamp }],
      createdAt: timestamp,
    };
    await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
      VALUES (?, 'hr_recruitment_candidates', ?, ?, ?, ?, ?)`).run(
      randomUUID(), candidateKey, actor?.id || conn.created_by || '', JSON.stringify(recordPayload), timestamp, timestamp,
    );
    if (extAppId) existingExtIds.add(extAppId);
    importedCount += 1;
    importedKeys.push(candidateKey);
  }

  const cursorAfter = String(Number(cursorBefore) + sourceItems.length);
  const logId = `atslog-${randomUUID()}`;
  await db.prepare(`INSERT INTO ats_sync_logs (
    id, connection_id, trigger_type, mode, status, imported_count, duplicate_count, error_count,
    cursor_before, cursor_after, details_json, created_at
  ) VALUES (?, ?, ?, 'mock', 'success', ?, ?, 0, ?, ?, ?, ?)`).run(
    logId, conn.id, triggerType, importedCount, duplicateCount, cursorBefore, cursorAfter,
    JSON.stringify({ importedKeys, mode: 'mock' }), timestamp,
  );
  await db.prepare('UPDATE ats_connections SET sync_cursor = ?, last_sync_at = ?, last_error = ?, updated_at = ? WHERE id = ?').run(
    cursorAfter, timestamp, '', timestamp, conn.id,
  );
  await emitDomainEvent(db, {
    eventType: 'recruitment.ats_synced',
    entityType: 'ats_connection',
    entityId: conn.id,
    payload: { importedCount, duplicateCount, cursorAfter, mode: 'mock' },
  });
  return {
    connection: serializeAtsConnection(await db.prepare('SELECT * FROM ats_connections WHERE id = ?').get(conn.id)),
    logId,
    mode: 'mock',
    status: 'success',
    importedCount,
    duplicateCount,
    errorCount: 0,
    importedKeys,
  };
}

/**
 * Chuyển ứng viên đã nhận việc sang hồ sơ nhân sự chính thức (idempotent, chặn tạo trùng, tôn trọng ngày hiệu lực).
 */
export async function transferHiredCandidateToEmployee(db, candidateKey, payload = {}, { actor = null, hashPassword } = {}) {
  const row = await db.prepare("SELECT * FROM collection_records WHERE scope = 'hr_recruitment_candidates' AND record_key = ? LIMIT 1").get(candidateKey);
  if (!row) {
    const err = new Error('Không tìm thấy hồ sơ ứng tuyển.');
    err.status = 404;
    throw err;
  }
  const candidate = safeParseJson(row.payload_json, {});
  if (candidate.status !== 'hired') {
    const err = new Error('Chỉ có thể chuyển sang Nhân sự khi ứng viên đã ở trạng thái Đã nhận việc.');
    err.status = 409;
    err.code = 'CANDIDATE_NOT_HIRED';
    throw err;
  }
  if (candidate.transferredEmployeeId) {
    const err = new Error(`Ứng viên này đã được chuyển sang nhân sự (ID: ${candidate.transferredEmployeeId}). Không cho phép tạo trùng.`);
    err.status = 409;
    err.code = 'ALREADY_TRANSFERRED';
    throw err;
  }
  const email = normalizeEmail(payload.email || candidate.email);
  if (!email) {
    const err = new Error('Thiếu email để tạo hồ sơ nhân sự.');
    err.status = 422;
    throw err;
  }
  const existingUser = await db.prepare('SELECT id, employee_code FROM users WHERE LOWER(email) = ? LIMIT 1').get(email);
  if (existingUser) {
    const err = new Error(`Email ${email} đã tồn tại trong danh sách nhân sự (${existingUser.employee_code}).`);
    err.status = 409;
    err.code = 'EMPLOYEE_EMAIL_EXISTS';
    throw err;
  }

  const joinDate = String(payload.joinDate || candidate.hiredDate || todayIso()).slice(0, 10);
  const today = todayIso();
  const isFutureJoin = joinDate > today;
  const userId = randomUUID();
  const employeeCode = String(payload.employeeCode || '').trim() || `NV-${Math.floor(10000 + Math.random() * 89999)}`;
  const fullName = String(payload.fullName || candidate.name || '').trim();
  const department = String(payload.department || '').trim() || 'Chưa phân phòng ban';
  const position = String(payload.position || '').trim() || 'Nhân viên mới';
  const salaryBase = Math.max(0, Math.round(Number(payload.salaryBase ?? candidate.offerSalary ?? 0) || 0));
  const timestamp = nowIso();
  const initialPasswordHash = typeof hashPassword === 'function' ? await hashPassword(`Kiyo@${randomUUID().slice(0, 8)}`) : `locked:${randomUUID()}`;

  await db.transaction(async () => {
    await checkEmailAvailable(db, email);
    await db.prepare(`INSERT INTO users (
      id, email, password_hash, name, employee_code, role, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'USER', ?, ?, ?)`).run(
      userId,
      email,
      initialPasswordHash,
      fullName,
      employeeCode,
      isFutureJoin ? 0 : 1,
      timestamp,
      timestamp,
    );
    const details = {
      sourceType: 'recruitment_transfer',
      recruitmentApplicationKey: candidateKey,
      applicantId: candidate.applicantId || '',
      jobKey: candidate.jobKey || '',
      transferredBy: actor?.id || '',
      transferredAt: timestamp,
      effectiveAccessGate: isFutureJoin ? `Tài khoản chỉ kích hoạt từ ngày nhận việc ${joinDate}` : 'Đang hoạt động',
    };
    await db.prepare(`INSERT INTO employee_profiles (
      user_id, phone, department, position, employment_status, join_date, salary_base,
      avatar_url, details_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?)`).run(
      userId,
      String(payload.phone || candidate.phone || ''),
      department,
      position,
      isFutureJoin ? 'Chờ nhận việc' : 'Thử việc',
      joinDate,
      salaryBase,
      JSON.stringify(details),
      timestamp,
      timestamp,
    );
    const updatedCandidate = {
      ...candidate,
      transferredEmployeeId: userId,
      transferredEmployeeCode: employeeCode,
      transferredAt: timestamp,
      transferredBy: actor?.id || '',
      joinDate,
      effectiveAccessDeferred: isFutureJoin,
    };
    await db.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(updatedCandidate), timestamp, row.id,
    );
  });

  await emitDomainEvent(db, {
    eventType: 'recruitment.transferred_to_employee',
    entityType: 'employee',
    entityId: userId,
    payload: { candidateKey, employeeCode, joinDate, effectiveAccessDeferred: isFutureJoin },
  });

  return {
    employeeId: userId,
    employeeCode,
    fullName,
    email,
    department,
    position,
    joinDate,
    salaryBase,
    isActive: !isFutureJoin,
    employmentStatus: isFutureJoin ? 'Chờ nhận việc' : 'Thử việc',
    effectiveAccessDeferred: isFutureJoin,
    sourceApplicationKey: candidateKey,
    applicantId: candidate.applicantId || '',
  };
}

function serializeApplicant(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email || '',
    phone: row.phone || '',
    cccd: row.cccd || '',
    skills: safeParseJson(row.skills_json, []),
    experienceSummary: row.experience_summary || '',
    educationSummary: row.education_summary || '',
    consentBasis: row.consent_basis || '',
    consentAt: row.consent_at || '',
    retentionUntil: row.retention_until || '',
    purgedAt: row.purged_at || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeAtsConnection(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerCode: row.provider_code,
    providerName: row.provider_name,
    mode: row.mode,
    status: row.status,
    config: safeParseJson(row.config_json, {}),
    fieldMapping: safeParseJson(row.field_mapping_json, {}),
    hasWebhookSecret: Boolean(row.webhook_secret),
    syncCursor: row.sync_cursor || '',
    lastSyncAt: row.last_sync_at || '',
    lastError: row.last_error || '',
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
