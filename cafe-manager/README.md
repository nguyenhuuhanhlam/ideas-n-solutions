# Cafe Manager

Static web app for managing a cafe, built step by step.
Live: https://nguyenhuuhanhlam.github.io/ideas-n-solutions/cafe-manager/

Vanilla HTML/CSS/JS, no build step. Open `index.html` or serve the folder
with any static file server. UI language: English; prices in VND.

## Current state

All action buttons use one soft icon system: stroke SVG icons (viewBox 24,
round caps) in light cream rounded buttons with tooltips + aria-labels;
primary actions are teal-filled, danger actions soft red tint, active
tools soft teal tint. Text remains only on navigation tabs, option chips
(size/toppings), menu item rows, schedule cells and form labels.

The canvas fills the whole viewport; the menu rail, status line, detail
panel and menu manager are floating panels over it. The main menu is a
vertical rail on the left edge, 36px wide, icon-only buttons with
tooltips (mode toggle, tools, Add table, Menu, Staff, Takeaway,
Notes, Reports, Clear
all). Item lists in the panel are single-column full-width rows, with
item names wrapping to at most 2 lines.

### Panels on phone / tablet / desktop

Panel presentation adapts to the viewport (detail, Menu, Staff,
Report, Takeaway and Notes panels each are open / minimized / closed; detail collapse is
persisted in `cafe-manager-panel-v1`):

- **Desktop (>1100px)** — unchanged: 420px detail panel on the right,
  collapsing to a slim edge tab with the table name + open-order total;
  Menu/Staff/Report/Takeaway/Notes float centered and minimize to
  their header bar.
- **Tablet (721–1100px, e.g. iPad portrait)** — detail is a 360px
  right drawer; Menu/Staff/Report/Takeaway/Notes are centered modal sheets
  (max 880px / 94vw, 88dvh). Minimized panels shrink to a floating
  **icon dock** on the right edge (40px buttons); tapping an icon
  restores that panel. Only one panel is open at a time — opening a
  modal minimizes the detail panel into the dock (its icon carries the
  table chip, e.g. "T3", plus a status-color dot), and vice versa.
- **Phone (≤720px, e.g. iPhone)** — one panel at a time as a
  full-width bottom sheet (detail max 78dvh; Menu/Staff/Report/
  Takeaway/Notes max
  92dvh) with a drag handle: tap the handle or swipe down on the
  handle/header to minimize into the dock (44px icons, bottom-right
  above the safe area). The rail widens to 44px with 40px buttons,
  panel header buttons are 44px, and the status line truncates (view /
  hint hidden) so it never collides with the dock or sheet.
  Landscape phones (short height) use a 340px right drawer for detail
  and centered modal sheets for the rest.

Opening any dialog feature (Menu, Staff, Report, Takeaway, Notes)
auto-minimizes the order/detail panel on every viewport — desktop
included, where it tucks into the edge tab. Closing or minimizing the
last open dialog brings the panel back if it was auto-minimized and
its table is still selected; a panel the user minimized by hand stays
minimized, and clicking a table while a dialog is open reopens the
panel without closing the dialog (desktop). The auto state is
session-only: `cafe-manager-panel-v1` keeps just the manual collapse
preference, so a reload during a dialog returns to that preference.
In-progress reservation form input survives the auto-minimize (and
manual collapse / mode switches) via a session draft.

Resizing / rotating across breakpoints re-places panels without losing
panel state, table selection or form input. The Report dock icon never
appears for non-manager staff.

### Login & permissions (simulated)

On load with no session, a login overlay asks who is working: pick a
staff member (active staff only), then enter their 4-digit PIN on the
keypad (physical keyboard digits work too). Demo PINs: Manager
`1111`, everyone else `2222` (hint shown on the login card; existing
staff records without a PIN are migrated to these defaults, and a
manager can view/change any PIN in the Staff tab). The session
persists across reloads; the rail's bottom lock-style button logs out /
switches staff. If the session person is deleted or deactivated, the
app returns to the login screen. This is a simulation only — PINs are
stored in localStorage with the staff records, not real security.

Only the **Manager** role can:

- use **Layout** mode to arrange tables (draw/add/move/resize/
  duplicate/delete/lock/group/group color, Clear all) — other staff
  are forced into Service mode, the Layout button shows a lock badge
  ("Managers only" toast on attempt), and keyboard arranging
  (arrows/Delete/L/Ctrl+D) is blocked;
- change menu prices / items / categories — other staff open the Menu
  manager read-only;
- edit the schedule, staff (including PINs) and shifts — other staff
  see those tabs read-only (week navigation still works);
- open the **end-of-day report** — other staff see the Reports rail
  button locked ("Managers only" toast on attempt).

Role changes apply immediately: a demoted manager drops to Service
with restrictions, a promoted user unlocks Layout. The status line
shows the logged-in name + role, and bills are attributed to the
logged-in user ("Served by …" / "Closed by …").

Two modes, toggled in the toolbar (last mode is remembered for
managers):

### Layout mode — floor editing

- Fixed 8px dot-grid canvas (bolder dots every 40px), no zoom. Table
  position/size are stored in px, always multiples of 8, so rectangle
  edges land exactly on grid dots. Minimum table size is 32×32.
- Each rectangle object is a coffee table. Tools: Draw, Select, Pan.
  Draw by dragging (snapped to 8px, clamped to the 32×32 minimum) or
  click to place a 128×80 table; "Add table" places a 128×80 table
  inside the current view.
- Move and resize tables with 8 handles, snapped to the 8px grid
  (min 32×32); arrow keys nudge by 8px.
- Pan the viewport (Pan tool, Space+drag, middle mouse, mouse wheel).
  The Center button (or key C) centers the bounding box of all tables
  in the visible area between rail and panel, and reports how many
  tables are off-screen.
- Right-click a table to lock/unlock its position (also in the properties
  panel, or key L). Locked tables cannot move or resize but can be
  renamed.
- Properties panel: name, X/Y/Width/Height in px (step 8, min 32),
  group (free text for future zoning, e.g. "Indoor" /
  "Terrace", with suggestions from groups already in use),
  status summary, duplicate, delete. Each group also has a color
  ("Group color" picker, enabled once the table has a group; one color
  per group name, shared by all its tables — the table strip itself
  shows status, see below). A non-empty group shows as a
  small tag centered on the table's top edge in the group color, and
  read-only (with a color dot) in the Service panel. Keyboard:
  Delete, arrow keys, Ctrl+D. Deleting a table with an open order, a
  paid bill or a reservation asks for confirmation and discards them;
  "Clear all" also clears open orders, paid bills and reservations.
- Tables are "info cards": the left strip and the border both carry the
  status color — gray = Available (empty), orange = Occupied (guests
  present, not yet paid), green = Paid (payment completed), amber
  dashed = Reserved — and the inside shows the name, an order count
  (receipt icon + total item quantity, Occupied/Paid only — no count on
  Available/Reserved), a status pill and an info line (`Ready`,
  `Linh · in 45 min`, `94.000 ₫ · 32 min`, `94.000 ₫ · paid 21:32`).
  Small tables adapt by rendered size: medium keeps the order count,
  compact shows abbreviated name + order count + status icon + key fact,
  tiny shows an abbreviated name + status dot (count dropped). A reservation
  starting within 15 minutes (or late) gets a solid amber border and a
  glow ring; an order open over 60 minutes shows its elapsed time in red.
  The lock badge sits at the bottom-right corner.

### Service mode — orders

- Click/tap a table to open its order panel; tables cannot be moved or
  resized. Pan and Center still work.
- Order panel: table status (Available/Reserved/Occupied/Paid),
  opened time and elapsed minutes, "Add items", "Close bill",
  "Cancel order". When the table has items, the order renders as a
  paper receipt slip (monospace, dashed rules, ITEM/QTY/AMOUNT columns,
  serrated bottom edge, barcode footer; quantity +/− and remove-line
  controls live on the slip, action buttons below it). Removing the
  last line clears the order. "Close bill" completes
  payment: the table turns green (Paid) and keeps the same slip
  read-only with a green PAID stamp and paid time until "Clear table"
  (back to gray Available)
  or "New order" (clears the paid bill and starts fresh — new items never
  merge into a paid bill). "Cancel order" discards an unpaid order back
  to Available. Status priority: Occupied > Paid > Reserved > Available,
  so a paid table with a future reservation shows Paid until cleared;
  reserving is only offered from Available.
- Reservations: an Available table can be reserved ("Reserve table":
  date & time defaulting to the next hour, guest name, guests;
  one active reservation per table). A Reserved table
  shows the reservation details with "Check in" (clears the reservation
  and opens ordering), "Edit reservation" and "Cancel reservation".
  Occupied tables cannot be reserved. Status line counts
  `N tables · M occupied · R reserved` (plus `· P paid` when any table
  is paid).
- "Add items": compact panel — the Back button sits in the header row
  with the table name, group and status pill (same in the options
  sheet), category tabs form one horizontally scrollable strip, and
  item rows are a compact list (~60px) with a circular item avatar
  (48px) on the left, name (max 2 lines) + hint in the middle, price
  and plus badge on the right. Single-column item rows. Row contents
  (avatar, name/hint, price, plus badge) are vertically centered on
  the row, and tabs/segment chips have fixed heights with centered
  labels so siblings never shift up or down relative to each other.
  Best sellers carry an amber star dot on the avatar corner and
  "Best seller" in the hint; sold-out items show a grayscale avatar
  plus a SOLD OUT pill, a muted plus, and cannot be added (tapping
  toasts "… is sold out"). The options sheet header shows the same
  avatar at 56px beside the item name. The receipt slip stays
  text-only (no avatars).
  Items with sizes/toppings open
  an options sheet (size S/M/L, toppings with extra prices, note,
  quantity, live line total); plain items (e.g. Espresso, cakes) are
  added with one tap. Sugar/ice levels were removed — stored menus are
  migrated on load (only the toppings flag remains) and old bills keep
  their snapshot text. The main Add buttons ("Add items", "Add to
  order", "New order", "Check in", "Save reservation") are always
  horizontally centered in the panel; secondary actions flank them. Identical lines merge by quantity. Line prices are
  snapshotted when added, so later menu edits do not change open bills.
- Occupied/reserved/available state is visible on the canvas info cards
  in both modes (see Layout mode).
- Takeaway items on a table bill (seated guest also buying to go): the
  options sheet has a centered "Takeaway" toggle chip, and every unpaid
  receipt line has a small bag toggle in the empty bottom-right zone
  (left of the ✕ remove, which keeps the extreme corner). Takeaway
  lines show an amber TAKEAWAY tag (tap it to switch back to dine-in);
  the same item dine-in vs takeaway stays on separate lines, and
  toggling merges into an identical line when one exists. Plain
  tap-to-add items start dine-in and are toggled via the bag button.
  The table card shows a bag icon + takeaway quantity next to the
  order count, and the paid slip keeps the tags read-only.

### Takeaway (counter orders)

The "Takeaway" rail button (shopping-bag icon, badge with the open
count; both modes, all staff) opens a floating panel with the same
panel-manager behavior as Menu/Staff/Report (phone bottom sheet,
tablet modal, minimized dock icon with count badge). It lists open
takeaway orders (code, guest name, opened time/elapsed, item count,
total) with a centered "New takeaway" button. Codes run TA-01,
TA-02… and restart each day. Opening an order reuses the receipt
slip + add-items + options flow (header "TA-01 · Takeaway", optional
guest-name input; every line is takeaway). "Close bill" appends the
bill to the sales ledger as type `takeaway` (table name
"Takeaway TA-01", group "Takeaway", shift/staff as usual) and removes
the open order; "Cancel order" discards it without a ledger entry.
The status line appends `· N takeaway` while orders are open. On
first run one sample open order (TA-01, two items) is seeded so the
feature is visible — cancel it any time.

### Notes — feedback, handover, order notes

The "Notes" rail button (sticky-note icon, both modes, all staff)
opens a floating panel with two tabs. Its badge counts open (not
done) handover notes for everyone; the manager's badge also adds
unread (`new`) feedback.

- **Feedback** — anyone can send feedback: category chips
  (Menu / Service / Operations / Other, centered), a textarea, an
  Anonymous toggle, and a centered "Send feedback" button (toast on
  send). The manager sees all feedback newest first with category and
  status pills (New / Read / Done), author or "Anonymous", and time;
  filter chips All/New/Read/Done; icon actions mark Read, mark Done
  or delete (confirm). Opening the panel does not auto-mark anything
  read. Non-manager staff only see their own named submissions with
  their status — never other people's or anonymous entries — and have
  no manage actions.
- **Handover** — anyone can leave a note for the next shift
  (textarea + centered "Add note"); it is stamped with the author,
  the current shift name (or "Off-shift") and the time. Notes are
  grouped Today / Yesterday / Earlier, newest first. Anyone can
  **Ack** a note (recorded once per person, shown as "Acked by X");
  the author or the manager can mark it Done (muted, struck through,
  drops out of the badge) or delete it (confirm).
- **Order note** — table and takeaway bills have a compact "Order
  note" input under the receipt slip (e.g. birthday, allergy, call
  when ready). It saves as you type, prints as a "Note: …" line on
  the slip, survives adding/removing items, and is kept on the Paid
  slip, in the sales ledger and in the report's expanded bill. The
  table card and the takeaway list row show a small note icon when a
  note is present. Cancelling / clearing / starting a new order
  clears it with the order record.

On first run two sample feedback entries (1 New, 1 Read) and two
sample handover notes (1 open, 1 already acked) are seeded with demo
staff authors.

### Menu manager

The "Menu" button (both modes) opens the menu manager as a floating
panel (minimizable to its header bar). Category tabs across the top
(All + one tab per category with an item-count badge, horizontally
scrollable; Coffee, Tea, Juice & Smoothie, Cake & Snacks seeded)
filter the item list — All shows grouped sections, a category tab
shows just that category; the selected tab is remembered for the
session. When the tab strip overflows, chevron arrows and edge fades
appear on the side that can still scroll (click an arrow, drag the
strip with the mouse, or roll the wheel over it; touch swipes as
usual) — the same affordance is on the add-items category tabs, and
the active tab is scrolled into view when the strip opens. Item rows show the circular avatar (40px), name, a hint
(sizes / Best seller / Toppings), the price, and Sold out state.
Tapping a row or its pencil (Manager) opens an **edit dialog over the
Menu dialog** (centered card on desktop/tablet, bottom sheet on
phone) with the full item form — name, category, base price, optional
S/M/L prices, Toppings modifier group, avatar editor, Sold out / Best
seller — and a centered Save primary flanked by Delete (confirm) and
Cancel; Esc or a backdrop click discards. The centered "Add item"
pill opens the same dialog empty, preselected to the current tab's
category (All → first category). Saving returns to the list at the
same tab and scroll position. The pencil at the end of the tab strip
(Manager) opens a **Categories dialog** to rename categories, delete
them (a category that still has items cannot be deleted), and add new
ones. Non-managers get the same tabs and list read-only, without the
editor or category management.

Each item has an avatar — `{type:"preset",id}` (one of ~11 flat
illustrations: iced/hot/salt coffee, tea, milk tea, matcha, juice,
smoothie, croissant, cake, snack), `{type:"photo",dataUrl}`, or null
(category default at render) — plus `soldOut` and `bestSeller` flags,
all stored in `cafe-manager-menu-v1`. Stored menus from before avatars
are migrated on load: preset by name/category heuristic, `soldOut`
false, `bestSeller` for Salt Coffee and Iced Milk Coffee. The item
form (Manager only) has an avatar editor: 72px circle preview,
"Upload photo" (center-cropped square, resized to 192px JPEG ~0.8 and
stored as a data URL; if localStorage quota rejects the save, the
change is reverted with a toast), a preset picker row, "Remove photo"
(back to the heuristic preset), and Sold out / Best seller toggle
chips.

### Staff & weekly shift schedule

The "Staff" button (both modes) opens a floating panel with three tabs:

- **Schedule** — weekly rota grid (rows = shifts, columns Mon–Sun,
  today highlighted, week prev/next/Today navigation). Cells show staff
  chips with a role-colored dot (Barista teal, Cashier blue, Server
  amber, Manager plum); clicking a cell opens an editor strip with a
  checkbox per active staff member, saved immediately. "Copy previous
  week" duplicates last week's assignments (asks before replacing a
  non-empty week); "Clear week" empties the shown week. A summary row
  under the grid shows each person's scheduled hours for the week.
- **Staff** — add / edit / delete staff (name, role
  Barista/Cashier/Server/Manager, phone, active flag, 4-digit login
  PIN). Deleting a
  person removes their schedule assignments; inactive staff cannot be
  newly assigned (existing assignments show muted and can be removed).
- **Shifts** — shift definitions edited inline (name, start, end;
  Morning 06:00–14:00 and Afternoon 14:00–22:00 seeded), add/delete
  shifts (at least one kept; deleting removes its assignments). A shift
  whose end is not after its start runs overnight past midnight, and
  its early-morning part belongs to the previous day's assignment.

The status line shows the logged-in user (name + role) and who is on
duty right now (current shift + assigned names, or "No shift now",
refreshed every minute). The logged-in user is snapshotted onto
bills: "Served by …" on the receipt slip when the first item is
added, "Closed by …" on the paid slip. Seeded demo: 6 staff and a rotating rota for the current week
(two per shift, days off, nobody double-shifted).

### End-of-day report

The "Reports" rail button (Manager only) opens a floating
**End-of-day report** panel over the sales ledger: every "Close bill"
appends the bill (table/group, line snapshots with category, total,
opened/closed times, Served/Closed by, and the shift containing the
close time — overnight aware, otherwise "Off-shift"). "Cancel order"
never reaches the ledger, and "Clear table" / "New order" do not
remove ledger entries.

Filters: Today / Yesterday / Last 7 days presets, a date picker with
prev/next day arrows, Shift (All shifts, each shift, Off-shift when
present), Staff (closed by) and Type (All types / Dine-in / Takeaway /
Mixed — a table bill with some takeaway lines is `mixed`, a counter
order is `takeaway`, legacy bills default to `dine-in`). Takeaway and
Mixed bills carry a TA / Mixed badge in the bills list, expanded lines
flag TAKEAWAY items, and the CSV export includes a `type` column. KPIs (Revenue, Bills, Items sold,
Average bill), breakdowns by shift, by staff, top items and revenue
by hour (CSS bars), and the filtered bills list (newest first, click
a bill to expand its lines) all follow the filters. An icon button
exports the filtered bills as CSV (`cafe-report-YYYY-MM-DD.csv`).

First run of this version imports any current Paid bills into the
ledger once and seeds sample bills (`sample: true`, badged "Sample" /
"Includes sample data") — a full trading-day pattern for today
(14 bills across Morning/Afternoon, seeded even if opened in the
morning so the filters demo immediately) plus 10 yesterday, using the
demo menu/tables and scheduled staff. The trash icon in the filter
row ("Clear sample data", Manager, confirm) deletes only the sample
bills; real closed bills mix in normally and are kept.

Not yet: payment methods (cash/card split), split/merge/move table,
kitchen display, attendance/payroll.

## Data storage

Browser `localStorage`:

- `cafe-manager-v2` — tables (id, label, x, y, w, h in px on the 8px
  grid, locked, group; legacy `seats` / `color` fields may remain in old
  data and is ignored); seeds an 8-table demo floor
  (Indoor/Terrace/Bar groups) on first run. Demo reset: the previous
  `cafe-manager-v1` cell-based layout is ignored, and open orders /
  reservations from it are cleared once when the demo floor is seeded
  (menu, mode and panel preferences are kept).
- `cafe-manager-group-colors-v1` — group colors keyed by group name
  (hex). When absent, demo presets are seeded (Indoor teal, Terrace
  plum, Bar blue); a group with no color set uses a neutral default
  until the user picks one.
- `cafe-manager-reservations-v1` — reservations keyed by table id
  (at ISO datetime, guestName, guests).
- `cafe-manager-menu-v1` — menu categories and items; seeds the sample
  drink menu on first run.
- `cafe-manager-orders-v1` — open (unpaid) orders keyed by table id
  (openedAt, line items with snapshot prices, openedBy operator
  snapshot when set, optional order `note`).
- `cafe-manager-paid-v1` — paid bills keyed by table id (openedAt,
  paidAt, line items, total, openedBy/closedBy operator snapshots,
  order `note`),
  kept until the table is cleared or a new
  order starts.
- `cafe-manager-staff-v1` — staff (id, name, role, phone, active, pin);
  seeds 6 demo staff on first run.
- `cafe-manager-shifts-v1` — shift definitions (id, name, start/end
  "HH:MM", overnight when end <= start); seeds Morning/Afternoon.
- `cafe-manager-schedule-v1` — weekly rota keyed by local date
  "YYYY-MM-DD", then shift id, then staff id list; seeds a rotating
  rota for the current week.
- `cafe-manager-sales-v1` — sales ledger: array of closed bills
  (table/group, `type` dine-in/takeaway/mixed, line snapshots incl.
  category and takeaway flag, total, itemCount, openedAt/openedBy,
  closedAt/closedBy, shiftId/shiftName, order `note`, optional
  `sample: true` for
  seeded demo bills). When absent, current Paid bills are imported
  once and sample bills for today/yesterday are seeded.
- `cafe-manager-takeaway-v1` — counter takeaway orders
  (`{date, seq, orders}`; daily TA-01… code sequence, each order has
  code, guestName, line items with snapshot prices, openedAt,
  openedBy, optional order `note`). When absent, one sample open
  order is seeded.
- `cafe-manager-notes-v1` — `{feedback, handover}`: feedback entries
  (category, text, author snapshot or `null` when anonymous,
  createdAt, status new/read/done) and handover notes (text, author,
  shiftName, createdAt, ackedBy list, done flag). When absent, two
  sample feedback entries and two sample handover notes are seeded.
- `cafe-manager-session-v1` — login session (staffId, loginAt).
- `cafe-manager-current-staff-v1` — kept in sync with the session
  staff id for compatibility.
- `cafe-manager-mode-v1` — last used mode (`layout` / `service`).
- `cafe-manager-panel-v1` — detail panel collapsed state.

Clearing browser site data resets everything to the seeds.
