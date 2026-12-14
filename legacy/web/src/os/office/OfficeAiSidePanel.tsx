import React, { useRef, useState } from 'react';
import {
  CloseOutlined,
  CopyOutlined,
  PlusCircleOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { Button, Input, message } from '../../custom-ui';
import api from '../../api/axios';
import { aiAgentApi } from '../../api/endpoints';
import { AiMarkdown } from '../../modules/ai/AiMarkdown';
import { OsAppIcon } from '../osIcons';

interface OfficeAiSidePanelProps {
  fileName: string;
  getDocumentExcerpt: () => string;
  canInsertText: boolean;
  onInsertText?: (text: string) => void;
  onClose: () => void;
}

interface PanelMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

let aiPanelMsgSeq = 0;
function nextAiMsgId(): string {
  aiPanelMsgSeq += 1;
  return `office_ai_msg_${aiPanelMsgSeq}`;
}

const QUICK_PROMPTS = [
  'Tóm tắt ngắn gọn các ý chính của tài liệu này',
  'Kiểm tra lỗi chính tả, diễn đạt và đề xuất chỉnh sửa',
  'Rà soát số liệu kế toán và tính nhất quán trong tệp',
  'Viết tiếp phần kết luận chuyên nghiệp cho tài liệu',
];

export const OfficeAiSidePanel: React.FC<OfficeAiSidePanelProps> = ({
  fileName,
  getDocumentExcerpt,
  canInsertText,
  onInsertText,
  onClose,
}) => {
  const [messages, setMessages] = useState<PanelMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState('');
  const sessionIdRef = useRef<string | null>(null);

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || busy) return;
    setBusy(true);
    setStatusText('Đang kết nối Trợ lý AI...');
    setInputValue('');
    setMessages((prev) => [...prev, { id: nextAiMsgId(), role: 'user', content: clean }]);

    try {
      let sessionId = sessionIdRef.current;
      if (!sessionId) {
        const created = await aiAgentApi.createSession({ title: `Office: ${fileName}` });
        sessionId = created?.data?.session?.id || null;
        sessionIdRef.current = sessionId;
      }
      if (!sessionId) {
        throw new Error('Chưa tạo được phiên AI. Vui lòng kiểm tra kết nối trong ứng dụng AI.');
      }

      const excerpt = getDocumentExcerpt().slice(0, 8000);
      const composedPrompt =
        `Đang mở tệp "${fileName}" trong KIYOVN Office.\n` +
        `Yêu cầu của người dùng: ${clean}\n\n` +
        `Trích đoạn nội dung tài liệu hiện tại:\n"""\n${excerpt || '(Tài liệu đang trống)'}\n"""\n` +
        `Hãy trả lời ngắn gọn, dễ hiểu bằng tiếng Việt.`;

      const baseURL = String(api.defaults.baseURL || '/api/v1').replace(/\/+$/, '');
      const token = typeof window !== 'undefined' ? localStorage.getItem('minepanel_token') : null;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${baseURL}/ai/sessions/${encodeURIComponent(sessionId)}/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message: composedPrompt, autoFallback: true }),
      });

      if (!res.ok || !res.body) {
        const errBody = await res.text().catch(() => '');
        throw new Error(errBody || `Lỗi máy chủ AI (HTTP ${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let receivedReply = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const chunk of events) {
          const lines = chunk.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (!dataStr) continue;
          let payload: any = null;
          try {
            payload = JSON.parse(dataStr);
          } catch {
            continue;
          }
          if (eventName === 'status') {
            setStatusText(payload.message || 'Đang phân tích tài liệu...');
          } else if (eventName === 'assistant_message') {
            receivedReply = true;
            setMessages((prev) => [
              ...prev,
              { id: nextAiMsgId(), role: 'assistant', content: String(payload.content || '') },
            ]);
          } else if (eventName === 'error') {
            throw new Error(payload.message || 'Trợ lý AI không phản hồi.');
          }
        }
      }

      if (!receivedReply) {
        setMessages((prev) => [
          ...prev,
          { id: nextAiMsgId(), role: 'assistant', content: 'Chưa nhận được nội dung phản hồi từ AI.' },
        ]);
      }
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || err?.message || 'Không gọi được Trợ lý AI.';
      setMessages((prev) => [
        ...prev,
        {
          id: nextAiMsgId(),
          role: 'assistant',
          content: `Không thể xử lý yêu cầu: ${errMsg}. Hãy kiểm tra kết nối tài khoản AI trong ứng dụng AI.`,
        },
      ]);
    } finally {
      setBusy(false);
      setStatusText('');
    }
  };

  return (
    <aside className="kiyovn-office-ai-panel">
      <div className="kiyovn-office-ai-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <OsAppIcon iconId="ai" size={20} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>Trợ lý AI tài liệu</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {fileName}
            </div>
          </div>
        </div>
        <Button className="ant-btn-square-icon" icon={<CloseOutlined />} title="Đóng bảng AI" onClick={onClose} />
      </div>

      <div className="kiyovn-office-ai-body">
        {messages.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', lineHeight: 1.55 }}>
              Hỏi AI tóm tắt, kiểm tra chính tả, đối chiếu số liệu hoặc viết bổ sung trực tiếp cho tài liệu đang mở.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="kiyovn-office-ai-chip"
                  disabled={busy}
                  onClick={() => void sendPrompt(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {messages.map((m) => (
              <div
                key={m.id}
                className={`kiyovn-office-ai-msg ${m.role === 'user' ? 'is-user' : 'is-assistant'}`}
              >
                {m.role === 'user' ? (
                  <div style={{ fontSize: 13 }}>{m.content}</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <AiMarkdown content={m.content} />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Button
                        icon={<CopyOutlined />}
                        onClick={() => {
                          void navigator.clipboard?.writeText(m.content).then(() => message.success('Đã sao chép phản hồi.'));
                        }}
                      >
                        Sao chép
                      </Button>
                      {canInsertText && onInsertText && (
                        <Button
                          type="primary"
                          icon={<PlusCircleOutlined />}
                          onClick={() => {
                            onInsertText(m.content);
                            message.success('Đã chèn nội dung vào tài liệu.');
                          }}
                        >
                          Chèn vào tài liệu
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {statusText && (
          <div style={{ fontSize: 12, color: '#009688', paddingTop: 6 }}>{statusText}</div>
        )}
      </div>

      <div className="kiyovn-office-ai-footer">
        <Input
          placeholder="Nhập yêu cầu cho Trợ lý AI..."
          value={inputValue}
          disabled={busy}
          onChange={(e) => setInputValue(e.target.value)}
          onPressEnter={() => void sendPrompt(inputValue)}
        />
        <Button
          type="primary"
          className="ant-btn-square-icon"
          icon={<SendOutlined />}
          disabled={busy || !inputValue.trim()}
          onClick={() => void sendPrompt(inputValue)}
          title="Gửi yêu cầu"
        />
      </div>
    </aside>
  );
};
