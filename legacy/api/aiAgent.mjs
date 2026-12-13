import crypto from 'node:crypto';
import db from './db.mjs';
import {
  AI_PROVIDER_CATALOG,
  listAiConnections,
  createAiConnection,
  updateAiConnection,
  deleteAiConnection,
  startOAuthSession,
  completeOAuthSession,
  startGithubDeviceFlow,
  pollGithubDeviceFlow,
  testAiConnection,
  callLlmWithFallback,
} from './aiRouter.mjs';
import {
  ERP_MCP_TOOLS,
  getPublicToolDescriptors,
  executeMcpTool,
  listMcpApiKeys,
  createMcpApiKey,
  revokeMcpApiKey,
  authenticateMcpBearerKey,
  handleMcpJsonRpc,
} from './erpMcp.mjs';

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

async function readJsonBody(request, maxBytes = 2 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('Payload quá lớn.');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

const DEFAULT_AGENT_SYSTEM_PROMPT = `Bạn là KIYOVN ERP AI Agent — trợ lý tự chủ có toàn quyền thao tác trên toàn bộ hệ thống ERP doanh nghiệp thông qua các công cụ MCP.
Nguyên tắc hoạt động:
1. Luôn chủ động gọi công cụ MCP để kiểm tra dữ liệu thật trước khi trả lời; tuyệt đối không bịa số liệu.
2. Khi người dùng yêu cầu thực hiện tác vụ (tạo phiếu thu chi, tra cứu sao kê, thêm khách hàng, tạo công việc, cập nhật hồ sơ, gọi API...), hãy thực hiện tuần tự bằng các công cụ phù hợp cho đến khi hoàn tất.
3. Nếu cần thao tác trên phân hệ chưa có công cụ riêng, dùng erp_list_collections / erp_query_collection / erp_create_collection_record / erp_update_collection_record hoặc erp_call_api để xử lý.
4. Trả lời bằng tiếng Việt rõ ràng, súc tích, nêu rõ kết quả thực tế sau khi các công cụ chạy xong.`;

function writeSse(response, eventName, data) {
  if (response.writableEnded) return;
  response.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
}

function truncateToolResultForLlm(result) {
  const serialized = JSON.stringify(result);
  if (serialized.length <= 12000) return serialized;
  return `${serialized.slice(0, 12000)}... [truncated ${serialized.length - 12000} chars]`;
}

export async function listAgentSessions(ownerId) {
  const rows = await db.prepare(
    'SELECT * FROM ai_agent_sessions WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 100',
  ).all(ownerId);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    connectionId: r.connection_id || '',
    model: r.model || '',
    autoFallback: Boolean(r.auto_fallback),
    systemPrompt: r.system_prompt || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createAgentSession(ownerId, payload = {}) {
  const id = crypto.randomUUID();
  const ts = nowIso();
  const title = String(payload.title || 'Hội thoại AI Agent mới').trim().slice(0, 160);
  const connectionId = String(payload.connectionId || '').trim();
  const model = String(payload.model || '').trim();
  const autoFallback = payload.autoFallback === false ? 0 : 1;
  const systemPrompt = String(payload.systemPrompt || '').trim();
  await db.prepare(`
    INSERT INTO ai_agent_sessions (id, owner_id, title, connection_id, model, auto_fallback, system_prompt, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, ownerId, title, connectionId, model, autoFallback, systemPrompt, ts, ts);
  return {
    id,
    title,
    connectionId,
    model,
    autoFallback: Boolean(autoFallback),
    systemPrompt,
    createdAt: ts,
    updatedAt: ts,
  };
}

export async function listSessionMessages(ownerId, sessionId) {
  const sess = await db.prepare('SELECT id FROM ai_agent_sessions WHERE id = ? AND owner_id = ?').get(sessionId, ownerId);
  if (!sess) return null;
  const rows = await db.prepare(
    'SELECT * FROM ai_agent_messages WHERE session_id = ? ORDER BY created_at ASC',
  ).all(sessionId);
  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    role: r.role,
    content: r.content,
    toolCalls: safeJsonParse(r.tool_calls_json, []),
    provider: r.provider || '',
    model: r.model || '',
    tokensUsed: Number(r.tokens_used || 0),
    createdAt: r.created_at,
  }));
}

export async function handleAiAgentRequest({
  request,
  response,
  resource,
  sendJson,
  requireAdmin,
  recordAuditEvent,
}) {
  const method = request.method;

  // === 1. Standard MCP JSON-RPC 2.0 endpoint: POST /api/v1/mcp ===
  if (method === 'POST' && resource === '/mcp') {
    let user = await authenticateMcpBearerKey(request.headers.authorization);
    if (!user) {
      user = await requireAdmin(request);
    }
    const rpcBody = await readJsonBody(request);
    const rpcResponse = await handleMcpJsonRpc(rpcBody, {
      user,
      authHeader: request.headers.authorization || '',
      cookieHeader: request.headers.cookie || '',
    });
    sendJson(response, 200, rpcResponse);
    return true;
  }

  if (!resource.startsWith('/ai/') && resource !== '/ai') {
    return false;
  }

  const user = await requireAdmin(request);
  const ownerId = user.id;
  const toolContext = {
    user,
    authHeader: request.headers.authorization || '',
    cookieHeader: request.headers.cookie || '',
  };

  try {
    // === 2. Provider Catalog ===
    if (method === 'GET' && resource === '/ai/providers') {
      sendJson(response, 200, { providers: AI_PROVIDER_CATALOG });
      return true;
    }

    // === 3. Connections CRUD ===
    if (method === 'GET' && resource === '/ai/connections') {
      const connections = await listAiConnections(ownerId);
      sendJson(response, 200, { connections });
      return true;
    }

    if (method === 'POST' && resource === '/ai/connections') {
      const body = await readJsonBody(request);
      const connection = await createAiConnection(ownerId, body);
      recordAuditEvent?.({ actorId: ownerId, action: 'ai.connection.create', resource: connection.id, metadata: { provider: connection.provider, authType: connection.authType } }).catch(() => {});
      sendJson(response, 201, { connection });
      return true;
    }

    const connTestMatch = /^\/ai\/connections\/([^/]+)\/test$/.exec(resource);
    if (method === 'POST' && connTestMatch) {
      const result = await testAiConnection(ownerId, decodeURIComponent(connTestMatch[1]));
      sendJson(response, 200, result);
      return true;
    }

    const connIdMatch = /^\/ai\/connections\/([^/]+)$/.exec(resource);
    if (connIdMatch) {
      const connId = decodeURIComponent(connIdMatch[1]);
      if (method === 'PUT' || method === 'PATCH') {
        const body = await readJsonBody(request);
        const connection = await updateAiConnection(ownerId, connId, body);
        if (!connection) {
          sendJson(response, 404, { message: 'Không tìm thấy kết nối AI.' });
          return true;
        }
        sendJson(response, 200, { connection });
        return true;
      }
      if (method === 'DELETE') {
        const ok = await deleteAiConnection(ownerId, connId);
        sendJson(response, ok ? 200 : 404, { deleted: ok });
        return true;
      }
    }

    // === 4. OAuth PKCE & GitHub Device Code Flows ===
    if (method === 'POST' && resource === '/ai/oauth/start') {
      const body = await readJsonBody(request);
      const data = startOAuthSession(ownerId, body.provider, body);
      sendJson(response, 200, data);
      return true;
    }

    if (method === 'POST' && resource === '/ai/oauth/complete') {
      const body = await readJsonBody(request);
      const connection = await completeOAuthSession(ownerId, body);
      sendJson(response, 201, { connection });
      return true;
    }

    if (method === 'POST' && resource === '/ai/oauth/github/start') {
      const data = await startGithubDeviceFlow(ownerId);
      sendJson(response, 200, data);
      return true;
    }

    if (method === 'POST' && resource === '/ai/oauth/github/poll') {
      const body = await readJsonBody(request);
      const data = await pollGithubDeviceFlow(ownerId, body);
      sendJson(response, 200, data);
      return true;
    }

    // === 5. MCP Tools & API Keys ===
    if (method === 'GET' && resource === '/ai/mcp/tools') {
      sendJson(response, 200, {
        endpointPath: '/api/v1/mcp',
        protocolVersion: '2024-11-05',
        tools: getPublicToolDescriptors(),
      });
      return true;
    }

    if (method === 'POST' && resource === '/ai/mcp/tools/execute') {
      const body = await readJsonBody(request);
      const exec = await executeMcpTool(body.name, body.arguments || body.args || {}, toolContext);
      sendJson(response, 200, exec);
      return true;
    }

    if (method === 'GET' && resource === '/ai/mcp/keys') {
      const keys = await listMcpApiKeys(ownerId);
      sendJson(response, 200, { keys });
      return true;
    }

    if (method === 'POST' && resource === '/ai/mcp/keys') {
      const body = await readJsonBody(request);
      const created = await createMcpApiKey(ownerId, body.name);
      sendJson(response, 201, { key: created });
      return true;
    }

    const mcpKeyMatch = /^\/ai\/mcp\/keys\/([^/]+)$/.exec(resource);
    if (method === 'DELETE' && mcpKeyMatch) {
      const deleted = await revokeMcpApiKey(ownerId, decodeURIComponent(mcpKeyMatch[1]));
      sendJson(response, deleted ? 200 : 404, { deleted });
      return true;
    }

    // === 6. Agent Sessions & Messages ===
    if (method === 'GET' && resource === '/ai/sessions') {
      const sessions = await listAgentSessions(ownerId);
      sendJson(response, 200, { sessions });
      return true;
    }

    if (method === 'POST' && resource === '/ai/sessions') {
      const body = await readJsonBody(request);
      const session = await createAgentSession(ownerId, body);
      sendJson(response, 201, { session });
      return true;
    }

    const sessMessagesMatch = /^\/ai\/sessions\/([^/]+)\/messages$/.exec(resource);
    if (method === 'GET' && sessMessagesMatch) {
      const messages = await listSessionMessages(ownerId, decodeURIComponent(sessMessagesMatch[1]));
      if (!messages) {
        sendJson(response, 404, { message: 'Không tìm thấy hội thoại.' });
        return true;
      }
      sendJson(response, 200, { messages });
      return true;
    }

    const sessChatMatch = /^\/ai\/sessions\/([^/]+)\/chat$/.exec(resource);
    if (method === 'POST' && sessChatMatch) {
      const sessionId = decodeURIComponent(sessChatMatch[1]);
      const sess = await db.prepare('SELECT * FROM ai_agent_sessions WHERE id = ? AND owner_id = ?').get(sessionId, ownerId);
      if (!sess) {
        sendJson(response, 404, { message: 'Không tìm thấy hội thoại AI Agent.' });
        return true;
      }

      const body = await readJsonBody(request);
      const userText = String(body.message || '').trim();
      if (!userText) {
        sendJson(response, 400, { message: 'Nội dung tin nhắn không được để trống.' });
        return true;
      }

      const connectionId = String(body.connectionId || sess.connection_id || '').trim();
      const model = String(body.model || sess.model || '').trim();
      const autoFallback = body.autoFallback !== undefined ? Boolean(body.autoFallback) : Boolean(sess.auto_fallback);

      // Save user message & auto-title session on first prompt
      const userMsgId = crypto.randomUUID();
      const ts = nowIso();
      await db.prepare(`
        INSERT INTO ai_agent_messages (id, session_id, role, content, tool_calls_json, provider, model, tokens_used, created_at)
        VALUES (?, ?, 'user', ?, '[]', '', '', 0, ?)
      `).run(userMsgId, sessionId, userText, ts);

      const nextTitle = sess.title === 'Hội thoại AI Agent mới' ? userText.slice(0, 80) : sess.title;
      await db.prepare(`
        UPDATE ai_agent_sessions
        SET title = ?, connection_id = ?, model = ?, auto_fallback = ?, updated_at = ?
        WHERE id = ?
      `).run(nextTitle, connectionId, model, autoFallback ? 1 : 0, ts, sessionId);

      // Stream SSE live events so UI shows every Tool Call / Action in real time!
      response.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });

      const historyRows = await db.prepare(
        'SELECT role, content FROM ai_agent_messages WHERE session_id = ? ORDER BY created_at ASC LIMIT 30',
      ).all(sessionId);

      const llmMessages = [
        { role: 'system', content: sess.system_prompt || DEFAULT_AGENT_SYSTEM_PROMPT },
        ...historyRows.map((r) => ({ role: r.role === 'assistant' ? 'assistant' : 'user', content: r.content })),
      ];

      const recordedToolCalls = [];
      let finalContent = '';
      let lastProvider = '';
      let lastModel = model;
      let totalTokens = 0;

      try {
        const MAX_AGENT_STEPS = 12;
        for (let step = 1; step <= MAX_AGENT_STEPS; step += 1) {
          writeSse(response, 'status', { step, message: step === 1 ? 'AI Agent đang phân tích yêu cầu...' : `Đang xử lý bước ${step}/${MAX_AGENT_STEPS}...` });

          const llmRes = await callLlmWithFallback({
            ownerId,
            connectionId,
            model,
            autoFallback,
            messages: llmMessages,
            tools: ERP_MCP_TOOLS,
          });

          lastProvider = llmRes.provider;
          lastModel = llmRes.model;
          totalTokens += Number(llmRes.tokensUsed || 0);

          if (!llmRes.toolCalls || llmRes.toolCalls.length === 0) {
            finalContent = llmRes.content || 'Đã hoàn tất xử lý yêu cầu.';
            break;
          }

          // Append assistant tool-call message to LLM conversation
          llmMessages.push({
            role: 'assistant',
            content: llmRes.content || '',
            tool_calls: llmRes.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
            })),
          });

          // Execute each requested MCP tool and stream live cards to the user
          for (const tc of llmRes.toolCalls) {
            const toolMeta = ERP_MCP_TOOLS.find((t) => t.name === tc.name);
            const actionRecord = {
              id: tc.id,
              name: tc.name,
              label: toolMeta?.label || tc.name,
              args: tc.args || {},
              status: 'running',
              startedAt: nowIso(),
              finishedAt: '',
              durationMs: 0,
              result: null,
              error: '',
            };
            recordedToolCalls.push(actionRecord);
            writeSse(response, 'tool_call_start', actionRecord);

            const exec = await executeMcpTool(tc.name, tc.args || {}, toolContext);
            actionRecord.status = exec.ok ? 'success' : 'error';
            actionRecord.finishedAt = nowIso();
            actionRecord.durationMs = exec.durationMs;
            actionRecord.result = exec.ok ? exec.result : null;
            actionRecord.error = exec.ok ? '' : exec.error;

            writeSse(response, 'tool_call_result', actionRecord);

            llmMessages.push({
              role: 'tool',
              tool_call_id: tc.id,
              name: tc.name,
              content: truncateToolResultForLlm(exec.ok ? exec.result : { error: exec.error }),
            });
          }

          if (step === MAX_AGENT_STEPS) {
            finalContent = llmRes.content || 'Đã đạt giới hạn 12 bước gọi công cụ cho một lượt xử lý.';
          }
        }

        const assistantMsgId = crypto.randomUUID();
        const doneTs = nowIso();
        await db.prepare(`
          INSERT INTO ai_agent_messages (id, session_id, role, content, tool_calls_json, provider, model, tokens_used, created_at)
          VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?)
        `).run(
          assistantMsgId,
          sessionId,
          finalContent,
          JSON.stringify(recordedToolCalls),
          lastProvider,
          lastModel,
          totalTokens,
          doneTs,
        );
        await db.prepare('UPDATE ai_agent_sessions SET updated_at = ? WHERE id = ?').run(doneTs, sessionId);

        writeSse(response, 'assistant_message', {
          id: assistantMsgId,
          sessionId,
          role: 'assistant',
          content: finalContent,
          toolCalls: recordedToolCalls,
          provider: lastProvider,
          model: lastModel,
          tokensUsed: totalTokens,
          createdAt: doneTs,
          sessionTitle: nextTitle,
        });
      } catch (agentErr) {
        const errMsg = String(agentErr?.message || agentErr || 'Lỗi thực thi AI Agent.');
        writeSse(response, 'error', { message: errMsg, toolCalls: recordedToolCalls });
      } finally {
        response.end();
      }
      return true;
    }

    const sessDeleteMatch = /^\/ai\/sessions\/([^/]+)$/.exec(resource);
    if (method === 'DELETE' && sessDeleteMatch) {
      const res = await db.prepare('DELETE FROM ai_agent_sessions WHERE id = ? AND owner_id = ?')
        .run(decodeURIComponent(sessDeleteMatch[1]), ownerId);
      sendJson(response, (res.changes || 0) > 0 ? 200 : 404, { deleted: (res.changes || 0) > 0 });
      return true;
    }

    return false;
  } catch (err) {
    sendJson(response, 400, { message: String(err?.message || err || 'Lỗi xử lý yêu cầu AI.') });
    return true;
  }
}
