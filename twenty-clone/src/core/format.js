// Định dạng hiển thị + avatar/tag dùng chung
import { esc } from './dom.js';
export const fmtMoney = (n) => n == null || n === '' ? '' :
  '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
// Rút gọn kiểu Twenty: $50k trên thẻ, 80k ở tổng đầu cột (bare = bỏ $)
export const fmtMoneyCompact = (n, { bare = false } = {}) => {
  if (n == null || n === '') return '';
  const v = Number(n), abs = Math.abs(v);
  const body = abs >= 1e6 ? (v / 1e6).toFixed(abs >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'
    : abs >= 1e3 ? Math.round(v / 1e3) + 'k'
    : String(Math.round(v));
  return (bare ? '' : '$') + body;
};
export const fmtDate = (d) => {
  if (!d) return '';
  const dt = new Date(d + 'T00:00:00');
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
export const fmtNum = (n) => n == null || n === '' ? '' : Number(n).toLocaleString('en-US');
// Thời gian tương đối kiểu Twenty: "2 minutes ago", "3 days ago", "in 2 months"
export const fmtRelative = (d) => {
  if (!d) return '';
  const then = new Date(d.length <= 10 ? d + 'T00:00:00' : d).getTime();
  const diff = Date.now() - then, abs = Math.abs(diff);
  const units = [[31557600000, 'year'], [2629800000, 'month'], [604800000, 'week'],
    [86400000, 'day'], [3600000, 'hour'], [60000, 'minute']];
  for (const [ms, name] of units) {
    if (abs >= ms) {
      const n = Math.round(abs / ms);
      const label = `${n} ${name}${n > 1 ? 's' : ''}`;
      return diff >= 0 ? `${label} ago` : `in ${label}`;
    }
  }
  return 'just now';
};
const PALETTE = ['#4762d5','#30a46c','#e5484d','#f76b15','#8e4ec6','#0091ff','#d6409f','#12a594','#ad5700','#5b5bd6'];
export const colorFor = (name = '') => PALETTE[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % PALETTE.length];
export const initials = (name = '?') => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export const avatar = (name, { size = 20, shape = 'round' } = {}) =>
  `<span class="avatar ${shape}" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .42)}px;background:${colorFor(name)}">${esc(initials(name))}</span>`;
export const recordChip = (name, shape = 'square') =>
  `<span class="chip">${avatar(name, { size: 18, shape })}<span class="ellipsis">${esc(name)}</span></span>`;
const TAG_COLORS = {
  New:'blue', Screening:'purple', Meeting:'turquoise', Proposal:'orange', Customer:'green',
  'Technology':'blue','Finance':'green','Healthcare':'pink','Retail':'orange','Manufacturing':'yellow','Media':'purple',
  'Todo':'gray','In progress':'blue','Done':'green','High':'red','Medium':'orange','Low':'gray',
  'Partner':'purple','Customer ':'green','Lead':'yellow','Churned':'red','ICP':'blue',
};
export const tag = (v) => v ? `<span class="tag tag-${TAG_COLORS[v] || 'gray'}">${esc(v)}</span>` : '';
