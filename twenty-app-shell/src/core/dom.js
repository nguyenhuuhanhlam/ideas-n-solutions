// Helper tạo DOM + escape. Mọi feature dùng chung, không tự chế lại.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export const on = (root, sel, ev, fn) => root.querySelectorAll(sel).forEach((n) => n.addEventListener(ev, fn));
export function toast(msg, actionLabel, actionFn) {
  const root = document.getElementById('toast-root');
  const t = el(`<div class="toast"><span>${esc(msg)}</span>${actionLabel ? `<button>${esc(actionLabel)}</button>` : ''}</div>`);
  if (actionLabel) t.querySelector('button').onclick = () => { actionFn?.(); t.remove(); };
  root.append(t); setTimeout(() => t.remove(), 4200);
}
// Menu thả xuống neo theo nút bấm; đóng khi click ngoài / Esc. items: [{label,icon,checked,danger,onClick}] hoặc {sep:true} / {label:...,header:true}
export function openMenu(anchor, items, { align = 'right' } = {}) {
  closeMenus();
  const menu = el(`<div class="menu" role="menu"></div>`);
  for (const it of items) {
    if (it.sep) { menu.append(el('<div class="menu-sep"></div>')); continue; }
    if (it.header) { menu.append(el(`<div class="menu-label">${esc(it.label)}</div>`)); continue; }
    const b = el(`<button class="menu-item" ${it.danger ? 'style="color:var(--t-red)"' : ''}>
      ${it.iconHtml || ''}<span>${esc(it.label)}</span>${it.checked ? '<span class="check">✓</span>' : ''}</button>`);
    b.onclick = () => { if (!it.keepOpen) closeMenus(); it.onClick?.(); };
    menu.append(b);
  }
  document.getElementById('overlay-root').append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = `${r.bottom + 4}px`;
  menu.style.left = align === 'right' ? `${Math.max(8, r.right - menu.offsetWidth)}px` : `${r.left}px`;
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
  function outside(e) { if (!menu.contains(e.target)) closeMenus(); }
  menu._outside = outside;
  return menu;
}
export function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => { document.removeEventListener('mousedown', m._outside); m.remove(); });
}
