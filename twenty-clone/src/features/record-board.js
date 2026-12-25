// Kanban board: nhóm theo boardField (stage), kéo card sang cột khác để đổi stage.
// Thể hiện theo screenshot Twenty mới nhất (2026-12-16): tiêu đề thẻ = tên
// record, tiền rút gọn, Created by, chip Company/Point of Contact, đầu cột
// tổng rút gọn cạnh tag (không đếm thẻ), cột No Value cho record thiếu stage.
// Trường trên thẻ theo Options → Fields (thứ tự/hiện-ẩn) + Compact view.
import { el, esc, toast, closeMenus, openMenu } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar, tag, fmtMoneyCompact, fmtDate } from '../core/format.js';
import { state, visibleRecords, findRecord, boardConfig, setBoardConfig, moveRecord, navigate } from '../core/store.js';

const NO_VALUE = '__no_value__';

// Tổng hợp đầu cột (bấm số tổng để cấu hình, như Twenty): trường + kiểu tính.
export const AGG_OPS = [
  { op: 'countAll', label: 'Count all', fields: 'any' },
  { op: 'countEmpty', label: 'Count empty', fields: 'any' },
  { op: 'countNotEmpty', label: 'Count not empty', fields: 'any' },
  { op: 'countUnique', label: 'Count unique values', fields: 'any' },
  { op: 'percentEmpty', label: 'Percent empty', fields: 'any' },
  { op: 'percentNotEmpty', label: 'Percent not empty', fields: 'any' },
  { op: 'sum', label: 'Sum', fields: ['amount'] },
  { op: 'average', label: 'Average', fields: ['amount'] },
  { op: 'min', label: 'Min', fields: ['amount'] },
  { op: 'max', label: 'Max', fields: ['amount'] },
  { op: 'earliest', label: 'Earliest date', fields: ['closeDate'] },
  { op: 'latest', label: 'Latest date', fields: ['closeDate'] },
  { op: 'none', label: 'None', fields: 'any' },
];

export function aggregateLabel(cards, agg) {
  if (!agg || agg.op === 'none') return '';
  const vals = cards.map((r) => r[agg.field]);
  const filled = vals.filter((v) => v != null && v !== '');
  const nums = filled.map(Number).filter((n) => !Number.isNaN(n));
  switch (agg.op) {
    case 'countAll': return String(cards.length);
    case 'countEmpty': return String(cards.length - filled.length);
    case 'countNotEmpty': return String(filled.length);
    case 'countUnique': return String(new Set(filled.map(String)).size);
    case 'percentEmpty': return cards.length ? Math.round((cards.length - filled.length) / cards.length * 100) + '%' : '0%';
    case 'percentNotEmpty': return cards.length ? Math.round(filled.length / cards.length * 100) + '%' : '0%';
    case 'sum': return fmtMoneyCompact(nums.reduce((a, n) => a + n, 0), { bare: true });
    case 'average': return nums.length ? fmtMoneyCompact(nums.reduce((a, n) => a + n, 0) / nums.length, { bare: true }) : '';
    case 'min': return nums.length ? fmtMoneyCompact(Math.min(...nums), { bare: true }) : '';
    case 'max': return nums.length ? fmtMoneyCompact(Math.max(...nums), { bare: true }) : '';
    case 'earliest': return filled.length ? fmtDate([...filled].sort()[0]) : '';
    case 'latest': return filled.length ? fmtDate([...filled].sort().at(-1)) : '';
    default: return '';
  }
}

function openAggregatePanel(anchor, objId, schema) {
  closeMenus();
  const panel = el('<div class="menu board-fields agg-panel" role="menu"></div>');
  document.getElementById('overlay-root').append(panel);
  const r = anchor.getBoundingClientRect();
  panel.style.top = `${r.bottom + 4}px`;
  panel.style.left = `${Math.max(8, Math.min(r.left, document.documentElement.clientWidth - 256))}px`;
  const outside = (e) => { if (!panel.contains(e.target)) closeMenus(); };
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
  panel._outside = outside;
  function draw() {
    const cfg = boardConfig(objId, schema);
    const agg = cfg.aggregate;
    const fields = schema.boardFields;
    const ops = AGG_OPS.filter((o) => o.fields === 'any' || o.fields.includes(agg.field));
    panel.innerHTML = `
      <div class="menu-label">Aggregate</div>
      <div class="menu-label bf-group">Field</div>
      ${fields.map((f) => `<button class="menu-item" data-field="${f.key}">
        ${icon(f.icon, 14)}<span>${esc(f.label)}</span>${agg.field === f.key ? '<span class="check">✓</span>' : ''}</button>`).join('')}
      <div class="menu-label bf-group">Operation</div>
      ${ops.map((o) => `<button class="menu-item" data-op="${o.op}">
        <span>${esc(o.label)}</span>${agg.op === o.op ? '<span class="check">✓</span>' : ''}</button>`).join('')}`;
    panel.querySelectorAll('[data-field]').forEach((b) => b.onclick = () => {
      const c = boardConfig(objId, schema);
      c.aggregate = { ...c.aggregate, field: b.dataset.field };
      const valid = AGG_OPS.find((o) => o.op === c.aggregate.op);
      if (valid && valid.fields !== 'any' && !valid.fields.includes(c.aggregate.field)) {
        c.aggregate.op = 'countAll';
      }
      setBoardConfig(objId, c); draw();
    });
    panel.querySelectorAll('[data-op]').forEach((b) => b.onclick = () => {
      const c = boardConfig(objId, schema);
      c.aggregate = { ...c.aggregate, op: b.dataset.op };
      setBoardConfig(objId, c); draw();
    });
  }
  draw();
}

// Một dòng trường trên thẻ, theo key; trả '' khi record không có giá trị.
function boardFieldHtml(key, r, selected) {
  const editBtn = selected
    ? `<button class="board-card-edit" title="Edit" aria-label="Edit">${icon('edit', 14)}</button>` : '';
  switch (key) {
    case 'amount':
      return r.amount != null
        ? `<div class="board-field">${icon('dollar', 14)} ${fmtMoneyCompact(r.amount)}</div>` : '';
    case 'createdBy':
      return `<div class="board-field">${icon('user', 14)} <span class="board-field-label">Created by:</span> ${esc(r.createdBy || 'System')}</div>`;
    case 'closeDate':
      return r.closeDate
        ? `<div class="board-field">${icon('calendar', 14)} ${fmtDate(r.closeDate)}</div>` : '';
    case 'company':
      return r.company
        ? `<div class="board-field">${icon('building', 14)} <span class="chip" style="height:22px">${avatar(r.company, { size: 16, shape: 'square' })}${esc(r.company)}</span></div>` : '';
    case 'contact':
      return r.contact
        ? `<div class="board-field">${icon('user', 14)} <span class="chip" style="height:22px">${avatar(r.contact, { size: 16 })}${esc(r.contact)}</span>${editBtn}</div>` : '';
    case 'stage':
      return r.stage ? `<div class="board-field">${icon('layers', 14)} ${tag(r.stage)}</div>` : '';
    case 'owner':
      return r.owner
        ? `<div class="board-field">${icon('user', 14)} <span class="chip" style="height:22px">${avatar(r.owner, { size: 16 })}${esc(r.owner)}</span></div>` : '';
    default:
      return r[key] ? `<div class="board-field">${esc(r[key])}</div>` : '';
  }
}

export function renderRecordBoard(objId, schema, actions) {
  const rows = visibleRecords(objId);
  const field = schema.boardField;
  const cfg = boardConfig(objId, schema);
  const visibleKeys = cfg.order.filter((k) => !cfg.hidden.includes(k));
  let columns = [...schema.stages];
  if (rows.some((r) => !schema.stages.includes(r[field]))) columns.push(NO_VALUE);
  if (cfg.hideEmpty) {
    columns = columns.filter((stage) => rows.some((r) => stage === NO_VALUE
      ? !schema.stages.includes(r[field]) : r[field] === stage));
  }
  const board = el(`<div class="board${cfg.compact ? ' compact' : ''}">${columns.map((stage) => {
    const isNoValue = stage === NO_VALUE;
    const cards = rows.filter((r) => isNoValue
      ? !schema.stages.includes(r[field]) : r[field] === stage);
    const aggText = aggregateLabel(cards, cfg.aggregate);
    const aggOp = AGG_OPS.find((o) => o.op === cfg.aggregate.op);
    const aggField = schema.boardFields.find((f) => f.key === cfg.aggregate.field);
    return `<section class="board-col" data-stage="${esc(stage)}">
      <div class="board-col-head"><button class="board-stage-btn" data-stage="${esc(stage)}"
          title="Stage options">${isNoValue
        ? '<span class="tag tag-gray">No Value</span>' : tag(stage)}</button>
        <button class="sum" title="${esc(aggOp?.label || '')} of ${esc(aggField?.label || '')} — click to configure">${esc(aggText)}</button></div>
      <div class="board-cards" data-stage="${esc(stage)}">
      ${cards.map((r) => {
        const selected = state.sidePanel?.object === objId && state.sidePanel?.id === r.id;
        const fieldsHtml = cfg.compact ? ''
          : visibleKeys.map((k) => boardFieldHtml(k, r, selected)).join('');
        return `<article class="board-card${selected ? ' selected' : ''}" draggable="true" data-id="${r.id}">
        <div class="board-card-title">${avatar(r.name, { size: 20, shape: 'square' })}
          <span class="ellipsis">${esc(r.name)}</span>${cfg.compact && selected
            ? `<button class="board-card-edit" title="Edit" aria-label="Edit">${icon('edit', 14)}</button>` : ''}</div>
        ${fieldsHtml}
      </article>`;
      }).join('')}
      </div>
      <button class="board-add" data-stage="${esc(stage)}">${icon('plus', 14)} New</button>
    </section>`;
  }).join('')}</div>`);
  // Kéo thẻ: bóng vị trí thả theo chuột, thả = đổi stage + thứ tự trong cột
  let dragId = null;
  const placeholder = el('<div class="board-placeholder"></div>');
  board.querySelectorAll('.board-card').forEach((card) => {
    card.onclick = () => actions.openRecord(objId, card.dataset.id);
    card.ondragstart = (e) => {
      dragId = card.dataset.id;
      e.dataTransfer.setData('text/plain', dragId);
      e.dataTransfer.effectAllowed = 'move';
      placeholder.style.height = `${card.offsetHeight}px`;
      requestAnimationFrame(() => card.classList.add('dragging'));
    };
    card.ondragend = () => { card.classList.remove('dragging'); placeholder.remove(); dragId = null; };
  });
  board.querySelectorAll('.board-cards').forEach((zone) => {
    zone.ondragover = (e) => {
      e.preventDefault();
      const after = [...zone.querySelectorAll('.board-card:not(.dragging)')]
        .find((c) => e.clientY < c.getBoundingClientRect().top + c.offsetHeight / 2);
      if (after) zone.insertBefore(placeholder, after);
      else zone.append(placeholder);
    };
    zone.ondrop = (e) => {
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain') || dragId;
      const rec = findRecord(objId, id);
      const target = zone.dataset.stage === NO_VALUE ? '' : zone.dataset.stage;
      const beforeId = placeholder.nextElementSibling?.dataset?.id || null;
      placeholder.remove();
      if (!rec) return;
      const changed = rec[field] !== target;
      moveRecord(objId, id, field, target, beforeId === id ? null : beforeId);
      if (changed) toast(`${rec.name} → ${target || 'No Value'}`);
    };
  });
  board.querySelectorAll('.board-stage-btn').forEach((b) => b.onclick = (e) => {
    openMenu(e.currentTarget, [
      { label: 'Edit stages', iconHtml: icon('edit', 14),
        onClick: () => { state.settingsPage = 'data-model'; navigate({ kind: 'settings' }); } },
      { label: cfg.hideEmpty ? 'Show empty groups' : 'Hide empty groups', iconHtml: icon('eye', 14),
        onClick: () => { const c = boardConfig(objId, schema); c.hideEmpty = !c.hideEmpty; setBoardConfig(objId, c); } },
    ], { align: 'left' });
  });
  board.querySelectorAll('.board-col-head .sum').forEach((b) =>
    b.onclick = () => openAggregatePanel(b, objId, schema));
  board.querySelectorAll('.board-add').forEach((b) =>
    b.onclick = () => actions.createRecord(objId,
      { [field]: b.dataset.stage === NO_VALUE ? '' : b.dataset.stage }));
  return board;
}
