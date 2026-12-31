import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, Checkbox, Input, Modal, Select, message } from '../../custom-ui';
import { employeesApi, profileRequestsApi, type ProfileRequest } from '../../api/endpoints';
import { profileRequestFields } from '../../../../shared/profileRequestFields.mjs';

const title = (request: ProfileRequest) => request.type === 'reset_setup' ? 'Đặt lại thiết lập hồ sơ' : 'Yêu cầu cập nhật hồ sơ';

export function EmployeeProfileUpdateBanner() {
  const location = useLocation();
  const [requests, setRequests] = useState<ProfileRequest[]>([]);
  const [selected, setSelected] = useState('');
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let stopped = false;
    let busy = false;
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const { data } = await profileRequestsApi.pending();
        if (stopped) return;
        setFailed(false);
        setRequests(data.data);
        setSelected(key => data.data.some(r => r.key === key) ? key : data.data[0]?.key || '');
      } catch {
        if (!stopped) setFailed(true);
      } finally {
        busy = false;
      }
    };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30000);
    window.addEventListener('focus', load);
    return () => { stopped = true; clearInterval(timer); window.removeEventListener('focus', load); };
  }, [retry, location.search]);

  const active = requests.find(r => r.key === selected) || requests[0];
  const [minimized, setMinimized] = useState('');
  const batch = requests.map(r => r.key).join(',');
  useEffect(() => { if (location.search.includes('requests=1')) setMinimized(''); }, [location.key]);
  if (!active && !failed) return null;
  const floating: React.CSSProperties = { position: 'fixed', bottom: 82, right: 14, zIndex: 990 };
  if (!active) return <Button style={floating} onClick={() => setRetry(n => n + 1)}>Tải lại yêu cầu hồ sơ</Button>;
  if (minimized === batch) return <Button type="primary" style={floating} onClick={() => setMinimized('')}>Yêu cầu hồ sơ ({requests.length})</Button>;
  return (
    <Modal open title={title(active)} width={660} footer={null} onCancel={() => setMinimized(batch)}>
      {requests.length > 1 && <Select value={active.key} onChange={setSelected} style={{ width: '100%' }}
        options={requests.map((r, i) => ({ value: r.key, label: (i + 1) + '. ' + title(r) + ' - ' + r.sections.join(', ') }))} />}
      <RequestForm key={active.key} request={active} onSaved={() => {
        setRequests(rows => rows.filter(row => row.key !== active.key));
        setSelected('');
        setRetry(n => n + 1);
      }} />
    </Modal>
  );
}

function RequestForm({ request, onSaved }: { request: ProfileRequest; onSaved: () => void }) {
  const reset = request.type === 'reset_setup';
  const fields = profileRequestFields(request.fields);
  const review = fields.filter(f => f.kind === 'review');
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [reviewed, setReviewed] = useState(false);
  const [ready, setReady] = useState(reset || !fields.length);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const change = (key: string, value: string | boolean) => setValues(prev => ({ ...prev, [key]: value }));

  useEffect(() => {
    if (ready) return;
    let stopped = false;
    void employeesApi.getMyProfile().then(({ data }) => {
      if (stopped) return;
      const profile = data.employee;
      const details = profile.details || {};
      const initial = {};
      for (const f of fields) {
        if (f.kind === 'review' || f.kind === 'image') continue;
        const value = f.key === 'mobilePhone' ? profile.phone : details[f.target] ?? details[f.key];
        if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') initial[f.key] = typeof value === 'number' ? String(value) : value;
      }
      setValues(initial);
      setReady(true);
    }).catch(() => { if (!stopped) message.error('Không tải được hồ sơ. Vui lòng mở lại yêu cầu.'); });
    return () => { stopped = true; };
  }, [ready, request.key]);

  const save = async () => {
    if (!ready || saving || reading) return;
    setSaving(true);
    try {
      const payload = { ...values };
      for (const f of fields) {
        if (f.kind !== 'review' && f.kind !== 'boolean' && payload[f.key] == null) payload[f.key] = '';
      }
      await profileRequestsApi.complete(request.key, payload, reviewed);
      const updated = Object.fromEntries(fields.filter(f => f.key in values && values[f.key] !== '').map(f => [f.key === 'avatar' ? 'avatarUrl' : f.target, values[f.key]]));
      window.dispatchEvent(new CustomEvent('employee-profile-saved', { detail: updated }));
      message.success('Đã cập nhật hồ sơ.');
      onSaved();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Chưa lưu được hồ sơ. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  return <div style={{ display: 'grid', gap: 14, marginTop: 14 }}>
    <div>{request.hrSender}{request.deadline && ' - Hạn ' + request.deadline.split('-').reverse().join('/')}</div>
    {request.note && <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{request.note}</div>}
    {reset && <div>Nhập lại các mục bên dưới. Dữ liệu cũ được giữ đến khi lưu.</div>}
    {fields.filter(f => f.kind !== 'review').map(f => (
      <div key={f.key} style={{ display: 'grid', gap: 3 }}>
        <label htmlFor={'profile-' + f.key}>{f.label}</label>
        {f.kind === 'boolean' ? <Select id={'profile-' + f.key} value={values[f.key] == null ? undefined : String(values[f.key])}
          options={[{ value: 'true', label: 'Có' }, { value: 'false', label: 'Không' }]} onChange={v => change(f.key, v === 'true')} />
          : f.kind === 'image' ? <input id={'profile-' + f.key} type="file" accept="image/jpeg,image/png,image/webp" disabled={reading || saving}
            style={{ height: 32, fontSize: 14, borderRadius: 6, boxSizing: 'border-box', padding: '4px 11px' }}
            onChange={e => {
              const file = e.target.files?.[0];
              change(f.key, '');
              if (!file) return;
              if (file.size > 5 * 1024 * 1024) { message.error('Ảnh tối đa 5 MB.'); return; }
              setReading(true);
              const reader = new FileReader();
              reader.onload = () => change(f.key, String(reader.result));
              reader.onerror = () => message.error('Không đọc được ảnh.');
              reader.onloadend = () => setReading(false);
              reader.readAsDataURL(file);
            }} />
          : <Input id={'profile-' + f.key} type={f.kind} autoComplete="off" disabled={!ready || saving} value={String(values[f.key] ?? '')}
              onChange={e => change(f.key, e.target.value)} />}
      </div>
    ))}
    {(review.length > 0 || !fields.length) && <>
      <div>Kiểm tra tại mục quản lý tương ứng. Không cung cấp mật khẩu hoặc mã xác thực.</div>
      <div>{review.length ? review.map(f => f.label).join(', ') : request.sections.join(', ')}</div>
      <Checkbox checked={reviewed} onChange={e => setReviewed(e.target.checked)}>Tôi đã kiểm tra các mục trên</Checkbox>
    </>}
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
      <Button type="primary" disabled={!ready || reading} loading={saving} onClick={() => void save()}>Lưu hồ sơ</Button>
    </div>
  </div>;
}
