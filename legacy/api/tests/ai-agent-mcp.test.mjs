import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_PROVIDER_CATALOG,
  encryptAiSecret,
  decryptAiSecret,
  maskSecretValue,
  startOAuthSession,
} from '../aiRouter.mjs';
import { ERP_MCP_TOOLS, handleMcpJsonRpc } from '../erpMcp.mjs';

test('AI_PROVIDER_CATALOG includes Codex, Claude, Antigravity, GitHub Copilot, 9Router, and OpenAI-compatible providers', () => {
  const ids = new Set(AI_PROVIDER_CATALOG.map((p) => p.id));
  for (const expected of ['codex', 'claude', 'antigravity', 'github', 'openai', 'anthropic', 'google-ai', 'openrouter', '9router', 'custom']) {
    assert.ok(ids.has(expected), `Missing provider: ${expected}`);
  }
});

test('encryptAiSecret and decryptAiSecret round-trip cleanly and maskSecretValue hides middle characters', () => {
  const raw = 'sk-test-1234567890abcdef';
  const enc = encryptAiSecret(raw);
  assert.notEqual(enc, raw);
  assert.equal(decryptAiSecret(enc), raw);
  assert.equal(maskSecretValue(raw), 'sk-te***cdef');
});

test('startOAuthSession builds PKCE authorization URLs for Codex and Claude', () => {
  const codexSess = startOAuthSession('user-1', 'codex');
  assert.ok(codexSess.sessionId);
  assert.match(codexSess.authUrl, /^https:\/\/auth\.openai\.com\/oauth\/authorize\?/);
  assert.match(codexSess.authUrl, /code_challenge_method=S256/);

  const claudeSess = startOAuthSession('user-1', 'claude');
  assert.ok(claudeSess.sessionId);
  assert.match(claudeSess.authUrl, /^https:\/\/claude\.ai\/oauth\/authorize\?/);
  assert.match(claudeSess.authUrl, /code_challenge_method=S256/);
});

test('ERP MCP Server implements JSON-RPC 2.0 initialize, ping, tools/list, resources/list, and universal erp_call_api', async () => {
  const initRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' }, {});
  assert.equal(initRes.result.serverInfo.name, 'kiyovn-erp-mcp');
  assert.equal(initRes.result.protocolVersion, '2024-11-05');

  const pingRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, {});
  assert.deepEqual(pingRes.result, {});

  const listRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, {});
  assert.equal(listRes.result.tools.length, ERP_MCP_TOOLS.length);
  assert.ok(ERP_MCP_TOOLS.length >= 40, `Expected full ERP MCP coverage (>=40 tools), got ${ERP_MCP_TOOLS.length}`);
  const categories = new Set(ERP_MCP_TOOLS.map((t) => t.category));
  for (const cat of ['system', 'universal', 'finance', 'hr', 'business', 'social_insurance', 'attendance', 'crm', 'assets', 'workflows', 'services', 'documents', 'tickets', 'tasks', 'notifications', 'admin']) {
    assert.ok(categories.has(cat), `Missing MCP category: ${cat}`);
  }
  assert.ok(listRes.result.tools.some((t) => t.name === 'erp_get_overview'));
  assert.ok(listRes.result.tools.some((t) => t.name === 'erp_call_api'));
  assert.ok(listRes.result.tools.some((t) => t.name === 'finance_create_cash_voucher'));

  const unknownRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 4, method: 'unknown/method' }, {});
  assert.equal(unknownRes.error.code, -32601);
});
