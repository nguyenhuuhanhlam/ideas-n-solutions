// Settings: General / Profile / Members / Data model / Experience (theme) / Developers.
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar } from '../core/format.js';
import { OBJECTS, MEMBERS } from '../data/schema.js';
import { state, emit, records, resetData, setColorScheme } from '../core/store.js';
import { pageHeader } from './record-index.js';

const PAGES = [
  { group: 'Workspace', items: [
    ['general', 'General', 'settings'], ['members', 'Members', 'users'],
    ['data-model', 'Data model', 'database'], ['developers', 'Developers', 'key']] },
  { group: 'User', items: [
    ['profile', 'Profile', 'user'], ['experience', 'Experience', 'eye']] },
];
export function renderSettings(actions) {
  const frag = document.createDocumentFragment();
  frag.append(pageHeader({ title: 'Settings', iconName: 'settings', color: '#666',
    actionsHtml: `<button class="icon-btn lg" id="set-dots">${icon('dots', 16)}</button>`,
    onMount: (h) => h.querySelector('#set-dots').onclick = () => actions.openCommand() }));
  const page = state.settingsPage;
  const wrap = el(`<div class="settings-wrap">
    <nav class="settings-nav">${PAGES.map((g) => `<div class="sb-section">${g.group}</div>
      ${g.items.map(([id, label, ic]) => `<button class="sb-item ${page === id ? 'active' : ''}" data-page="${id}">
        ${icon(ic, 16)}<span>${label}</span></button>`).join('')}`).join('')}
    </nav>
    <div class="settings-body"><div class="settings-inner" id="settings-inner"></div></div>
  </div>`);
  wrap.querySelectorAll('[data-page]').forEach((b) =>
    b.onclick = () => { state.settingsPage = b.dataset.page; emit(); });
  const inner = wrap.querySelector('#settings-inner');
  inner.append({ general, profile, members, 'data-model': dataModel, experience, developers }[page]?.() || general());
  frag.append(wrap);
  return frag;
}
const section = (title, desc, body) => `<section class="settings-section"><h2>${title}</h2>
  <p class="desc">${desc}</p><div class="settings-card">${body}</div></section>`;
const row = (title, sub, control = '') => `<div class="settings-row"><div class="grow">
  <div style="font-weight:500">${title}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${control}</div>`;

function general() {
  const root = el(`<div><h1>General</h1>
    ${section('Workspace', 'Name and logo shown to your team.',
      row('Workspace name', 'acme.twenty.com', '<input class="input" style="width:200px" value="Acme">') +
      row('Logo', 'Square image, at least 128×128', '<button class="btn">Upload</button>'))}
    ${section('Danger zone', 'Irreversible actions for this workspace.',
      row('Reset demo data', 'Restore the original seed records',
        '<button class="btn" id="reset-data" style="color:var(--t-red)">Reset</button>'))}
  </div>`);
  root.querySelector('#reset-data').onclick = () => { resetData(); toast('Demo data reset'); };
  return root;
}
function profile() {
  return el(`<div><h1>Profile</h1>
    ${section('Personal information', 'How you appear to teammates.',
      row('Name', '', '<input class="input" style="width:220px" value="Alex Rivera">') +
      row('Email', 'Used to sign in', '<input class="input" style="width:220px" value="alex@acme.com">'))}
  </div>`);
}
function members() {
  const root = el(`<div><h1>Members</h1>
    ${section('Workspace members', 'People with access to this workspace.',
      MEMBERS.map((m, i) => row(m, m.toLowerCase().replace(' ', '.') + '@acme.com',
        `<span style="display:flex;align-items:center;gap:10px">${avatar(m, { size: 26 })}
         <span class="tag tag-gray">${i === 0 ? 'Admin' : 'Member'}</span></span>`)).join(''))}
    <button class="btn btn-accent" id="invite">${icon('plus', 14)} Invite member</button></div>`);
  root.querySelector('#invite').onclick = () => toast('Invite sent (demo)');
  return root;
}
function dataModel() {
  return el(`<div><h1>Data model</h1>
    ${section('Objects', 'Standard and custom objects in this workspace.',
      Object.entries(OBJECTS).map(([id, o]) => `<div class="settings-row">
        <span class="title-tile" style="background:${o.color}1f;color:${o.color}">${icon(o.icon, 16)}</span>
        <div class="grow"><div style="font-weight:500">${o.label}</div>
        <div class="sub">${records(id).length} records</div></div>
        <span class="tag tag-blue">Standard</span><span class="muted">${o.columns.length} fields</span></div>`).join(''))}
    <button class="btn" onclick="void 0">${icon('plus', 14)} New object</button></div>`);
}
// Appearance như Twenty: 3 ô radio có xem trước Light / Dark / System settings
const previewSegment = (scheme) => `<span class="appearance-segment ${scheme.toLowerCase()}">
  <span class="appearance-content">Aa</span></span>`;
const appearanceOption = (value, label) => `
  <button class="appearance-option" data-scheme="${value}" role="radio"
    aria-checked="${state.colorScheme === value}">
    <span class="appearance-preview">${value === 'System'
      ? previewSegment('Light') + previewSegment('Dark') : previewSegment(value)}
      <span class="appearance-check">${icon('check', 12)}</span></span>
    <span class="appearance-label">${label}</span>
  </button>`;
function experience() {
  const root = el(`<div><h1>Experience</h1>
    <section class="settings-section"><h2>Appearance</h2>
      <div class="appearance-choices" role="radiogroup" aria-label="Appearance">
        ${appearanceOption('Light', 'Light')}
        ${appearanceOption('Dark', 'Dark')}
        ${appearanceOption('System', 'System settings')}
      </div></section>
    ${section('Interface', 'Language and formats.',
      row('Open records in', 'Side panel keeps your place in the list',
        '<select class="input" style="width:180px"><option>Side panel</option><option>Full page</option></select>') +
      row('Language', '', '<select class="input" style="width:180px"><option>English</option><option>Tiếng Việt</option></select>') +
      row('Date format', '', '<select class="input" style="width:180px"><option>MMM D, YYYY</option><option>DD/MM/YYYY</option></select>'))}
  </div>`);
  root.querySelectorAll('.appearance-option').forEach((b) =>
    b.onclick = () => setColorScheme(b.dataset.scheme));
  return root;
}
function developers() {
  const root = el(`<div><h1>Developers</h1>
    ${section('API keys', 'Keys for the REST and GraphQL APIs.',
      row('Production key', 'Created Dec 1, 2026 · Last used 2h ago',
        '<code style="font-family:var(--font-mono);color:var(--t-font-tertiary)">twenty_••••••••4f2a</code>'))}
    <button class="btn btn-accent" id="new-key">${icon('plus', 14)} Create API key</button></div>`);
  root.querySelector('#new-key').onclick = () => toast('API key created (demo)');
  return root;
}
