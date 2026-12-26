// Auth adapter — bản DEMO LOCAL cho app khung.
// Giao diện chỉ gọi signIn/signOut/getSession qua file này; khi nối auth thật
// (Firebase/API riêng) thay ruột các hàm dưới đây, không sửa UI.
// LƯU Ý: demo local không bảo mật — tài khoản cố định nằm trong code,
// phiên chỉ là bản ghi trong storage của trình duyệt. Không dùng cho dữ liệu thật.
const SESSION_KEY = 'twenty-app-shell-session';

export const DEMO_ACCOUNT = {
  email: 'demo@app.local',
  password: 'demo1234',
  name: 'Demo User',
};

const listeners = new Set();
export const onAuthChange = (fn) => listeners.add(fn);
const notify = (user) => listeners.forEach((fn) => fn(user));

export function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export async function signIn(email, password, remember = true) {
  // Giả lập độ trễ mạng để trạng thái loading của nút đăng nhập có ý nghĩa.
  await new Promise((r) => setTimeout(r, 350));
  const ok = email.trim().toLowerCase() === DEMO_ACCOUNT.email
    && password === DEMO_ACCOUNT.password;
  if (!ok) throw new Error('Email or password is incorrect. Use the demo account below.');
  const user = { email: DEMO_ACCOUNT.email, name: DEMO_ACCOUNT.name, issuedAt: Date.now() };
  const store = remember ? localStorage : sessionStorage;
  const other = remember ? sessionStorage : localStorage;
  other.removeItem(SESSION_KEY);
  store.setItem(SESSION_KEY, JSON.stringify(user)); // không bao giờ lưu mật khẩu
  notify(user);
  return user;
}

export async function signOut() {
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(SESSION_KEY);
  notify(null);
}
