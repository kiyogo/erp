import crypto from 'node:crypto';
import db from './db.mjs';
import { encryptField, decryptSecretStrict } from './crypto.mjs';

const AI_SECRET_SCOPE = 'ai';
const OAUTH_PENDING_TTL_MS = 15 * 60 * 1000;
const CODEX_CLI_VERSION = '0.167.1';
const CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const CODEX_DEPRECATED_MODELS = new Set([
  'gpt-5.3-codex',
  'gpt-5.3-codex-spark',
  'gpt-5.4',
  'gpt-5.4-mini',
  'gpt-5.5',
  'gpt-5.5-review',
  'gpt-4.1',
  'gpt-4o',
]);

const pendingAuthSessions = new Map();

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

export function encryptAiSecret(plain) {
  const s = String(plain || '').trim();
  if (!s) return '';
  return encryptField(s, AI_SECRET_SCOPE);
}

export function decryptAiSecret(cipher) {
  const s = String(cipher || '').trim();
  if (!s) return '';
  try {
    return decryptSecretStrict(s, AI_SECRET_SCOPE);
  } catch {
    return '';
  }
}

export function maskSecretValue(plain) {
  const s = String(plain || '').trim();
  if (!s) return '';
  if (s.length <= 8) return `${s.slice(0, 2)}***${s.slice(-2)}`;
  return `${s.slice(0, 5)}***${s.slice(-4)}`;
}

function generatePkce() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const state = crypto.randomBytes(18).toString('base64url');
  return { codeVerifier, codeChallenge, state };
}

function decodeJwtPayload(jwt) {
  try {
    const parts = String(jwt || '').split('.');
    if (parts.length < 2) return {};
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return {};
  }
}

function cleanupPendingAuth() {
  const cutoff = Date.now() - OAUTH_PENDING_TTL_MS;
  for (const [key, val] of pendingAuthSessions.entries()) {
    if (val.createdAt < cutoff) pendingAuthSessions.delete(key);
  }
}

export const AI_PROVIDER_CATALOG = [
  {
    id: 'codex',
    name: 'OpenAI Codex / ChatGPT',
    category: 'oauth',
    authTypes: ['device_code', 'apikey'],
    defaultModel: 'gpt-6-sol',
    baseUrl: 'https://chatgpt.com/backend-api/codex/responses',
    apiFormat: 'openai-responses',
    models: [
      { id: 'gpt-6.2-sol', name: 'GPT 6.2 Sol' },
      { id: 'gpt-6.2-astra', name: 'GPT 6.2 Astra' },
      { id: 'gpt-6.1-sol', name: 'GPT 6.1 Sol' },
      { id: 'gpt-6-sol', name: 'GPT 6.0 Sol' },
      { id: 'gpt-6-astra', name: 'GPT 6.0 Astra' },
      { id: 'gpt-6-luna', name: 'GPT 6.0 Luna' },
      { id: 'gpt-5.6-sol', name: 'GPT 5.6 Sol' },
      { id: 'gpt-5.6-terra', name: 'GPT 5.6 Terra' },
      { id: 'gpt-5.6-luna', name: 'GPT 5.6 Luna' },
      { id: 'gpt-daybreak-blue-latest', name: 'GPT Daybreak Blue' },
      { id: 'gpt-reserve', name: 'GPT Reserve' },
    ],
    oauth: {
      flowType: 'codex_device_code',
      clientId: CODEX_CLIENT_ID,
      deviceUserCodeUrl: 'https://auth.openai.com/api/accounts/deviceauth/usercode',
      deviceTokenUrl: 'https://auth.openai.com/api/accounts/deviceauth/token',
      verificationUrl: 'https://auth.openai.com/codex/device',
      deviceRedirectUri: 'https://auth.openai.com/deviceauth/callback',
      tokenUrl: 'https://auth.openai.com/oauth/token',
    },
    description: 'Đăng nhập trực tiếp tài khoản ChatGPT bằng mã thiết bị tự động (không dùng localhost, không cần dán URL).',
  },
  {
    id: 'github',
    name: 'GitHub Copilot',
    category: 'oauth',
    authTypes: ['device_code'],
    defaultModel: 'gpt-6-sol',
    baseUrl: 'https://api.githubcopilot.com/chat/completions',
    apiFormat: 'openai',
    models: [
      { id: 'gpt-6-sol', name: 'GPT 6.0 Sol (Copilot)' },
      { id: 'gpt-5.6-sol', name: 'GPT 5.6 Sol (Copilot)' },
      { id: 'gpt-5-mini', name: 'GPT-5 Mini (Copilot)' },
      { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5 (Copilot)' },
      { id: 'claude-opus-5', name: 'Claude Opus 5 (Copilot)' },
      { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash (Copilot)' },
      { id: 'gemini-4-argon', name: 'Gemini 4 Argon (Copilot)' },
    ],
    oauth: {
      flowType: 'github_device_code',
      clientId: 'Iv1.b507a08c87ecfe98',
      deviceCodeUrl: 'https://github.com/login/device/code',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      copilotTokenUrl: 'https://api.github.com/copilot_internal/v2/token',
      userInfoUrl: 'https://api.github.com/user',
      scope: 'read:user',
    },
    description: 'Đăng nhập trực tiếp GitHub Copilot bằng mã thiết bị tự động (không cần dán URL).',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter (Đa model: Claude, GPT, Gemini)',
    category: 'oauth',
    authTypes: ['oauth', 'apikey'],
    defaultModel: 'anthropic/claude-sonnet-4.6',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: 'openai',
    models: [
      { id: 'anthropic/claude-sonnet-4.6', name: 'Claude Sonnet 4.6' },
      { id: 'anthropic/claude-opus-4.6', name: 'Claude Opus 4.6' },
      { id: 'openai/gpt-5.4', name: 'GPT-5.4' },
      { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'google/gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'deepseek/deepseek-chat-v3-0324', name: 'DeepSeek V3' },
    ],
    oauth: {
      flowType: 'domain_callback_pkce',
      authorizeUrl: 'https://openrouter.ai/auth',
      tokenUrl: 'https://openrouter.ai/api/v1/auth/keys',
    },
    description: 'Đăng nhập 1 chạm trả về trực tiếp đúng tên miền web của bạn (tự đóng tab, không cần dán URL).',
  },
  {
    id: 'antigravity',
    name: 'Google Gemini / Antigravity',
    category: 'oauth',
    authTypes: ['oauth', 'apikey'],
    defaultModel: 'gemini-2.5-flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiFormat: 'gemini',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash' },
      { id: 'gemini-4-neon', name: 'Gemini 4 Neon' },
      { id: 'gemini-4-argon', name: 'Gemini 4 Argon' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
    ],
    oauth: {
      flowType: 'domain_callback_google',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      userInfoUrl: 'https://www.googleapis.com/oauth2/v2/userinfo',
      scope: 'openid email profile https://www.googleapis.com/auth/generative-language.retriever https://www.googleapis.com/auth/cloud-platform',
    },
    description: 'Đăng nhập Google OAuth trả về trực tiếp đúng tên miền web của bạn hoặc dùng Gemini API Key.',
  },
  {
    id: 'claude',
    name: 'Claude (Anthropic)',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'claude-sonnet-4-6',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    apiFormat: 'anthropic',
    models: [
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5' },
      { id: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
      { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5' },
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
      { id: 'claude-opus-4-6', name: 'Claude Opus 4.6' },
      { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5' },
    ],
    description: 'Kết nối trực tiếp Anthropic Claude API bằng API Key (hỗ trợ tự tải danh sách model thật).',
  },
  {
    id: 'openai',
    name: 'OpenAI API',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'gpt-4.1',
    baseUrl: 'https://api.openai.com/v1',
    apiFormat: 'openai',
    models: [
      { id: 'gpt-5.4', name: 'GPT-5.4' },
      { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini' },
      { id: 'gpt-4.1', name: 'GPT-4.1' },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini' },
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'o4-mini', name: 'o4-mini' },
    ],
    description: 'Kết nối OpenAI Platform bằng API Key chính thức.',
  },
  {
    id: 'google-ai',
    name: 'Google AI Studio (Gemini API)',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'gemini-2.5-flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiFormat: 'gemini',
    models: [
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
    ],
    description: 'Kết nối Google AI Studio bằng API Key.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'deepseek-chat',
    baseUrl: 'https://api.deepseek.com/v1',
    apiFormat: 'openai',
    models: [
      { id: 'deepseek-chat', name: 'DeepSeek Chat (V3)' },
      { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner (R1)' },
    ],
    description: 'Kết nối DeepSeek API.',
  },
  {
    id: 'groq',
    name: 'Groq',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'llama-3.3-70b-versatile',
    baseUrl: 'https://api.groq.com/openai/v1',
    apiFormat: 'openai',
    models: [
      { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B' },
      { id: 'qwen-qwq-32b', name: 'Qwen QwQ 32B' },
    ],
    description: 'Kết nối Groq Cloud tốc độ cao.',
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'grok-3',
    baseUrl: 'https://api.x.ai/v1',
    apiFormat: 'openai',
    models: [
      { id: 'grok-3', name: 'Grok 3' },
      { id: 'grok-3-mini', name: 'Grok 3 Mini' },
    ],
    description: 'Kết nối xAI Grok.',
  },
  {
    id: 'custom',
    name: 'OpenAI-Compatible tùy chỉnh',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'gpt-4o-mini',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiFormat: 'openai',
    models: [],
    description: 'Kết nối Ollama, LM Studio, LiteLLM, vLLM hoặc cổng OpenAI-compatible bất kỳ.',
  },
];

export function getProviderSpec(providerId) {
  return AI_PROVIDER_CATALOG.find((p) => p.id === providerId) || AI_PROVIDER_CATALOG[AI_PROVIDER_CATALOG.length - 1];
}

export function serializeConnection(row) {
  if (!row) return null;
  const spec = getProviderSpec(row.provider);
  const apiKeyPlain = decryptAiSecret(row.api_key_enc);
  const accessPlain = decryptAiSecret(row.access_token_enc);
  const meta = safeJsonParse(row.provider_meta_json, {});
  const cachedModels = Array.isArray(meta.discoveredModels) && meta.discoveredModels.length > 0
    ? meta.discoveredModels
    : (spec.models || []);
  let defaultModel = row.default_model || spec.defaultModel;
  if (row.provider === 'codex' && CODEX_DEPRECATED_MODELS.has(defaultModel)) {
    defaultModel = cachedModels[0]?.id || spec.defaultModel;
  }

  return {
    id: row.id,
    ownerId: row.owner_id,
    provider: row.provider,
    providerName: spec.name,
    apiFormat: spec.apiFormat,
    authType: row.auth_type,
    name: row.name,
    email: row.email || '',
    baseUrl: row.base_url || spec.baseUrl,
    defaultModel,
    models: cachedModels,
    hasApiKey: Boolean(apiKeyPlain),
    apiKey: apiKeyPlain || '',
    maskedKey: apiKeyPlain ? maskSecretValue(apiKeyPlain) : (accessPlain ? maskSecretValue(accessPlain) : ''),
    hasAccessToken: Boolean(accessPlain),
    hasRefreshToken: Boolean(row.refresh_token_enc),
    expiresAt: row.expires_at || '',
    status: row.status || 'active',
    priority: Number(row.priority || 100),
    usageCount: Number(row.usage_count || 0),
    lastUsedAt: row.last_used_at || '',
    lastError: row.last_error || '',
    meta,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAiConnections(ownerId) {
  const rows = await db.prepare(
    'SELECT * FROM ai_provider_connections WHERE owner_id = ? ORDER BY priority ASC, updated_at DESC',
  ).all(ownerId);
  return rows.map(serializeConnection);
}

export async function createAiConnection(ownerId, payload) {
  const provider = String(payload.provider || 'openai').trim();
  const spec = getProviderSpec(provider);
  const authType = String(payload.authType || (spec.authTypes.includes('apikey') ? 'apikey' : spec.authTypes[0])).trim();
  const name = String(payload.name || spec.name).trim().slice(0, 120);
  const email = String(payload.email || '').trim().slice(0, 160);
  const baseUrl = String(payload.baseUrl || spec.baseUrl || '').trim().replace(/\/+$/, '');
  let defaultModel = String(payload.defaultModel || spec.defaultModel || '').trim().slice(0, 160);
  if (provider === 'codex' && CODEX_DEPRECATED_MODELS.has(defaultModel)) {
    defaultModel = spec.defaultModel;
  }
  const priority = Number.isFinite(Number(payload.priority)) ? Math.max(1, Math.min(999, Number(payload.priority))) : 100;
  const apiKey = String(payload.apiKey || '').trim();
  const accessToken = String(payload.accessToken || '').trim();
  const refreshToken = String(payload.refreshToken || '').trim();
  const idToken = String(payload.idToken || '').trim();
  const expiresAt = String(payload.expiresAt || '').trim();
  const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};

  if (authType === 'apikey' && !apiKey && provider !== 'custom') {
    throw new Error('Vui lòng nhập API Key cho nhà cung cấp này.');
  }
  if ((authType === 'oauth' || authType === 'device_code') && !accessToken && !apiKey) {
    throw new Error('Thiếu token xác thực sau khi đăng nhập.');
  }

  const id = crypto.randomUUID();
  const ts = nowIso();
  await db.prepare(`
    INSERT INTO ai_provider_connections (
      id, owner_id, provider, auth_type, name, email, base_url, default_model,
      api_key_enc, access_token_enc, refresh_token_enc, id_token_enc, expires_at,
      provider_meta_json, status, priority, usage_count, last_used_at, last_error, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 0, '', '', ?, ?)
  `).run(
    id,
    ownerId,
    provider,
    authType,
    name,
    email,
    baseUrl,
    defaultModel,
    apiKey,
    encryptAiSecret(accessToken),
    encryptAiSecret(refreshToken),
    encryptAiSecret(idToken),
    expiresAt,
    JSON.stringify(meta),
    priority,
    ts,
    ts,
  );
  const row = await db.prepare('SELECT * FROM ai_provider_connections WHERE id = ?').get(id);
  // Best-effort live model discovery right after connecting
  try {
    await discoverConnectionModels(ownerId, id);
    const refreshedRow = await db.prepare('SELECT * FROM ai_provider_connections WHERE id = ?').get(id);
    return serializeConnection(refreshedRow);
  } catch {
    return serializeConnection(row);
  }
}

export async function updateAiConnection(ownerId, id, payload) {
  const existing = await db.prepare('SELECT * FROM ai_provider_connections WHERE id = ? AND owner_id = ?').get(id, ownerId);
  if (!existing) return null;
  const ts = nowIso();
  const name = payload.name !== undefined ? String(payload.name || '').trim().slice(0, 120) || existing.name : existing.name;
  const baseUrl = payload.baseUrl !== undefined ? String(payload.baseUrl || '').trim().replace(/\/+$/, '') : existing.base_url;
  const defaultModel = payload.defaultModel !== undefined ? String(payload.defaultModel || '').trim().slice(0, 160) : existing.default_model;
  const priority = payload.priority !== undefined && Number.isFinite(Number(payload.priority))
    ? Math.max(1, Math.min(999, Number(payload.priority)))
    : existing.priority;
  const status = payload.status && ['active', 'disabled', 'expired'].includes(payload.status) ? payload.status : existing.status;
  const apiKeyEnc = payload.apiKey !== undefined
    ? String(payload.apiKey || '').trim()
    : (decryptAiSecret(existing.api_key_enc) || '');
  const accessTokenEnc = payload.accessToken && String(payload.accessToken).trim()
    ? encryptAiSecret(payload.accessToken)
    : existing.access_token_enc;
  const refreshTokenEnc = payload.refreshToken && String(payload.refreshToken).trim()
    ? encryptAiSecret(payload.refreshToken)
    : existing.refresh_token_enc;

  await db.prepare(`
    UPDATE ai_provider_connections
    SET name = ?, base_url = ?, default_model = ?, priority = ?, status = ?,
        api_key_enc = ?, access_token_enc = ?, refresh_token_enc = ?, last_error = '', updated_at = ?
    WHERE id = ? AND owner_id = ?
  `).run(name, baseUrl, defaultModel, priority, status, apiKeyEnc, accessTokenEnc, refreshTokenEnc, ts, id, ownerId);

  const updated = await db.prepare('SELECT * FROM ai_provider_connections WHERE id = ?').get(id);
  return serializeConnection(updated);
}

export async function deleteAiConnection(ownerId, id) {
  const res = await db.prepare('DELETE FROM ai_provider_connections WHERE id = ? AND owner_id = ?').run(id, ownerId);
  return (res.changes || 0) > 0;
}

// === 1. Direct Domain OAuth Callback Flow (OpenRouter & Google — ZERO URL pasting!) ===

async function getConfiguredGoogleClientCredentials() {
  try {
    const row = await db.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'google_oauth_config'").get();
    const parsed = safeJsonParse(row?.setting_value, {});
    return {
      clientId: String(parsed.clientId || process.env.GOOGLE_CLIENT_ID || '').trim(),
      clientSecret: String(parsed.clientSecret || process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    };
  } catch {
    return {
      clientId: String(process.env.GOOGLE_CLIENT_ID || '').trim(),
      clientSecret: String(process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    };
  }
}

export async function startDomainOAuthFlow(ownerId, { provider, origin, clientId, clientSecret, name, defaultModel }) {
  cleanupPendingAuth();
  const spec = getProviderSpec(provider);
  const cleanOrigin = String(origin || '').replace(/\/+$/, '');
  if (!cleanOrigin || !/^https?:\/\//i.test(cleanOrigin)) {
    throw new Error('Không xác định được tên miền hiện tại để nhận callback OAuth.');
  }
  const callbackUrl = `${cleanOrigin}/api/v1/ai/oauth/callback`;
  const { codeVerifier, codeChallenge, state } = generatePkce();

  let authUrl = '';
  let resolvedClientId = String(clientId || '').trim();
  let resolvedClientSecret = String(clientSecret || '').trim();

  if (provider === 'openrouter') {
    const params = new URLSearchParams({
      callback_url: `${callbackUrl}?state=${encodeURIComponent(state)}`,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    authUrl = `https://openrouter.ai/auth?${params.toString()}`;
  } else if (provider === 'antigravity') {
    if (!resolvedClientId) {
      const configured = await getConfiguredGoogleClientCredentials();
      resolvedClientId = configured.clientId;
      if (!resolvedClientSecret) resolvedClientSecret = configured.clientSecret;
    }
    if (!resolvedClientId) {
      throw new Error(`Chưa có Google OAuth Client ID. Hãy nhập Client ID/Secret đã khai báo Authorized Redirect URI: ${callbackUrl} (hoặc chọn phương thức Gemini API Key).`);
    }
    const params = new URLSearchParams({
      client_id: resolvedClientId,
      redirect_uri: callbackUrl,
      response_type: 'code',
      scope: spec.oauth.scope,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
    });
    authUrl = `${spec.oauth.authorizeUrl}?${params.toString()}`;
  } else {
    throw new Error(`Nhà cung cấp ${spec.name} không hỗ trợ luồng Domain OAuth này.`);
  }

  pendingAuthSessions.set(state, {
    state,
    ownerId,
    provider,
    codeVerifier,
    callbackUrl,
    clientId: resolvedClientId,
    clientSecret: resolvedClientSecret,
    name: String(name || '').trim(),
    defaultModel: String(defaultModel || spec.defaultModel).trim(),
    createdAt: Date.now(),
  });

  return {
    state,
    provider,
    authUrl,
    callbackUrl,
  };
}

export async function handleDomainOAuthCallback({ code, state, error }) {
  cleanupPendingAuth();
  if (error) {
    return { ok: false, message: `Nhà cung cấp từ chối đăng nhập: ${error}` };
  }
  const sess = pendingAuthSessions.get(String(state || '').trim());
  if (!sess) {
    return { ok: false, message: 'Phiên đăng nhập OAuth đã hết hạn hoặc không hợp lệ.' };
  }
  pendingAuthSessions.delete(sess.state);

  if (!code) {
    return { ok: false, message: 'Thiếu mã xác thực (code) trả về từ nhà cung cấp.' };
  }

  try {
    const spec = getProviderSpec(sess.provider);
    if (sess.provider === 'openrouter') {
      const res = await fetch('https://openrouter.ai/api/v1/auth/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          code,
          code_verifier: sess.codeVerifier,
          code_challenge_method: 'S256',
        }),
      });
      if (!res.ok) {
        return { ok: false, message: `OpenRouter đổi khóa thất bại (${res.status}): ${(await res.text()).slice(0, 200)}` };
      }
      const data = await res.json();
      const apiKey = String(data.key || '').trim();
      if (!apiKey) return { ok: false, message: 'OpenRouter không trả về API Key.' };
      const connection = await createAiConnection(sess.ownerId, {
        provider: 'openrouter',
        authType: 'oauth',
        name: sess.name || 'OpenRouter (OAuth)',
        defaultModel: sess.defaultModel || spec.defaultModel,
        apiKey,
        accessToken: apiKey,
      });
      return { ok: true, connection };
    }

    if (sess.provider === 'antigravity') {
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: sess.clientId,
        redirect_uri: sess.callbackUrl,
        code_verifier: sess.codeVerifier,
      });
      if (sess.clientSecret) body.set('client_secret', sess.clientSecret);
      const res = await fetch(spec.oauth.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body,
      });
      if (!res.ok) {
        return { ok: false, message: `Google đổi token thất bại (${res.status}): ${(await res.text()).slice(0, 220)}` };
      }
      const tokens = await res.json();
      let email = '';
      if (tokens.access_token) {
        const uRes = await fetch(spec.oauth.userInfoUrl, {
          headers: { Authorization: `Bearer ${tokens.access_token}` },
        }).catch(() => null);
        if (uRes && uRes.ok) {
          const u = await uRes.json();
          email = u.email || '';
        }
      }
      const expiresAt = tokens.expires_in
        ? new Date(Date.now() + Number(tokens.expires_in) * 1000).toISOString()
        : '';
      const connection = await createAiConnection(sess.ownerId, {
        provider: 'antigravity',
        authType: 'oauth',
        name: sess.name || (email ? `Google Gemini (${email})` : 'Google Gemini / Antigravity'),
        email,
        defaultModel: sess.defaultModel || spec.defaultModel,
        accessToken: tokens.access_token || '',
        refreshToken: tokens.refresh_token || '',
        idToken: tokens.id_token || '',
        expiresAt,
        meta: { clientId: sess.clientId, clientSecretEnc: encryptAiSecret(sess.clientSecret) },
      });
      return { ok: true, connection };
    }

    return { ok: false, message: 'Nhà cung cấp không hỗ trợ callback này.' };
  } catch (err) {
    return { ok: false, message: String(err?.message || err || 'Lỗi xác thực OAuth.') };
  }
}

// === 2. Official Device Code Auto-Login (OpenAI Codex & GitHub Copilot — ZERO localhost, ZERO pasting!) ===

export async function startDeviceAuthFlow(ownerId, providerId) {
  cleanupPendingAuth();
  const spec = getProviderSpec(providerId);

  if (providerId === 'codex') {
    const res = await fetch(spec.oauth.deviceUserCodeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ client_id: spec.oauth.clientId }),
    });
    if (!res.ok) {
      throw new Error(`Không khởi tạo được mã thiết bị OpenAI Codex (${res.status}): ${(await res.text()).slice(0, 220)}`);
    }
    const data = await res.json();
    const userCode = String(data.user_code || data.usercode || '').trim();
    const deviceAuthId = String(data.device_auth_id || '').trim();
    const interval = Math.max(4, Number(data.interval || 5));
    if (!userCode || !deviceAuthId) {
      throw new Error('OpenAI không trả về mã thiết bị hợp lệ.');
    }
    const sessionId = crypto.randomUUID();
    pendingAuthSessions.set(sessionId, {
      sessionId,
      ownerId,
      providerId: 'codex',
      deviceAuthId,
      userCode,
      interval,
      createdAt: Date.now(),
    });
    const baseVerifyUri = spec.oauth.verificationUrl;
    const verificationUriComplete = data.verification_uri_complete
      || `${baseVerifyUri}?user_code=${encodeURIComponent(userCode)}`;
    return {
      sessionId,
      provider: 'codex',
      userCode,
      verificationUri: baseVerifyUri,
      verificationUriComplete,
      interval,
      expiresIn: 900,
    };
  }

  if (providerId === 'github') {
    const res = await fetch(spec.oauth.deviceCodeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: spec.oauth.clientId,
        scope: spec.oauth.scope,
      }),
    });
    if (!res.ok) {
      throw new Error(`Không khởi tạo được GitHub Device Code (${res.status}): ${(await res.text()).slice(0, 220)}`);
    }
    const data = await res.json();
    const interval = Math.max(5, Number(data.interval || 5));
    const sessionId = crypto.randomUUID();
    pendingAuthSessions.set(sessionId, {
      sessionId,
      ownerId,
      providerId: 'github',
      deviceCode: data.device_code,
      interval,
      lastPollAt: Date.now(),
      createdAt: Date.now(),
    });
    const baseVerifyUri = data.verification_uri || 'https://github.com/login/device';
    const verificationUriComplete = data.verification_uri_complete
      || `${baseVerifyUri}?user_code=${encodeURIComponent(data.user_code || '')}`;
    return {
      sessionId,
      provider: 'github',
      userCode: data.user_code,
      verificationUri: baseVerifyUri,
      verificationUriComplete,
      interval,
      expiresIn: Number(data.expires_in || 900),
    };
  }

  throw new Error(`Nhà cung cấp ${spec.name} không dùng Device Code Flow.`);
}

export async function pollDeviceAuthFlow(ownerId, { sessionId, name, defaultModel }) {
  cleanupPendingAuth();
  const sess = pendingAuthSessions.get(sessionId);
  if (!sess || sess.ownerId !== ownerId) {
    throw new Error('Phiên đăng nhập thiết bị đã hết hạn. Vui lòng thử lại.');
  }
  const spec = getProviderSpec(sess.providerId);

  if (sess.providerId === 'codex') {
    const pollRes = await fetch(spec.oauth.deviceTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        device_auth_id: sess.deviceAuthId,
        user_code: sess.userCode,
      }),
    });
    if (pollRes.status === 403 || pollRes.status === 404) {
      return { status: 'pending' };
    }
    if (!pollRes.ok) {
      const errText = await pollRes.text();
      pendingAuthSessions.delete(sessionId);
      throw new Error(`Xác thực thiết bị OpenAI thất bại (${pollRes.status}): ${errText.slice(0, 220)}`);
    }
    const codeResp = await pollRes.json();
    const tokenRes = await fetch(spec.oauth.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: spec.oauth.clientId,
        code: codeResp.authorization_code,
        redirect_uri: spec.oauth.deviceRedirectUri,
        code_verifier: codeResp.code_verifier,
      }),
    });
    if (!tokenRes.ok) {
      pendingAuthSessions.delete(sessionId);
      throw new Error(`Đổi token OpenAI Codex thất bại (${tokenRes.status}): ${(await tokenRes.text()).slice(0, 260)}`);
    }
    const tokens = await tokenRes.json();
    pendingAuthSessions.delete(sessionId);

    const jwtInfo = decodeJwtPayload(tokens.id_token || tokens.access_token);
    const email = jwtInfo.email || '';
    const expiresAt = tokens.expires_in
      ? new Date(Date.now() + Number(tokens.expires_in) * 1000).toISOString()
      : '';
    const meta = { clientId: spec.oauth.clientId };
    if (jwtInfo['https://api.openai.com/auth']?.chatgpt_account_id) {
      meta.chatgptAccountId = jwtInfo['https://api.openai.com/auth'].chatgpt_account_id;
    }

    const connection = await createAiConnection(ownerId, {
      provider: 'codex',
      authType: 'device_code',
      name: name || (email ? `OpenAI Codex / ChatGPT (${email})` : 'OpenAI Codex / ChatGPT'),
      email,
      defaultModel: defaultModel || spec.defaultModel,
      accessToken: tokens.access_token || '',
      refreshToken: tokens.refresh_token || '',
      idToken: tokens.id_token || '',
      expiresAt,
      meta,
    });
    return { status: 'connected', connection };
  }

  if (sess.providerId === 'github') {
    const minIntervalMs = Math.max(5, Number(sess.interval || 5)) * 1000 + 600;
    const elapsedMs = Date.now() - Number(sess.lastPollAt || 0);
    if (sess.lastPollAt && elapsedMs < minIntervalMs) {
      const waitSec = Math.max(1, Math.ceil((minIntervalMs - elapsedMs) / 1000));
      return {
        status: 'pending',
        error: 'authorization_pending',
        interval: Number(sess.interval || 5),
        retryAfterSeconds: waitSec,
      };
    }

    const res = await fetch(spec.oauth.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        client_id: spec.oauth.clientId,
        device_code: sess.deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    });
    sess.lastPollAt = Date.now();
    const data = await res.json();
    if (data.error === 'slow_down') {
      const nextInterval = Math.max(Number(data.interval || 0), Number(sess.interval || 5) + 5);
      sess.interval = nextInterval;
      return {
        status: 'pending',
        error: 'slow_down',
        interval: nextInterval,
        retryAfterSeconds: nextInterval + 1,
      };
    }
    if (data.error === 'authorization_pending') {
      return {
        status: 'pending',
        error: 'authorization_pending',
        interval: Number(sess.interval || 5),
        retryAfterSeconds: Number(sess.interval || 5) + 1,
      };
    }
    if (data.error) {
      pendingAuthSessions.delete(sessionId);
      throw new Error(data.error_description || data.error);
    }
    if (!data.access_token) {
      return {
        status: 'pending',
        interval: Number(sess.interval || 5),
        retryAfterSeconds: Number(sess.interval || 5) + 1,
      };
    }

    const [copilotRes, userRes] = await Promise.all([
      fetch(spec.oauth.copilotTokenUrl, {
        headers: {
          Authorization: `token ${data.access_token}`,
          Accept: 'application/json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Editor-Version': 'vscode/1.110.0',
          'Editor-Plugin-Version': 'copilot-chat/0.38.0',
          'User-Agent': 'GitHubCopilotChat/0.38.0',
        },
      }).catch(() => null),
      fetch(spec.oauth.userInfoUrl, {
        headers: {
          Authorization: `Bearer ${data.access_token}`,
          Accept: 'application/json',
          'User-Agent': 'GitHubCopilotChat/0.38.0',
        },
      }).catch(() => null),
    ]);
    const copilotData = copilotRes && copilotRes.ok ? await copilotRes.json() : {};
    const userInfo = userRes && userRes.ok ? await userRes.json() : {};
    pendingAuthSessions.delete(sessionId);

    const connection = await createAiConnection(ownerId, {
      provider: 'github',
      authType: 'device_code',
      name: name || (userInfo.login ? `GitHub Copilot (${userInfo.login})` : 'GitHub Copilot'),
      email: userInfo.email || userInfo.login || '',
      defaultModel: defaultModel || spec.defaultModel,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || '',
      expiresAt: copilotData.expires_at ? new Date(Number(copilotData.expires_at) * 1000).toISOString() : '',
      meta: {
        copilotToken: copilotData.token || '',
        copilotTokenExpiresAt: copilotData.expires_at || 0,
        githubLogin: userInfo.login || '',
      },
    });
    return { status: 'connected', connection };
  }

  throw new Error('Nhà cung cấp thiết bị không hợp lệ.');
}

// === 3. Token Refresh & Live Model Discovery ===

async function ensureFreshToken(connRow) {
  const spec = getProviderSpec(connRow.provider);
  const meta = safeJsonParse(connRow.provider_meta_json, {});
  let accessToken = decryptAiSecret(connRow.access_token_enc);
  const refreshToken = decryptAiSecret(connRow.refresh_token_enc);
  const apiKey = decryptAiSecret(connRow.api_key_enc);

  if (connRow.auth_type === 'apikey') {
    return { token: apiKey, meta };
  }

  if (connRow.provider === 'openrouter') {
    return { token: apiKey || accessToken, meta };
  }

  if (connRow.provider === 'github' && accessToken) {
    const expSec = Number(meta.copilotTokenExpiresAt || 0);
    if (meta.copilotToken && expSec > Math.floor(Date.now() / 1000) + 120) {
      return { token: meta.copilotToken, meta };
    }
    const copilotRes = await fetch(spec.oauth.copilotTokenUrl, {
      headers: {
        Authorization: `token ${accessToken}`,
        Accept: 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Editor-Version': 'vscode/1.110.0',
        'Editor-Plugin-Version': 'copilot-chat/0.38.0',
        'User-Agent': 'GitHubCopilotChat/0.38.0',
      },
    });
    if (copilotRes.ok) {
      const copilotData = await copilotRes.json();
      const nextMeta = { ...meta, copilotToken: copilotData.token || '', copilotTokenExpiresAt: copilotData.expires_at || 0 };
      await db.prepare('UPDATE ai_provider_connections SET provider_meta_json = ?, expires_at = ?, updated_at = ? WHERE id = ?')
        .run(JSON.stringify(nextMeta), copilotData.expires_at ? new Date(Number(copilotData.expires_at) * 1000).toISOString() : '', nowIso(), connRow.id);
      return { token: nextMeta.copilotToken || accessToken, meta: nextMeta };
    }
    return { token: meta.copilotToken || accessToken, meta };
  }

  const expiresMs = connRow.expires_at ? Date.parse(connRow.expires_at) : 0;
  if (refreshToken && expiresMs > 0 && expiresMs < Date.now() + 5 * 60 * 1000 && spec.oauth?.tokenUrl) {
    try {
      const form = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: meta.clientId || spec.oauth.clientId || '',
      });
      const cs = decryptAiSecret(meta.clientSecretEnc);
      if (cs) form.set('client_secret', cs);
      const res = await fetch(spec.oauth.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: form,
      });
      if (res.ok) {
        const refreshed = await res.json();
        if (refreshed.access_token) {
          accessToken = refreshed.access_token;
          const nextExpires = refreshed.expires_in
            ? new Date(Date.now() + Number(refreshed.expires_in) * 1000).toISOString()
            : connRow.expires_at;
          await db.prepare(`
            UPDATE ai_provider_connections
            SET access_token_enc = ?, refresh_token_enc = ?, expires_at = ?, status = 'active', last_error = '', updated_at = ?
            WHERE id = ?
          `).run(
            encryptAiSecret(accessToken),
            refreshed.refresh_token ? encryptAiSecret(refreshed.refresh_token) : connRow.refresh_token_enc,
            nextExpires,
            nowIso(),
            connRow.id,
          );
        }
      }
    } catch {
      // Keep existing token
    }
  }

  return { token: accessToken || apiKey, meta };
}

export async function fetchLiveModelsForConnectionRow(connRow) {
  const spec = getProviderSpec(connRow.provider);
  const { token, meta } = await ensureFreshToken(connRow);
  const fallbackModels = spec.models || [];

  try {
    if (connRow.provider === 'codex' && connRow.auth_type !== 'apikey') {
      const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        originator: 'codex_cli_rs',
        'User-Agent': `codex_cli_rs/${CODEX_CLI_VERSION}`,
        version: CODEX_CLI_VERSION,
      };
      if (meta?.chatgptAccountId) headers['chatgpt-account-id'] = meta.chatgptAccountId;
      const res = await fetch(`https://chatgpt.com/backend-api/codex/models?client_version=${CODEX_CLI_VERSION}`, { headers });
      if (res.ok) {
        const data = await res.json();
        const rawList = Array.isArray(data.models) ? data.models : (Array.isArray(data.data) ? data.data : []);
        const models = rawList
          .filter((m) => m && (m.slug || m.id))
          .filter((m) => m.visibility !== 'hide' && m.supported_in_api !== false)
          .map((m) => ({
            id: String(m.slug || m.id),
            name: String(m.display_name || m.title || m.slug || m.id),
          }));
        if (models.length > 0) return models;
      }
      return fallbackModels;
    }

    if (connRow.provider === 'github') {
      const res = await fetch('https://api.githubcopilot.com/models', {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'copilot-integration-id': 'vscode-chat',
          'editor-version': 'vscode/1.110.0',
          'editor-plugin-version': 'copilot-chat/0.38.0',
        },
      });
      if (res.ok) {
        const data = await res.json();
        const rawList = Array.isArray(data.data) ? data.data : [];
        const models = rawList
          .filter((m) => m && m.id && m.model_picker_enabled !== false)
          .map((m) => ({ id: String(m.id), name: String(m.name || m.id) }));
        if (models.length > 0) return models;
      }
      return fallbackModels;
    }

    if (spec.apiFormat === 'anthropic') {
      const headers = { 'anthropic-version': '2023-06-01', Accept: 'application/json' };
      if (connRow.auth_type === 'oauth') headers.Authorization = `Bearer ${token}`;
      else headers['x-api-key'] = token;
      const res = await fetch('https://api.anthropic.com/v1/models', { headers });
      if (res.ok) {
        const data = await res.json();
        const models = (data.data || []).map((m) => ({ id: String(m.id), name: String(m.display_name || m.id) }));
        if (models.length > 0) return models;
      }
      return fallbackModels;
    }

    if (spec.apiFormat === 'gemini') {
      const base = (connRow.base_url || spec.baseUrl).replace(/\/+$/, '');
      const url = connRow.auth_type === 'oauth'
        ? `${base}/models`
        : `${base}/models?key=${encodeURIComponent(token)}`;
      const headers = connRow.auth_type === 'oauth' ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(url, { headers });
      if (res.ok) {
        const data = await res.json();
        const models = (data.models || [])
          .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map((m) => ({
            id: String(m.name || '').replace(/^models\//, ''),
            name: String(m.displayName || m.name || '').replace(/^models\//, ''),
          }))
          .filter((m) => m.id);
        if (models.length > 0) return models;
      }
      return fallbackModels;
    }

    // Standard OpenAI-compatible /models
    const base = (connRow.base_url || spec.baseUrl).replace(/\/chat\/completions$/, '').replace(/\/+$/, '');
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${base}/models`, { headers });
    if (res.ok) {
      const data = await res.json();
      const rawList = Array.isArray(data.data) ? data.data : [];
      const models = rawList
        .slice(0, 300)
        .filter((m) => m && m.id)
        .map((m) => ({ id: String(m.id), name: String(m.name || m.id) }));
      if (models.length > 0) return models;
    }
  } catch {
    // Fall back to curated catalog
  }
  return fallbackModels;
}

export async function discoverConnectionModels(ownerId, id) {
  const row = await db.prepare('SELECT * FROM ai_provider_connections WHERE id = ? AND owner_id = ?').get(id, ownerId);
  if (!row) throw new Error('Không tìm thấy kết nối AI.');
  const models = await fetchLiveModelsForConnectionRow(row);
  const meta = safeJsonParse(row.provider_meta_json, {});
  const nextMeta = { ...meta, discoveredModels: models, modelsSyncedAt: nowIso() };
  let nextDefaultModel = row.default_model;
  if (models.length > 0 && (!nextDefaultModel || !models.some((m) => m.id === nextDefaultModel))) {
    const preferred = models.find((m) => /gpt-6|gpt-5|gpt-4\.1|gpt-4o|claude-sonnet|gemini-2\.5/i.test(m.id));
    nextDefaultModel = preferred?.id || models[0].id;
  }
  await db.prepare('UPDATE ai_provider_connections SET default_model = ?, provider_meta_json = ?, updated_at = ? WHERE id = ?')
    .run(nextDefaultModel, JSON.stringify(nextMeta), nowIso(), row.id);
  return { models, defaultModel: nextDefaultModel };
}

// === 4. Unified Multimodal Tool-Calling LLM Adapters ===

function splitDataUrl(dataUrl) {
  const m = /^data:([^;,]+);base64,(.+)$/i.exec(String(dataUrl || '').trim());
  if (!m) return null;
  return { mimeType: m[1], base64: m[2] };
}

function buildTextFromAttachments(attachments) {
  if (!Array.isArray(attachments) || !attachments.length) return '';
  const sections = [];
  for (const att of attachments) {
    if (!att) continue;
    const header = `[Tệp đính kèm: ${att.name || 'file'} | ${att.mimeType || 'application/octet-stream'} | ${Number(att.size || 0).toLocaleString('vi-VN')} bytes]`;
    if (att.textContent) {
      sections.push(`${header}\n${String(att.textContent).slice(0, 40000)}`);
    } else if (!String(att.mimeType || '').startsWith('image/') && att.mimeType !== 'application/pdf') {
      sections.push(`${header}\n(Tệp nhị phân đính kèm)`);
    }
  }
  return sections.join('\n\n');
}

async function callOpenAiCompatible({ baseUrl, token, model, messages, tools, extraHeaders = {} }) {
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...extraHeaders,
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const formattedMessages = messages.map((m) => {
    if (m.role !== 'user' || !Array.isArray(m.attachments) || !m.attachments.length) {
      const { attachments: _a, ...rest } = m;
      return rest;
    }
    const extraText = buildTextFromAttachments(m.attachments);
    const fullText = [String(m.content || ''), extraText].filter(Boolean).join('\n\n');
    const imageAtts = m.attachments.filter((a) => String(a?.mimeType || '').startsWith('image/') && a?.dataUrl);
    if (!imageAtts.length) {
      return { role: 'user', content: fullText };
    }
    const parts = [];
    if (fullText) parts.push({ type: 'text', text: fullText });
    for (const img of imageAtts) {
      parts.push({ type: 'image_url', image_url: { url: img.dataUrl } });
    }
    return { role: 'user', content: parts };
  });

  const body = { model, messages: formattedMessages, temperature: 0.2 };
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema || { type: 'object', properties: {} },
      },
    }));
    body.tool_choice = 'auto';
  }

  const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }
  const data = await res.json();
  const choice = data.choices?.[0]?.message || {};
  const toolCalls = Array.isArray(choice.tool_calls)
    ? choice.tool_calls.map((tc) => ({
      id: tc.id || `call_${crypto.randomUUID().slice(0, 12)}`,
      name: tc.function?.name || '',
      args: safeJsonParse(tc.function?.arguments || '{}', {}),
    }))
    : [];
  return {
    content: typeof choice.content === 'string' ? choice.content : '',
    toolCalls,
    tokensUsed: Number(data.usage?.total_tokens || 0),
  };
}

async function sendCodexResponsesRequest({ baseUrl, token, model, messages, tools, meta }) {
  const systemMsg = messages.find((m) => m.role === 'system')?.content || 'You are an ERP AI Agent.';
  const input = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      const atts = Array.isArray(m.attachments) ? m.attachments : [];
      const extraText = buildTextFromAttachments(atts);
      const fullText = [String(m.content || ''), extraText].filter(Boolean).join('\n\n');
      const contentParts = [];
      if (fullText) contentParts.push({ type: 'input_text', text: fullText });
      for (const att of atts) {
        if (String(att?.mimeType || '').startsWith('image/') && att?.dataUrl) {
          contentParts.push({ type: 'input_image', image_url: att.dataUrl });
        } else if (att?.mimeType === 'application/pdf' && att?.dataUrl) {
          contentParts.push({ type: 'input_file', filename: att.name || 'document.pdf', file_data: att.dataUrl });
        }
      }
      input.push({ role: 'user', content: contentParts.length ? contentParts : [{ type: 'input_text', text: '' }] });
    } else if (m.role === 'assistant') {
      if (m.content) {
        input.push({ role: 'assistant', content: [{ type: 'output_text', text: String(m.content) }] });
      }
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          input.push({
            type: 'function_call',
            call_id: tc.id,
            name: tc.function?.name || tc.name,
            arguments: typeof tc.function?.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.args || {}),
          });
        }
      }
    } else if (m.role === 'tool') {
      input.push({
        type: 'function_call_output',
        call_id: m.tool_call_id,
        output: String(m.content || ''),
      });
    }
  }

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    Authorization: `Bearer ${token}`,
    originator: 'codex_cli_rs',
    'User-Agent': `codex_cli_rs/${CODEX_CLI_VERSION}`,
    version: CODEX_CLI_VERSION,
  };
  if (meta?.chatgptAccountId) headers['chatgpt-account-id'] = meta.chatgptAccountId;

  const body = {
    model,
    instructions: systemMsg,
    input,
    store: false,
    stream: true,
    tools: (tools || []).map((t) => ({
      type: 'function',
      name: t.name,
      description: t.description,
      parameters: t.inputSchema || { type: 'object', properties: {} },
    })),
  };

  const res = await fetch(baseUrl || 'https://chatgpt.com/backend-api/codex/responses', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`Codex HTTP ${res.status}: ${errText.slice(0, 400)}`);
    err.status = res.status;
    err.rawBody = errText;
    throw err;
  }

  const rawText = await res.text();
  let content = '';
  const toolCalls = [];
  let tokensUsed = 0;

  for (const line of rawText.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue;
    const payloadStr = line.slice(5).trim();
    if (!payloadStr || payloadStr === '[DONE]') continue;
    const evt = safeJsonParse(payloadStr, null);
    if (!evt) continue;
    if (evt.type === 'response.output_text.delta' && typeof evt.delta === 'string') {
      content += evt.delta;
    } else if (evt.type === 'response.output_item.done' && evt.item?.type === 'function_call') {
      toolCalls.push({
        id: evt.item.call_id || evt.item.id || `call_${crypto.randomUUID().slice(0, 12)}`,
        name: evt.item.name || '',
        args: safeJsonParse(evt.item.arguments || '{}', {}),
      });
    } else if (evt.type === 'response.completed' && evt.response?.usage?.total_tokens) {
      tokensUsed = Number(evt.response.usage.total_tokens || 0);
    }
  }

  return { content, toolCalls, tokensUsed, usedModel: model };
}

async function callAnthropicMessages({ baseUrl, token, authType, model, messages, tools }) {
  const endpoint = baseUrl.includes('/messages')
    ? baseUrl
    : `${baseUrl.replace(/\/+$/, '')}/messages`;
  const systemText = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const anthropicMessages = [];

  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      const atts = Array.isArray(m.attachments) ? m.attachments : [];
      const extraText = buildTextFromAttachments(atts);
      const fullText = [String(m.content || ''), extraText].filter(Boolean).join('\n\n');
      const blocks = [];
      for (const att of atts) {
        const parsed = splitDataUrl(att?.dataUrl);
        if (!parsed) continue;
        if (parsed.mimeType.startsWith('image/')) {
          blocks.push({ type: 'image', source: { type: 'base64', media_type: parsed.mimeType, data: parsed.base64 } });
        } else if (parsed.mimeType === 'application/pdf') {
          blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: parsed.base64 } });
        }
      }
      if (fullText) blocks.push({ type: 'text', text: fullText });
      anthropicMessages.push({ role: 'user', content: blocks.length ? blocks : String(m.content || '') });
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: String(m.content) });
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          blocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function?.name || tc.name,
            input: typeof tc.function?.arguments === 'string'
              ? safeJsonParse(tc.function.arguments, {})
              : (tc.args || {}),
          });
        }
      }
      if (blocks.length) anthropicMessages.push({ role: 'assistant', content: blocks });
    } else if (m.role === 'tool') {
      const block = { type: 'tool_result', tool_use_id: m.tool_call_id, content: String(m.content || '') };
      const prev = anthropicMessages[anthropicMessages.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) prev.content.push(block);
      else anthropicMessages.push({ role: 'user', content: [block] });
    }
  }

  const headers = { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' };
  if (authType === 'oauth') {
    headers.Authorization = `Bearer ${token}`;
    headers['anthropic-beta'] = 'claude-code-20250219,oauth-2025-04-20';
  } else {
    headers['x-api-key'] = token;
  }

  const body = { model, max_tokens: 4096, system: systemText || undefined, messages: anthropicMessages };
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema || { type: 'object', properties: {} },
    }));
  }

  const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const data = await res.json();
  const textParts = [];
  const toolCalls = [];
  for (const block of Array.isArray(data.content) ? data.content : []) {
    if (block.type === 'text') textParts.push(block.text || '');
    if (block.type === 'tool_use') {
      toolCalls.push({
        id: block.id || `call_${crypto.randomUUID().slice(0, 12)}`,
        name: block.name || '',
        args: block.input && typeof block.input === 'object' ? block.input : {},
      });
    }
  }
  return {
    content: textParts.join('\n').trim(),
    toolCalls,
    tokensUsed: Number((data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0)),
  };
}

async function callGeminiGenerate({ baseUrl, token, authType, model, messages, tools }) {
  const cleanBase = (baseUrl || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');
  const cleanModel = model.replace(/^models\//, '');
  const url = authType === 'oauth'
    ? `${cleanBase}/models/${encodeURIComponent(cleanModel)}:generateContent`
    : `${cleanBase}/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(token)}`;

  const systemText = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      const atts = Array.isArray(m.attachments) ? m.attachments : [];
      const extraText = buildTextFromAttachments(atts);
      const fullText = [String(m.content || ''), extraText].filter(Boolean).join('\n\n');
      const parts = [];
      if (fullText) parts.push({ text: fullText });
      for (const att of atts) {
        const parsed = splitDataUrl(att?.dataUrl);
        if (!parsed) continue;
        if (parsed.mimeType.startsWith('image/') || parsed.mimeType === 'application/pdf') {
          parts.push({ inlineData: { mimeType: parsed.mimeType, data: parsed.base64 } });
        }
      }
      contents.push({ role: 'user', parts: parts.length ? parts : [{ text: '' }] });
    } else if (m.role === 'assistant') {
      const parts = [];
      if (m.content) parts.push({ text: String(m.content) });
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          parts.push({
            functionCall: {
              name: tc.function?.name || tc.name,
              args: typeof tc.function?.arguments === 'string' ? safeJsonParse(tc.function.arguments, {}) : (tc.args || {}),
            },
          });
        }
      }
      if (parts.length) contents.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      contents.push({
        role: 'user',
        parts: [{
          functionResponse: {
            name: m.name || 'tool',
            response: { result: safeJsonParse(m.content, { output: String(m.content || '') }) },
          },
        }],
      });
    }
  }

  const headers = { 'Content-Type': 'application/json' };
  if (authType === 'oauth' && token) headers.Authorization = `Bearer ${token}`;

  const body = { contents, generationConfig: { temperature: 0.2 } };
  if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = [{
      functionDeclarations: tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: t.inputSchema || { type: 'object', properties: {} },
      })),
    }];
  }

  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`);
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const textParts = [];
  const toolCalls = [];
  for (const p of parts) {
    if (p.text) textParts.push(p.text);
    if (p.functionCall) {
      toolCalls.push({
        id: `call_${crypto.randomUUID().slice(0, 12)}`,
        name: p.functionCall.name || '',
        args: p.functionCall.args && typeof p.functionCall.args === 'object' ? p.functionCall.args : {},
      });
    }
  }
  return {
    content: textParts.join('\n').trim(),
    toolCalls,
    tokensUsed: Number(data.usageMetadata?.totalTokenCount || 0),
  };
}

export async function invokeConnectionLlm(connRow, { model, messages, tools }) {
  const spec = getProviderSpec(connRow.provider);
  const { token, meta } = await ensureFreshToken(connRow);
  let targetModel = String(model || connRow.default_model || spec.defaultModel).trim();
  const baseUrl = connRow.base_url || spec.baseUrl;

  if (connRow.provider === 'codex' && CODEX_DEPRECATED_MODELS.has(targetModel)) {
    const cached = Array.isArray(meta.discoveredModels) ? meta.discoveredModels : [];
    targetModel = cached[0]?.id || spec.defaultModel;
  }

  let result;
  if (connRow.provider === 'codex' && connRow.auth_type !== 'apikey') {
    try {
      result = await sendCodexResponsesRequest({ baseUrl, token, model: targetModel, messages, tools, meta });
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.includes('model_not_found') || msg.includes('not supported when using Codex')) {
        // Auto-discover the live accessible models for this exact ChatGPT account and retry automatically!
        const liveModels = await fetchLiveModelsForConnectionRow(connRow);
        const fallbackModel = liveModels.find((m) => m.id !== targetModel)?.id || 'gpt-6-sol';
        const nextMeta = { ...meta, discoveredModels: liveModels, modelsSyncedAt: nowIso() };
        await db.prepare('UPDATE ai_provider_connections SET default_model = ?, provider_meta_json = ?, updated_at = ? WHERE id = ?')
          .run(fallbackModel, JSON.stringify(nextMeta), nowIso(), connRow.id);
        targetModel = fallbackModel;
        result = await sendCodexResponsesRequest({ baseUrl, token, model: targetModel, messages, tools, meta: nextMeta });
      } else {
        throw err;
      }
    }
  } else if (spec.apiFormat === 'anthropic') {
    result = await callAnthropicMessages({ baseUrl, token, authType: connRow.auth_type, model: targetModel, messages, tools });
  } else if (spec.apiFormat === 'gemini') {
    result = await callGeminiGenerate({ baseUrl, token, authType: connRow.auth_type, model: targetModel, messages, tools });
  } else {
    const extraHeaders = connRow.provider === 'github'
      ? {
        'copilot-integration-id': 'vscode-chat',
        'editor-version': 'vscode/1.110.0',
        'editor-plugin-version': 'copilot-chat/0.38.0',
        'user-agent': 'GitHubCopilotChat/0.38.0',
        'openai-intent': 'conversation-panel',
      }
      : {};
    result = await callOpenAiCompatible({ baseUrl, token, model: targetModel, messages, tools, extraHeaders });
  }

  await db.prepare(`
    UPDATE ai_provider_connections
    SET usage_count = usage_count + 1, last_used_at = ?, last_error = '', status = 'active', updated_at = ?
    WHERE id = ?
  `).run(nowIso(), nowIso(), connRow.id);

  return {
    ...result,
    connectionId: connRow.id,
    provider: connRow.provider,
    model: result.usedModel || targetModel,
  };
}

export async function callLlmWithFallback({ ownerId, connectionId, model, autoFallback = true, messages, tools }) {
  const allRows = await db.prepare(
    "SELECT * FROM ai_provider_connections WHERE owner_id = ? AND status <> 'disabled' ORDER BY priority ASC, updated_at DESC",
  ).all(ownerId);

  if (!allRows.length) {
    throw new Error('Chưa có tài khoản AI nào đang hoạt động. Vui lòng vào tab Kết nối AI để đăng nhập tài khoản AI.');
  }

  const ordered = [];
  if (connectionId) {
    const primary = allRows.find((r) => r.id === connectionId);
    if (primary) ordered.push(primary);
  }
  if (autoFallback || !ordered.length) {
    for (const r of allRows) {
      if (!ordered.some((o) => o.id === r.id)) ordered.push(r);
    }
  }

  const errors = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const candidate = ordered[i];
    try {
      const targetModel = i === 0 && model ? model : candidate.default_model;
      return await invokeConnectionLlm(candidate, { model: targetModel, messages, tools });
    } catch (err) {
      const msg = String(err?.message || err || 'Unknown LLM error');
      errors.push(`${candidate.name}: ${msg}`);
      await db.prepare('UPDATE ai_provider_connections SET last_error = ?, updated_at = ? WHERE id = ?')
        .run(msg.slice(0, 500), nowIso(), candidate.id);
      if (!autoFallback) break;
    }
  }

  throw new Error(`Không thể gọi AI (${errors.join(' | ')})`);
}

export async function testAiConnection(ownerId, id) {
  const row = await db.prepare('SELECT * FROM ai_provider_connections WHERE id = ? AND owner_id = ?').get(id, ownerId);
  if (!row) throw new Error('Không tìm thấy kết nối AI.');
  const started = Date.now();
  const res = await invokeConnectionLlm(row, {
    model: row.default_model,
    messages: [
      { role: 'system', content: 'Reply concisely with OK.' },
      { role: 'user', content: 'Say OK' },
    ],
    tools: [],
  });
  return {
    ok: true,
    latencyMs: Date.now() - started,
    provider: res.provider,
    model: res.model,
    reply: res.content.slice(0, 120),
  };
}
