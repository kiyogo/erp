import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';

let pendingSecurityPin: Promise<string> | null = null;

export function requestSecurityPin(initialError = ''): Promise<string> {
  if (pendingSecurityPin) return pendingSecurityPin;

  const prompt = new Promise<string>((resolve, reject) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let closing = false;
    const cleanup = () => window.setTimeout(() => {
      root.unmount();
      container.remove();
    }, 220);

    const SecurityPinDialog = () => {
      const [pin, setPin] = useState('');
      const [error, setError] = useState(initialError);

      const cancel = () => {
        if (closing) return;
        closing = true;
        cleanup();
        reject(new Error('Đã hủy xác minh PIN.'));
      };

      const submit = (event: React.FormEvent) => {
        event.preventDefault();
        if (closing) return;
        if (!/^\d{6}$/.test(pin)) {
          setError('Mã PIN phải gồm đúng 6 chữ số.');
          return;
        }
        closing = true;
        cleanup();
        resolve(pin);
      };

      return (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 11000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
        >
          <button aria-label="Đóng hộp thoại" onClick={cancel} style={{ position: 'absolute', inset: 0, border: 0, background: 'rgba(15, 23, 42, 0.48)' }} />
          <section
            aria-labelledby="security-pin-title"
            aria-modal="true"
            role="dialog"
            style={{ position: 'relative', width: 420, maxWidth: '100%', padding: 14, borderRadius: 10, background: 'var(--bg-surface, #FFFFFF)', boxShadow: '0 16px 48px rgba(15, 23, 42, 0.2)', color: 'var(--text-primary, #0F172A)' }}
          >
            <form onSubmit={submit}>
              <h2 id="security-pin-title" style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 400 }}>Xác minh PIN bảo mật</h2>
              <p style={{ margin: '0 0 14px', color: 'var(--text-muted, #64748B)', fontSize: 13, lineHeight: 1.5 }}>Nhập mã PIN 6 chữ số để tiếp tục thao tác này.</p>
              <input
                autoComplete="one-time-code"
                autoFocus
                inputMode="numeric"
                maxLength={6}
                onChange={(event) => { setPin(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
                pattern="[0-9]{6}"
                type="password"
                value={pin}
                aria-label="Mã PIN bảo mật"
                style={{ boxSizing: 'border-box', width: '100%', height: 32, padding: '4px 11px', border: '1px solid var(--border-color, #CBD5E1)', borderRadius: 6, background: 'var(--bg-surface, #FFFFFF)', color: 'var(--text-primary, #0F172A)', fontSize: 14, letterSpacing: 4, outlineColor: '#009688' }}
              />
              {error && <div role="alert" style={{ marginTop: 8, color: '#DC2626', fontSize: 12 }}>{error}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
                <button type="button" onClick={cancel} style={{ height: 32, padding: '4px 14px', border: '1px solid var(--border-color, #CBD5E1)', borderRadius: 6, background: 'var(--bg-surface, #FFFFFF)', color: 'var(--text-secondary, #334155)', cursor: 'pointer', fontSize: 14 }}>Hủy</button>
                <button type="submit" style={{ height: 32, padding: '4px 14px', border: 0, borderRadius: 6, background: '#009688', color: '#FFFFFF', fontWeight: 400, cursor: 'pointer', fontSize: 14 }}>Xác nhận</button>
              </div>
            </form>
          </section>
        </div>
      );
    };

    root.render(<SecurityPinDialog />);
  });
  pendingSecurityPin = prompt;
  void prompt.then(
    () => { if (pendingSecurityPin === prompt) pendingSecurityPin = null; },
    () => { if (pendingSecurityPin === prompt) pendingSecurityPin = null; },
  );
  return prompt;
}
