// Tạo dữ liệu mẫu trên máy chủ thử (mobile/scripts/test-server.sh) để kiểm tra ứng dụng iPhone.
const base = process.argv[2] ?? 'http://127.0.0.1:3901/api/v1';
const call = async (method, path, body, token) => {
  const response = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Request-Key': crypto.randomUUID(), ...(token && { Authorization: `Bearer ${token}` }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${result.message}`);
  return result;
};
const login = async (email) => {
  const result = await call('POST', '/auth/login', { email, password: 'MobileTest2027x' });
  return result.access_token ?? result.token;
};

const admin = await login('admin@mobile.test');
await call('POST', '/users', { email: 'nhanvien@mobile.test', name: 'Trần Thị Mẫu', employeeCode: 'NV100', password: 'MobileTest2027x', role: 'USER' }, admin);
const employee = await login('nhanvien@mobile.test');
const day = `${new Date().getFullYear() + 1}-03-15`;
await call('POST', '/collections/leave_requests', { record: {
  key: crypto.randomUUID(), code: 'NP-MAU', leaveType: 'Nghỉ không lương', startDate: day, endDate: day, daysCount: 1, reason: 'Việc gia đình', status: 'Chờ duyệt',
} }, employee);
await call('POST', '/employee-proposals', { title: 'Mua thêm kệ kho', type: 'Cơ sở vật chất', amount: 0, content: 'Kho cần thêm hai kệ hàng.' }, employee);
const pending = await call('GET', '/collections/leave_requests?limit=10', null, admin);
console.log('pending', pending.data.map((item) => `${item.code} ${item.employeeName} ${item.status}`));
