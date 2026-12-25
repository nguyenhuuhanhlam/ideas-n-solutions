// State trung tâm + lưu localStorage. Feature đọc state, gọi actions, app tự render lại.
import { SEED } from '../data/seed.js';
const KEY = 'twenty-clone-v1';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } })();
const params = new URLSearchParams(location.search);
export const state = {
  data: saved?.data || structuredClone(SEED),
  route: params.get('page') ? { kind: params.get('page') }
    : params.get('record') ? { kind: 'record', object: params.get('record').split(':')[0], id: params.get('record').split(':')[1] }
    : { kind: 'object', object: params.get('object') || 'companies' },
  viewType: { opportunities: 'board',
    ...(params.get('view') ? { [params.get('object') || 'companies']: params.get('view') } : {}) },
  collapsed: params.get('collapsed') === '1',
  sbTree: { automations: true, campaigns: true },  // cây sidebar đang mở
  // Twenty: colorScheme theo workspace member, mặc định System
  colorScheme: params.get('theme') ? (params.get('theme') === 'dark' ? 'Dark' : 'Light')
    : saved?.colorScheme || (saved?.theme ? (saved.theme === 'dark' ? 'Dark' : 'Light') : 'System'),
  theme: 'light',   // theme đã resolve (light/dark) để CSS dùng
  sidePanel: params.get('panel') ? { object: params.get('panel').split(':')[0], id: params.get('panel').split(':')[1] } : null,
  commandOpen: params.get('cmd') === '1',
  selected: new Set(),    // id record đang chọn (checkbox)
  filter: null,           // {field, value}
  sort: null,             // {field, dir}
  hiddenCols: {},         // {object: [key...]}
  boardConfig: saved?.boardConfig || {},  // {object:{order:[key],hidden:[key],compact:bool}}
  tableAgg: saved?.tableAgg || {},        // {object:{columnKey:op}} hàng Calculate
  settingsPage: params.get('settings') || 'general',
  recordTab: 'overview',
  calMonth: {}, calField: {}, listGroup: {}, listCollapsed: {},  // trường ngày Calendar đang chọn {object:key}           // tháng đang xem của Calendar view {object:'YYYY-MM'}
  panelTab: 'home',       // tab side panel: home/timeline/tasks/notes/files
  panelSections: {},      // section side panel đang gập {key:true}
  favorites: new Set(),   // record yêu thích (trái tim ở đáy panel)
};
const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);
export const resolvedTheme = () => state.colorScheme === 'System'
  ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  : state.colorScheme.toLowerCase();
export function setColorScheme(scheme) { state.colorScheme = scheme; emit(); }
export function emit() {
  state.theme = resolvedTheme();
  localStorage.setItem(KEY, JSON.stringify({ data: state.data, theme: state.theme,
    colorScheme: state.colorScheme, boardConfig: state.boardConfig, tableAgg: state.tableAgg }));
  document.documentElement.dataset.theme = state.theme;
  listeners.forEach((fn) => fn());
}
export const records = (obj) => state.data[obj] || [];
export const findRecord = (obj, id) => records(obj).find((r) => r.id === id);
export function visibleRecords(obj) {
  let rows = [...records(obj)];
  if (state.filter?.object === obj) rows = rows.filter((r) => String(r[state.filter.field]) === state.filter.value);
  if (state.sort?.object === obj) {
    const { field, dir } = state.sort;
    rows.sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0) * dir);
  }
  return rows;
}
export function upsertRecord(obj, rec) {
  const i = state.data[obj].findIndex((r) => r.id === rec.id);
  if (i >= 0) state.data[obj][i] = rec; else state.data[obj].unshift(rec);
  emit();
}
export function deleteRecords(obj, ids) {
  state.data[obj] = state.data[obj].filter((r) => !ids.includes(r.id));
  ids.forEach((id) => state.selected.delete(id));
  if (state.sidePanel && ids.includes(state.sidePanel.id)) state.sidePanel = null;
  emit();
}
export function navigate(route) {
  state.route = route; state.selected.clear(); state.filter = null; state.sort = null;
  if (route.kind !== 'record') state.recordTab = 'overview';
  emit();
}
// Cấu hình thẻ kanban của một object: thứ tự trường, trường ẩn, compact.
// Mặc định lấy từ schema.boardFields; lựa chọn của user lưu trong boardConfig.
export function boardConfig(obj, schema) {
  const defs = schema.boardFields || [];
  const savedCfg = state.boardConfig[obj] || {};
  const order = [...(savedCfg.order || []).filter((k) => defs.some((d) => d.key === k)),
    ...defs.map((d) => d.key).filter((k) => !(savedCfg.order || []).includes(k))];
  const hidden = savedCfg.hidden ?? defs.filter((d) => !d.visible).map((d) => d.key);
  return { order, hidden, compact: !!savedCfg.compact, hideEmpty: !!savedCfg.hideEmpty,
    aggregate: savedCfg.aggregate || { op: 'sum', field: 'amount' } };
}
export function setBoardConfig(obj, cfg) { state.boardConfig[obj] = cfg; emit(); }
// Kéo thẻ kanban: đổi stage + chèn trước thẻ beforeId (null = cuối cột).
export function moveRecord(obj, id, field, value, beforeId) {
  const list = state.data[obj];
  const idx = list.findIndex((r) => r.id === id);
  if (idx < 0) return;
  const [rec] = list.splice(idx, 1);
  rec[field] = value;
  const at = beforeId ? list.findIndex((r) => r.id === beforeId) : -1;
  if (at >= 0) list.splice(at, 0, rec); else list.push(rec);
  emit();
}
export const newId = () => 'r' + Math.random().toString(36).slice(2, 9);
export function resetData() { state.data = structuredClone(SEED); state.sidePanel = null; state.boardConfig = {}; state.tableAgg = {}; emit(); }
