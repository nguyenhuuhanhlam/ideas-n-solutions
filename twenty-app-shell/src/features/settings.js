// Settings của khung: General / Profile / Experience (Appearance như Twenty).
// Bỏ Members / Data model / Developers của bản CRM.
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { state, emit, navigate, resetShell, setColorScheme } from '../core/store.js';
import { pageHeader } from './pages.js';

const PAGES = [
  { group: 'Workspace', items: [['general', 'General', 'settings']] },
  { group: 'User', items: [
    ['profile', 'Profile', 'user'], ['experience', 'Experience', 'eye']] },
];

export function renderSettings(actions) {
  const frag = document.createDocumentFragment();
  frag.append(pageHeader({ title: 'Settings', iconName: 'settings', color: '#666',
    actionsHtml: `<button class="icon-btn lg" id="set-dots" title="More">${icon('dots', 16)}</button>`,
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
    b.onclick = () => navigate('settings', b.dataset.page));
  wrap.querySelector('#settings-inner')
    .append({ general, profile, experience }[page]?.() || general());
  frag.append(wrap);
  return frag;
}

const section = (title, desc, body) => `<section class="settings-section"><h2>${title}</h2>
  <p class="desc">${desc}</p><div class="settings-card">${body}</div></section>`;
const row = (title, sub, control = '') => `<div class="settings-row"><div class="grow">
  <div style="font-weight:500">${title}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>${control}</div>`;

function general() {
  const root = el(`<div><h1>General</h1>
    ${section('Workspace', 'Name shown in the sidebar and on the sign-in screen.',
      row('Workspace name', 'Saved on this device',
        `<input class="input" id="ws-name" style="width:200px" value="${esc(state.workspaceName)}">`))}
    ${section('Danger zone', 'Irreversible actions for this workspace.',
      row('Reset shell preferences', 'Workspace name, profile name and appearance',
        '<button class="btn" id="reset-shell" style="color:var(--t-red)">Reset</button>'))}
  </div>`);
  const input = root.querySelector('#ws-name');
  input.onchange = () => {
    state.workspaceName = input.value.trim() || state.workspaceName;
    input.value = state.workspaceName;
    emit();
    toast('Workspace name saved');
  };
  root.querySelector('#reset-shell').onclick = () => { resetShell(); toast('Shell preferences reset'); };
  return root;
}

function profile() {
  const root = el(`<div><h1>Profile</h1>
    ${section('Personal information', 'How you appear in this workspace.',
      row('Name', '',
        `<input class="input" id="profile-name" style="width:220px"
          value="${esc(state.profileName || state.user?.name || '')}">`) +
      row('Email', 'Used to sign in',
        `<input class="input" style="width:220px" value="${esc(state.user?.email || '')}" disabled>`))}
  </div>`);
  const input = root.querySelector('#profile-name');
  input.onchange = () => {
    state.profileName = input.value.trim();
    emit();
    toast('Profile saved');
  };
  return root;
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
      row('Language', '', '<select class="input" style="width:180px"><option>English</option><option>Tiếng Việt</option></select>') +
      row('Date format', '', '<select class="input" style="width:180px"><option>MMM D, YYYY</option><option>DD/MM/YYYY</option></select>'))}
  </div>`);
  root.querySelectorAll('.appearance-option').forEach((b) =>
    b.onclick = () => setColorScheme(b.dataset.scheme));
  return root;
}
