# Cafe Manager

Static web app for managing a cafe floor layout, built step by step.
Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/cafe-manager/

Vanilla HTML/CSS/JS, no build step. Open `index.html` or serve the folder
with any static file server.

## Current state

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
  delete. Keyboard: Delete, arrow keys, Ctrl+D.

## Data storage

Tables are stored in the browser's `localStorage` under the key
`cafe-manager-v1` (id, label, x, y, w, h, color, locked). On first run the
app seeds 6 tables. Clearing browser site data resets the layout.
