// Calendar view: lịch tháng theo trường ngày của object (Close date/Due date/
// Creation date), kéo thẻ sang ngày khác = sửa trường ngày, bấm ngày trống
// tạo record đặt sẵn ngày đó.
import { el, esc, toast } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { avatar } from '../core/format.js';
import { state, visibleRecords, emit, upsertRecord, findRecord } from '../core/store.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function calendarMonth(objId, rows, field) {
  if (state.calMonth[objId]) return state.calMonth[objId];
  const today = iso(new Date()).slice(0, 7);
  const months = [...new Set(rows.map((r) => String(r[field] || '').slice(0, 7)).filter(Boolean))].sort();
  if (!months.length || months.includes(today)) return today;
  // Tháng có record gần hôm nay nhất, để mở lịch là thấy dữ liệu
  return months.reduce((best, m) =>
    Math.abs(Date.parse(m + '-01') - Date.parse(today + '-01'))
      < Math.abs(Date.parse(best + '-01') - Date.parse(today + '-01')) ? m : best);
}

export function renderRecordCalendar(objId, schema, actions) {
  const field = state.calField[objId] || schema.calendarField;
  const fieldLabel = schema.columns.find((c) => c.key === field)?.label || field;
  const rows = visibleRecords(objId).filter((r) => r[field]);
  const month = calendarMonth(objId, rows, field);
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const start = new Date(y, m - 1, 1 - ((first.getDay() + 6) % 7)); // thứ Hai đầu tuần
  const todayIso = iso(new Date());
  const byDay = {};
  rows.forEach((r) => { (byDay[r[field]] ||= []).push(r); });
  const title = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const cells = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const dayIso = iso(d);
    const events = byDay[dayIso] || [];
    cells.push(`<div class="cal-day ${d.getMonth() !== m - 1 ? 'outside' : ''} ${dayIso === todayIso ? 'today' : ''}"
        data-day="${dayIso}">
      <span class="cal-day-num">${d.getDate()}</span>
      ${events.slice(0, 3).map((r) => `<button class="cal-event" draggable="true" data-id="${r.id}"
          title="${esc(r.name)} · ${esc(fieldLabel)} ${dayIso}">
          ${avatar(r.name, { size: 14, shape: schema.shape })}<span class="ellipsis">${esc(r.name)}</span></button>`).join('')}
      ${events.length > 3 ? `<span class="cal-more">+${events.length - 3} more</span>` : ''}
    </div>`);
  }

  const wrap = el(`<div class="cal-wrap">
    <div class="cal-head">
      <span class="cal-title">${esc(title)}</span>
      <span class="muted" style="font-size:12px">by ${esc(fieldLabel)}</span>
      <span style="flex:1"></span>
      <button class="btn btn-sm" id="cal-today">Today</button>
      <button class="icon-btn lg" id="cal-prev" title="Previous month">${icon('chevronLeft', 15)}</button>
      <button class="icon-btn lg" id="cal-next" title="Next month">${icon('chevronRight', 15)}</button>
    </div>
    <div class="cal-weekdays">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      .map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grid">${cells.join('')}</div>
  </div>`);

  const shift = (n) => {
    const d = new Date(y, m - 1 + n, 1);
    state.calMonth[objId] = iso(d).slice(0, 7); emit();
  };
  wrap.querySelector('#cal-prev').onclick = () => shift(-1);
  wrap.querySelector('#cal-next').onclick = () => shift(1);
  wrap.querySelector('#cal-today').onclick = () => {
    state.calMonth[objId] = todayIso.slice(0, 7); emit();
  };
  wrap.querySelectorAll('.cal-event').forEach((b) => {
    b.onclick = (e) => { e.stopPropagation(); actions.openRecord(objId, b.dataset.id); };
    b.ondragstart = (e) => e.dataTransfer.setData('text/plain', b.dataset.id);
  });
  wrap.querySelectorAll('.cal-day').forEach((cell) => {
    cell.onclick = () => actions.createRecord(objId, { [field]: cell.dataset.day });
    cell.ondragover = (e) => { e.preventDefault(); cell.classList.add('drop'); };
    cell.ondragleave = () => cell.classList.remove('drop');
    cell.ondrop = (e) => {
      e.preventDefault(); cell.classList.remove('drop');
      const rec = findRecord(objId, e.dataTransfer.getData('text/plain'));
      if (!rec || rec[field] === cell.dataset.day) return;
      upsertRecord(objId, { ...rec, [field]: cell.dataset.day });
      toast(`${fieldLabel} → ${cell.dataset.day}`);
      emit();
    };
  });
  return wrap;
}
