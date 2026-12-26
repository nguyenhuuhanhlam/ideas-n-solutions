// Trang mẫu của khung: Home trống + Blank page để copy thành module mới.
// Thêm trang mới: khai báo trong src/config.js, viết hàm render ở đây (hoặc file feature
// riêng), rồi thêm một nhánh trong renderMain() của src/app/app.js.
import { el, esc, openMenu, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { state, navigate, emit } from '../core/store.js';

export function pageHeader({ title, iconName, color, actionsHtml = '', onMount }) {
  const h = el(`<header class="page-header">
    <button class="icon-btn lg mobile-nav-btn" title="Open navigation">${icon('panelLeft', 16)}</button>
    <div class="page-title"><span style="color:${color};display:flex">${icon(iconName, 16)}</span>
    <span class="ellipsis">${esc(title)}</span></div>
    <div class="header-actions">${actionsHtml}</div></header>`);
  h.querySelector('.mobile-nav-btn').onclick = () => { state.mobileNavOpen = true; emit(); };
  onMount?.(h);
  return h;
}

function headerWithDots(title, iconName, color, actions) {
  return pageHeader({
    title, iconName, color,
    actionsHtml: `<button class="icon-btn lg" id="hdr-bell" title="Notifications">${icon('bell', 16)}</button>
      <button class="icon-btn lg" id="hdr-dots" title="More">${icon('dots', 16)}</button>`,
    onMount: (h) => {
      h.querySelector('#hdr-bell').onclick = () => toast('No new notifications');
      h.querySelector('#hdr-dots').onclick = (e) => openMenu(e.currentTarget, [
        { label: 'Command menu', iconHtml: icon('command', 14), onClick: () => actions.openCommand() },
        { label: 'Settings', iconHtml: icon('settings', 14), onClick: () => navigate('settings') },
      ]);
    },
  });
}

export function renderHome(actions) {
  const frag = document.createDocumentFragment();
  frag.append(headerWithDots('Home', 'home', '#4762d5', actions));
  const body = el(`<div class="page-body"><div class="page-inner">
    <div class="blank-card">
      <div class="empty-state">
        ${icon('layout', 28)}
        <h3>Nothing here yet</h3>
        <p>This is the empty app shell. Add your first module from the Blank page example.</p>
      </div>
      <div class="blank-actions">
        <button class="btn btn-accent" id="home-blank">${icon('file', 14)} Open Blank page</button>
        <button class="btn" id="home-panel">${icon('panelRight', 14)} Open side panel</button>
        <button class="btn" id="home-cmd">${icon('command', 14)} Command menu</button>
      </div>
    </div>
  </div></div>`);
  body.querySelector('#home-blank').onclick = () => navigate('blank');
  body.querySelector('#home-panel').onclick = () => actions.openPanel();
  body.querySelector('#home-cmd').onclick = () => actions.openCommand();
  frag.append(body);
  return frag;
}

export function renderBlank(actions) {
  const frag = document.createDocumentFragment();
  frag.append(headerWithDots('Blank page', 'file', '#999', actions));
  const body = el(`<div class="page-body"><div class="page-inner">
    <div class="blank-card">
      <div class="empty-state">
        ${icon('file', 28)}
        <h3>Blank page</h3>
        <p>Copy this page to start a new module. The header, sidebar and side panel come from the shell.</p>
      </div>
      <div class="blank-actions">
        <button class="btn" id="blank-panel">${icon('panelRight', 14)} Open side panel</button>
      </div>
    </div>
  </div></div>`);
  body.querySelector('#blank-panel').onclick = () => actions.openPanel();
  frag.append(body);
  return frag;
}
