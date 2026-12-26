// State trung tâm + lưu tùy chọn vào localStorage (theme, tên workspace/profile).
// Phiên đăng nhập do core/auth.js quản lý riêng.
import { APP, PAGES } from '../config.js';
import { OBJECTS } from '../data/schema.js';
import { getSession } from './auth.js';

const KEY = 'twenty-app-shell-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })();
const params = new URLSearchParams(location.search);

function routeFromHash() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'settings') return { route: 'settings', settingsPage: parts[1] || 'general' };
  if (parts[0] === 'object' && OBJECTS[parts[1]]) return { route: `object:${parts[1]}`, settingsPage: 'general' };
  if (PAGES.some((p) => p.id === parts[0])) return { route: parts[0], settingsPage: 'general' };
  return { route: 'home', settingsPage: 'general' };
}
const initial = routeFromHash();

export const state = {
  user: getSession(),
  route: initial.route,
  settingsPage: initial.settingsPage,
  collapsed: params.get('collapsed') === '1',
  sbTree: { examples: true },
  mobileNavOpen: false,
  // Twenty: colorScheme theo workspace member, mặc định System
  colorScheme: params.get('theme') ? (params.get('theme') === 'dark' ? 'Dark' : 'Light')
    : saved?.colorScheme || 'System',
  theme: 'light', // theme đã resolve (light/dark) để CSS dùng
  commandOpen: params.get('cmd') === '1',
  sidePanel: null, // { title, bodyHtml | bodyNode } — panel generic của khung
  dataVersion: 0, // tăng khi record đổi để bảng render lại
  workspaceName: saved?.workspaceName || APP.workspace,
  profileName: saved?.profileName || '',
};

const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);
export const resolvedTheme = () => state.colorScheme === 'System'
  ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  : state.colorScheme.toLowerCase();
export function setColorScheme(scheme) { state.colorScheme = scheme; emit(); }

export function emit() {
  state.theme = resolvedTheme();
  localStorage.setItem(KEY, JSON.stringify({
    colorScheme: state.colorScheme,
    workspaceName: state.workspaceName,
    profileName: state.profileName,
  }));
  document.documentElement.dataset.theme = state.theme;
  listeners.forEach((fn) => fn());
}

export function navigate(route, settingsPage) {
  state.route = route;
  if (settingsPage) state.settingsPage = settingsPage;
  state.mobileNavOpen = false;
  const hash = route === 'settings' ? `#/settings/${state.settingsPage}`
    : route.startsWith('object:') ? `#/object/${route.slice(7)}` : `#/${route}`;
  if (location.hash !== hash) history.pushState(null, '', hash);
  emit();
}

export function syncRouteFromHash() {
  const { route, settingsPage } = routeFromHash();
  if (route !== state.route || settingsPage !== state.settingsPage) {
    state.route = route;
    state.settingsPage = settingsPage;
    state.mobileNavOpen = false;
    emit();
  }
}

// Đặt lại tùy chọn của khung (Settings → General → Danger zone). Không đụng phiên đăng nhập.
export function resetShell() {
  state.workspaceName = APP.workspace;
  state.profileName = '';
  state.colorScheme = 'System';
  state.sidePanel = null;
  emit();
}
