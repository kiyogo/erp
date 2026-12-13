import test from 'node:test';
import assert from 'node:assert/strict';
import { initDatabaseSchema } from '../db.mjs';
import {
  AI_PROVIDER_CATALOG,
  encryptAiSecret,
  decryptAiSecret,
  maskSecretValue,
  startDomainOAuthFlow,
} from '../aiRouter.mjs';
import { ERP_MCP_TOOLS, executeMcpTool, handleMcpJsonRpc } from '../erpMcp.mjs';

test('AI_PROVIDER_CATALOG includes Codex (updated GPT-6 models), Claude, Antigravity, GitHub Copilot, OpenRouter, and OpenAI-compatible providers', () => {
  const ids = new Set(AI_PROVIDER_CATALOG.map((p) => p.id));
  for (const expected of ['codex', 'claude', 'antigravity', 'github', 'openai', 'google-ai', 'openrouter', 'deepseek', 'groq', 'xai', 'custom']) {
    assert.ok(ids.has(expected), `Missing provider: ${expected}`);
  }
  const codex = AI_PROVIDER_CATALOG.find((p) => p.id === 'codex');
  assert.equal(codex.defaultModel, 'gpt-6-sol');
  assert.ok(!codex.models.some((m) => m.id === 'gpt-5.3-codex'), 'Deprecated gpt-5.3-codex must not be in Codex catalog');
  assert.equal(codex.oauth.flowType, 'codex_device_code');
});

test('encryptAiSecret and decryptAiSecret round-trip cleanly and maskSecretValue hides middle characters', () => {
  const raw = 'sk-test-1234567890abcdef';
  const enc = encryptAiSecret(raw);
  assert.notEqual(enc, raw);
  assert.equal(decryptAiSecret(enc), raw);
  assert.equal(maskSecretValue(raw), 'sk-te***cdef');
});

test('startDomainOAuthFlow uses the live server domain callback without localhost', async () => {
  const orSess = await startDomainOAuthFlow('user-1', {
    provider: 'openrouter',
    origin: 'https://gp.kiyovn.fun',
  });
  assert.ok(orSess.state);
  assert.equal(orSess.callbackUrl, 'https://gp.kiyovn.fun/api/v1/ai/oauth/callback');
  assert.match(orSess.authUrl, /https%3A%2F%2Fgp\.kiyovn\.fun%2Fapi%2Fv1%2Fai%2Foauth%2Fcallback/);
  assert.doesNotMatch(orSess.authUrl, /localhost:1455/);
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

test('Every DB-backed ERP MCP tool executes cleanly without SQL column or schema errors', async () => {
  await initDatabaseSchema();
  const dbToolsToVerify = [
    ['erp_get_overview', {}],
    ['erp_list_collections', {}],
    ['erp_query_collection', { scope: 'finance_general_ledger', limit: 5 }],
    ['finance_list_bank_accounts', {}],
    ['finance_list_bank_transactions', { limit: 10 }],
    ['finance_list_cash_transactions', { limit: 10 }],
    ['finance_list_documents', { limit: 10 }],
    ['finance_list_general_ledger', { limit: 10 }],
    ['finance_list_einvoices', { limit: 10 }],
    ['finance_inventory_list', { limit: 10 }],
    ['finance_budgets_and_loans', { limit: 10 }],
    ['hr_list_employees', { limit: 10 }],
    ['hr_list_contracts', { limit: 10 }],
    ['hr_list_proposals', {}],
    ['business_list_org_and_travel', { limit: 10 }],
    ['hr_list_recruitment_training_rewards', { limit: 10 }],
    ['social_insurance_list', { limit: 10 }],
    ['crm_list_contacts', { limit: 10 }],
    ['workflows_list', { limit: 10 }],
    ['meeting_rooms_list', {}],
    ['services_list_sla', {}],
    ['tickets_and_incidents_list', { limit: 10 }],
    ['tasks_list_and_create', { action: 'list' }],
    ['plans_list_okr_roadmap', {}],
    ['digital_signature_list', {}],
  ];

  for (const [name, args] of dbToolsToVerify) {
    const res = await executeMcpTool(name, args, { user: { id: 'test' } });
    assert.equal(res.ok, true, `MCP tool ${name} failed: ${res.error || 'unknown error'}`);
  }
});
