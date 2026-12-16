// Dashboards (KPI + chart từ data thật) và Workflows (canvas node).
import { el, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtMoney } from '../core/format.js';
import { records } from '../core/store.js';
import { pageHeader } from './record-index.js';

export function renderDashboard(actions) {
  const frag = document.createDocumentFragment();
  frag.append(pageHeader({ title: 'Dashboards', iconName: 'dashboard', color: '#0091ff',
    actionsHtml: `<button class="btn btn-accent" id="d-new">${icon('plus', 14)} New dashboard</button>
      <button class="icon-btn lg" id="d-dots">${icon('dots', 16)}</button>`,
    onMount: (h) => { h.querySelector('#d-dots').onclick = () => actions.openCommand();
      h.querySelector('#d-new').onclick = () => toast('New dashboard (demo)'); } }));
  const opps = records('opportunities');
  const pipeline = opps.reduce((a, o) => a + (+o.amount || 0), 0);
  const won = opps.filter((o) => o.stage === 'Customer').reduce((a, o) => a + (+o.amount || 0), 0);
  const kpis = [
    ['Companies', records('companies').length, '+12% vs last month'],
    ['People', records('people').length, '+8% vs last month'],
    ['Pipeline', fmtMoney(pipeline), `${opps.length} open opportunities`],
    ['Won', fmtMoney(won), 'Closed this quarter'],
  ];
  // Chart: pipeline theo stage (bar) — vẽ SVG thuần, không thư viện.
  const stages = ['New', 'Screening', 'Meeting', 'Proposal', 'Customer'];
  const vals = stages.map((s) => opps.filter((o) => o.stage === s).reduce((a, o) => a + (+o.amount || 0), 0));
  const max = Math.max(...vals, 1);
  const bars = vals.map((v, i) => {
    const h = Math.round((v / max) * 150);
    return `<g><rect x="${70 + i * 130}" y="${180 - h}" width="72" height="${h}" rx="6" fill="#8e4ec6" opacity="${0.45 + i * 0.13}"/>
      <text x="${106 + i * 130}" y="202" text-anchor="middle" font-size="12" fill="#999">${stages[i]}</text>
      <text x="${106 + i * 130}" y="${168 - h}" text-anchor="middle" font-size="12" font-weight="600" fill="#666">${fmtMoney(v)}</text></g>`;
  }).join('');
  frag.append(el(`<div class="page-scroll">
    <div class="dash-grid">${kpis.map(([l, v, d]) => `<div class="kpi"><div class="label">${l}</div>
      <div class="value">${v}</div><div class="delta">${d}</div></div>`).join('')}</div>
    <section class="chart-card"><div style="font-weight:600;margin-bottom:6px">Pipeline by stage</div>
      <svg viewBox="0 0 720 215" width="100%" role="img" aria-label="Pipeline by stage">${bars}</svg></section>
  </div>`));
  return frag;
}

export function renderWorkflows(actions) {
  const frag = document.createDocumentFragment();
  frag.append(pageHeader({ title: 'Workflows', iconName: 'workflow', color: '#8e4ec6',
    actionsHtml: `<button class="btn" id="w-run">${icon('play', 14)} Test run</button>
      <button class="btn btn-accent" id="w-new">${icon('plus', 14)} New workflow</button>
      <button class="icon-btn lg" id="w-dots">${icon('dots', 16)}</button>`,
    onMount: (h) => { h.querySelector('#w-dots').onclick = () => actions.openCommand();
      h.querySelector('#w-run').onclick = () => toast('Workflow run queued (demo)');
      h.querySelector('#w-new').onclick = () => toast('New workflow (demo)'); } }));
  const nodes = [
    { x: 90, y: 50, kind: 'Trigger', name: 'Person is created', ic: 'zap', color: '#f76b15' },
    { x: 90, y: 190, kind: 'Action', name: 'Search records', ic: 'search', color: '#0091ff' },
    { x: 90, y: 330, kind: 'Action', name: 'Send email', ic: 'send', color: '#e5484d' },
    { x: 420, y: 190, kind: 'Action', name: 'Create task', ic: 'checkSquare', color: '#30a46c' },
  ];
  const canvas = el(`<div class="workflow-canvas">
    <svg style="position:absolute;inset:0;width:900px;height:520px" aria-hidden="true">
      <path d="M200 118 V190 M200 258 V330 M310 222 H420" stroke="#d6d6d6" stroke-width="1.5" fill="none"/></svg>
    ${nodes.map((n) => `<div class="wf-node" style="left:${n.x}px;top:${n.y}px">
      <div class="kind"><span style="color:${n.color}">${icon(n.ic, 13)}</span>${n.kind}</div>
      <div class="name">${n.name}</div></div>`).join('')}
  </div>`);
  canvas.querySelectorAll('.wf-node').forEach((n) =>
    n.onclick = () => toast(`Edit step: ${n.querySelector('.name').textContent} (demo)`));
  frag.append(canvas);
  return frag;
}
