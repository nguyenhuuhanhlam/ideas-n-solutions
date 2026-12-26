// Repository generic cho dữ liệu đặc thù: CRUD theo objectId khai báo trong
// src/data/schema.js. Bản hiện tại lưu localStorage; khi có backend thật
// (API/Firebase) thay ruột file này, giữ nguyên chữ ký hàm — UI không đổi.
const KEY = 'twenty-app-shell-data-v1';

const load = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
};
const save = (data) => localStorage.setItem(KEY, JSON.stringify(data));
export const newId = () => 'r' + Math.random().toString(36).slice(2, 10);

export const repository = {
  list(objectId) {
    return [...(load()[objectId] || [])];
  },
  get(objectId, id) {
    return this.list(objectId).find((r) => r.id === id) || null;
  },
  create(objectId, values = {}) {
    const data = load();
    const now = new Date().toISOString();
    const record = { id: newId(), createdAt: now, updatedAt: now, ...values };
    data[objectId] = [record, ...(data[objectId] || [])];
    save(data);
    return record;
  },
  update(objectId, id, patch) {
    const data = load();
    const rows = data[objectId] || [];
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) return null;
    rows[i] = { ...rows[i], ...patch, id, updatedAt: new Date().toISOString() };
    data[objectId] = rows;
    save(data);
    return rows[i];
  },
  remove(objectId, id) {
    const data = load();
    data[objectId] = (data[objectId] || []).filter((r) => r.id !== id);
    save(data);
  },
  clear(objectId) {
    const data = load();
    if (objectId) delete data[objectId];
    else Object.keys(data).forEach((k) => delete data[k]);
    save(data);
  },
};
