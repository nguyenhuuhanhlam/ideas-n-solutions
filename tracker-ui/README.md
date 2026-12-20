# Tracker UI

Thư viện giao diện phong cách **FastTracker II** — panel xám xanh viền bevel,
màn hình LCD xanh lá, scope từng kênh, pattern editor tô màu.
Vanilla CSS + JS, không phụ thuộc, không build step.
Rút ra từ [MIDI & MOD Player](../midi-mod-player/).

Demo: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/tracker-ui/

## Dùng

```html
<link rel="stylesheet" href="tracker-ui.css">
<script src="tracker-ui.js"></script>
<body class="ft-body">
  <div class="ft-panel">
    <h2 class="ft-h">Pattern editor</h2>
    <div class="ft-pattern" id="pattern"></div>
    <button class="ft-btn ft-primary">▶ Play</button>
  </div>
</body>
```

## Component (prefix `ft-`)

| Nhóm | Class |
| --- | --- |
| Nền/chữ | `ft-body`, `ft-title`, `ft-sub`, `ft-h`, `ft-muted`, `ft-accent/cyan/green/red` |
| Panel | `ft-panel`, `ft-bevel`, `ft-inset`, `ft-screen`, `ft-titlebar`, `ft-sep`, `ft-vsep` |
| Nút | `ft-btn` (+ `ft-primary/on/danger/sm/pressed`), `ft-btn-group`, `ft-toolbar` |
| LCD | `ft-lcd` (`ft-lcd-main/sub`), `ft-readout` (`ft-k/ft-v`), `ft-led` (+ `ft-on/red/amber`) |
| Form | `ft-label`, `ft-input`, `ft-select`, `ft-check`, `ft-radio`, `ft-slider`, `ft-progress`, `ft-kbd` |
| Danh sách | `ft-list` (`ft-num/nm/meta/cur`), `ft-badge` |
| Tabs | `ft-tabs`, `ft-tab`, `ft-tabpage` |
| Pattern | `ft-pattern` (`ft-rn/nt/sm/fx/sep/rowline/cur`) |
| Canvas | `ft-scope`, `ft-spectrum` |
| Dialog | `ft-dialog-backdrop`, `ft-dialog` (`ft-titlebar/body/foot`) |
| Khác | `ft-table`, `ft-code`, `ft-scroll` |

## Theme

Đặt `data-ft-theme` trên `<html>` hoặc container bất kỳ:

- (mặc định) xanh xám FastTracker
- `amber` — hổ phách
- `terminal` — xanh terminal

Mọi màu đều qua biến `--ft-*`, ghi đè biến là đổi được từng màu.

## JS API (`window.TrackerUI`)

```js
TrackerUI.scopes(canvas, { channels: 8, getAnalyser, isPlaying }).start();
TrackerUI.spectrum(canvas, { analyser }).start();
TrackerUI.pattern(el, rows, currentRow);   // rows: [[{note,sample,fx},...],...]
TrackerUI.tabs(rootEl);                    // .ft-tab[data-page] + .ft-tabpage[id]
TrackerUI.dialog(backdropEl);              // -> { open(), close() }
TrackerUI.readout(el, "BPM", 140);
```

`scopes`/`spectrum` nhận thêm `demo: true` để vẽ sóng giả khi chưa có audio.
