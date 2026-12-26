// Side panel generic của khung: header + body trống + footer.
// Module mới truyền { title, bodyHtml } qua actions.openPanel(...).
import { el, esc } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { state, emit } from '../core/store.js';

export function renderSidePanel() {
  if (!state.sidePanel) return null;
  const { title = 'Details', bodyHtml, bodyNode } = state.sidePanel;
  const root = el(`<aside class="side-panel">
    <div class="sp-header">
      <div class="sp-title"><span class="ellipsis">${esc(title)}</span></div>
      <span style="flex:1"></span>
      <button class="icon-btn lg" id="sp-close" title="Close panel">${icon('x', 16)}</button>
    </div>
    <div class="sp-body">${bodyHtml || (bodyNode ? '' : `<div class="sp-empty">Nothing here yet.
      Pass content with <code>actions.openPanel({ title, bodyHtml })</code>.</div>`)}</div>
    <div class="sp-footer"><button class="btn" id="sp-close-btn">Close</button></div>
  </aside>`);
  if (bodyNode) root.querySelector('.sp-body').append(bodyNode);
  const close = () => { state.sidePanel = null; emit(); };
  root.querySelector('#sp-close').onclick = close;
  root.querySelector('#sp-close-btn').onclick = close;
  return root;
}
