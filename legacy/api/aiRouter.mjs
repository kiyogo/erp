import crypto from 'node:crypto';
import db from './db.mjs';
import { encryptField, decryptSecretStrict } from './crypto.mjs';

const AI_SECRET_SCOPE = 'ai';
const OAUTH_PENDING_TTL_MS = 15 * 60 * 1000;
const pendingOAuthSessions = new Map();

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

function cleanupPendingOAuth() {
  const cutoff = Date.now() - OAUTH_PENDING_TTL_MS;
  for (const [key, val] of pendingOAuthSessions.entries()) {
    if (val.createdAt < cutoff) pendingOAuthSessions.delete(key);
  }
}

export const AI_PROVIDER_CATALOG = [
  {
    id: 'codex',
    name: 'OpenAI Codex / ChatGPT',
    category: 'oauth',
    authTypes: ['oauth', 'apikey'],
    defaultModel: 'gpt-5.3-codex',
    baseUrl: 'https://chatgpt.com/backend-api/codex/responses',
    apiFormat: 'openai-responses',
    models: [
      { id: 'gpt-5.3-codex', name: 'GPT-5.3 Codex' },
      { id: 'gpt-5.4', name: 'GPT-5.4' },
      { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini' },
      { id: 'gpt-5-mini', name: 'GPT-5 Mini' },
      { id: 'gpt-4.1', name: 'GPT-4.1' },
    ],
    oauth: {
      flowType: 'authorization_code_pkce',
      clientId: 'app_EMoamEEZ73f0CkXaXp7hrann',
      authorizeUrl: 'https://auth.openai.com/oauth/authorize',
      tokenUrl: 'https://auth.openai.com/oauth/token',
      redirectUri: 'http://localhost:1455/auth/callback',
      scope: 'openid profile email offline_access',
      extraParams: {
        id_token_add_organizations: 'true',
        codex_cli_simplified_flow: 'true',
        originator: 'codex_cli_rs',
      },
    },
    description: 'Đăng nhập tài khoản ChatGPT Plus / Pro / Team qua OAuth PKCE (chuẩn 9Router).',
  },
  {
    id: 'claude',
    name: 'Claude (Anthropic OAuth)',
    category: 'oauth',
    authTypes: ['oauth', 'apikey'],
    defaultModel: 'claude-sonnet-4-6',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    apiFormat: 'anthropic',
    models: [
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
      { id: 'claude-opus-4-6', name: 'Claude Opus 4.6' },
      { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5' },
      { id: 'claude-3-7-sonnet-20250219', name: 'Claude 3.7 Sonnet' },
    ],
    oauth: {
      flowType: 'authorization_code_pkce',
      clientId: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
      authorizeUrl: 'https://claude.ai/oauth/authorize',
      tokenUrl: 'https://api.anthropic.com/v1/oauth/token',
      redirectUri: 'https://console.anthropic.com/oauth/code/callback',
      scope: 'org:create_api_key user:profile user:inference',
    },
    description: 'Đăng nhập tài khoản Claude Pro / Max qua OAuth PKCE hoặc API Key.',
  },
  {
    id: 'antigravity',
    name: 'Google Antigravity / Gemini',
    category: 'oauth',
    authTypes: ['oauth', 'apikey'],
    defaultModel: 'gemini-2.5-pro',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiFormat: 'gemini',
    models: [
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
    ],
    oauth: {
      flowType: 'authorization_code',
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      redirectUri: 'http://localhost:51121/oauth-callback',
      scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile',
    },
    description: 'Kết nối Google Antigravity / Gemini qua Google OAuth hoặc Gemini API Key.',
  },
  {
    id: 'github',
    name: 'GitHub Copilot',
    category: 'oauth',
    authTypes: ['device_code'],
    defaultModel: 'gpt-4.1',
    baseUrl: 'https://api.githubcopilot.com/chat/completions',
    apiFormat: 'openai',
    models: [
      { id: 'gpt-4.1', name: 'GPT-4.1 (Copilot)' },
      { id: 'gpt-4o', name: 'GPT-4o (Copilot)' },
      { id: 'claude-sonnet-4', name: 'Claude Sonnet 4 (Copilot)' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro (Copilot)' },
    ],
    oauth: {
      flowType: 'device_code',
      clientId: 'Iv1.b507a08c87ecfe98',
      deviceCodeUrl: 'https://github.com/login/device/code',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      copilotTokenUrl: 'https://api.github.com/copilot_internal/v2/token',
      userInfoUrl: 'https://api.github.com/user',
      scope: 'read:user',
    },
    description: 'Đăng nhập trực tiếp bằng mã thiết bị GitHub (Device Code Flow — không cần localhost).',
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
      { id: 'gpt-4.1', name: 'GPT-4.1' },
      { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini' },
      { id: 'gpt-4o', name: 'GPT-4o' },
      { id: 'o4-mini', name: 'o4-mini' },
    ],
    description: 'Kết nối OpenAI Platform bằng API Key chính thức.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic API',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'claude-sonnet-4-6',
    baseUrl: 'https://api.anthropic.com/v1/messages',
    apiFormat: 'anthropic',
    models: [
      { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6' },
      { id: 'claude-opus-4-6', name: 'Claude Opus 4.6' },
      { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5' },
    ],
    description: 'Kết nối Anthropic Console bằng API Key chính thức.',
  },
  {
    id: 'google-ai',
    name: 'Google Gemini API',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'gemini-2.5-flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiFormat: 'gemini',
    models: [
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
      { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' },
    ],
    description: 'Kết nối Google AI Studio bằng API Key (miễn phí & trả phí).',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    category: 'apikey',
    authTypes: ['apikey'],
    defaultModel: 'anthropic/claude-sonnet-4',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiFormat: 'openai',
    models: [
      { id: 'anthropic/claude-sonnet-4', name: 'Claude Sonnet 4 (OpenRouter)' },
      { id: 'openai/gpt-4.1', name: 'GPT-4.1 (OpenRouter)' },
      { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro (OpenRouter)' },
      { id: 'deepseek/deepseek-chat-v3-0324', name: 'DeepSeek V3 (OpenRouter)' },
    ],
    description: 'Truy cập hàng trăm model AI qua 1 API Key OpenRouter.',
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
    description: 'Kết nối DeepSeek API chi phí thấp, hỗ trợ gọi tool tốt.',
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
    description: 'Tốc độ phản hồi cực nhanh với Groq Cloud.',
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
    description: 'Kết nối xAI Grok qua API Key.',
  },
  {
    id: '9router',
    name: '9Router Proxy',
    category: 'proxy',
    authTypes: ['apikey'],
    defaultModel: 'cc/claude-sonnet-4-6',
    baseUrl: 'http://127.0.0.1:20128/v1',
    apiFormat: 'openai',
    models: [
      { id: 'cc/claude-sonnet-4-6', name: '9Router: Claude Sonnet' },
      { id: 'cx/gpt-5.3-codex', name: '9Router: Codex' },
      { id: 'gh/gpt-4.1', name: '9Router: GitHub Copilot' },
      { id: 'ag/gemini-2.5-pro', name: '9Router: Antigravity' },
    ],
    description: 'Kết nối trực tiếp tới máy chủ 9Router đang chạy sẵn (cổng 20128 hoặc domain riêng).',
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
    description: 'Kết nối Ollama, LM Studio, LiteLLM, vLLM hoặc bất kỳ cổng OpenAI-compatible nào.',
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
  const hasRefresh = Boolean(row.refresh_token_enc);
  const meta = safeJsonParse(row.provider_meta_json, {});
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
    defaultModel: row.default_model || spec.defaultModel,
    models: spec.models || [],
    hasApiKey: Boolean(apiKeyPlain),
    maskedKey: apiKeyPlain ? maskSecretValue(apiKeyPlain) : (accessPlain ? maskSecretValue(accessPlain) : ''),
    hasAccessToken: Boolean(accessPlain),
    hasRefreshToken: hasRefresh,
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
  const defaultModel = String(payload.defaultModel || spec.defaultModel || '').trim().slice(0, 160);
  const priority = Number.isFinite(Number(payload.priority)) ? Math.max(1, Math.min(999, Number(payload.priority))) : 100;
  const apiKey = String(payload.apiKey || '').trim();
  const accessToken = String(payload.accessToken || '').trim();
  const refreshToken = String(payload.refreshToken || '').trim();
  const idToken = String(payload.idToken || '').trim();
  const expiresAt = String(payload.expiresAt || '').trim();
  const meta = payload.meta && typeof payload.meta === 'object' ? payload.meta : {};

  if (authType === 'apikey' && !apiKey && provider !== 'custom' && provider !== '9router') {
    throw new Error('Vui lòng nhập API Key cho nhà cung cấp này.');
  }
  if ((authType === 'oauth' || authType === 'device_code') && !accessToken) {
    throw new Error('Thiếu access token sau khi xác thực OAuth.');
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
    encryptAiSecret(apiKey),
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
  return serializeConnection(row);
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
  const apiKeyEnc = payload.apiKey && String(payload.apiKey).trim()
    ? encryptAiSecret(payload.apiKey)
    : existing.api_key_enc;
  const accessTokenEnc = payload.accessToken && String(payload.accessToken).trim()
    ? encryptAiSecret(payload.accessToken)
    : existing.access_token_enc;
  const refreshTokenEnc = payload.refreshToken && String(payload.refreshToken).trim()
    ? encryptAiSecret(payload.refreshToken)
    : existing.refresh_token_enc;

  await db.prepare(`
    UPDATE ai_provider_connections
    SET name = ?, base_url = ?, default_model = ?, priority = ?, status = ?,
        api_key_enc = ?, access_token_enc = ?, refresh_token_enc = ?, updated_at = ?
    WHERE id = ? AND owner_id = ?
  `).run(name, baseUrl, defaultModel, priority, status, apiKeyEnc, accessTokenEnc, refreshTokenEnc, ts, id, ownerId);

  const updated = await db.prepare('SELECT * FROM ai_provider_connections WHERE id = ?').get(id);
  return serializeConnection(updated);
}

export async function deleteAiConnection(ownerId, id) {
  const res = await db.prepare('DELETE FROM ai_provider_connections WHERE id = ? AND owner_id = ?').run(id, ownerId);
  return (res.changes || 0) > 0;
}

// === OAuth PKCE & Device Code Flows (9Router compatible) ===

export function startOAuthSession(ownerId, providerId, options = {}) {
  cleanupPendingOAuth();
  const spec = getProviderSpec(providerId);
  if (!spec.oauth) {
    throw new Error(`Nhà cung cấp ${spec.name} không dùng luồng OAuth.`);
  }
  const { codeVerifier, codeChallenge, state } = generatePkce();
  const redirectUri = String(options.redirectUri || spec.oauth.redirectUri || '').trim();
  const clientId = String(options.clientId || spec.oauth.clientId || '').trim();
  const clientSecret = String(options.clientSecret || '').trim();

  if (!clientId) {
    throw new Error(`Vui lòng nhập OAuth Client ID cho ${spec.name} (hoặc dùng API Key).`);
  }

  let authUrl = '';
  if (providerId === 'codex') {
    const params = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: spec.oauth.scope,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      ...(spec.oauth.extraParams || {}),
      state,
    };
    authUrl = `${spec.oauth.authorizeUrl}?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
  } else if (providerId === 'claude') {
    const params = new URLSearchParams({
      code: 'true',
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: spec.oauth.scope,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
    });
    authUrl = `${spec.oauth.authorizeUrl}?${params.toString()}`;
  } else {
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: spec.oauth.scope,
      state,
      access_type: 'offline',
      prompt: 'consent',
    });
    authUrl = `${spec.oauth.authorizeUrl}?${params.toString()}`;
  }

  const sessionId = crypto.randomUUID();
  pendingOAuthSessions.set(sessionId, {
    sessionId,
    ownerId,
    providerId,
    codeVerifier,
    state,
    redirectUri,
    clientId,
    clientSecret,
    createdAt: Date.now(),
  });

  return {
    sessionId,
    provider: providerId,
    authUrl,
    redirectUri,
    state,
    instructions: 'Mở liên kết đăng nhập ở tab mới, xác nhận cấp quyền, sau đó sao chép toàn bộ đường dẫn callback trên thanh địa chỉ trình duyệt (hoặc mã code) dán vào ô bên dưới để hoàn tất.',
  };
}

function extractAuthCodeAndState(rawInput, fallbackState) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return { code: '', state: fallbackState };
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const code = parsed.searchParams.get('code') || '';
      const st = parsed.searchParams.get('state') || fallbackState;
      return { code, state: st };
    } catch {
      // fall through
    }
  }
  if (trimmed.includes('#')) {
    const [codePart, statePart] = trimmed.split('#');
    return { code: codePart.trim(), state: statePart?.trim() || fallbackState };
  }
  return { code: trimmed, state: fallbackState };
}

export async function completeOAuthSession(ownerId, { sessionId, callbackInput, name, defaultModel }) {
  cleanupPendingOAuth();
  const sess = pendingOAuthSessions.get(sessionId);
  if (!sess || sess.ownerId !== ownerId) {
    throw new Error('Phiên đăng nhập OAuth đã hết hạn. Vui lòng bấm tạo liên kết đăng nhập lại.');
  }
  const spec = getProviderSpec(sess.providerId);
  const { code, state } = extractAuthCodeAndState(callbackInput, sess.state);
  if (!code) {
    throw new Error('Không tìm thấy mã xác thực (code) trong chuỗi bạn vừa dán.');
  }

  let tokens;
  if (sess.providerId === 'codex') {
    const res = await fetch(spec.oauth.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: sess.clientId,
        code,
        redirect_uri: sess.redirectUri,
        code_verifier: sess.codeVerifier,
      }),
    });
    if (!res.ok) throw new Error(`Đổi token Codex thất bại (${res.status}): ${(await res.text()).slice(0, 300)}`);
    tokens = await res.json();
  } else if (sess.providerId === 'claude') {
    const res = await fetch(spec.oauth.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        code,
        state: state || sess.state,
        grant_type: 'authorization_code',
        client_id: sess.clientId,
        redirect_uri: sess.redirectUri,
        code_verifier: sess.codeVerifier,
      }),
    });
    if (!res.ok) throw new Error(`Đổi token Claude thất bại (${res.status}): ${(await res.text()).slice(0, 300)}`);
    tokens = await res.json();
  } else {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: sess.clientId,
      code,
      redirect_uri: sess.redirectUri,
    });
    if (sess.clientSecret) body.set('client_secret', sess.clientSecret);
    const res = await fetch(spec.oauth.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body,
    });
    if (!res.ok) throw new Error(`Đổi token OAuth thất bại (${res.status}): ${(await res.text()).slice(0, 300)}`);
    tokens = await res.json();
  }

  pendingOAuthSessions.delete(sessionId);

  const jwtInfo = decodeJwtPayload(tokens.id_token || tokens.access_token);
  const email = jwtInfo.email || tokens.account?.email_address || '';
  const expiresAt = tokens.expires_in
    ? new Date(Date.now() + Number(tokens.expires_in) * 1000).toISOString()
    : '';
  const meta = {};
  if (sess.clientId) meta.clientId = sess.clientId;
  if (jwtInfo['https://api.openai.com/auth']?.chatgpt_account_id) {
    meta.chatgptAccountId = jwtInfo['https://api.openai.com/auth'].chatgpt_account_id;
  }

  return createAiConnection(ownerId, {
    provider: sess.providerId,
    authType: 'oauth',
    name: name || (email ? `${spec.name} (${email})` : spec.name),
    email,
    defaultModel: defaultModel || spec.defaultModel,
    accessToken: tokens.access_token || '',
    refreshToken: tokens.refresh_token || '',
    idToken: tokens.id_token || '',
    expiresAt,
    meta,
  });
}

export async function startGithubDeviceFlow(ownerId) {
  cleanupPendingOAuth();
  const spec = getProviderSpec('github');
  const res = await fetch(spec.oauth.deviceCodeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: spec.oauth.clientId,
      scope: spec.oauth.scope,
    }),
  });
  if (!res.ok) {
    throw new Error(`Không khởi tạo được GitHub Device Code (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }
  const data = await res.json();
  const sessionId = crypto.randomUUID();
  pendingOAuthSessions.set(sessionId, {
    sessionId,
    ownerId,
    providerId: 'github',
    deviceCode: data.device_code,
    interval: Number(data.interval || 5),
    createdAt: Date.now(),
  });
  return {
    sessionId,
    userCode: data.user_code,
    verificationUri: data.verification_uri || 'https://github.com/login/device',
    expiresIn: Number(data.expires_in || 900),
    interval: Number(data.interval || 5),
  };
}

export async function pollGithubDeviceFlow(ownerId, { sessionId, name, defaultModel }) {
  cleanupPendingOAuth();
  const sess = pendingOAuthSessions.get(sessionId);
  if (!sess || sess.ownerId !== ownerId || sess.providerId !== 'github') {
    throw new Error('Phiên đăng nhập GitHub Copilot đã hết hạn.');
  }
  const spec = getProviderSpec('github');
  const res = await fetch(spec.oauth.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: spec.oauth.clientId,
      device_code: sess.deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }),
  });
  const data = await res.json();
  if (data.error === 'authorization_pending' || data.error === 'slow_down') {
    return { status: 'pending', error: data.error };
  }
  if (data.error) {
    pendingOAuthSessions.delete(sessionId);
    throw new Error(data.error_description || data.error);
  }
  if (!data.access_token) {
    return { status: 'pending' };
  }

  // Exchange for Copilot session token + user info
  const [copilotRes, userRes] = await Promise.all([
    fetch(spec.oauth.copilotTokenUrl, {
      headers: {
        Authorization: `Bearer ${data.access_token}`,
        Accept: 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'GitHubCopilotChat/0.26.7',
      },
    }).catch(() => null),
    fetch(spec.oauth.userInfoUrl, {
      headers: {
        Authorization: `Bearer ${data.access_token}`,
        Accept: 'application/json',
        'User-Agent': 'GitHubCopilotChat/0.26.7',
      },
    }).catch(() => null),
  ]);
  const copilotData = copilotRes && copilotRes.ok ? await copilotRes.json() : {};
  const userInfo = userRes && userRes.ok ? await userRes.json() : {};

  pendingOAuthSessions.delete(sessionId);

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

async function ensureFreshToken(connRow) {
  const spec = getProviderSpec(connRow.provider);
  const meta = safeJsonParse(connRow.provider_meta_json, {});
  let accessToken = decryptAiSecret(connRow.access_token_enc);
  const refreshToken = decryptAiSecret(connRow.refresh_token_enc);
  const apiKey = decryptAiSecret(connRow.api_key_enc);

  if (connRow.auth_type === 'apikey') {
    return { token: apiKey, meta };
  }

  // GitHub Copilot session token refresh
  if (connRow.provider === 'github' && accessToken) {
    const expSec = Number(meta.copilotTokenExpiresAt || 0);
    if (meta.copilotToken && expSec > Math.floor(Date.now() / 1000) + 120) {
      return { token: meta.copilotToken, meta };
    }
    const copilotRes = await fetch(spec.oauth.copilotTokenUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'GitHubCopilotChat/0.26.7',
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

  // OAuth refresh if within 5 minutes of expiry
  const expiresMs = connRow.expires_at ? Date.parse(connRow.expires_at) : 0;
  if (refreshToken && expiresMs > 0 && expiresMs < Date.now() + 5 * 60 * 1000 && spec.oauth?.tokenUrl) {
    try {
      let res;
      if (connRow.provider === 'claude') {
        res = await fetch(spec.oauth.tokenUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
            client_id: meta.clientId || spec.oauth.clientId,
          }),
        });
      } else {
        res = await fetch(spec.oauth.tokenUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
            client_id: meta.clientId || spec.oauth.clientId,
          }),
        });
      }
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
      // Keep existing token and surface upstream error if expired
    }
  }

  return { token: accessToken || apiKey, meta };
}

// === Unified Tool-Calling LLM Adapters ===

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

  const body = {
    model,
    messages,
    temperature: 0.2,
  };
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

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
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

async function callCodexResponses({ baseUrl, token, model, messages, tools, meta }) {
  const systemMsg = messages.find((m) => m.role === 'system')?.content || 'You are an ERP AI Agent.';
  const input = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    if (m.role === 'user') {
      input.push({ role: 'user', content: [{ type: 'input_text', text: String(m.content || '') }] });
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
    Authorization: `Bearer ${token}`,
    originator: 'codex_cli_rs',
    'User-Agent': 'codex_cli_rs/0.167.1',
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
    throw new Error(`Codex HTTP ${res.status}: ${errText.slice(0, 400)}`);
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

  return { content, toolCalls, tokensUsed };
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
      anthropicMessages.push({ role: 'user', content: String(m.content || '') });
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
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        prev.content.push(block);
      } else {
        anthropicMessages.push({ role: 'user', content: [block] });
      }
    }
  }

  const headers = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
  };
  if (authType === 'oauth') {
    headers.Authorization = `Bearer ${token}`;
    headers['anthropic-beta'] = 'claude-code-20250219,oauth-2025-04-20';
  } else {
    headers['x-api-key'] = token;
  }

  const body = {
    model,
    max_tokens: 4096,
    system: systemText || undefined,
    messages: anthropicMessages,
  };
  if (Array.isArray(tools) && tools.length > 0) {
    body.tools = tools.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema || { type: 'object', properties: {} },
    }));
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }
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
      contents.push({ role: 'user', parts: [{ text: String(m.content || '') }] });
    } else if (m.role === 'assistant') {
      const parts = [];
      if (m.content) parts.push({ text: String(m.content) });
      if (Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          parts.push({
            functionCall: {
              name: tc.function?.name || tc.name,
              args: typeof tc.function?.arguments === 'string'
                ? safeJsonParse(tc.function.arguments, {})
                : (tc.args || {}),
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

  const body = {
    contents,
    generationConfig: { temperature: 0.2 },
  };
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

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 400)}`);
  }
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
  const targetModel = String(model || connRow.default_model || spec.defaultModel).trim();
  const baseUrl = connRow.base_url || spec.baseUrl;

  let result;
  if (connRow.provider === 'codex' && connRow.auth_type === 'oauth') {
    result = await callCodexResponses({ baseUrl, token, model: targetModel, messages, tools, meta });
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
    model: targetModel,
  };
}

export async function callLlmWithFallback({ ownerId, connectionId, model, autoFallback = true, messages, tools }) {
  const allRows = await db.prepare(
    "SELECT * FROM ai_provider_connections WHERE owner_id = ? AND status <> 'disabled' ORDER BY priority ASC, updated_at DESC",
  ).all(ownerId);

  if (!allRows.length) {
    throw new Error('Chưa có tài khoản AI nào đang hoạt động. Vui lòng vào tab Kết nối AI để đăng nhập Codex, Claude, Antigravity, GitHub Copilot hoặc nhập API Key.');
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
