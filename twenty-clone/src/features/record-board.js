// Kanban board: nhóm theo boardField (stage), kéo card sang cột khác để đổi stage.
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar, tag, fmtMoney, fmtDate } from '../core/format.js';
import { visibleRecords, upsertRecord, findRecord } from '../core/store.js';

export function renderRecordBoard(objId, schema, actions) {
  const rows = visibleRecords(objId);
  const field = schema.boardField;
  const board = el(`<div class="board">${schema.stages.map((stage) => {
    const cards = rows.filter((r) => r[field] === stage);
    const sum = cards.reduce((a, r) => a + (+r.amount || 0), 0);
    return `<section class="board-col" data-stage="${esc(stage)}">
      <div class="board-col-head">${tag(stage)}<span class="count">${cards.length}</span>
        ${sum ? `<span class="sum">${fmtMoney(sum)}</span>` : ''}</div>
      <div class="board-cards" data-stage="${esc(stage)}">
      ${cards.map((r) => `<article class="board-card" draggable="true" data-id="${r.id}">
        <div class="board-card-title">${avatar(r.company || r.name, { size: 20, shape: 'square' })}
          <span class="ellipsis">${esc(r.company || r.name)}</span></div>
        ${r.amount != null ? `<div class="board-field">${icon('dollar', 14)} ${fmtMoney(r.amount)}</div>` : ''}
        ${r.contact ? `<div class="board-field">${icon('user', 14)} ${avatar(r.contact, { size: 18 })} ${esc(r.contact)}</div>` : ''}
        ${r.closeDate ? `<div class="board-field">${icon('calendar', 14)} ${fmtDate(r.closeDate)}</div>` : ''}
        ${r.owner ? `<div class="board-field">${icon('user', 14)} <span class="chip" style="height:22px">${avatar(r.owner, { size: 16 })}${esc(r.owner)}</span></div>` : ''}
      </article>`).join('')}
      </div>
      <button class="board-add" data-stage="${esc(stage)}">${icon('plus', 14)} New</button>
    </section>`;
  }).join('')}</div>`);
  board.querySelectorAll('.board-card').forEach((card) => {
    card.onclick = () => actions.openRecord(objId, card.dataset.id);
    card.ondragstart = (e) => { e.dataTransfer.setData('text/plain', card.dataset.id); card.classList.add('dragging'); };
    card.ondragend = () => card.classList.remove('dragging');
  });
  board.querySelectorAll('.board-cards').forEach((zone) => {
    zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('drag-over'); };
    zone.ondragleave = () => zone.classList.remove('drag-over');
    zone.ondrop = (e) => {
      e.preventDefault(); zone.classList.remove('drag-over');
      const rec = findRecord(objId, e.dataTransfer.getData('text/plain'));
      if (rec && rec[field] !== zone.dataset.stage) {
        upsertRecord(objId, { ...rec, [field]: zone.dataset.stage });
        toast(`${rec.name} → ${zone.dataset.stage}`);
      }
    };
  });
  board.querySelectorAll('.board-add').forEach((b) =>
    b.onclick = () => actions.createRecord(objId, { [field]: b.dataset.stage }));
  return board;
}
