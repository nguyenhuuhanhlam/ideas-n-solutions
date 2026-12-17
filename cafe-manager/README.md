# Cafe Manager

Static web app for managing a cafe, built step by step.
Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/cafe-manager/

Vanilla HTML/CSS/JS, no build step. Open `index.html` or serve the folder
with any static file server. UI language: English; prices in VND.

## Current state

The canvas fills the whole viewport; the menu rail, status line, detail
panel and menu manager are floating panels over it. The main menu is a
vertical rail on the left edge (icon + label buttons: mode toggle,
tools, Add table, Menu, grid zoom, Clear all; compact on phones, where
the detail bottom sheet sits right of the rail). The right detail
panel is wide (420px on desktop, a bottom sheet on phones) and can be
collapsed to a slim tab on the right edge (bottom bar on phones) showing
the table name and open-order total; selecting/clicking a table expands
it again. Item lists in the panel are single-column full-width rows, with
item names wrapping to at most 2 lines.

Two modes, toggled in the toolbar (last mode is remembered):

### Layout mode — floor editing

- Dot-grid canvas (bolder dots every 5 cells), grid zoom 16–40 px/cell.
- Each rectangle object is a coffee table. Tools: Draw, Select, Pan.
  Draw by dragging (snapped to 1-cell steps) or click to place a 4×3 table;
  "Add table" places a new table inside the current view.
- Move and resize tables with 8 handles, snapped to the grid (min 1×1).
- Pan the viewport (Pan tool, Space+drag, middle mouse, mouse wheel;
  Ctrl+wheel zooms the grid at the cursor). The Center button (or key C)
  centers the view on the bounding box of all tables, zooming out if
  needed, and reports how many tables are off-screen.
- Right-click a table to lock/unlock its position (also in the properties
  panel, or key L). Locked tables cannot move or resize but can be
  renamed and recolored.
- Properties panel: name, X/Y/Width/Height in cells, color, duplicate,
  delete. Keyboard: Delete, arrow keys, Ctrl+D. Deleting a table with an
  open order asks for confirmation and discards the order; "Clear all"
  also clears open orders.

### Service mode — orders

- Click/tap a table to open its order panel; tables cannot be moved or
  resized. Pan and Center still work.
- Order panel: table status (Available/Occupied), opened time and elapsed
  minutes, line items with options, quantity +/−, remove line, total in
  VND, "Add items", "Close bill", "Cancel order". Removing the last line
  clears the order.
- "Add items": category tabs + single-column item rows. Items with sizes/modifiers open
  an options sheet (size S/M/L, sugar level, ice level, toppings with
  extra prices, note, quantity, live line total); plain items are added
  with one tap. Identical lines merge by quantity. Line prices are
  snapshotted when added, so later menu edits do not change open bills.
- Occupied tables show a badge on the canvas with the bill total
  (compact, e.g. `94k`) and elapsed minutes, in both modes.

### Menu manager

The "Menu" button (both modes) opens the menu manager as a floating
panel (minimizable to its header bar): items grouped by
category (Coffee, Tea, Juice & Smoothie, Cake & Snacks seeded), add /
edit / delete items (name, category, base price, optional S/M/L prices,
Sugar/Ice/Toppings modifier groups), add categories. A category that
still has items cannot be deleted.

Not yet: payment methods, split/merge/move table, kitchen display,
guest count.

## Data storage

Browser `localStorage`:

- `cafe-manager-v1` — tables (id, label, x, y, w, h, color, locked);
  seeds 6 tables on first run.
- `cafe-manager-menu-v1` — menu categories and items; seeds the sample
  drink menu on first run.
- `cafe-manager-orders-v1` — open orders keyed by table id
  (openedAt, line items with snapshot prices).
- `cafe-manager-mode-v1` — last used mode (`layout` / `service`).
- `cafe-manager-panel-v1` — detail panel collapsed state.

Clearing browser site data resets everything to the seeds.
