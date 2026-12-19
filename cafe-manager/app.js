"use strict";

/* Cafe Manager — standalone static version.
   Canvas of coffee tables on a dot grid; state in localStorage. */

const STORAGE_KEY = "cafe-manager-v2";
const MENU_KEY = "cafe-manager-menu-v1";
const ORDERS_KEY = "cafe-manager-orders-v1";
const MODE_KEY = "cafe-manager-mode-v1";
const PANEL_KEY = "cafe-manager-panel-v1";
const RESERVATIONS_KEY = "cafe-manager-reservations-v1";
const PAID_KEY = "cafe-manager-paid-v1";
const GROUP_COLORS_KEY = "cafe-manager-group-colors-v1";
const STAFF_KEY = "cafe-manager-staff-v1";
const SHIFTS_KEY = "cafe-manager-shifts-v1";
const SCHEDULE_KEY = "cafe-manager-schedule-v1";
const CURRENT_STAFF_KEY = "cafe-manager-current-staff-v1";
const SESSION_KEY = "cafe-manager-session-v1";
const SALES_KEY = "cafe-manager-sales-v1";
const TAKEAWAY_KEY = "cafe-manager-takeaway-v1";
const NOTES_KEY = "cafe-manager-notes-v1";
const FEEDBACK_CATEGORIES = ["Menu", "Service", "Operations", "Other"];
const STAFF_ROLES = ["Barista", "Cashier", "Server", "Manager"];
const ROLE_COLORS = {
  Barista: "#2a7f76", Cashier: "#3d5a99", Server: "#b7791f", Manager: "#7d4a6b",
};
const DEFAULT_GROUP_COLOR = "#8a7f63";
/* Preset colors for the demo groups, chosen to stay clear of the status
   colors (gray/orange/green/amber): teal, plum, blue. */
const GROUP_COLOR_PRESETS = {
  Indoor: "#2a7f76",
  Terrace: "#7d4a6b",
  Bar: "#3d5a99",
};

const TOPPINGS = [
  { name: "Pearl", price: 8000 },
  { name: "Jelly", price: 6000 },
  { name: "Pudding", price: 8000 },
  { name: "Cheese Foam", price: 10000 },
  { name: "Extra Shot", price: 10000 },
];

/* Preset item avatars: flat SVG illustrations in pastel circles
   (viewBox 0 0 100 100), adapted from the menu-avatar sketch.
   An item avatar is {type:"preset",id} | {type:"photo",dataUrl} | null;
   null falls back to a preset chosen by category at render time. */
const AVATAR_PRESETS = {
  "iced-coffee": { label: "Iced coffee", svg:
    '<circle cx="50" cy="50" r="50" fill="#f6e3c8"/>' +
    '<rect x="57" y="10" width="6" height="34" rx="3" fill="#c9573f" transform="rotate(14 60 27)"/>' +
    '<path d="M30 32 L70 32 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#fdf6ea"/>' +
    '<path d="M31.6 44 L68.4 44 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#8a5a33"/>' +
    '<path d="M33.4 66 L66.6 66 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#e8c491"/>' +
    '<rect x="38" y="36" width="11" height="11" rx="2.5" fill="#ffffff" opacity=".85" transform="rotate(-12 43 41)"/>' +
    '<rect x="52" y="38" width="10" height="10" rx="2.5" fill="#ffffff" opacity=".7" transform="rotate(16 57 43)"/>' +
    '<path d="M30 32 L70 32 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="none" stroke="#d9c39a" stroke-width="2.4"/>' },
  "hot-coffee": { label: "Hot coffee", svg:
    '<circle cx="50" cy="50" r="50" fill="#f3e2d3"/>' +
    '<path d="M40 16c0 5 4 6 4 11M54 16c0 5 4 6 4 11" fill="none" stroke="#b07a45" stroke-width="3.4" stroke-linecap="round"/>' +
    '<ellipse cx="50" cy="84" rx="28" ry="4.5" fill="#e4cdb2"/>' +
    '<path d="M26 42h42v22a14 14 0 0 1-14 14H40a14 14 0 0 1-14-14z" fill="#fdf6ea" stroke="#d9c39a" stroke-width="2.4"/>' +
    '<ellipse cx="47" cy="42" rx="21" ry="4.6" fill="#6b4630"/>' +
    '<ellipse cx="47" cy="41.4" rx="13" ry="2.8" fill="#a9744f"/>' +
    '<path d="M68 47h4a8 8 0 0 1 0 16h-5" fill="none" stroke="#d9c39a" stroke-width="3.4"/>' },
  "salt-coffee": { label: "Salt coffee", svg:
    '<circle cx="50" cy="50" r="50" fill="#e9ddcb"/>' +
    '<path d="M28 38 L72 38 L67.5 84 Q67 88 63 88 L37 88 Q33 88 32.5 84 Z" fill="#fdf6ea"/>' +
    '<path d="M29.8 56 L70.2 56 L67.5 84 Q67 88 63 88 L37 88 Q33 88 32.5 84 Z" fill="#5d3d22"/>' +
    '<path d="M28 38 L72 38 L70.2 56 L29.8 56 Z" fill="#f7ead2"/>' +
    '<ellipse cx="50" cy="38" rx="22" ry="5.5" fill="#fff8ec"/>' +
    '<circle cx="41" cy="36.5" r="2.2" fill="#e5d3ae"/><circle cx="54" cy="35.8" r="1.8" fill="#e5d3ae"/>' +
    '<circle cx="61" cy="37.5" r="1.5" fill="#e5d3ae"/>' +
    '<path d="M28 38 L72 38 L67.5 84 Q67 88 63 88 L37 88 Q33 88 32.5 84 Z" fill="none" stroke="#d9c39a" stroke-width="2.4"/>' },
  "tea": { label: "Tea", svg:
    '<circle cx="50" cy="50" r="50" fill="#fbe3cf"/>' +
    '<rect x="58" y="9" width="6" height="34" rx="3" fill="#2a7f76" transform="rotate(14 61 26)"/>' +
    '<path d="M30 32 L70 32 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#fdf6ea"/>' +
    '<path d="M31.4 42 L68.6 42 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#e8933c"/>' +
    '<path d="M32.6 58 L67.4 58 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#d97c26"/>' +
    '<circle cx="46" cy="62" r="10" fill="#f7b267"/>' +
    '<circle cx="46" cy="62" r="6.4" fill="#fbd9a8"/>' +
    '<circle cx="46" cy="62" r="2.6" fill="#c96a4a"/>' +
    '<path d="M38 34 Q30 24 22 27 Q26 37 38 34Z" fill="#5da271"/>' +
    '<path d="M30 32 L70 32 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="none" stroke="#e3bd8d" stroke-width="2.4"/>' },
  "milk-tea": { label: "Milk tea", svg:
    '<circle cx="50" cy="50" r="50" fill="#f7e8d5"/>' +
    '<rect x="56" y="8" width="9" height="38" rx="4" fill="#7d4a6b" transform="rotate(13 60 27)"/>' +
    '<path d="M29 34 L71 34 L66.5 84 Q66 88 62 88 L38 88 Q34 88 33.5 84 Z" fill="#fdf6ea"/>' +
    '<path d="M30.6 44 L69.4 44 L66.5 84 Q66 88 62 88 L38 88 Q34 88 33.5 84 Z" fill="#d9a05f"/>' +
    '<path d="M32.4 68 L67.6 68 L66.5 84 Q66 88 62 88 L38 88 Q34 88 33.5 84 Z" fill="#b97e3e"/>' +
    '<circle cx="41" cy="80" r="4.6" fill="#3d2a1a"/><circle cx="51" cy="82" r="4.6" fill="#3d2a1a"/>' +
    '<circle cx="60" cy="79" r="4.6" fill="#3d2a1a"/><circle cx="46" cy="74" r="4.2" fill="#4a3421"/>' +
    '<path d="M29 34 L71 34 L66.5 84 Q66 88 62 88 L38 88 Q34 88 33.5 84 Z" fill="none" stroke="#e3bd8d" stroke-width="2.4"/>' },
  "matcha": { label: "Matcha", svg:
    '<circle cx="50" cy="50" r="50" fill="#e2efdb"/>' +
    '<rect x="57" y="10" width="6" height="34" rx="3" fill="#7d4a6b" transform="rotate(14 60 27)"/>' +
    '<path d="M30 32 L70 32 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#fdf6ea"/>' +
    '<path d="M31.6 44 L68.4 44 L66.8 64 L33.2 64 Z" fill="#6fa860"/>' +
    '<path d="M33.2 64 L66.8 64 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#f4ecd9"/>' +
    '<rect x="39" y="36" width="11" height="11" rx="2.5" fill="#ffffff" opacity=".85" transform="rotate(-10 44 41)"/>' +
    '<rect x="53" y="37" width="10" height="10" rx="2.5" fill="#ffffff" opacity=".7" transform="rotate(15 58 42)"/>' +
    '<path d="M30 32 L70 32 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="none" stroke="#b9d3a8" stroke-width="2.4"/>' },
  "juice": { label: "Juice", svg:
    '<circle cx="50" cy="50" r="50" fill="#fdeeda"/>' +
    '<rect x="58" y="10" width="6" height="34" rx="3" fill="#2a7f76" transform="rotate(14 61 27)"/>' +
    '<path d="M30 34 L70 34 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#fdf6ea"/>' +
    '<path d="M31.4 44 L68.6 44 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#f59b23"/>' +
    '<path d="M32.6 62 L67.4 62 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#e8850f"/>' +
    '<circle cx="29" cy="33" r="11" fill="#f7b267"/>' +
    '<circle cx="29" cy="33" r="8.6" fill="#fbd9a8"/>' +
    '<path d="M29 25v16M21.5 29l15 8M36.5 29l-15 8" stroke="#f59b23" stroke-width="2"/>' +
    '<path d="M30 34 L70 34 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="none" stroke="#eec27f" stroke-width="2.4"/>' },
  "smoothie": { label: "Smoothie", svg:
    '<circle cx="50" cy="50" r="50" fill="#fbe4ec"/>' +
    '<rect x="58" y="12" width="6" height="32" rx="3" fill="#2a7f76" transform="rotate(14 61 28)"/>' +
    '<path d="M30 40 L70 40 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#fdf6ea"/>' +
    '<path d="M31.4 48 L68.6 48 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#e56b8c"/>' +
    '<path d="M32.6 66 L67.4 66 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="#d14f74"/>' +
    '<path d="M33 42 Q36 30 46 32 Q48 24 55 27 Q66 28 67 42 Q50 47 33 42Z" fill="#fff3f6"/>' +
    '<circle cx="50" cy="29" r="5" fill="#c23b5e"/>' +
    '<path d="M54 25 Q60 17 67 19 Q63 27 54 25Z" fill="#5da271"/>' +
    '<path d="M30 40 L70 40 L65.5 84 Q65 88 61 88 L39 88 Q35 88 34.5 84 Z" fill="none" stroke="#eba9bd" stroke-width="2.4"/>' },
  "croissant": { label: "Croissant", svg:
    '<circle cx="50" cy="50" r="50" fill="#f8e8c9"/>' +
    '<path d="M14 66 Q10 44 30 34 Q40 22 50 22 Q60 22 70 34 Q90 44 86 66 Q84 78 72 76 Q64 74 62 66 L38 66 Q36 74 28 76 Q16 78 14 66Z" fill="#e0a24e"/>' +
    '<path d="M38 66 Q36 44 44 28 Q48 24 50 22 Q52 24 56 28 Q64 44 62 66 Q50 70 38 66Z" fill="#edae55"/>' +
    '<path d="M30 34 Q34 50 32 68 M70 34 Q66 50 68 68" stroke="#c47f30" stroke-width="3" fill="none" stroke-linecap="round"/>' +
    '<path d="M44 30 Q50 26 56 30" stroke="#c47f30" stroke-width="3" fill="none" stroke-linecap="round"/>' +
    '<ellipse cx="50" cy="82" rx="26" ry="4" fill="#ecd9ae"/>' },
  "cake": { label: "Cake", svg:
    '<circle cx="50" cy="50" r="50" fill="#efe0ea"/>' +
    '<ellipse cx="50" cy="82" rx="30" ry="4.5" fill="#e0c9d8"/>' +
    '<path d="M24 78 L76 78 L76 40 L24 58 Z" fill="#f3e6d2"/>' +
    '<path d="M24 58 L76 40 L76 47 L24 65 Z" fill="#6b4630"/>' +
    '<path d="M24 71 L76 62 L76 68 L24 76 Z" fill="#a9744f" opacity=".55"/>' +
    '<path d="M24 58 L76 40 L68 33 L18 50 Z" fill="#7a5138"/>' +
    '<circle cx="34" cy="48" r="1.7" fill="#5d3d22"/><circle cx="46" cy="44" r="1.7" fill="#5d3d22"/>' +
    '<circle cx="58" cy="40" r="1.7" fill="#5d3d22"/>' +
    '<ellipse cx="63" cy="34" rx="5.5" ry="4" fill="#4a2f1c" transform="rotate(-24 63 34)"/>' +
    '<path d="M59 36 Q63 32 67 32" stroke="#2f1d10" stroke-width="1.6" fill="none"/>' },
  "snack": { label: "Snack", svg:
    '<circle cx="50" cy="50" r="50" fill="#efe8d8"/>' +
    '<ellipse cx="50" cy="86" rx="27" ry="4" fill="#ddd0b2"/>' +
    '<path d="M18 52h64a32 26 0 0 1-64 0z" fill="#2a7f76"/>' +
    '<path d="M18 52h64a32 26 0 0 1-8 18H26a32 26 0 0 1-8-18z" fill="#1f6a61"/>' +
    '<ellipse cx="50" cy="52" rx="32" ry="6" fill="#e8d9b8"/>' +
    '<ellipse cx="34" cy="48" rx="7" ry="4.4" fill="#d9b878" transform="rotate(-24 34 48)"/>' +
    '<ellipse cx="50" cy="44" rx="7.4" ry="4.6" fill="#c9a35c" transform="rotate(12 50 44)"/>' +
    '<ellipse cx="65" cy="48" rx="7" ry="4.4" fill="#e0c188" transform="rotate(28 65 48)"/>' +
    '<ellipse cx="42" cy="52" rx="6.4" ry="4" fill="#b98f45" transform="rotate(20 42 52)"/>' +
    '<ellipse cx="58" cy="53" rx="6.4" ry="4" fill="#d9b878" transform="rotate(-18 58 53)"/>' },
};
const AVATAR_STAR_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="#fff"/></svg>';

/* Heuristic preset for an item name / category name (seed + migration). */
function presetForItem(name, categoryName) {
  const n = String(name || "").toLowerCase();
  if (n.includes("salt")) return "salt-coffee";
  if (n.includes("matcha")) return "matcha";
  if (n.includes("milk tea") || n.includes("bubble") || n.includes("pearl tea")) return "milk-tea";
  if (n.includes("croissant") || n.includes("banh") || n.includes("bread")) return "croissant";
  if (n.includes("tiramisu") || n.includes("cheesecake") || n.includes("cake")) return "cake";
  if (n.includes("seed") || n.includes("snack") || n.includes("nut") || n.includes("chip")) return "snack";
  if (n.includes("smoothie") || n.includes("avocado") || n.includes("mango")) return "smoothie";
  if (n.includes("juice") || n.includes("orange") || n.includes("lemonade")) return "juice";
  if (n.includes("tea")) return "tea";
  if (n.includes("espresso") || n.includes("americano") || n.includes("latte") ||
      n.includes("cappuccino") || n.includes("hot")) return "hot-coffee";
  if (n.includes("iced") || n.includes("bac xiu") || n.includes("cold brew") ||
      n.includes("coffee")) return "iced-coffee";
  return defaultPresetForCategory(categoryName);
}
function defaultPresetForCategory(categoryName) {
  const c = String(categoryName || "").toLowerCase();
  if (c.includes("coffee")) return "iced-coffee";
  if (c.includes("tea")) return "tea";
  if (c.includes("juice") || c.includes("smoothie")) return "juice";
  if (c.includes("cake") || c.includes("snack")) return "cake";
  return "snack";
}
function isBestSellerName(name) {
  const n = String(name || "").trim().toLowerCase();
  return n === "salt coffee" || n === "iced milk coffee";
}
function validAvatar(avatar) {
  if (!avatar || typeof avatar !== "object") return false;
  if (avatar.type === "preset") return Boolean(AVATAR_PRESETS[avatar.id]);
  if (avatar.type === "photo") {
    return typeof avatar.dataUrl === "string" &&
      avatar.dataUrl.startsWith("data:image/");
  }
  return false;
}

function seedMenu() {
  const cats = [
    { id: "cat-coffee", name: "Coffee" },
    { id: "cat-tea", name: "Tea" },
    { id: "cat-juice", name: "Juice & Smoothie" },
    { id: "cat-cake", name: "Cake & Snacks" },
  ];
  const catName = (id) => (cats.find((c) => c.id === id) || {}).name || "";
  const item = (id, name, categoryId, price, sizes, toppings) => ({
    id, name, categoryId, price,
    sizes: sizes ? { S: sizes[0], M: sizes[1], L: sizes[2] } : null,
    modifiers: { toppings: Boolean(toppings) },
    avatar: { type: "preset", id: presetForItem(name, catName(categoryId)) },
    soldOut: false,
    bestSeller: isBestSellerName(name),
  });
  const items = [
    item("m-iced-black", "Iced Black Coffee", "cat-coffee", 25000, [25000, 30000, 35000], 1),
    item("m-iced-milk", "Iced Milk Coffee", "cat-coffee", 29000, [29000, 34000, 39000], 1),
    item("m-bac-xiu", "Bac Xiu", "cat-coffee", 32000, [32000, 37000, 42000], 1),
    item("m-salt-coffee", "Salt Coffee", "cat-coffee", 35000, [35000, 40000, 45000], 1),
    item("m-espresso", "Espresso", "cat-coffee", 30000, null, 0),
    item("m-americano", "Americano", "cat-coffee", 35000, [35000, 40000, 45000], 1),
    item("m-latte", "Latte", "cat-coffee", 45000, [45000, 50000, 55000], 1),
    item("m-cappuccino", "Cappuccino", "cat-coffee", 45000, [45000, 50000, 55000], 0),
    item("m-cold-brew", "Cold Brew", "cat-coffee", 45000, [45000, 50000, 55000], 1),
    item("m-peach-tea", "Peach Tea", "cat-tea", 35000, [35000, 40000, 45000], 1),
    item("m-lychee-tea", "Lychee Tea", "cat-tea", 35000, [35000, 40000, 45000], 1),
    item("m-lemon-tea", "Lemon Tea", "cat-tea", 30000, [30000, 35000, 40000], 1),
    item("m-milk-tea", "Milk Tea", "cat-tea", 35000, [35000, 40000, 45000], 1),
    item("m-matcha", "Matcha Latte", "cat-tea", 45000, [45000, 50000, 55000], 1),
    item("m-orange-juice", "Orange Juice", "cat-juice", 40000, [40000, 45000, 50000], 0),
    item("m-avocado", "Avocado Smoothie", "cat-juice", 45000, [45000, 50000, 55000], 0),
    item("m-mango", "Mango Smoothie", "cat-juice", 45000, [45000, 50000, 55000], 0),
    item("m-croissant", "Croissant", "cat-cake", 30000, null, 0),
    item("m-tiramisu", "Tiramisu", "cat-cake", 45000, null, 0),
    item("m-cheesecake", "Cheesecake", "cat-cake", 45000, null, 0),
    item("m-seeds", "Roasted Seeds", "cat-cake", 20000, null, 0),
  ];
  return { categories: cats, items };
}
/* Fixed 8px dot grid: table x/y/w/h are px, always multiples of GRID,
   so rectangle edges land exactly on grid dots. No zoom. */
const GRID = 8;
const MIN_TABLE = 32;
const DEFAULT_W = 128;
const DEFAULT_H = 80;

function snap(v) {
  return Math.round(Number(v) / GRID) * GRID;
}

/* Demo floor: 8 tables, px coords/sizes on the 8px grid, groups assigned
   to show zoning. Table 8 is locked to show the lock badge. */
const SEED_TABLES = [
  { id: "t1", label: "Table 1", x: 240, y: 208, w: 160, h: 96, color: "teal", locked: false, seats: 4, group: "Indoor" },
  { id: "t2", label: "Table 2", x: 448, y: 208, w: 160, h: 96, color: "sage", locked: false, seats: 4, group: "Indoor" },
  { id: "t3", label: "Table 3", x: 656, y: 208, w: 160, h: 96, color: "terracotta", locked: false, seats: 6, group: "Terrace" },
  { id: "t4", label: "Table 4", x: 240, y: 352, w: 192, h: 96, color: "slate", locked: false, seats: 6, group: "Indoor" },
  { id: "t5", label: "Table 5", x: 480, y: 352, w: 128, h: 96, color: "mustard", locked: false, seats: 2, group: "Indoor" },
  { id: "t6", label: "Table 6", x: 656, y: 352, w: 160, h: 96, color: "rose", locked: false, seats: 4, group: "Terrace" },
  { id: "t7", label: "Table 7", x: 240, y: 496, w: 128, h: 80, color: "plum", locked: false, seats: 2, group: "Bar" },
  { id: "t8", label: "Table 8", x: 416, y: 496, w: 192, h: 80, color: "blue", locked: true, seats: 8, group: "Bar" },
];

const LOCK_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9z"/></svg>';
const ICON_SVG = {
  receipt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z"/><path d="M9 8h6M9 12h6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5L19.5 7"/></svg>',
  cup: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10h13v5a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5z"/><path d="M17 11h1.5a2.8 2.8 0 0 1 0 5.6H17M7.5 3.5c0 1.4 1.2 1.6 1.2 3M12 3.5c0 1.4 1.2 1.6 1.2 3"/></svg>',
  bag: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 8h13l-1.1 11.2a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8z"/><path d="M9 10.5V6.5a3 3 0 0 1 6 0v4"/></svg>',
  note: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h9L19 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V5A1.5 1.5 0 0 1 6.5 3.5z"/><path d="M14.5 3.5v4.5H19M8.5 12h7M8.5 15.5h5"/></svg>',
};

/* Unified icon set: stroke icons, viewBox 24, round caps/joins.
   Every action button is icon-only (title + aria-label carry the label). */
const ICON_PATHS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M4.5 12.5l5 5L19.5 7"/>',
  chevronLeft: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  chevronRight: '<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  arrowLeft: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  pencil: '<path d="M4 20l1.2-4.2L16.6 4.4a2.1 2.1 0 0 1 3 3L8.2 18.8z"/><path d="M14.8 6.2l3 3"/>',
  trash: '<path d="M4 7h16M9.5 7V4h5v3M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.7-1.6"/>',
  crosshair: '<circle cx="12" cy="12" r="7"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/><circle cx="12" cy="12" r="1.2"/>',
  receiptCheck: '<path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z"/><path d="M9.3 13.2l2 2 3.4-4"/>',
  receiptPlus: '<path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z"/><path d="M12 9v6M9 12h6"/>',
  xCircle: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>',
  calendarPlus: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13.5v5M9.5 16h5"/>',
  calendarCheck: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M9 15.8l2 2 4-4.3"/>',
  calendarX: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M10 14l4 4M14 14l-4 4"/>',
  calendarDot: '<rect x="3.5" y="5" width="17" height="16" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><circle cx="12" cy="15.5" r="1.6"/>',
  layers: '<path d="M12 3.5l8.5 4.5L12 12.5 3.5 8z"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5"/>',
  eraser: '<path d="M6.5 20.5L3.8 17.8a2 2 0 0 1 0-2.8l9.4-9.4a2 2 0 0 1 2.8 0l4.2 4.2a2 2 0 0 1 0 2.8l-7.4 7.9"/><path d="M21 20.5H9.5M5.5 11.5l7 7"/>',
  folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 11v6M9 14h6"/>',
  userPlus: '<circle cx="10" cy="8" r="3.5"/><path d="M4 20c.7-3.2 3-4.8 6-4.8 1.4 0 2.7.4 3.7 1.1M18.5 14.5v6M15.5 17.5h6"/>',
  clockPlus: '<circle cx="11" cy="12" r="8"/><path d="M11 7.5V12l3 2M18.5 16.5v5M16 19h5"/>',
  undo: '<path d="M8.5 5L4.5 9l4 4"/><path d="M4.5 9H13a6.5 6.5 0 0 1 0 13h-3"/>',
  logout: '<path d="M14 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  backspace: '<path d="M9 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6-7z"/><path d="M12 9.5l5 5M17 9.5l-5 5"/>',
  chart: '<path d="M4 4v16h16"/><path d="M8.5 16v-5M12.5 16V8M16.5 16v-8"/>',
  receipt: '<path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21z"/><path d="M9 8h6M9 12h6"/>',
  book: '<path d="M6 3.5h13v17H6z"/><path d="M9.5 8h6M9.5 12h6M9.5 16h4"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.2 15.2c2.3.2 3.9 1.6 4.4 4"/>',
  download: '<path d="M12 4v11M7.5 11L12 15.5 16.5 11"/><path d="M4.5 19.5h15"/>',
  reset: '<path d="M4.5 9a8 8 0 1 1-1 6"/><path d="M4 4v5h5"/>',
  bag: '<path d="M5.5 8h13l-1.1 11.2a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8z"/><path d="M9 10.5V6.5a3 3 0 0 1 6 0v4"/>',
  note: '<path d="M6 3.5h9L19 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V5A1.5 1.5 0 0 1 6.5 3.5z"/><path d="M14.5 3.5v4.5H19M8.5 12h7M8.5 15.5h5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  send: '<path d="M21 3.5L10.5 14M21 3.5l-6.8 17-3.7-6.5L4 10.3z"/>',
  upload: '<path d="M12 15V4M7.5 8L12 3.5 16.5 8"/><path d="M4.5 19.5h15"/>',
};
function iconSvg(name) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON_PATHS[name] + "</svg>";
}
/* Icon-only action button: label lives in title + aria-label. */
function iconBtn(className, icon, label) {
  const btn = makeEl("button", (className ? className + " " : "") + "icon-btn");
  btn.type = "button";
  btn.innerHTML = iconSvg(icon);
  btn.setAttribute("aria-label", label);
  btn.title = label;
  return btn;
}
function setBtnIcon(btn, icon, label) {
  btn.innerHTML = iconSvg(icon);
  btn.setAttribute("aria-label", label);
  btn.title = label;
}

/* Horizontally scrollable tab strip with a visible way to slide it on
   desktop: chevron arrows + edge fades shown only on the side that
   can still scroll, drag-to-scroll with the mouse, and vertical wheel
   translated to horizontal. Touch keeps native swipe scrolling.
   Returns a wrapper element to append in place of the strip; the
   strip keeps its own classes/content. Arrows/fades overlay the
   strip, so showing them never shifts layout. opts.onScroll(left)
   lets callers remember the position across re-renders. */
function makeScrollableStrip(strip, opts) {
  opts = opts || {};
  strip.classList.add("scroll-strip");
  const wrap = makeEl("div", "scroll-strip-wrap");
  wrap.appendChild(strip);
  const fadeL = makeEl("div", "scroll-strip-fade fade-left");
  const fadeR = makeEl("div", "scroll-strip-fade fade-right");
  fadeL.setAttribute("aria-hidden", "true");
  fadeR.setAttribute("aria-hidden", "true");
  const arrowL = iconBtn("scroll-strip-arrow arrow-left",
    "chevronLeft", "Scroll categories left");
  const arrowR = iconBtn("scroll-strip-arrow arrow-right",
    "chevronRight", "Scroll categories right");
  wrap.appendChild(fadeL);
  wrap.appendChild(fadeR);
  wrap.appendChild(arrowL);
  wrap.appendChild(arrowR);

  function maxScroll() {
    return Math.max(0, strip.scrollWidth - strip.clientWidth);
  }
  function update() {
    const max = maxScroll();
    const canL = strip.scrollLeft > 1;
    const canR = strip.scrollLeft < max - 1;
    wrap.classList.toggle("can-scroll-left", canL);
    wrap.classList.toggle("can-scroll-right", canR);
    for (const [arrow, can] of [[arrowL, canL], [arrowR, canR]]) {
      arrow.tabIndex = can ? 0 : -1;
      arrow.setAttribute("aria-hidden", String(!can));
    }
  }
  strip._updateScrollAffordance = update;

  let rafPending = false;
  function scheduleUpdate() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; update(); });
  }
  strip.addEventListener("scroll", () => {
    if (opts.onScroll) opts.onScroll(strip.scrollLeft);
    scheduleUpdate();
  }, { passive: true });

  function scrollByPage(dir) {
    const amount = Math.max(80, Math.round(strip.clientWidth * 0.7));
    if (strip.scrollBy) {
      strip.scrollBy({ left: dir * amount, behavior: "smooth" });
    } else {
      strip.scrollLeft += dir * amount;
    }
    scheduleUpdate();
  }
  arrowL.addEventListener("click", () => scrollByPage(-1));
  arrowR.addEventListener("click", () => scrollByPage(1));

  /* Vertical wheel over the strip slides it sideways (only while it
     actually overflows, so a fitting strip never traps the wheel). */
  strip.addEventListener("wheel", (e) => {
    if (maxScroll() <= 1) return;
    const raw = Math.abs(e.deltaY) >= Math.abs(e.deltaX)
      ? e.deltaY : e.deltaX;
    if (!raw) return;
    const unit = e.deltaMode === 1 ? 16
      : e.deltaMode === 2 ? strip.clientWidth : 1;
    e.preventDefault();
    strip.scrollLeft += raw * unit;
    scheduleUpdate();
  }, { passive: false });

  /* Drag-to-scroll (mouse only; touch/pen keep native scrolling).
     A drag past 5px suppresses the click that follows so sliding
     the strip never selects the tab under the pointer. */
  let drag = null;
  let suppressClickUntil = 0;
  strip.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    drag = {
      id: e.pointerId, startX: e.clientX,
      startScroll: strip.scrollLeft, moved: false,
    };
  });
  strip.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.startX;
    if (!drag.moved && Math.abs(dx) > 5) {
      drag.moved = true;
      strip.classList.add("dragging");
      try { strip.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    }
    if (drag.moved) {
      strip.scrollLeft = drag.startScroll - dx;
      scheduleUpdate();
    }
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) suppressClickUntil = Date.now() + 250;
    drag = null;
    strip.classList.remove("dragging");
    scheduleUpdate();
  }
  strip.addEventListener("pointerup", endDrag);
  strip.addEventListener("pointercancel", endDrag);
  strip.addEventListener("click", (e) => {
    if (Date.now() < suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
  strip.addEventListener("dragstart", (e) => e.preventDefault());

  /* Arrow visibility follows size/content changes (dialog opening,
     categories added/renamed, window resize). Observers disconnect
     once the strip leaves the DOM (strips are rebuilt per render). */
  let wasConnected = false;
  function watch() {
    if (strip.isConnected) { wasConnected = true; scheduleUpdate(); }
    else if (wasConnected) {
      if (ro) ro.disconnect();
      if (mo) mo.disconnect();
    }
  }
  let ro = null;
  let mo = null;
  if (typeof ResizeObserver !== "undefined") {
    ro = new ResizeObserver(watch);
    ro.observe(strip);
  }
  if (typeof MutationObserver !== "undefined") {
    mo = new MutationObserver(watch);
    mo.observe(strip, { childList: true, subtree: true, characterData: true });
  }
  scheduleUpdate();
  return wrap;
}

/* Bring a tab fully into view inside its strip (instant; leaves room
   for the overlay arrow on the side it scrolls towards). */
function scrollStripTabIntoView(strip, tab) {
  if (!strip || !tab || !tab.offsetWidth || !strip.clientWidth) return;
  const left = tab.getBoundingClientRect().left -
    strip.getBoundingClientRect().left + strip.scrollLeft;
  const right = left + tab.offsetWidth;
  const pad = 38;
  if (left - pad < strip.scrollLeft) {
    strip.scrollLeft = Math.max(0, left - pad);
  } else if (right + pad > strip.scrollLeft + strip.clientWidth) {
    strip.scrollLeft = right + pad - strip.clientWidth;
  }
  if (strip._updateScrollAffordance) strip._updateScrollAffordance();
}

const HINTS = {
  draw: "Drag to draw a table · click to place a 128×80 table",
  select: "Drag a table to move it · drag empty space to pan · right-click a table to lock it",
  pan: "Drag to pan · mouse wheel pans",
};

/* ---------------- State ---------------- */
let freshSeed = false;
let tables = loadTables();
let menu = loadMenu();
let orders = loadOrders();
let reservations = loadReservations();
let paid = loadPaid();
let groupColors = loadGroupColors();
let staff = loadStaff();
let shifts = loadShifts();
let schedule = loadSchedule();
let session = loadSession();
let currentStaffId = session ? session.staffId : null;
let loginSelectedId = null;
let pinEntry = "";
let pinError = false;
if (freshSeed) {
  // New demo floor (v2): old orders/reservations point at table ids that
  // no longer exist — clear them once. Menu/mode/panel prefs are kept.
  orders = {};
  reservations = {};
  paid = {};
  saveOrders();
  saveReservations();
  savePaid();
}
let sales = loadSales();
let takeaway = loadTakeaway();
let notes = loadNotes();
let mode = loadMode();
let selectedId = null;
let serviceTableId = null;
let orderView = "bill"; // bill | add | options | reserve
let reserveDraft = null; // in-progress reservation form, survives re-renders
let activeCategoryId = menu.categories.length ? menu.categories[0].id : null;
let addTabsScrollLeft = 0; // add-items category strip position (session)
let pendingItem = null;
let pendingOptions = null;
let menuManagerTab = "all"; // "all" | categoryId (session-only)
let menuItemDialog = null; // null | { itemId: string|null, categoryId }
let menuCategoriesDialogOpen = false;
let tool = "select";
let layoutTool = "select";
let viewX = 0; // px offset of world origin (0,0) from canvas top-left
let viewY = 0;
let spaceDown = false;
let panelCollapsed = loadPanelCollapsed(); // current visual state
let detailCollapsedPref = panelCollapsed; // user's manual collapse pref (persisted)
let menuMinimized = false;
let staffMinimized = false;
/* Panel manager: each panel is open | minimized | closed (detail is
   open | minimized; only the user's MANUAL collapse is persisted).
   On phone/tablet a minimized panel becomes a floating dock icon and
   only one panel is open at a time; desktop keeps the edge tab /
   header-only dialogs. Opening any dialog feature (Menu, Staff,
   Report, Takeaway, Notes) auto-minimizes the detail/order panel on
   every viewport; closing/minimizing the last open dialog restores
   it if it was auto-minimized (session-only flag, never persisted). */
const panelStates = {
  detail: panelCollapsed ? "minimized" : "open",
  menu: "closed", staff: "closed", report: "closed", takeaway: "closed",
  notes: "closed",
};
const DIALOG_PANELS = ["menu", "staff", "report", "takeaway", "notes"];
let detailAutoMinimized = false;
let takeawayView = "list"; // list | bill | add | options
let activeTakeawayId = null;
let takeawayMinimized = false;
let notesMinimized = false;
let notesTab = "feedback"; // feedback | handover
let feedbackCategory = "Menu";
let feedbackAnonymous = false;
let feedbackFilter = "all"; // all | new | read | done (manager list)
let feedbackDraft = "";
let handoverDraft = "";
let lastViewportClass = null;
let staffTab = "schedule"; // schedule | staff | shifts
let scheduleWeekStart = mondayOf(new Date());
let selectedCell = null; // { dateKey, shiftId }
let editingStaffId = null;
let reportMinimized = false;
let reportFilters = { preset: "today", date: dateKey(new Date()), shiftId: "all", staffId: "all", type: "all" };
let expandedBillId = null;
let idCounter = 0;

/* ---------------- DOM ---------------- */
const canvasWrap = document.getElementById("canvas-wrap");
const canvas = document.getElementById("canvas");
const tablesEl = document.getElementById("tables");
const previewEl = document.getElementById("draw-preview");
const centerBtn = document.getElementById("center-btn");
const contextMenu = document.getElementById("context-menu");
const statusCount = document.getElementById("status-count");
const statusView = document.getElementById("status-view");
const statusHint = document.getElementById("status-hint");
const noSelectionEl = document.getElementById("no-selection");
const propsBody = document.getElementById("props-body");
const nameInput = document.getElementById("prop-name");
const xInput = document.getElementById("prop-x");
const yInput = document.getElementById("prop-y");
const wInput = document.getElementById("prop-w");
const hInput = document.getElementById("prop-h");
const groupInput = document.getElementById("prop-group");
const groupSuggestions = document.getElementById("group-suggestions");
const groupColorInput = document.getElementById("prop-group-color");
const groupColorHint = document.getElementById("group-color-hint");
const propStatusEl = document.getElementById("prop-status");
const lockedChip = document.getElementById("locked-chip");
const lockBtn = document.getElementById("lock-btn");
const layoutPanel = document.getElementById("layout-panel");
const orderPanel = document.getElementById("order-panel");
const orderEmptyEl = document.getElementById("order-empty");
const orderBodyEl = document.getElementById("order-body");
const menuModal = document.getElementById("menu-modal");
const menuManagerBody = document.getElementById("menu-manager-body");
const panelEl = document.getElementById("properties");
const panelTitleEl = document.getElementById("panel-title");
const panelCollapseBtn = document.getElementById("panel-collapse-btn");
const panelTab = document.getElementById("panel-tab");
const menuDialog = document.getElementById("menu-dialog");
const menuMinimizeBtn = document.getElementById("menu-minimize-btn");
const menuEditModal = document.getElementById("menu-edit-modal");
const menuEditDialog = document.getElementById("menu-edit-dialog");
const menuEditBody = document.getElementById("menu-edit-body");
const menuEditTitle = document.getElementById("menu-edit-title");
const menuCategoriesModal = document.getElementById("menu-categories-modal");
const menuCategoriesDialog = document.getElementById("menu-categories-dialog");
const menuCategoriesBody = document.getElementById("menu-categories-body");
const staffModal = document.getElementById("staff-modal");
const staffDialog = document.getElementById("staff-dialog");
const staffManagerBody = document.getElementById("staff-manager-body");
const staffMinimizeBtn = document.getElementById("staff-minimize-btn");
const statusDuty = document.getElementById("status-duty");
const statusUser = document.getElementById("status-user");
const loginOverlay = document.getElementById("login-overlay");
const loginCard = document.getElementById("login-card");
const loginBody = document.getElementById("login-body");
const toastEl = document.getElementById("toast");
const reportsModal = document.getElementById("reports-modal");
const reportsDialog = document.getElementById("reports-dialog");
const reportsBody = document.getElementById("reports-body");
const reportsMinimizeBtn = document.getElementById("reports-minimize-btn");
const panelDock = document.getElementById("panel-dock");
const takeawayModal = document.getElementById("takeaway-modal");
const takeawayDialog = document.getElementById("takeaway-dialog");
const takeawayBody = document.getElementById("takeaway-body");
const takeawayMinimizeBtn = document.getElementById("takeaway-minimize-btn");
const takeawayBadge = document.getElementById("takeaway-badge");
const notesModal = document.getElementById("notes-modal");
const notesDialog = document.getElementById("notes-dialog");
const notesBody = document.getElementById("notes-body");
const notesMinimizeBtn = document.getElementById("notes-minimize-btn");
const notesBadge = document.getElementById("notes-badge");

/* ---------------- Persistence ---------------- */
function loadTables() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(normalizeTable).filter(Boolean);
    }
  } catch (e) { /* fall through to seed */ }
  freshSeed = true;
  const seed = SEED_TABLES.map((t) => ({ ...t }));
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(seed)); } catch (e) { /* ignore */ }
  return seed;
}

function clampSeats(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(20, n)) : 4;
}

function normalizeTable(t) {
  if (!t || typeof t !== "object") return null;
  return {
    id: String(t.id || nextId()),
    label: String(t.label || "Table"),
    x: snap(Number(t.x) || 0),
    y: snap(Number(t.y) || 0),
    w: Math.max(MIN_TABLE, snap(Number(t.w) || MIN_TABLE)),
    h: Math.max(MIN_TABLE, snap(Number(t.h) || MIN_TABLE)),
    color: typeof t.color === "string" ? t.color : "teal", // legacy, ignored: strip shows status
    locked: Boolean(t.locked),
    seats: clampSeats(t.seats),
    group: typeof t.group === "string" ? t.group.trim() : "",
  };
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tables)); } catch (e) { /* ignore */ }
}

function loadMenu() {
  try {
    const raw = localStorage.getItem(MENU_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.categories) && Array.isArray(parsed.items)) {
        // Migration: sugar/ice levels were removed — strip them from
        // stored menus, keep only the toppings modifier flag. Items
        // from before avatars get a preset by name/category heuristic,
        // soldOut false, bestSeller for the two house favourites.
        let changed = false;
        const catName = (id) =>
          (parsed.categories.find((c) => c.id === id) || {}).name || "";
        for (const item of parsed.items) {
          const mods = item.modifiers || {};
          if ("sugar" in mods || "ice" in mods || !("toppings" in mods)) changed = true;
          item.modifiers = { toppings: Boolean(mods.toppings) };
          if (!("avatar" in item) || (item.avatar !== null && !validAvatar(item.avatar))) {
            item.avatar = {
              type: "preset",
              id: presetForItem(item.name, catName(item.categoryId)),
            };
            changed = true;
          }
          if (typeof item.soldOut !== "boolean") {
            item.soldOut = Boolean(item.soldOut);
            changed = true;
          }
          if (typeof item.bestSeller !== "boolean") {
            item.bestSeller = isBestSellerName(item.name);
            changed = true;
          }
        }
        if (changed) {
          try { localStorage.setItem(MENU_KEY, JSON.stringify(parsed)); } catch (e) { /* ignore */ }
        }
        return parsed;
      }
    }
  } catch (e) { /* fall through to seed */ }
  const seed = seedMenu();
  try { localStorage.setItem(MENU_KEY, JSON.stringify(seed)); } catch (e) { /* ignore */ }
  return seed;
}

/* Returns false when storage rejects the write (quota — photo avatars
   are the usual cause) so callers can revert and tell the user. */
function saveMenu() {
  try {
    localStorage.setItem(MENU_KEY, JSON.stringify(menu));
    return true;
  } catch (e) {
    return false;
  }
}

function loadOrders() {
  try {
    const raw = localStorage.getItem(ORDERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
    }
  } catch (e) { /* ignore */ }
  return {};
}

function saveOrders() {
  try { localStorage.setItem(ORDERS_KEY, JSON.stringify(orders)); } catch (e) { /* ignore */ }
}

/* Group colors: one hex per group name, shared by every table in the
   group. Applied to the group chip (and the Service panel dot) only —
   strip/border/pill keep showing status. When the key is absent
   entirely (first run, or existing demo users), seed the demo presets;
   the user can change them any time. */
function loadGroupColors() {
  try {
    const raw = localStorage.getItem(GROUP_COLORS_KEY);
    if (raw === null) {
      const presets = { ...GROUP_COLOR_PRESETS };
      try { localStorage.setItem(GROUP_COLORS_KEY, JSON.stringify(presets)); } catch (e) { /* ignore */ }
      return presets;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const clean = {};
      for (const [name, hex] of Object.entries(parsed)) {
        if (typeof hex === "string" && /^#[0-9a-f]{6}$/i.test(hex)) {
          clean[name] = hex.toLowerCase();
        }
      }
      return clean;
    }
  } catch (e) { /* ignore */ }
  return {};
}

function saveGroupColors() {
  try { localStorage.setItem(GROUP_COLORS_KEY, JSON.stringify(groupColors)); } catch (e) { /* ignore */ }
}

function groupColor(name) {
  return (name && groupColors[name]) || DEFAULT_GROUP_COLOR;
}

/* Light tint of a hex color over the canvas background, for the chip fill. */
function tintColor(hex, amount) {
  const mix = (a, b) => Math.round(a + (b - a) * amount);
  const n = parseInt(hex.slice(1), 16);
  const bg = [0xfb, 0xf8, 0xf1];
  const rgb = [mix(n >> 16 & 255, bg[0]), mix(n >> 8 & 255, bg[1]), mix(n & 255, bg[2])];
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/* Paid bills: kept per table after Close bill until cleared / new order. */
function loadPaid() {
  try {
    const raw = localStorage.getItem(PAID_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const clean = {};
        for (const [id, rec] of Object.entries(parsed)) {
          if (rec && Array.isArray(rec.items) &&
              !Number.isNaN(new Date(rec.paidAt).getTime())) {
            clean[id] = {
              id: String(rec.id || ""),
              openedAt: rec.openedAt || rec.paidAt,
              paidAt: rec.paidAt,
              items: rec.items,
              total: Number(rec.total) || 0,
              openedBy: rec.openedBy && rec.openedBy.name ? rec.openedBy : null,
              closedBy: rec.closedBy && rec.closedBy.name ? rec.closedBy : null,
              note: typeof rec.note === "string" ? rec.note : "",
            };
          }
        }
        return clean;
      }
    }
  } catch (e) { /* ignore */ }
  return {};
}

function savePaid() {
  try { localStorage.setItem(PAID_KEY, JSON.stringify(paid)); } catch (e) { /* ignore */ }
}
/* ---------------- Sales ledger (end-of-day report) ----------------
   Every Close bill appends one record here; Cancel order never does,
   and Clear table / New order only clear the table's Paid state, not
   the ledger. When the key is absent (first run of this version) any
   current Paid records are imported once (deduped by tableId+paidAt)
   and sample bills (sample: true) are seeded for today + yesterday so
   the report filters demo immediately; a manager can delete just the
   sample bills from the report panel. */
function snapshotSaleLine(line) {
  const item = menu.items.find((i) => i.id === line.itemId);
  const cat = item ? menu.categories.find((c) => c.id === item.categoryId) : null;
  return {
    itemId: line.itemId || "",
    name: String(line.name || ""),
    category: line.category || (cat ? cat.name : ""),
    qty: Math.max(0, Math.round(Number(line.qty) || 0)),
    unitPrice: Number(line.unitPrice) || 0,
    size: line.size || null,
    // Legacy snapshot fields only; new lines have neither.
    ...(line.sugar != null ? { sugar: line.sugar } : {}),
    ...(line.ice != null ? { ice: line.ice } : {}),
    toppings: Array.isArray(line.toppings)
      ? line.toppings.map((t) => ({ name: String(t.name || ""), price: Number(t.price) || 0 }))
      : [],
    note: line.note || "",
    takeaway: Boolean(line.takeaway),
  };
}

/* Bill type from its lines: all takeaway / some / none. Legacy ledger
   records have no takeaway flags, so they land on "dine-in". */
function saleTypeForLines(lines) {
  const flags = (lines || []).map((l) => Boolean(l.takeaway));
  if (flags.length && flags.every(Boolean)) return "takeaway";
  if (flags.some(Boolean)) return "mixed";
  return "dine-in";
}

function normalizeOperator(op) {
  return op && op.name ? { id: op.id || "", name: String(op.name) } : null;
}

/* Shift containing a local time; overnight shifts (end <= start) wrap
   past midnight. Returns null outside every shift ("Off-shift"). */
function shiftForTime(date) {
  const mins = date.getHours() * 60 + date.getMinutes();
  for (const shift of shifts) {
    const start = timeToMinutes(shift.start);
    const end = timeToMinutes(shift.end);
    if (end > start) {
      if (mins >= start && mins < end) return shift;
    } else if (mins >= start || mins < end) {
      return shift;
    }
  }
  return null;
}

function saleShiftFields(date) {
  const shift = shiftForTime(date);
  return {
    shiftId: shift ? shift.id : null,
    shiftName: shift ? shift.name : "Off-shift",
  };
}

function normalizeSale(rec) {
  if (!rec || typeof rec !== "object" || !Array.isArray(rec.lines)) return null;
  const closedAt = new Date(rec.closedAt);
  if (Number.isNaN(closedAt.getTime())) return null;
  const lines = rec.lines.map(snapshotSaleLine).filter((l) => l.name && l.qty > 0);
  if (!lines.length) return null;
  const total = Number(rec.total) ||
    lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0);
  return {
    id: String(rec.id || "sale-" + closedAt.getTime()),
    tableId: String(rec.tableId || ""),
    tableName: String(rec.tableName || rec.tableId || "Table"),
    group: String(rec.group || ""),
    lines,
    total,
    itemCount: lines.reduce((sum, l) => sum + l.qty, 0),
    openedAt: rec.openedAt && !Number.isNaN(new Date(rec.openedAt).getTime())
      ? rec.openedAt : rec.closedAt,
    openedBy: normalizeOperator(rec.openedBy),
    closedAt: rec.closedAt,
    closedBy: normalizeOperator(rec.closedBy),
    shiftId: rec.shiftId || null,
    shiftName: String(rec.shiftName || "Off-shift"),
    type: ["dine-in", "takeaway", "mixed"].includes(rec.type)
      ? rec.type : saleTypeForLines(lines),
    note: typeof rec.note === "string" ? rec.note : "",
    sample: Boolean(rec.sample),
  };
}

/* Deterministic sample bills: a full trading-day pattern for today
   (14 bills, Morning + Afternoon) and yesterday (10 bills), using the
   seeded menu/tables and whoever is scheduled on that shift (falling
   back to rotating active staff). Today is seeded as a complete day
   even if opened in the morning, so the end-of-day filters demo well;
   every sample bill is flagged sample: true and removable. */
function seedSampleSales() {
  const out = [];
  const activeStaff = staff.filter((s) => s.active);
  const pool = menu.items;
  const tablePool = tables.length ? tables : SEED_TABLES;
  if (!pool.length || !tablePool.length || !activeStaff.length) return out;
  let seed = 20261218;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const plans = [
    { dayOffset: -1, times: ["07:20", "08:30", "09:15", "10:40", "12:05",
      "13:30", "15:00", "16:45", "18:20", "20:10"] },
    { dayOffset: 0, times: ["07:05", "07:40", "08:15", "09:02", "09:48",
      "10:35", "11:20", "12:10", "13:05", "14:20", "15:10", "16:05",
      "17:30", "20:40"] },
  ];
  let n = 0;
  for (const plan of plans) {
    const day = addDays(new Date(), plan.dayOffset);
    plan.times.forEach((time, i) => {
      n += 1;
      const [hh, mm] = time.split(":").map(Number);
      const closed = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm);
      const table = tablePool[Math.floor(rand() * tablePool.length)];
      const lineCount = Math.min(pool.length,
        1 + (rand() < 0.45 ? 1 : 0) + (rand() < 0.15 ? 1 : 0));
      const lines = [];
      const used = new Set();
      for (let j = 0; j < lineCount; j++) {
        let idx = (n * 2 + j * 5 + Math.floor(rand() * 4)) % pool.length;
        let guard = 0;
        while (used.has(idx) && guard < pool.length) {
          idx = (idx + 1) % pool.length;
          guard += 1;
        }
        if (used.has(idx)) continue;
        used.add(idx);
        const item = pool[idx];
        const qty = 1 + (rand() < 0.25 ? 1 : 0);
        lines.push(snapshotSaleLine({
          itemId: item.id,
          name: item.name,
          size: item.sizes ? "M" : null,
          toppings: [],
          note: "",
          qty,
          unitPrice: item.sizes ? item.sizes.M : item.price,
        }));
      }
      const shiftFields = saleShiftFields(closed);
      const scheduled = shiftFields.shiftId
        ? assignmentsFor(dateKey(closed), shiftFields.shiftId)
            .map(staffById).filter((s) => s && s.active)
        : [];
      const closer = scheduled.length
        ? scheduled[n % scheduled.length]
        : activeStaff[n % activeStaff.length];
      const server = rand() < 0.7 ? closer
        : activeStaff[(n + 1) % activeStaff.length];
      const opened = new Date(closed.getTime() -
        (25 + Math.floor(rand() * 50)) * 60000);
      out.push({
        id: "sample-" + dateKey(closed).replace(/-/g, "") + "-" +
          String(i + 1).padStart(2, "0"),
        tableId: table.id,
        tableName: table.label,
        group: table.group || "",
        lines,
        total: lines.reduce((sum, l) => sum + l.unitPrice * l.qty, 0),
        itemCount: lines.reduce((sum, l) => sum + l.qty, 0),
        openedAt: opened.toISOString(),
        openedBy: { id: server.id, name: server.name },
        closedAt: closed.toISOString(),
        closedBy: { id: closer.id, name: closer.name },
        shiftId: shiftFields.shiftId,
        shiftName: shiftFields.shiftName,
        sample: true,
      });
    });
  }
  return out.sort((a, b) => new Date(a.closedAt) - new Date(b.closedAt));
}

function loadSales() {
  try {
    const raw = localStorage.getItem(SALES_KEY);
    if (raw == null) {
      const seeded = [];
      const seen = new Set();
      for (const [tableId, rec] of Object.entries(paid)) {
        const key = tableId + "|" + rec.paidAt;
        if (seen.has(key)) continue;
        seen.add(key);
        const table = tables.find((t) => t.id === tableId);
        const imported = normalizeSale({
          id: "sale-import-" + tableId + "-" + new Date(rec.paidAt).getTime(),
          tableId,
          tableName: table ? table.label : tableId,
          group: table ? table.group || "" : "",
          lines: rec.items,
          total: rec.total,
          openedAt: rec.openedAt,
          openedBy: rec.openedBy || null,
          closedAt: rec.paidAt,
          closedBy: rec.closedBy || null,
          note: rec.note || "",
          ...saleShiftFields(new Date(rec.paidAt)),
        });
        if (imported) seeded.push(imported);
      }
      seeded.push(...seedSampleSales());
      seeded.sort((a, b) => new Date(a.closedAt) - new Date(b.closedAt));
      try { localStorage.setItem(SALES_KEY, JSON.stringify(seeded)); } catch (e) { /* ignore */ }
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map(normalizeSale).filter(Boolean);
  } catch (e) { /* fall through */ }
  return [];
}

function saveSales() {
  try { localStorage.setItem(SALES_KEY, JSON.stringify(sales)); } catch (e) { /* ignore */ }
}

/* Append a closed bill to the ledger (shift from the close time). */
function recordSaleRecord(fields) {
  const closed = new Date(fields.closedAt);
  const rec = normalizeSale({
    id: fields.id,
    tableId: fields.tableId || "",
    tableName: fields.tableName,
    group: fields.group || "",
    type: fields.type || saleTypeForLines(fields.lines),
    lines: fields.lines,
    total: fields.total,
    openedAt: fields.openedAt,
    openedBy: fields.openedBy || null,
    closedAt: fields.closedAt,
    closedBy: fields.closedBy || null,
    note: typeof fields.note === "string" ? fields.note.trim() : "",
    ...saleShiftFields(closed),
  });
  if (rec) {
    sales.push(rec);
    saveSales();
  }
  return rec;
}

function recordSale(table, order, paidRec) {
  return recordSaleRecord({
    id: "sale-" + (paidRec.id || table.id) + "-" + new Date(paidRec.paidAt).getTime(),
    tableId: table.id,
    tableName: table.label,
    group: table.group || "",
    type: saleTypeForLines(order.items),
    lines: order.items,
    total: paidRec.total,
    openedAt: order.openedAt,
    openedBy: order.openedBy || null,
    closedAt: paidRec.paidAt,
    closedBy: paidRec.closedBy || null,
    note: order.note || paidRec.note || "",
  });
}

/* ---------------- Takeaway (counter orders, no table) ----------------
   Storage: { date, seq, orders } — codes TA-01, TA-02… restart each
   day. Lines carry takeaway: true (also used for takeaway items added
   to a seated table's bill). When the key is absent one sample open
   order is seeded so the feature is visible; cancel it any time. */
function normalizeTakeawayOrder(rec) {
  if (!rec || typeof rec !== "object" || !Array.isArray(rec.items)) return null;
  const openedAt = new Date(rec.openedAt);
  if (Number.isNaN(openedAt.getTime())) return null;
  return {
    id: String(rec.id || "ta-" + openedAt.getTime()),
    code: String(rec.code || "TA-01"),
    guestName: String(rec.guestName || ""),
    note: typeof rec.note === "string" ? rec.note : "",
    items: rec.items,
    openedAt: rec.openedAt,
    openedBy: normalizeOperator(rec.openedBy),
  };
}

function seedTakeaway() {
  const today = dateKey(new Date());
  const sized = menu.items.find((i) => i.sizes);
  const plain = menu.items.find((i) => !i.sizes);
  const lines = [];
  if (sized) {
    lines.push({
      lineId: "l-sample-ta-1", itemId: sized.id, name: sized.name,
      size: "M", toppings: [], note: "", qty: 1,
      unitPrice: sized.sizes.M, takeaway: true,
    });
  }
  if (plain) {
    lines.push({
      lineId: "l-sample-ta-2", itemId: plain.id, name: plain.name,
      size: null, toppings: [], note: "", qty: 1,
      unitPrice: plain.price, takeaway: true,
    });
  }
  const opener = currentOperator() ||
    (() => {
      const person = staff.find((x) => x.active && x.role === "Manager") ||
        staff.find((x) => x.active);
      return person ? { id: person.id, name: person.name } : null;
    })();
  return {
    date: today,
    seq: 1,
    orders: lines.length ? [{
      id: "ta-sample",
      code: "TA-01",
      guestName: "Sample guest",
      items: lines,
      openedAt: new Date(Date.now() - 12 * 60000).toISOString(),
      openedBy: opener,
    }] : [],
  };
}

function loadTakeaway() {
  try {
    const raw = localStorage.getItem(TAKEAWAY_KEY);
    if (raw == null) {
      const seeded = seedTakeaway();
      try { localStorage.setItem(TAKEAWAY_KEY, JSON.stringify(seeded)); } catch (e) { /* ignore */ }
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return {
        date: typeof parsed.date === "string" ? parsed.date : dateKey(new Date()),
        seq: Math.max(0, Math.round(Number(parsed.seq) || 0)),
        orders: (Array.isArray(parsed.orders) ? parsed.orders : [])
          .map(normalizeTakeawayOrder)
          .filter((o) => o && o.items.length),
      };
    }
  } catch (e) { /* fall through */ }
  return { date: dateKey(new Date()), seq: 0, orders: [] };
}

function saveTakeaway() {
  try { localStorage.setItem(TAKEAWAY_KEY, JSON.stringify(takeaway)); } catch (e) { /* ignore */ }
}

function takeawayOrderById(id) {
  return takeaway.orders.find((o) => o.id === id) || null;
}

/* Daily code sequence: a new day restarts at TA-01 (open orders from
   yesterday keep their codes; skip codes still open to avoid dupes). */
function nextTakeawayCode() {
  const today = dateKey(new Date());
  if (takeaway.date !== today) {
    takeaway.date = today;
    takeaway.seq = 0;
  }
  let code;
  do {
    takeaway.seq += 1;
    code = "TA-" + String(takeaway.seq).padStart(2, "0");
  } while (takeaway.orders.some((o) => o.code === code));
  return code;
}

function createTakeawayOrder() {
  const code = nextTakeawayCode();
  const order = {
    id: "ta-" + Date.now().toString(36) + "-" + (++idCounter),
    code,
    guestName: "",
    note: "",
    items: [],
    openedAt: new Date().toISOString(),
    openedBy: currentOperator(),
  };
  takeaway.orders.push(order);
  saveTakeaway();
  return order;
}

/* Drop an empty takeaway order (e.g. just created then abandoned).
   The order currently open in the panel is kept while viewing it. */
function pruneEmptyTakeaway(order, force) {
  if (!order || order.items.length) return false;
  if (!force && panelStates.takeaway === "open" && activeTakeawayId === order.id) {
    return false;
  }
  takeaway.orders = takeaway.orders.filter((o) => o.id !== order.id);
  if (activeTakeawayId === order.id) {
    activeTakeawayId = null;
    takeawayView = "list";
  }
  saveTakeaway();
  return true;
}

function updateTakeawayBadge() {
  if (!takeawayBadge) return;
  const count = takeaway.orders.length;
  takeawayBadge.hidden = count === 0;
  takeawayBadge.textContent = String(count);
  const btn = document.getElementById("takeaway-btn");
  if (btn) {
    btn.title = count ? "Takeaway orders (" + count + " open)" : "Takeaway orders";
    btn.setAttribute("aria-label",
      count ? "Takeaway (" + count + " open)" : "Takeaway");
  }
}

/* ---------------- Notes: feedback box + shift handover ----------------
   Storage: { feedback: [...], handover: [...] }. Feedback is read by
   the manager (status new -> read -> done); staff only ever see their
   own named submissions. Handover notes are stamped with the author
   and the shift containing the write time, and stay "open" until
   marked done. Seeded once with demo entries when the key is absent. */
function normalizeFeedback(rec) {
  if (!rec || typeof rec !== "object" || !String(rec.text || "").trim()) return null;
  const created = new Date(rec.createdAt);
  if (Number.isNaN(created.getTime())) return null;
  return {
    id: String(rec.id || "fb-" + created.getTime()),
    category: FEEDBACK_CATEGORIES.includes(rec.category) ? rec.category : "Other",
    text: String(rec.text).trim(),
    author: normalizeOperator(rec.author),
    createdAt: rec.createdAt,
    status: ["new", "read", "done"].includes(rec.status) ? rec.status : "new",
  };
}

function normalizeHandover(rec) {
  if (!rec || typeof rec !== "object" || !String(rec.text || "").trim()) return null;
  const created = new Date(rec.createdAt);
  if (Number.isNaN(created.getTime())) return null;
  return {
    id: String(rec.id || "ho-" + created.getTime()),
    text: String(rec.text).trim(),
    author: normalizeOperator(rec.author),
    shiftName: String(rec.shiftName || "Off-shift"),
    createdAt: rec.createdAt,
    ackedBy: (Array.isArray(rec.ackedBy) ? rec.ackedBy : [])
      .map((a) => {
        const op = normalizeOperator(a);
        return op ? { ...op, at: a.at || rec.createdAt } : null;
      })
      .filter(Boolean),
    done: Boolean(rec.done),
  };
}

function seedNotes() {
  const active = staff.filter((x) => x.active);
  const byRole = (role, fallbackIdx) =>
    active.find((x) => x.role === role) || active[fallbackIdx % Math.max(1, active.length)] || null;
  const op = (person) => person ? { id: person.id, name: person.name } : null;
  const barista = byRole("Barista", 1);
  const server = byRole("Server", 3);
  const cashier = byRole("Cashier", 2);
  const otherServer = active.find((x) => x.role === "Server" && server && x.id !== server.id) || server;
  const now = Date.now();
  const morning = (shifts[0] && shifts[0].name) || "Morning";
  const afternoon = (shifts[1] && shifts[1].name) || "Afternoon";
  return {
    feedback: [
      {
        id: "fb-sample-1", category: "Operations",
        text: "The grinder needs recalibrating after the morning rush — shots are running fast and the first cups taste thin.",
        author: op(barista),
        createdAt: new Date(now - 95 * 60000).toISOString(),
        status: "new",
      },
      {
        id: "fb-sample-2", category: "Menu",
        text: "Guests keep asking for oat milk. Could we add it as a topping option for lattes?",
        author: op(server),
        createdAt: new Date(now - 26 * 3600000).toISOString(),
        status: "read",
      },
    ],
    handover: [
      {
        id: "ho-sample-1",
        text: "Oat milk is low — one carton left in the fridge. Please order more today.",
        author: op(barista), shiftName: morning,
        createdAt: new Date(now - 70 * 60000).toISOString(),
        ackedBy: [], done: false,
      },
      {
        id: "ho-sample-2",
        text: "Table 6 wobbles a little — maintenance has been called, keep an eye on it until they come.",
        author: op(otherServer), shiftName: afternoon,
        createdAt: new Date(now - 5 * 3600000).toISOString(),
        ackedBy: cashier
          ? [{ id: cashier.id, name: cashier.name, at: new Date(now - 4 * 3600000).toISOString() }]
          : [],
        done: false,
      },
    ],
  };
}

function loadNotes() {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    if (raw == null) {
      const seeded = seedNotes();
      try { localStorage.setItem(NOTES_KEY, JSON.stringify(seeded)); } catch (e) { /* ignore */ }
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return {
        feedback: (Array.isArray(parsed.feedback) ? parsed.feedback : [])
          .map(normalizeFeedback).filter(Boolean),
        handover: (Array.isArray(parsed.handover) ? parsed.handover : [])
          .map(normalizeHandover).filter(Boolean),
      };
    }
  } catch (e) { /* fall through */ }
  return { feedback: [], handover: [] };
}

function saveNotes() {
  try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch (e) { /* ignore */ }
}

/* Rail/dock badge: open handover notes for everyone; the manager also
   sees unread (status "new") feedback in the count. */
function notesBadgeCount() {
  const openHandover = notes.handover.filter((n) => !n.done).length;
  if (!isManager()) return openHandover;
  return openHandover + notes.feedback.filter((f) => f.status === "new").length;
}

function updateNotesBadge() {
  if (!notesBadge) return;
  const count = notesBadgeCount();
  notesBadge.hidden = count === 0;
  notesBadge.textContent = String(count);
  const btn = document.getElementById("notes-btn");
  if (btn) {
    const label = count ? "Notes (" + count + " open)" : "Notes";
    btn.title = count
      ? "Notes — feedback & shift handover (" + count + " open)"
      : "Notes — feedback & shift handover";
    btn.setAttribute("aria-label", label);
  }
}

function normalizeReservation(r) {
  if (!r || typeof r !== "object") return null;
  const at = new Date(r.at);
  if (Number.isNaN(at.getTime())) return null;
  const guests = Math.round(Number(r.guests));
  return {
    at: at.toISOString(),
    guestName: String(r.guestName || "").trim(),
    guests: Number.isFinite(guests) && guests > 0 ? Math.max(1, Math.min(99, guests)) : 2,
  };
}

function loadReservations() {
  try {
    const raw = localStorage.getItem(RESERVATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const clean = {};
        for (const [id, r] of Object.entries(parsed)) {
          const normalized = normalizeReservation(r);
          if (normalized) clean[id] = normalized;
        }
        return clean;
      }
    }
  } catch (e) { /* ignore */ }
  return {};
}

function saveReservations() {
  try { localStorage.setItem(RESERVATIONS_KEY, JSON.stringify(reservations)); } catch (e) { /* ignore */ }
}

function loadMode() {
  try {
    return localStorage.getItem(MODE_KEY) === "service" ? "service" : "layout";
  } catch (e) { return "layout"; }
}

function saveMode() {
  try { localStorage.setItem(MODE_KEY, mode); } catch (e) { /* ignore */ }
}

function loadPanelCollapsed() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PANEL_KEY) || "null");
    return Boolean(parsed && parsed.collapsed);
  } catch (e) { return false; }
}

function savePanelCollapsed() {
  try { localStorage.setItem(PANEL_KEY, JSON.stringify({ collapsed: detailCollapsedPref })); } catch (e) { /* ignore */ }
}

/* ---------------- Panel manager (phone / tablet / desktop) ----------------
   Breakpoints: phone <=720px (or short landscape <=950x500, e.g. iPhone
   sideways), tablet 721-1100px, desktop >1100px. Body classes vp-phone /
   vp-tablet / vp-desktop (+ vp-short) drive all panel CSS. */
function viewportClass() {
  const w = window.innerWidth || 0;
  const h = window.innerHeight || 0;
  if (w <= 720 || (h <= 500 && w <= 950)) return "phone";
  if (w <= 1100) return "tablet";
  return "desktop";
}
function isCompactViewport() { return viewportClass() !== "desktop"; }

function updateViewportClass() {
  const vp = viewportClass();
  document.body.classList.toggle("vp-phone", vp === "phone");
  document.body.classList.toggle("vp-tablet", vp === "tablet");
  document.body.classList.toggle("vp-desktop", vp === "desktop");
  document.body.classList.toggle("vp-short", (window.innerHeight || 0) <= 500);
  const changed = vp !== lastViewportClass;
  lastViewportClass = vp;
  return changed;
}

const PANEL_META = {
  detail: { icon: "receipt", label: "Order panel" },
  menu: { icon: "book", label: "Menu manager" },
  staff: { icon: "users", label: "Staff panel" },
  report: { icon: "chart", label: "End-of-day report" },
  takeaway: { icon: "bag", label: "Takeaway orders" },
  notes: { icon: "note", label: "Notes" },
};

function panelDom(name) {
  if (name === "menu") return { wrap: menuModal, dialog: menuDialog, btn: menuMinimizeBtn, expandLabel: "Expand menu manager", minimizeLabel: "Minimize menu manager" };
  if (name === "staff") return { wrap: staffModal, dialog: staffDialog, btn: staffMinimizeBtn, expandLabel: "Expand staff panel", minimizeLabel: "Minimize staff panel" };
  if (name === "report") return { wrap: reportsModal, dialog: reportsDialog, btn: reportsMinimizeBtn, expandLabel: "Expand report panel", minimizeLabel: "Minimize report panel" };
  if (name === "takeaway") return { wrap: takeawayModal, dialog: takeawayDialog, btn: takeawayMinimizeBtn, expandLabel: "Expand takeaway panel", minimizeLabel: "Minimize takeaway panel" };
  if (name === "notes") return { wrap: notesModal, dialog: notesDialog, btn: notesMinimizeBtn, expandLabel: "Expand notes panel", minimizeLabel: "Minimize notes panel" };
  return null;
}

/* Reflect one panel's state in the DOM for the current breakpoint.
   Compact + minimized = hidden panel, dock icon instead (renderDock).
   Desktop + minimized = header-only dialog / detail edge tab. */
function applyPanelDom(name) {
  const state = panelStates[name];
  const compact = isCompactViewport();
  if (name === "detail") {
    panelCollapsed = state !== "open";
    document.body.classList.toggle("panel-collapsed", panelCollapsed);
    document.body.classList.toggle("panel-expanded", !panelCollapsed);
    panelEl.hidden = panelCollapsed;
    panelTab.hidden = !(panelCollapsed && !compact);
    setBtnIcon(panelCollapseBtn, compact ? "minus" : "chevronRight",
      compact ? "Minimize panel" : "Collapse panel");
  } else {
    const dom = panelDom(name);
    dom.wrap.hidden = !(state === "open" || (state === "minimized" && !compact));
    dom.dialog.classList.toggle("minimized", state === "minimized");
    setBtnIcon(dom.btn, state === "minimized" && !compact ? "plus" : "minus",
      state === "minimized" && !compact ? dom.expandLabel : dom.minimizeLabel);
    if (name === "menu") menuMinimized = state === "minimized";
    if (name === "staff") staffMinimized = state === "minimized";
    if (name === "report") reportMinimized = state === "minimized";
    if (name === "takeaway") takeawayMinimized = state === "minimized";
    if (name === "notes") notesMinimized = state === "minimized";
  }
  document.body.classList.toggle("modal-open",
    DIALOG_PANELS.some((n) => panelStates[n] === "open"));
}

function applyAllPanels() {
  for (const name of Object.keys(panelStates)) applyPanelDom(name);
  renderDock();
}

function anyDialogOpen() {
  return DIALOG_PANELS.some((n) => panelStates[n] === "open");
}
function activeDetailTable() {
  return tableById(mode === "service" ? serviceTableId : selectedId);
}
/* Dialog opened over an open order/detail panel: tuck it away and
   remember to bring it back. Does not touch the persisted manual
   collapse preference. No table selected = nothing to tuck. */
function autoMinimizeDetail() {
  if (panelStates.detail !== "open" || !activeDetailTable()) return;
  detailAutoMinimized = true;
  panelStates.detail = "minimized";
  applyPanelDom("detail");
}
/* Last dialog closed/minimized: return to the order the user was on,
   but only if we were the ones who minimized it and its table is
   still selected. A manual minimize is never auto-restored. */
function maybeAutoRestoreDetail() {
  if (!detailAutoMinimized || anyDialogOpen()) return;
  detailAutoMinimized = false;
  if (panelStates.detail === "minimized" && activeDetailTable()) {
    panelStates.detail = "open";
    applyPanelDom("detail");
  }
}
function persistDetailPref() {
  detailCollapsedPref = panelStates.detail !== "open";
  savePanelCollapsed();
}

/* Compact viewports keep a single panel open: opening one minimizes
   whichever other panel was open (selection/form state is retained).
   Detail minimized this way counts as auto-minimized, so it comes
   back when the dialog goes away. */
function minimizeOtherPanels(except) {
  if (!isCompactViewport()) return;
  for (const name of Object.keys(panelStates)) {
    if (name !== except && panelStates[name] === "open") {
      if (name === "detail" && activeDetailTable()) detailAutoMinimized = true;
      panelStates[name] = "minimized";
      applyPanelDom(name);
    }
  }
}

function openPanel(name) {
  if (name === "detail") {
    // Manual open (table click, edge tab, dock): cancel any pending
    // auto-restore. Desktop dialogs stay open alongside; compact
    // keeps its one-panel rule via minimizeOtherPanels.
    detailAutoMinimized = false;
    minimizeOtherPanels(name);
    panelStates.detail = "open";
    persistDetailPref();
    applyPanelDom(name);
  } else {
    minimizeOtherPanels(name);
    autoMinimizeDetail();
    panelStates[name] = "open";
    applyPanelDom(name);
  }
  renderDock();
}
function minimizePanel(name) {
  panelStates[name] = "minimized";
  if (name === "detail") {
    detailAutoMinimized = false; // manual minimize: never auto-restore
    persistDetailPref();
  }
  applyPanelDom(name);
  if (name !== "detail") maybeAutoRestoreDetail();
  renderDock();
}
function closePanel(name) {
  if (name === "detail") { minimizePanel(name); return; }
  panelStates[name] = "closed";
  applyPanelDom(name);
  maybeAutoRestoreDetail();
  renderDock();
}
function restorePanel(name) {
  if (name === "detail") { expandPanel(); render(); }
  else if (name === "menu") openMenuManager();
  else if (name === "staff") openStaffManager();
  else if (name === "report") openReport();
  else if (name === "takeaway") openTakeawayPanel();
  else if (name === "notes") openNotesPanel();
}

/* Minimized-panel dock: floating icon stack (phone bottom-right, tablet
   right edge). Only minimized panels appear; empty dock stays hidden. */
function shortTableLabel(label) {
  const m = /^table\s*(\d+)$/i.exec((label || "").trim());
  if (m) return "T" + m[1];
  const words = (label || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  return words.map((w) => w[0].toUpperCase()).join("").slice(0, 3);
}
function renderDock() {
  if (!panelDock) return;
  const compact = isCompactViewport();
  const minimized = compact
    ? Object.keys(panelStates).filter((name) =>
        panelStates[name] === "minimized" &&
        (name !== "report" || isManager()))
    : [];
  panelDock.innerHTML = "";
  panelDock.hidden = minimized.length === 0;
  document.body.classList.toggle("has-dock", minimized.length > 0);
  for (const name of minimized) {
    const meta = PANEL_META[name];
    const btn = makeEl("button", "dock-btn");
    btn.type = "button";
    btn.dataset.panel = name;
    let label = "Restore " + meta.label.toLowerCase();
    btn.innerHTML = iconSvg(meta.icon);
    if (name === "takeaway" && takeaway.orders.length) {
      const badge = makeEl("span", "dock-badge", String(takeaway.orders.length));
      btn.appendChild(badge);
      label = "Restore takeaway orders — " + takeaway.orders.length + " open";
    }
    if (name === "notes" && notesBadgeCount() > 0) {
      const badge = makeEl("span", "dock-badge", String(notesBadgeCount()));
      btn.appendChild(badge);
      label = "Restore notes — " + notesBadgeCount() + " open";
    }
    if (name === "detail") {
      const active = mode === "service" ? tableById(serviceTableId) : selected();
      if (active) {
        const status = tableStatus(active);
        btn.appendChild(makeEl("span", "dock-chip", shortTableLabel(active.label)));
        btn.appendChild(makeEl("span", "dock-dot " + status));
        label = "Restore " + (mode === "service" ? "order" : "properties") +
          " panel — " + active.label + " (" + status + ")";
      }
    }
    btn.setAttribute("aria-label", label);
    btn.title = label;
    btn.addEventListener("click", () => restorePanel(name));
    panelDock.appendChild(btn);
  }
}

function expandPanel() {
  openPanel("detail");
}

function collapsePanel() {
  minimizePanel("detail");
  render();
}

/* Floating panel chrome: title, collapsed tab (table name + order total)
   on desktop, dock icon on phone/tablet. */
function renderPanelChrome() {
  updateViewportClass();
  applyPanelDom("detail");
  const active = mode === "service" ? tableById(serviceTableId) : selected();
  panelTitleEl.textContent = mode === "service" ? "Order" : "Properties";
  let tabText = mode === "service" ? "Order" : "Properties";
  let status = "";
  if (active) {
    tabText = active.label;
    status = tableStatus(active);
    const order = orderFor(active.id);
    const paidRec = paidFor(active.id);
    const reservation = reservationFor(active.id);
    if (status === "paid" && paidRec) {
      tabText += " · Paid " + formatCompact(paidRec.total);
    } else if (status === "occupied" && order) {
      tabText += " · " + formatCompact(orderTotal(order)) + " · " + elapsedMinutes(order) + "m";
    } else if (status === "reserved" && reservation) {
      tabText += " · Reserved " + formatTime(new Date(reservation.at));
    } else {
      tabText += " · Available";
    }
  }
  panelTab.innerHTML = iconSvg("chevronLeft") +
    '<span class="panel-tab-text"></span>';
  panelTab.querySelector(".panel-tab-text").textContent = tabText;
  panelTab.classList.toggle("occupied", status === "occupied");
  panelTab.classList.toggle("reserved", status === "reserved");
  panelTab.classList.toggle("available", status === "available");
  panelTab.classList.toggle("paid", status === "paid");
  renderDock();
}

/* ---------------- Money / order helpers ---------------- */
function formatVND(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " ₫";
}

function formatCompact(n) {
  if (n >= 1000) {
    const k = n / 1000;
    return (Number.isInteger(k) ? String(k) : k.toFixed(1).replace(/\.0$/, "")) + "k";
  }
  return String(n);
}

function orderFor(tableId) {
  return orders[tableId] || null;
}

function orderTotal(order) {
  if (!order) return 0;
  return order.items.reduce((sum, line) => sum + line.unitPrice * line.qty, 0);
}

function elapsedMinutes(order) {
  if (!order) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(order.openedAt).getTime()) / 60000));
}

function orderItemCount(order) {
  if (!order) return 0;
  return order.items.reduce((sum, line) => sum + line.qty, 0);
}

function takeawayItemCount(order) {
  if (!order) return 0;
  return order.items.reduce(
    (sum, line) => sum + (line.takeaway ? line.qty : 0), 0);
}

function reservationFor(tableId) {
  return reservations[tableId] || null;
}

function paidFor(tableId) {
  return paid[tableId] || null;
}

/* Priority: Occupied (open unpaid order) > Paid > Reserved > Available.
   A paid table with a future reservation shows Paid until cleared. */
function tableStatus(t) {
  if (!t) return "available";
  if (orderFor(t.id)) return "occupied";
  if (paidFor(t.id)) return "paid";
  if (reservationFor(t.id)) return "reserved";
  return "available";
}

function formatTime(date) {
  return String(date.getHours()).padStart(2, "0") + ":" +
    String(date.getMinutes()).padStart(2, "0");
}

/* Minutes until the reservation (negative = late). */
function reservationDiffMinutes(reservation, now) {
  return Math.round((new Date(reservation.at).getTime() - (now || Date.now())) / 60000);
}

function reservationTimingText(reservation, now) {
  const diff = reservationDiffMinutes(reservation, now);
  if (diff > 0) return "in " + diff + " min";
  if (diff < 0) return Math.abs(diff) + " min late";
  return "due now";
}

function isReservationSoon(reservation, now) {
  return reservationDiffMinutes(reservation, now) <= 15;
}

function isOrderLong(order) {
  return elapsedMinutes(order) > 60;
}

function tableById(id) {
  return tables.find((t) => t.id === id) || null;
}

function nextId() {
  idCounter += 1;
  return "t" + Date.now().toString(36) + "-" + idCounter;
}

function selected() {
  return tables.find((t) => t.id === selectedId) || null;
}

function nextTableNumber() {
  let max = 0;
  for (const t of tables) {
    const m = /^Table (\d+)$/.exec(t.label);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return Math.max(max, tables.length) + 1;
}

/* ---------------- Geometry helpers ---------------- */
function canvasSize() {
  const w = canvasWrap.clientWidth || 800;
  const h = canvasWrap.clientHeight || 600;
  return { w, h };
}

function worldToPx(wx, wy) {
  return { px: viewX + wx, py: viewY + wy };
}

function pxToWorld(px, py) {
  return { wx: px - viewX, wy: py - viewY };
}

function eventPos(e) {
  const rect = canvasWrap.getBoundingClientRect();
  return { px: e.clientX - rect.left, py: e.clientY - rect.top };
}

function tableAtPoint(wx, wy) {
  for (let i = tables.length - 1; i >= 0; i--) {
    const t = tables[i];
    if (wx >= t.x && wx < t.x + t.w && wy >= t.y && wy < t.y + t.h) return t;
  }
  return null;
}

function boundingBox() {
  if (!tables.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const t of tables) {
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxX = Math.max(maxX, t.x + t.w);
    maxY = Math.max(maxY, t.y + t.h);
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}

function offscreenCount() {
  const { w, h } = canvasSize();
  let count = 0;
  for (const t of tables) {
    const { px, py } = worldToPx(t.x, t.y);
    if (px + t.w <= 0 || py + t.h <= 0 || px >= w || py >= h) count += 1;
  }
  return count;
}

/* ---------------- Rendering ---------------- */
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/* Info-card density from the rendered pixel size of the rectangle. */
function tableDensity(t) {
  const w = t.w;
  const h = t.h;
  if (w >= 120 && h >= 72) return "full";
  if (w >= 84 && h >= 56) return "medium";
  if (w >= 60 && h >= 40) return "compact";
  return "tiny";
}

function abbreviatedLabel(label) {
  const m = /^([A-Za-z]+)\s*(\d+)$/.exec(String(label).trim());
  if (m) return m[1].charAt(0).toUpperCase() + m[2];
  return String(label).slice(0, 3);
}

function statusIcon(status) {
  return status === "reserved" ? ICON_SVG.clock
    : status === "occupied" ? ICON_SVG.cup : ICON_SVG.check;
}

/* Plain-text summary used as the table tooltip. */
function tableSummary(t) {
  const status = tableStatus(t);
  const order = orderFor(t.id);
  const paidRec = paidFor(t.id);
  const reservation = reservationFor(t.id);
  let detail = "Ready";
  if (status === "reserved" && reservation) {
    detail = "Reserved " + formatTime(new Date(reservation.at)) +
      (reservation.guestName ? " · " + reservation.guestName : "") +
      " · " + reservationTimingText(reservation);
  } else if (status === "occupied" && order) {
    detail = formatVND(orderTotal(order)) + " · " + elapsedMinutes(order) +
      " min · " + orderItemCount(order) + " items";
  } else if (status === "paid" && paidRec) {
    detail = formatVND(paidRec.total) + " · paid " +
      formatTime(new Date(paidRec.paidAt));
  }
  return t.label + " · " +
    (t.group ? t.group + " · " : "") +
    status.charAt(0).toUpperCase() + status.slice(1) + " · " + detail;
}

/* Option B "Info card": left strip + border both carry the status color,
   name + order-count header, status pill, info line — inside the rectangle.
   Order count = total item quantity of the open order / paid bill; shown
   only for Occupied/Paid (never a "0"), and dropped at tiny density.
   Rebuilt in place by minuteTick (canvas only, never steals panel focus). */
function fillTableCard(el, t) {
  const status = tableStatus(t);
  const density = tableDensity(t);
  const order = orderFor(t.id);
  const paidRec = paidFor(t.id);
  const reservation = reservationFor(t.id);
  const soon = status === "reserved" && reservation && isReservationSoon(reservation);
  const long = status === "occupied" && order && isOrderLong(order);
  el.classList.toggle("status-available", status === "available");
  el.classList.toggle("status-reserved", status === "reserved");
  el.classList.toggle("status-occupied", status === "occupied");
  el.classList.toggle("status-paid", status === "paid");
  el.classList.toggle("occupied", status === "occupied");
  el.classList.toggle("paid", status === "paid");
  el.classList.toggle("reserved", status === "reserved");
  el.classList.toggle("density-full", density === "full");
  el.classList.toggle("density-medium", density === "medium");
  el.classList.toggle("density-compact", density === "compact");
  el.classList.toggle("density-tiny", density === "tiny");
  el.classList.toggle("soon", Boolean(soon));
  el.classList.toggle("long", Boolean(long));
  el.classList.toggle("locked", t.locked);
  el.dataset.status = status;
  el.dataset.density = density;
  el.title = tableSummary(t);
  el.innerHTML = "";

  const strip = document.createElement("span");
  strip.className = "table-strip"; // color from status class in CSS
  el.appendChild(strip);

  const card = document.createElement("div");
  card.className = "table-card";
  el.appendChild(card);

  const head = document.createElement("div");
  head.className = "table-head";
  const label = document.createElement("span");
  label.className = "table-label";
  label.textContent = density === "compact" || density === "tiny"
    ? abbreviatedLabel(t.label) : t.label;
  head.appendChild(label);
  const itemCount = status === "occupied" && order ? orderItemCount(order)
    : status === "paid" && paidRec ? orderItemCount(paidRec) : 0;
  if (itemCount > 0 && density !== "tiny") {
    const count = document.createElement("span");
    count.className = "table-order-count";
    count.title = itemCount + (itemCount === 1 ? " item" : " items") + " ordered";
    count.innerHTML = ICON_SVG.receipt;
    count.appendChild(document.createTextNode(String(itemCount)));
    head.appendChild(count);
    const taCount = takeawayItemCount(
      status === "occupied" ? order : status === "paid" ? paidRec : null);
    if (taCount > 0) {
      const ta = document.createElement("span");
      ta.className = "table-takeaway-count";
      ta.title = taCount + (taCount === 1 ? " item" : " items") + " takeaway";
      ta.innerHTML = ICON_SVG.bag;
      ta.appendChild(document.createTextNode(String(taCount)));
      head.appendChild(ta);
    }
    const noteText = String(
      (status === "occupied" && order && order.note) ||
      (status === "paid" && paidRec && paidRec.note) || "").trim();
    if (noteText) {
      const noteIcon = document.createElement("span");
      noteIcon.className = "table-note-icon";
      noteIcon.title = "Order note: " + noteText;
      noteIcon.innerHTML = ICON_SVG.note;
      head.appendChild(noteIcon);
    }
  }
  if (density === "tiny") {
    const dot = document.createElement("span");
    dot.className = "status-dot";
    head.appendChild(dot);
  }
  card.appendChild(head);

  if (density === "full" || density === "medium") {
    const pill = document.createElement("span");
    pill.className = "status-pill";
    pill.innerHTML = statusIcon(status);
    let pillText = "Available";
    if (status === "reserved" && reservation) {
      pillText = density === "full"
        ? "Reserved " + formatTime(new Date(reservation.at))
        : formatTime(new Date(reservation.at));
    } else if (status === "occupied") {
      pillText = "Occupied";
    } else if (status === "paid") {
      pillText = "Paid";
    }
    pill.appendChild(document.createTextNode(pillText));
    card.appendChild(pill);

    const info = document.createElement("div");
    info.className = "table-info";
    if (status === "available") {
      info.textContent = "Ready";
    } else if (status === "reserved" && reservation) {
      if (density === "full") {
        if (reservation.guestName) {
          info.appendChild(document.createTextNode(reservation.guestName + " · "));
        }
        const timing = document.createElement("span");
        timing.className = "table-timing" +
          (reservationDiffMinutes(reservation) < 0 ? " warn" : "");
        timing.textContent = reservationTimingText(reservation);
        info.appendChild(timing);
      } else {
        info.textContent = reservation.guestName || reservationTimingText(reservation);
      }
    } else if (status === "occupied" && order) {
      if (density === "full") {
        info.appendChild(document.createTextNode(formatVND(orderTotal(order)) + " · "));
        const elapsed = document.createElement("span");
        elapsed.className = "table-elapsed" + (long ? " warn" : "");
        elapsed.textContent = elapsedMinutes(order) + " min";
        info.appendChild(elapsed);
      } else {
        info.textContent = formatVND(orderTotal(order));
      }
    } else if (status === "paid" && paidRec) {
      info.textContent = density === "full"
        ? formatVND(paidRec.total) + " · paid " + formatTime(new Date(paidRec.paidAt))
        : formatVND(paidRec.total);
    }
    card.appendChild(info);
  } else if (density === "compact") {
    const fact = document.createElement("div");
    fact.className = "table-fact";
    fact.innerHTML = statusIcon(status);
    let factText = "Ready";
    if (status === "reserved" && reservation) {
      factText = formatTime(new Date(reservation.at));
    } else if (status === "occupied" && order) {
      factText = formatCompact(orderTotal(order));
    } else if (status === "paid" && paidRec) {
      factText = formatCompact(paidRec.total);
    }
    const factSpan = document.createElement("span");
    factSpan.className = "table-fact-text" + (long ? " warn" : "");
    factSpan.textContent = factText;
    fact.appendChild(factSpan);
    card.appendChild(fact);
  }

  if (t.group) {
    const groupTag = document.createElement("span");
    groupTag.className = "table-group";
    const gc = groupColor(t.group);
    groupTag.style.color = gc;
    groupTag.style.borderColor = gc;
    groupTag.style.background = tintColor(gc, 0.86);
    groupTag.dataset.groupColor = gc;
    groupTag.textContent = t.group;
    groupTag.title = "Group: " + t.group;
    el.appendChild(groupTag);
  }

  if (t.locked) {
    const badge = document.createElement("span");
    badge.className = "lock-badge";
    badge.title = "Position locked";
    badge.innerHTML = LOCK_SVG;
    el.appendChild(badge);
  }
}

function buildTableEl(t, isActive) {
  const el = document.createElement("div");
  el.className = "table" + (isActive ? " selected" : "") +
    (isActive && mode === "layout" && !t.locked ? " has-handles" : "");
  el.dataset.id = t.id;
  el.style.width = t.w + "px";
  el.style.height = t.h + "px";
  fillTableCard(el, t);
  return el;
}

function render() {
  canvas.style.setProperty("--ox", viewX + "px");
  canvas.style.setProperty("--oy", viewY + "px");
  canvas.className = "tool-" + tool + (drag && drag.kind === "pan" ? " panning" : "");

  tablesEl.innerHTML = "";
  for (const t of tables) {
    const { px, py } = worldToPx(t.x, t.y);
    const isActive = mode === "service" ? t.id === serviceTableId : t.id === selectedId;
    const el = buildTableEl(t, isActive);
    el.style.left = px + "px";
    el.style.top = py + "px";
    tablesEl.appendChild(el);

    if (mode === "layout" && t.id === selectedId && !t.locked) {
      const positions = {
        nw: [px, py], n: [px + t.w / 2, py], ne: [px + t.w, py],
        e: [px + t.w, py + t.h / 2],
        se: [px + t.w, py + t.h],
        s: [px + t.w / 2, py + t.h],
        sw: [px, py + t.h], w: [px, py + t.h / 2],
      };
      for (const name of HANDLES) {
        const handle = document.createElement("div");
        handle.className = "handle";
        handle.dataset.handle = name;
        handle.style.left = positions[name][0] + "px";
        handle.style.top = positions[name][1] + "px";
        tablesEl.appendChild(handle);
      }
    }
  }

  layoutPanel.hidden = mode !== "layout";
  orderPanel.hidden = mode !== "service";
  for (const el of document.querySelectorAll(".layout-only")) {
    el.hidden = mode !== "layout" || !isManager();
  }
  for (const btn of document.querySelectorAll(".mode-btn")) {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  if (mode === "layout") renderProperties();
  else renderOrderPanel();
  renderTakeawayPanel();
  renderNotesPanel();
  renderStatus();
  renderPanelChrome();
}

function renderProperties() {
  const t = selected();
  noSelectionEl.hidden = Boolean(t);
  propsBody.hidden = !t;
  if (!t) return;
  // Focus guard keeps typing intact, but a selection change must still
  // refresh the inputs even if one of them happens to hold focus.
  if (document.activeElement !== nameInput || nameInput.dataset.tableId !== t.id) {
    nameInput.value = t.label;
  }
  nameInput.dataset.tableId = t.id;
  xInput.value = t.x;
  yInput.value = t.y;
  wInput.value = t.w;
  hInput.value = t.h;
  if (document.activeElement !== groupInput || groupInput.dataset.tableId !== t.id) {
    groupInput.value = t.group;
  }
  groupInput.dataset.tableId = t.id;
  groupColorInput.disabled = !t.group;
  groupColorHint.textContent = t.group ? "" : "Set a group first";
  if (document.activeElement !== groupColorInput ||
      groupColorInput.dataset.tableId !== t.id ||
      groupColorInput.dataset.group !== t.group) {
    groupColorInput.value = groupColor(t.group);
  }
  groupColorInput.dataset.tableId = t.id;
  groupColorInput.dataset.group = t.group;
  refreshGroupSuggestions(t);
  propStatusEl.textContent = "Status: " +
    tableSummary(t).split(" · ").slice(t.group ? 3 : 2).join(" · ");
  for (const input of [xInput, yInput, wInput, hInput]) {
    input.disabled = t.locked || !isManager();
  }
  nameInput.disabled = !isManager();
  groupInput.disabled = !isManager();
  if (!isManager()) groupColorInput.disabled = true;
  lockedChip.hidden = !t.locked;
  setBtnIcon(lockBtn, t.locked ? "unlock" : "lock",
    t.locked ? "Unlock position" : "Lock position");
}

function renderStatus() {
  const occupied = tables.filter((t) => tableStatus(t) === "occupied").length;
  const reserved = tables.filter((t) => tableStatus(t) === "reserved").length;
  const paidCount = tables.filter((t) => tableStatus(t) === "paid").length;
  const taOpen = takeaway.orders.length;
  statusCount.textContent = (viewportClass() === "phone" &&
      (window.innerHeight || 0) > 500
    ? tables.length + " tables · " + occupied + " occupied" +
      (reserved ? " · " + reserved + " reserved" : "") +
      (paidCount ? " · " + paidCount + " paid" : "")
    : tables.length + " tables · " + occupied +
      " occupied · " + reserved + " reserved" +
      (paidCount ? " · " + paidCount + " paid" : "")) +
    (taOpen ? " · " + taOpen + " takeaway" : "");
  updateTakeawayBadge();
  updateNotesBadge();
  renderDutyStatus();
  statusView.textContent = "View (" + Math.round(-viewX) + ", " +
    Math.round(-viewY) + ") px";
  statusHint.textContent = mode === "service"
    ? "Click a table to open its order · drag empty space to pan"
    : HINTS[tool];
  const off = offscreenCount();
  centerBtn.classList.toggle("has-offscreen", off > 0);
  centerBtn.innerHTML = iconSvg("crosshair") +
    (off > 0 ? '<span class="center-badge">' + off + "</span>" : "");
  centerBtn.setAttribute("aria-label",
    off > 0 ? "Center (" + off + " off-screen)" : "Center");
  centerBtn.title = off > 0
    ? "Center view (" + off + " table" + (off === 1 ? "" : "s") + " off-screen) (C)"
    : "Center view on all tables (C)";
}

/* ---------------- View: pan / center (fixed 8px grid, no zoom) ---------------- */
/* Visible area between the floating rail (left) and detail panel (right),
   so Center puts the floor where it can actually be seen. */
function visibleInsets() {
  const { w } = canvasSize();
  const vp = viewportClass();
  if (vp === "phone") {
    return (window.innerHeight || 0) <= 500
      ? { left: 60, right: panelCollapsed ? 64 : 356, top: 12, bottom: 12 }
      : { left: 60, right: 12, top: 12, bottom: 12 };
  }
  if (vp === "tablet") {
    return { left: 60, right: panelCollapsed ? 64 : 384, top: 12, bottom: 12 };
  }
  return {
    left: 60,
    right: panelCollapsed ? 56 : Math.min(420, w - 24) + 36,
    top: 12,
    bottom: 12,
  };
}

function centerView() {
  const { w, h } = canvasSize();
  const box = boundingBox();
  const ins = visibleInsets();
  const visW = Math.max(0, w - ins.left - ins.right);
  const visH = Math.max(0, h - ins.top - ins.bottom);
  if (!box) {
    viewX = snap(ins.left + visW / 2);
    viewY = snap(ins.top + visH / 2);
    render();
    return;
  }
  viewX = snap(ins.left + (visW - box.w) / 2 - box.minX);
  viewY = snap(ins.top + (visH - box.h) / 2 - box.minY);
  render();
}

function anyTableOutsideFrame() {
  const { w, h } = canvasSize();
  return tables.some((t) => {
    const { px, py } = worldToPx(t.x, t.y);
    return px < 0 || py < 0 || px + t.w > w || py + t.h > h;
  });
}

/* ---------------- Table operations ---------------- */
function addTable(x, y, w, h) {
  if (!requireManager()) return null;
  const t = {
    id: nextId(),
    label: "Table " + nextTableNumber(),
    x: snap(x), y: snap(y),
    w: Math.max(MIN_TABLE, snap(w || DEFAULT_W)),
    h: Math.max(MIN_TABLE, snap(h || DEFAULT_H)),
    color: "teal", // legacy field, ignored
    locked: false,
    seats: 4,
    group: "",
  };
  tables.push(t);
  selectedId = t.id;
  expandPanel();
  save();
  render();
  return t;
}

function addTableInView() {
  const { w, h } = canvasSize();
  const ins = visibleInsets();
  const center = pxToWorld(
    ins.left + (w - ins.left - ins.right) / 2,
    ins.top + (h - ins.top - ins.bottom) / 2
  );
  const cascade = ((tables.length % 5) - 2) * 16;
  addTable(center.wx - DEFAULT_W / 2 + cascade,
    center.wy - DEFAULT_H / 2 + cascade, DEFAULT_W, DEFAULT_H);
}

function duplicateSelected() {
  if (!requireManager()) return;
  const t = selected();
  if (!t) return;
  const copy = {
    ...t,
    id: nextId(),
    label: t.label + " (copy)",
    x: t.x + 16,
    y: t.y + 16,
    locked: false,
  };
  tables.push(copy);
  selectedId = copy.id;
  expandPanel();
  save();
  render();
}

function deleteSelected() {
  if (!requireManager()) return;
  const t = selected();
  if (!t) return;
  const order = orderFor(t.id);
  const paidRec = paidFor(t.id);
  const reservation = reservationFor(t.id);
  if (order || paidRec || reservation) {
    const parts = [];
    if (order) parts.push("an open order (" + formatVND(orderTotal(order)) + ")");
    if (paidRec) {
      parts.push("a paid bill (" + formatVND(paidRec.total) + ", paid " +
        formatTime(new Date(paidRec.paidAt)) + ")");
    }
    if (reservation) {
      parts.push("a reservation (" + formatTime(new Date(reservation.at)) +
        (reservation.guestName ? ", " + reservation.guestName : "") + ")");
    }
    const ok = window.confirm(
      t.label + " has " + parts.join(" and ") +
      ". Delete the table and discard " + (parts.length > 1 ? "them" : "it") + "?"
    );
    if (!ok) return;
    if (order) { delete orders[t.id]; saveOrders(); }
    if (paidRec) { delete paid[t.id]; savePaid(); }
    if (reservation) { delete reservations[t.id]; saveReservations(); }
  }
  tables = tables.filter((item) => item.id !== t.id);
  selectedId = null;
  if (serviceTableId === t.id) serviceTableId = null;
  save();
  render();
}

function toggleLock(t) {
  if (!t || !requireManager()) return;
  t.locked = !t.locked;
  save();
  render();
}

/* ---------------- Pointer interaction ---------------- */
let drag = null;

canvasWrap.addEventListener("pointerdown", (e) => {
  if (e.target.closest && e.target.closest("#center-btn, #context-menu")) return;
  hideContextMenu();
  const { px, py } = eventPos(e);
  const { wx, wy } = pxToWorld(px, py);

  if (e.button === 1 || tool === "pan" || spaceDown) {
    drag = { kind: "pan", startPx: px, startPy: py, startViewX: viewX, startViewY: viewY };
    e.preventDefault();
    render();
    return;
  }
  if (e.button !== 0) return;

  if (mode === "service") {
    const hit = tableAtPoint(wx, wy);
    if (hit) {
      openTableOrder(hit.id);
    } else {
      drag = { kind: "pan", startPx: px, startPy: py, startViewX: viewX, startViewY: viewY };
      render();
    }
    return;
  }

  if (!isManager()) { requireManager(); return; }
  // Resize handle?
  const handleEl = e.target.closest ? e.target.closest(".handle") : null;
  const sel = selected();
  if (handleEl && sel && !sel.locked) {
    drag = {
      kind: "resize", handle: handleEl.dataset.handle,
      startPx: px, startPy: py,
      orig: { x: sel.x, y: sel.y, w: sel.w, h: sel.h },
    };
    e.preventDefault();
    return;
  }

  if (tool === "draw") {
    drag = { kind: "draw", startX: snap(wx), startY: snap(wy), curX: snap(wx), curY: snap(wy), moved: false };
    updatePreview();
    e.preventDefault();
    return;
  }

  // Select tool
  const hit = tableAtPoint(wx, wy);
  if (hit) {
    selectedId = hit.id;
    expandPanel();
    if (!hit.locked) {
      drag = {
        kind: "move", startPx: px, startPy: py,
        origX: hit.x, origY: hit.y, moved: false,
      };
    }
    render();
  } else {
    selectedId = null;
    drag = { kind: "pan", startPx: px, startPy: py, startViewX: viewX, startViewY: viewY };
    render();
  }
});

window.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const { px, py } = eventPos(e);
  const { wx, wy } = pxToWorld(px, py);
  const sel = selected();

  if (drag.kind === "pan") {
    viewX = drag.startViewX + (px - drag.startPx);
    viewY = drag.startViewY + (py - drag.startPy);
    render();
  } else if (drag.kind === "draw") {
    drag.curX = snap(wx);
    drag.curY = snap(wy);
    if (drag.curX !== drag.startX || drag.curY !== drag.startY) drag.moved = true;
    updatePreview();
  } else if (drag.kind === "move" && sel && !sel.locked) {
    sel.x = drag.origX + snap(px - drag.startPx);
    sel.y = drag.origY + snap(py - drag.startPy);
    drag.moved = true;
    render();
  } else if (drag.kind === "resize" && sel && !sel.locked) {
    const dx = snap(px - drag.startPx);
    const dy = snap(py - drag.startPy);
    const o = drag.orig;
    let { x, y, w, h } = o;
    if (drag.handle.includes("e")) w = Math.max(MIN_TABLE, o.w + dx);
    if (drag.handle.includes("s")) h = Math.max(MIN_TABLE, o.h + dy);
    if (drag.handle.includes("w")) {
      const newW = Math.max(MIN_TABLE, o.w - dx);
      x = o.x + (o.w - newW);
      w = newW;
    }
    if (drag.handle.includes("n")) {
      const newH = Math.max(MIN_TABLE, o.h - dy);
      y = o.y + (o.h - newH);
      h = newH;
    }
    sel.x = x; sel.y = y; sel.w = w; sel.h = h;
    render();
  }
});

window.addEventListener("pointerup", () => {
  if (!drag) return;
  if (drag.kind === "draw") {
    previewEl.hidden = true;
    if (!drag.moved) {
      addTable(drag.startX, drag.startY, DEFAULT_W, DEFAULT_H);
    } else {
      const r = drawRect();
      addTable(r.x, r.y, r.w, r.h);
    }
  } else if (drag.kind === "move" || drag.kind === "resize") {
    save();
    render();
  } else if (drag.kind === "pan") {
    render();
  }
  drag = null;
});

/* Dragged rectangle on the 8px grid, clamped to the 32x32 minimum
   (expanding away from the drag start corner). */
function drawRect() {
  let w = Math.abs(drag.curX - drag.startX);
  let h = Math.abs(drag.curY - drag.startY);
  let x = Math.min(drag.startX, drag.curX);
  let y = Math.min(drag.startY, drag.curY);
  if (w < MIN_TABLE) { w = MIN_TABLE; x = drag.curX < drag.startX ? drag.startX - MIN_TABLE : drag.startX; }
  if (h < MIN_TABLE) { h = MIN_TABLE; y = drag.curY < drag.startY ? drag.startY - MIN_TABLE : drag.startY; }
  return { x, y, w, h };
}

function updatePreview() {
  if (!drag || drag.kind !== "draw") return;
  const r = drawRect();
  const { px, py } = worldToPx(r.x, r.y);
  previewEl.hidden = false;
  previewEl.style.left = px + "px";
  previewEl.style.top = py + "px";
  previewEl.style.width = r.w + "px";
  previewEl.style.height = r.h + "px";
}

canvasWrap.addEventListener("wheel", (e) => {
  e.preventDefault();
  viewX -= e.deltaX;
  viewY -= e.deltaY;
  render();
}, { passive: false });

/* ---------------- Context menu (right-click) ---------------- */
canvasWrap.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if (mode !== "layout" || !isManager()) { hideContextMenu(); return; }
  const { px, py } = eventPos(e);
  const { wx, wy } = pxToWorld(px, py);
  const hit = tableAtPoint(wx, wy);
  if (!hit) {
    hideContextMenu();
    return;
  }
  selectedId = hit.id;
  expandPanel();
  render();
  contextMenu.innerHTML = "";
  const title = document.createElement("div");
  title.className = "ctx-title";
  title.textContent = hit.label;
  const meta = document.createElement("div");
  meta.className = "ctx-meta";
  meta.textContent =
    hit.w + "×" + hit.h + " px at (" + hit.x + ", " + hit.y + ") · " +
    (hit.locked ? "Position locked" : "Position unlocked");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ctx-action";
  btn.innerHTML = iconSvg(hit.locked ? "unlock" : "lock") +
    "<span>" + (hit.locked ? "Unlock position" : "Lock position") + "</span>";
  btn.setAttribute("aria-label", hit.locked ? "Unlock position" : "Lock position");
  btn.addEventListener("click", () => {
    toggleLock(hit);
    hideContextMenu();
  });
  contextMenu.appendChild(title);
  contextMenu.appendChild(meta);
  contextMenu.appendChild(btn);
  contextMenu.hidden = false;
  const { w, h } = canvasSize();
  contextMenu.style.left = Math.min(px, Math.max(0, w - 230)) + "px";
  contextMenu.style.top = Math.min(py, Math.max(0, h - 140)) + "px";
});

function hideContextMenu() {
  contextMenu.hidden = true;
}
document.addEventListener("pointerdown", (e) => {
  if (!contextMenu.hidden && !contextMenu.contains(e.target)) hideContextMenu();
});

/* ---------------- Toolbar / panel wiring ---------------- */
for (const btn of document.querySelectorAll(".mode-btn")) {
  btn.addEventListener("click", () => setMode(btn.dataset.mode));
}
function setMode(next) {
  if (next === "layout" && !requireManager()) return;
  if (next === mode) return;
  if (mode === "layout") layoutTool = tool;
  mode = next;
  saveMode();
  hideContextMenu();
  if (mode === "service") {
    setTool("select"); // click table = open order; Pan button toggles pan
  } else {
    setTool(layoutTool || "select");
  }
  render();
}

document.getElementById("menu-btn").addEventListener("click", openMenuManager);
document.getElementById("staff-btn").addEventListener("click", openStaffManager);
document.getElementById("reports-btn").addEventListener("click", openReport);
document.getElementById("takeaway-btn").addEventListener("click", openTakeawayPanel);
document.getElementById("notes-btn").addEventListener("click", openNotesPanel);
document.getElementById("notes-close-btn").addEventListener("click", closeNotesPanel);
notesModal.addEventListener("pointerdown", (e) => {
  if (e.target === notesModal) closeNotesPanel();
});
notesMinimizeBtn.addEventListener("click",
  () => setNotesMinimized(panelStates.notes !== "minimized"));
document.getElementById("takeaway-close-btn").addEventListener("click", closeTakeawayPanel);
takeawayModal.addEventListener("pointerdown", (e) => {
  if (e.target === takeawayModal) closeTakeawayPanel();
});
takeawayMinimizeBtn.addEventListener("click",
  () => setTakeawayMinimized(panelStates.takeaway !== "minimized"));
document.getElementById("reports-close-btn").addEventListener("click", closeReport);
reportsModal.addEventListener("pointerdown", (e) => {
  if (e.target === reportsModal) closeReport();
});
reportsMinimizeBtn.addEventListener("click", () => setReportMinimized(panelStates.report !== "minimized"));
document.getElementById("staff-close-btn").addEventListener("click", closeStaffManager);
staffModal.addEventListener("pointerdown", (e) => {
  if (e.target === staffModal) closeStaffManager();
});
staffMinimizeBtn.addEventListener("click", () => setStaffMinimized(panelStates.staff !== "minimized"));
document.getElementById("logout-btn").addEventListener("click", logout);
document.getElementById("menu-close-btn").addEventListener("click", closeMenuManager);
menuModal.addEventListener("pointerdown", (e) => {
  if (e.target === menuModal) closeMenuManager();
});
/* Item / category editor dialogs sit over the Menu dialog: backdrop
   click or the close button discards and returns to the list. */
document.getElementById("menu-edit-close-btn")
  .addEventListener("click", closeMenuItemDialog);
document.getElementById("menu-edit-handle")
  .addEventListener("click", closeMenuItemDialog);
menuEditModal.addEventListener("pointerdown", (e) => {
  if (e.target === menuEditModal) closeMenuItemDialog();
});
document.getElementById("menu-categories-close-btn")
  .addEventListener("click", closeMenuCategoriesDialog);
document.getElementById("menu-categories-handle")
  .addEventListener("click", closeMenuCategoriesDialog);
menuCategoriesModal.addEventListener("pointerdown", (e) => {
  if (e.target === menuCategoriesModal) closeMenuCategoriesDialog();
});
panelCollapseBtn.addEventListener("click", collapsePanel);
panelTab.addEventListener("click", () => { expandPanel(); render(); });

/* Phone bottom sheets: tap the handle, or swipe down on the handle /
   sheet header, to minimize the panel into the dock. */
function attachSheetSwipe(el, name) {
  if (!el) return;
  let startY = null;
  let swiped = false;
  el.addEventListener("pointerdown", (e) => {
    if (viewportClass() !== "phone") return;
    if (e.target.closest("button, input, select, textarea, a") &&
        !e.target.closest(".sheet-handle")) return;
    startY = e.clientY;
    swiped = false;
  });
  el.addEventListener("pointermove", (e) => {
    if (startY == null) return;
    if (e.clientY - startY > 56) {
      swiped = true;
      startY = null;
      minimizePanel(name);
      if (name === "detail") render();
    }
  });
  const end = () => {
    startY = null;
    if (swiped) setTimeout(() => { swiped = false; }, 350);
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
  el.addEventListener("click", (e) => {
    if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); }
  }, true);
}
for (const handle of document.querySelectorAll("[data-sheet-handle]")) {
  const name = handle.dataset.sheetHandle;
  handle.addEventListener("click", () => {
    minimizePanel(name);
    if (name === "detail") render();
  });
  attachSheetSwipe(handle, name);
}
attachSheetSwipe(document.querySelector("#properties .panel-head"), "detail");
attachSheetSwipe(document.querySelector("#menu-dialog .dialog-head"), "menu");
attachSheetSwipe(document.querySelector("#staff-dialog .dialog-head"), "staff");
attachSheetSwipe(document.querySelector("#reports-dialog .dialog-head"), "report");
attachSheetSwipe(document.querySelector("#takeaway-dialog .dialog-head"), "takeaway");
attachSheetSwipe(document.querySelector("#notes-dialog .dialog-head"), "notes");
menuMinimizeBtn.addEventListener("click", () => setMenuMinimized(panelStates.menu !== "minimized"));
function setMenuMinimized(next) {
  if (next) {
    closeMenuItemDialog();
    closeMenuCategoriesDialog();
    minimizePanel("menu");
  } else openPanel("menu");
}

for (const btn of document.querySelectorAll(".tool-btn")) {
  btn.addEventListener("click", () => {
    // In Service mode the Pan button toggles pan on/off (back to click-to-order).
    if (mode === "service" && btn.dataset.tool === "pan" && tool === "pan") setTool("select");
    else setTool(btn.dataset.tool);
  });
}
function setTool(next) {
  if (next === "draw" && !requireManager()) return;
  tool = next;
  if (mode === "layout") layoutTool = next;
  for (const btn of document.querySelectorAll(".tool-btn")) {
    const active = btn.dataset.tool === tool;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  }
  render();
}

document.getElementById("add-table-btn").addEventListener("click", addTableInView);
centerBtn.addEventListener("click", centerView);
document.getElementById("clear-btn").addEventListener("click", () => {
  if (!requireManager()) return;
  if (!tables.length) return;
  const openOrders = Object.keys(orders).length;
  const openReservations = Object.keys(reservations).length;
  const paidBills = Object.keys(paid).length;
  const extras = [];
  if (openOrders) extras.push(openOrders + " open order(s)");
  if (paidBills) extras.push(paidBills + " paid bill(s)");
  if (openReservations) extras.push(openReservations + " reservation(s)");
  const msg = "Delete all " + tables.length + " tables?" +
    (extras.length ? " This also discards " + extras.join(" and ") + "." : "");
  if (window.confirm(msg)) {
    tables = [];
    orders = {};
    reservations = {};
    paid = {};
    selectedId = null;
    serviceTableId = null;
    save();
    saveOrders();
    saveReservations();
    savePaid();
    render();
  }
});

nameInput.addEventListener("input", () => {
  const t = selected();
  if (!t || !isManager()) return;
  t.label = nameInput.value;
  save();
  render();
});

function bindNumberInput(input, field, min) {
  input.addEventListener("change", () => {
    const t = selected();
    if (!t || t.locked || !isManager()) return;
    const value = Number(input.value);
    if (!Number.isFinite(value)) { render(); return; }
    const snapped = snap(value);
    t[field] = min != null ? Math.max(min, snapped) : snapped;
    save();
    render();
  });
}
bindNumberInput(xInput, "x");
bindNumberInput(yInput, "y");
bindNumberInput(wInput, "w", MIN_TABLE);
bindNumberInput(hInput, "h", MIN_TABLE);
let groupSuggestionsKey = null;
function refreshGroupSuggestions(current) {
  const groups = [...new Set(tables
    .filter((t) => t.id !== current.id && t.group)
    .map((t) => t.group))].sort((a, b) => a.localeCompare(b));
  const key = groups.join("\n");
  if (key === groupSuggestionsKey) return; // avoid closing an open datalist
  groupSuggestionsKey = key;
  groupSuggestions.innerHTML = "";
  for (const g of groups) {
    const opt = document.createElement("option");
    opt.value = g;
    groupSuggestions.appendChild(opt);
  }
}

groupInput.addEventListener("input", () => {
  const t = selected();
  if (!t || !isManager()) return;
  t.group = groupInput.value.trim();
  save();
  render();
});

groupColorInput.addEventListener("input", () => {
  const t = selected();
  if (!t || !t.group || !isManager()) return;
  groupColors[t.group] = groupColorInput.value.toLowerCase();
  saveGroupColors();
  render();
});

lockBtn.addEventListener("click", () => toggleLock(selected()));
document.getElementById("duplicate-btn").addEventListener("click", duplicateSelected);
document.getElementById("delete-btn").addEventListener("click", deleteSelected);

/* ---------------- Keyboard ---------------- */
window.addEventListener("keydown", (e) => {
  if (!loginOverlay.hidden) {
    if (/^\d$/.test(e.key)) { e.preventDefault(); pinPress(e.key); }
    else if (e.key === "Backspace") { e.preventDefault(); pinPress("back"); }
    else if (e.key === "Escape" && loginSelectedId) {
      loginSelectedId = null;
      pinEntry = "";
      pinError = false;
      renderLogin();
    }
    return;
  }
  const tag = (e.target && e.target.tagName) || "";
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  if (e.code === "Space" && !typing) {
    spaceDown = true;
    e.preventDefault();
    return;
  }
  if (e.key === "Escape" && menuItemDialog) {
    closeMenuItemDialog();
    return;
  }
  if (e.key === "Escape" && menuCategoriesDialogOpen) {
    closeMenuCategoriesDialog();
    return;
  }
  if (e.key === "Escape" && !takeawayModal.hidden &&
      panelStates.takeaway === "open") {
    closeTakeawayPanel();
    return;
  }
  if (e.key === "Escape" && !reportsModal.hidden) {
    closeReport();
    return;
  }
  if (e.key === "Escape" && !menuModal.hidden) {
    closeMenuManager();
    return;
  }
  if (e.key === "Escape" && !staffModal.hidden) {
    closeStaffManager();
    return;
  }
  if (typing) return;

  if (mode === "service") {
    if (e.key.toLowerCase() === "c" || e.key === "Home") {
      e.preventDefault();
      centerView();
    } else if (e.key === "Escape") {
      serviceTableId = null;
      orderView = "bill";
      render();
    }
    return;
  }

  const sel = selected();
  if (!isManager() &&
      (e.key === "Delete" || e.key.startsWith("Arrow") ||
       e.key.toLowerCase() === "l" ||
       ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d"))) {
    e.preventDefault();
    requireManager();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
    e.preventDefault();
    duplicateSelected();
  } else if (e.key === "Delete") {
    if (sel) { e.preventDefault(); deleteSelected(); }
  } else if (e.key.startsWith("Arrow")) {
    if (sel && !sel.locked) {
      e.preventDefault();
      if (e.key === "ArrowLeft") sel.x -= GRID;
      if (e.key === "ArrowRight") sel.x += GRID;
      if (e.key === "ArrowUp") sel.y -= GRID;
      if (e.key === "ArrowDown") sel.y += GRID;
      save();
      render();
    }
  } else if (e.key.toLowerCase() === "l") {
    if (sel) toggleLock(sel);
  } else if (e.key.toLowerCase() === "c" || e.key === "Home") {
    e.preventDefault();
    centerView();
  } else if (e.key === "Escape") {
    hideContextMenu();
    selectedId = null;
    render();
  }
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space") spaceDown = false;
});
window.addEventListener("resize", () => {
  if (updateViewportClass()) applyAllPanels();
  render();
});

/* ---------------- Orders (Service mode) ---------------- */
function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function openTableOrder(tableId) {
  serviceTableId = tableId;
  expandPanel();
  orderView = "bill";
  pendingItem = null;
  pendingOptions = null;
  render();
}

function ensureOrder(tableId) {
  if (!orders[tableId]) {
    orders[tableId] = {
      id: "o" + Date.now().toString(36),
      openedAt: new Date().toISOString(),
      items: [],
    };
  }
  return orders[tableId];
}

function lineKey(line) {
  return [
    line.itemId, line.size || "",
    line.toppings.map((t) => t.name).sort().join("+"),
    line.note || "",
    line.takeaway ? "takeaway" : "dine-in",
  ].join("|");
}

/* Order context: a seated table's bill, or a counter takeaway order.
   Add-items / options / receipt renderers are shared between both. */
function tableCtx(table) { return { kind: "table", table }; }
function takeawayCtx(order) { return { kind: "takeaway", order }; }
function ctxOrder(ctx) {
  return ctx.kind === "takeaway" ? ctx.order : orderFor(ctx.table.id);
}
function ctxSetView(ctx, view) {
  if (ctx.kind === "takeaway") takeawayView = view;
  else orderView = view;
}
function ctxSave(ctx) {
  if (ctx.kind === "takeaway") saveTakeaway();
  else saveOrders();
}

function addOrderLine(ctx, line) {
  let order;
  if (ctx.kind === "table") {
    const tableId = ctx.table.id;
    // A fresh order never merges into a paid bill (New order clears it
    // first; this is a defensive guard for any other path).
    if (paid[tableId]) {
      delete paid[tableId];
      savePaid();
    }
    if (reservations[tableId]) {
      delete reservations[tableId];
      saveReservations();
    }
    order = ensureOrder(tableId);
  } else {
    order = ctx.order;
  }
  if (order.items.length === 0 && !order.openedBy) {
    const op = currentOperator();
    if (op) order.openedBy = op;
  }
  const existing = order.items.find((l) => lineKey(l) === lineKey(line));
  if (existing) existing.qty += line.qty;
  else order.items.push(line);
  ctxSave(ctx);
}

function pruneOrder(ctx) {
  if (ctx.kind === "takeaway") {
    pruneEmptyTakeaway(ctx.order);
    saveTakeaway();
    return;
  }
  const order = orders[ctx.table.id];
  if (order && order.items.length === 0) delete orders[ctx.table.id];
  saveOrders();
}

/* Flip a line between dine-in and takeaway (table bills only); merges
   into an identical line on the other side when one exists. */
function toggleLineTakeaway(ctx, rec, line) {
  line.takeaway = !line.takeaway;
  const target = rec.items.find(
    (l) => l !== line && lineKey(l) === lineKey(line));
  if (target) {
    target.qty += line.qty;
    rec.items = rec.items.filter((l) => l !== line);
  }
  ctxSave(ctx);
  render();
}

function lineOptionsSummary(line) {
  const parts = [];
  if (line.size) parts.push("Size " + line.size);
  // Legacy lines saved before sugar/ice levels were removed keep their
  // snapshot text; new lines never carry these fields.
  if (line.sugar != null) parts.push("Sugar " + line.sugar + "%");
  if (line.ice != null) parts.push("Ice " + line.ice + "%");
  for (const t of line.toppings) parts.push("+ " + t.name);
  if (line.note) parts.push("“" + line.note + "”");
  return parts.join(" · ");
}

function formatDateTime(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return pad(date.getDate()) + "/" + pad(date.getMonth() + 1) + "/" +
    date.getFullYear() + " " + formatTime(date);
}

/* Paper-receipt slip for an open order / paid bill (presentation only;
   qty +/− and remove keep their original handlers). */
function renderReceipt(ctx, rec, isPaid) {
  const slip = makeEl("div", "receipt" + (isPaid ? " receipt-paid" : ""));
  if (isPaid) slip.appendChild(makeEl("div", "receipt-stamp", "PAID"));

  const head = makeEl("div", "receipt-head");
  head.appendChild(makeEl("div", "receipt-shop", "CAFE MANAGER"));
  head.appendChild(makeEl("div", "receipt-meta",
    ctx.kind === "takeaway"
      ? ctx.order.code + " · Takeaway" +
        (ctx.order.guestName ? " · " + ctx.order.guestName : "")
      : ctx.table.label + (ctx.table.group ? " · " + ctx.table.group : "")));
  head.appendChild(makeEl("div", "receipt-meta",
    formatDateTime(new Date(rec.openedAt))));
  if (rec.openedBy && rec.openedBy.name) {
    head.appendChild(makeEl("div", "receipt-meta receipt-served-by",
      "Served by " + rec.openedBy.name));
  }
  slip.appendChild(head);

  const cols = makeEl("div", "receipt-cols");
  cols.appendChild(makeEl("span", null, "ITEM"));
  cols.appendChild(makeEl("span", "receipt-col-qty", "QTY"));
  cols.appendChild(makeEl("span", "receipt-col-amount", "AMOUNT"));
  slip.appendChild(cols);

  const list = makeEl("div", "order-lines receipt-lines" + (isPaid ? " paid-lines" : ""));
  for (const line of rec.items) {
    const row = makeEl("div", "order-line receipt-line");
    if (!isPaid) row.dataset.lineId = line.lineId;
    const info = makeEl("div", "order-line-info");
    info.appendChild(makeEl("div", "order-line-name clamp-2", line.name));
    const summary = lineOptionsSummary(line);
    if (summary) info.appendChild(makeEl("div", "order-line-opts", summary));
    if (line.takeaway) {
      const tag = makeEl(isPaid || ctx.kind === "takeaway" ? "span" : "button",
        "takeaway-tag");
      tag.innerHTML = iconSvg("bag");
      tag.appendChild(makeEl("span", null, "TAKEAWAY"));
      if (!isPaid && ctx.kind === "table") {
        tag.type = "button";
        tag.title = "Mark as dine-in";
        tag.setAttribute("aria-label", "Takeaway item — mark as dine-in");
        tag.addEventListener("click", () => toggleLineTakeaway(ctx, rec, line));
      }
      info.appendChild(tag);
    }
    row.appendChild(info);

    const qtyCell = makeEl("div", "receipt-qty");
    if (isPaid) {
      qtyCell.appendChild(makeEl("div", "receipt-qty-plain", String(line.qty)));
    } else {
      const qtyBox = makeEl("div", "qty-box");
      const minus = iconBtn("qty-btn qty-minus", "minus", "Decrease quantity");
      minus.addEventListener("click", () => {
        line.qty -= 1;
        if (line.qty <= 0) rec.items = rec.items.filter((l) => l.lineId !== line.lineId);
        pruneOrder(ctx);
        render();
      });
      const qty = makeEl("span", "qty-value", String(line.qty));
      const plus = iconBtn("qty-btn qty-plus", "plus", "Increase quantity");
      plus.addEventListener("click", () => { line.qty += 1; ctxSave(ctx); render(); });
      qtyBox.appendChild(minus);
      qtyBox.appendChild(qty);
      qtyBox.appendChild(plus);
      qtyCell.appendChild(qtyBox);
    }
    qtyCell.appendChild(makeEl("div", "order-line-unit",
      "× " + formatVND(line.unitPrice)));
    row.appendChild(qtyCell);

    const amountCell = makeEl("div", "receipt-amount");
    amountCell.appendChild(makeEl("div", "order-line-total",
      formatVND(line.unitPrice * line.qty)));
    row.appendChild(amountCell);

    if (!isPaid) {
      if (ctx.kind === "table") {
        const bagBtn = iconBtn(
          "line-takeaway-toggle" + (line.takeaway ? " active" : ""), "bag",
          line.takeaway ? "Mark as dine-in" : "Mark as takeaway");
        bagBtn.setAttribute("aria-pressed", String(Boolean(line.takeaway)));
        bagBtn.addEventListener("click",
          () => toggleLineTakeaway(ctx, rec, line));
        row.appendChild(bagBtn);
      }
      const remove = iconBtn("line-remove", "x", "Remove line");
      remove.addEventListener("click", () => {
        rec.items = rec.items.filter((l) => l.lineId !== line.lineId);
        pruneOrder(ctx);
        render();
      });
      row.appendChild(remove);
    }
    list.appendChild(row);
  }
  slip.appendChild(list);

  const orderNote = String(rec.note || "").trim();
  if (orderNote) {
    slip.appendChild(makeEl("div", "receipt-note", "Note: " + orderNote));
  }

  const itemsRow = makeEl("div", "receipt-items-row");
  itemsRow.appendChild(makeEl("span", null, "Items:"));
  itemsRow.appendChild(makeEl("span", null, String(orderItemCount(rec))));
  slip.appendChild(itemsRow);

  const totalRow = makeEl("div", "order-total-row receipt-total-row");
  totalRow.appendChild(makeEl("span", null, "TOTAL"));
  const totalEl = makeEl("span", null,
    formatVND(isPaid ? rec.total : orderTotal(rec)));
  totalEl.id = isPaid ? "paid-total" : "order-total";
  totalRow.appendChild(totalEl);
  slip.appendChild(totalRow);

  const foot = makeEl("div", "receipt-foot");
  foot.appendChild(makeEl("div", "receipt-thanks", "Thank you!"));
  if (isPaid) {
    foot.appendChild(makeEl("div", "receipt-paid-at",
      "Paid " + formatDateTime(new Date(rec.paidAt))));
    if (rec.closedBy && rec.closedBy.name) {
      foot.appendChild(makeEl("div", "receipt-closed-by",
        "Closed by " + rec.closedBy.name));
    }
  }
  foot.appendChild(makeEl("div", "receipt-barcode"));
  slip.appendChild(foot);
  return slip;
}

/* Order note input (table + takeaway bills): compact icon + input row
   under the receipt. Typing saves immediately without a re-render, so
   focus/caret are never lost; blur trims and re-renders the slip. */
function renderOrderNoteRow(ctx, rec) {
  const row = makeEl("label", "order-note-row");
  const icon = makeEl("span", "order-note-icon");
  icon.innerHTML = iconSvg("note");
  row.appendChild(icon);
  const input = document.createElement("input");
  input.type = "text";
  input.id = ctx.kind === "takeaway" ? "ta-order-note" : "order-note";
  input.className = "order-note-input";
  input.placeholder = "Order note (e.g. birthday, allergy, call when ready)";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Order note");
  input.value = rec.note || "";
  input.addEventListener("input", () => {
    rec.note = input.value;
    ctxSave(ctx);
  });
  input.addEventListener("change", () => {
    rec.note = input.value.trim();
    ctxSave(ctx);
    render();
  });
  row.appendChild(input);
  return row;
}

function renderOrderPanel() {
  const table = tableById(serviceTableId);
  orderEmptyEl.hidden = Boolean(table);
  orderBodyEl.hidden = !table;
  if (!table) return;
  orderBodyEl.innerHTML = "";

  const order = orderFor(table.id);
  const paidRec = paidFor(table.id);
  const reservation = reservationFor(table.id);
  const status = tableStatus(table);
  // Compact header: [Back] Table name · ● Group .... [Status pill].
  // Back shares this row in the add-items / options views instead of
  // taking its own row, so more menu items fit on screen.
  const head = makeEl("div", "order-head");
  if (orderView === "add") {
    const back = iconBtn("back-btn", "arrowLeft", "Back to bill");
    back.addEventListener("click", () => { orderView = "bill"; render(); });
    head.appendChild(back);
  } else if (orderView === "options" && pendingItem) {
    const back = iconBtn("back-btn", "arrowLeft", "Back to menu");
    back.addEventListener("click", () => {
      orderView = "add"; pendingItem = null; render();
    });
    head.appendChild(back);
  }
  const title = makeEl("div", "order-title");
  title.appendChild(makeEl("h2", null, table.label));
  if (table.group) {
    const groupLine = makeEl("span", "order-group");
    const dot = makeEl("span", "group-dot");
    dot.style.background = groupColor(table.group);
    groupLine.appendChild(dot);
    groupLine.appendChild(document.createTextNode(table.group));
    title.appendChild(groupLine);
  }
  head.appendChild(title);
  const statusText = status === "occupied" ? "Occupied"
    : status === "paid" ? "Paid"
    : status === "reserved" && reservation
      ? "Reserved " + formatTime(new Date(reservation.at))
      : "Available";
  head.appendChild(makeEl("span", "order-status " + status, statusText));
  orderBodyEl.appendChild(head);

  // Opened/paid note only on the bill view; add/options stay compact.
  if (order && orderView !== "add" && orderView !== "options") {
    const opened = new Date(order.openedAt);
    orderBodyEl.appendChild(makeEl("p", "panel-note order-opened",
      "Opened " + formatTime(opened) + " · " + elapsedMinutes(order) + " min"));
  }
  if (status === "paid" && paidRec && orderView !== "add" && orderView !== "options") {
    orderBodyEl.appendChild(makeEl("p", "panel-note order-paid",
      "Paid " + formatTime(new Date(paidRec.paidAt)) +
      " · opened " + formatTime(new Date(paidRec.openedAt))));
  }

  if (orderView === "reserve") { renderReserveForm(table); return; }
  if (orderView === "add") { renderAddItems(tableCtx(table), orderBodyEl); return; }
  if (orderView === "options" && pendingItem) { renderOptionsSheet(tableCtx(table), orderBodyEl); return; }

  // Reserved table: reservation details + check-in / edit / cancel.
  if (status === "reserved" && reservation) {
    const when = new Date(reservation.at);
    const card = makeEl("div", "reservation-card");
    card.appendChild(makeEl("div", "reservation-guest",
      reservation.guestName || "Guest"));
    card.appendChild(makeEl("div", "reservation-meta",
      reservation.guests + (reservation.guests === 1 ? " guest" : " guests") +
      " · " + when.toLocaleDateString() + " " + formatTime(when)));
    const timing = makeEl("div", "reservation-timing" +
      (reservationDiffMinutes(reservation) < 0 ? " warn" : ""),
      reservationTimingText(reservation));
    card.appendChild(timing);
    orderBodyEl.appendChild(card);

    const actions = makeEl("div", "order-actions");
    const checkInBtn = iconBtn("primary-btn action-center", "calendarCheck", "Check in");
    checkInBtn.id = "check-in-btn";
    checkInBtn.addEventListener("click", () => {
      delete reservations[table.id];
      saveReservations();
      orderView = "add"; // straight into ordering
      render();
    });
    actions.appendChild(checkInBtn);
    const editBtn = iconBtn("action-left", "pencil", "Edit reservation");
    editBtn.id = "edit-reservation-btn";
    editBtn.addEventListener("click", () => { orderView = "reserve"; render(); });
    actions.appendChild(editBtn);
    const cancelResBtn = iconBtn("danger-btn action-right", "calendarX", "Cancel reservation");
    cancelResBtn.id = "cancel-reservation-btn";
    cancelResBtn.addEventListener("click", () => {
      if (window.confirm("Cancel the reservation for " + table.label + "?")) {
        delete reservations[table.id];
        saveReservations();
        render();
      }
    });
    actions.appendChild(cancelResBtn);
    orderBodyEl.appendChild(actions);
    return;
  }

  // Paid table: read-only receipt + Clear table / New order.
  if (status === "paid" && paidRec) {
    orderBodyEl.appendChild(renderReceipt(tableCtx(table), paidRec, true));

    const actions = makeEl("div", "order-actions");
    const newOrderBtn = iconBtn("primary-btn action-center", "receiptPlus", "New order");
    newOrderBtn.id = "new-order-btn";
    newOrderBtn.addEventListener("click", () => {
      delete paid[table.id];
      savePaid();
      orderView = "add"; // fresh order, paid bill is gone
      render();
    });
    actions.appendChild(newOrderBtn);
    const clearBtn = iconBtn("action-right", "eraser", "Clear table");
    clearBtn.id = "clear-table-btn";
    clearBtn.addEventListener("click", () => {
      delete paid[table.id];
      savePaid();
      orderView = "bill";
      render();
    });
    actions.appendChild(clearBtn);
    orderBodyEl.appendChild(actions);
    return;
  }

  // Bill view
  if (!order || order.items.length === 0) {
    orderBodyEl.appendChild(makeEl("p", "panel-note", "No items yet."));
  } else {
    orderBodyEl.appendChild(renderReceipt(tableCtx(table), order, false));
    orderBodyEl.appendChild(renderOrderNoteRow(tableCtx(table), order));
  }

  const actions = makeEl("div", "order-actions");
  const addBtn = iconBtn("primary-btn action-center", "plus", "Add items");
  addBtn.id = "add-items-btn";
  addBtn.addEventListener("click", () => { orderView = "add"; render(); });
  actions.appendChild(addBtn);
  if (status === "available") {
    const reserveBtn = iconBtn("action-right", "calendarPlus", "Reserve table");
    reserveBtn.id = "reserve-table-btn";
    reserveBtn.addEventListener("click", () => { orderView = "reserve"; render(); });
    actions.appendChild(reserveBtn);
  }
  if (order && order.items.length) {
    const closeBtn = iconBtn("primary-btn action-left", "receiptCheck", "Close bill");
    closeBtn.id = "close-bill-btn";
    closeBtn.addEventListener("click", () => {
      if (window.confirm("Close bill for " + table.label + " — " + formatVND(orderTotal(order)) + "? Payment completed.")) {
        paid[table.id] = {
          id: order.id,
          openedAt: order.openedAt,
          paidAt: new Date().toISOString(),
          items: order.items,
          total: orderTotal(order),
          openedBy: order.openedBy || null,
          closedBy: currentOperator(),
          note: String(order.note || "").trim(),
        };
        recordSale(table, order, paid[table.id]);
        delete orders[table.id];
        savePaid();
        saveOrders();
        render();
      }
    });
    actions.appendChild(closeBtn);
    const cancelBtn = iconBtn("danger-btn action-right", "xCircle", "Cancel order");
    cancelBtn.id = "cancel-order-btn";
    cancelBtn.addEventListener("click", () => {
      if (window.confirm("Cancel the order for " + table.label + " without payment?")) {
        delete orders[table.id];
        saveOrders();
        render();
      }
    });
    actions.appendChild(cancelBtn);
  }
  orderBodyEl.appendChild(actions);
}

function toLocalInputValue(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
    "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

function nextHourDate() {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}

function renderReserveForm(table) {
  const existing = reservationFor(table.id);
  const draft = reserveDraft && reserveDraft.tableId === table.id
    ? reserveDraft : null;
  orderBodyEl.appendChild(makeEl("h3", "options-title",
    existing ? "Edit reservation" : "Reserve table"));

  function field(labelText, input) {
    const wrap = makeEl("label", "reserve-field");
    wrap.appendChild(makeEl("span", null, labelText));
    wrap.appendChild(input);
    orderBodyEl.appendChild(wrap);
    return input;
  }

  const atInput = document.createElement("input");
  atInput.type = "datetime-local";
  atInput.id = "reserve-at";
  atInput.value = draft ? draft.at
    : toLocalInputValue(existing ? new Date(existing.at) : nextHourDate());
  field("Date & time", atInput);

  const guestInput = document.createElement("input");
  guestInput.type = "text";
  guestInput.id = "reserve-guest";
  guestInput.placeholder = "Guest name";
  guestInput.autocomplete = "off";
  guestInput.value = draft ? draft.guestName
    : (existing ? existing.guestName : "");
  field("Guest name", guestInput);

  const guestsInput = document.createElement("input");
  guestsInput.type = "number";
  guestsInput.id = "reserve-guests";
  guestsInput.min = "1";
  guestsInput.max = "99";
  guestsInput.step = "1";
  guestsInput.value = draft ? draft.guests
    : (existing ? existing.guests : (table.seats || 2));
  field("Guests", guestsInput);

  // Keep typed values across re-renders (panel collapse, dialog
  // open/close auto-minimizing the panel, mode switch).
  const saveDraft = () => {
    reserveDraft = {
      tableId: table.id, at: atInput.value,
      guestName: guestInput.value, guests: guestsInput.value,
    };
  };
  atInput.addEventListener("input", saveDraft);
  guestInput.addEventListener("input", saveDraft);
  guestsInput.addEventListener("input", saveDraft);

  const actions = makeEl("div", "order-actions");
  const saveBtn = iconBtn("primary-btn action-center", "check", "Save reservation");
  saveBtn.id = "reserve-save-btn";
  saveBtn.addEventListener("click", () => {
    const at = new Date(atInput.value);
    const guestName = guestInput.value.trim();
    if (!atInput.value || Number.isNaN(at.getTime())) {
      window.alert("Pick a valid date and time.");
      return;
    }
    if (!guestName) {
      window.alert("Guest name is required.");
      return;
    }
    const guestsRaw = Math.round(Number(guestsInput.value));
    reservations[table.id] = {
      at: at.toISOString(),
      guestName,
      guests: Number.isFinite(guestsRaw) && guestsRaw > 0
        ? Math.max(1, Math.min(99, guestsRaw)) : (table.seats || 2),
    };
    saveReservations();
    reserveDraft = null;
    orderView = "bill";
    render();
  });
  actions.appendChild(saveBtn);
  const cancelBtn = iconBtn("action-right", "x", "Cancel");
  cancelBtn.id = "reserve-cancel-btn";
  cancelBtn.addEventListener("click", () => {
    reserveDraft = null;
    orderView = "bill";
    render();
  });
  actions.appendChild(cancelBtn);
  orderBodyEl.appendChild(actions);
}

/* Circular item avatar (preset illustration or uploaded photo).
   Best sellers get an amber star dot on the corner; sold-out items
   render grayscale via the .sold-out class on the wrapper. */
function itemCategoryName(item) {
  const cat = menu.categories.find((c) => c.id === item.categoryId);
  return cat ? cat.name : "";
}
function renderItemAvatar(item, size) {
  const wrap = makeEl("span",
    "item-avatar-wrap" + (item.soldOut ? " sold-out" : ""));
  wrap.style.width = size + "px";
  wrap.style.height = size + "px";
  const circle = makeEl("span", "item-avatar");
  const avatar = validAvatar(item.avatar) ? item.avatar : null;
  if (avatar && avatar.type === "photo") {
    const img = document.createElement("img");
    img.src = avatar.dataUrl;
    img.alt = "";
    circle.appendChild(img);
  } else {
    const presetId = avatar ? avatar.id
      : defaultPresetForCategory(itemCategoryName(item));
    circle.innerHTML =
      '<svg viewBox="0 0 100 100" aria-hidden="true">' +
      AVATAR_PRESETS[presetId].svg + "</svg>";
  }
  wrap.appendChild(circle);
  if (item.bestSeller) {
    const badge = makeEl("span", "avatar-star");
    const badgeSize = Math.max(14, Math.round(size * 0.38));
    badge.style.width = badgeSize + "px";
    badge.style.height = badgeSize + "px";
    badge.title = "Best seller";
    badge.innerHTML = AVATAR_STAR_SVG;
    wrap.appendChild(badge);
  }
  return wrap;
}

/* Center-crop rectangle for squaring a photo before resizing. */
function avatarCropRect(width, height) {
  const side = Math.min(width, height);
  return {
    sx: Math.round((width - side) / 2),
    sy: Math.round((height - side) / 2),
    side,
  };
}

/* Uploaded photo -> 192px square JPEG data URL (center crop), small
   enough for localStorage. Rejects when the file cannot be decoded. */
function processAvatarPhoto(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const crop = avatarCropRect(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement("canvas");
        canvas.width = 192;
        canvas.height = 192;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, crop.sx, crop.sy, crop.side, crop.side,
          0, 0, 192, 192);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", 0.8));
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that photo"));
    };
    img.src = url;
  });
}

/* Set one item's avatar and persist; on quota failure revert + toast. */
function setItemAvatar(itemId, avatar) {
  const item = menu.items.find((i) => i.id === itemId);
  if (!item) return false;
  const previous = item.avatar;
  item.avatar = avatar;
  if (!saveMenu()) {
    item.avatar = previous;
    showToast("Could not save — photo may be too large for local storage");
    return false;
  }
  return true;
}

function itemDisplayPrice(item) {
  return item.sizes ? item.sizes.M : item.price;
}

function itemNeedsOptions(item) {
  return Boolean(item.sizes || (item.modifiers && item.modifiers.toppings));
}

function renderAddItems(ctx, container) {
  // Back button lives in the order header (see renderOrderPanel).
  if (!menu.categories.some((c) => c.id === activeCategoryId)) {
    activeCategoryId = menu.categories.length ? menu.categories[0].id : null;
  }
  const tabs = makeEl("div", "category-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Menu categories");
  let activeTabEl = null;
  for (const cat of menu.categories) {
    const tab = makeEl("button", "category-tab" + (cat.id === activeCategoryId ? " active" : ""), cat.name);
    tab.type = "button";
    tab.dataset.categoryId = cat.id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(cat.id === activeCategoryId));
    tab.addEventListener("click", () => { activeCategoryId = cat.id; render(); });
    if (cat.id === activeCategoryId) activeTabEl = tab;
    tabs.appendChild(tab);
  }
  container.appendChild(makeScrollableStrip(tabs, {
    onScroll: (left) => { addTabsScrollLeft = left; },
  }));
  /* Restore where the user slid the strip to, then make sure the
     active category is visible (e.g. Cake & Snacks on open). */
  requestAnimationFrame(() => {
    if (!tabs.isConnected) return;
    tabs.scrollLeft = addTabsScrollLeft;
    scrollStripTabIntoView(tabs, activeTabEl);
  });

  const grid = makeEl("div", "menu-item-list");
  const items = menu.items.filter((i) => i.categoryId === activeCategoryId);
  if (!items.length) grid.appendChild(makeEl("p", "panel-note", "No items in this category."));
  for (const item of items) {
    const btn = makeEl("button",
      "menu-item-row" + (item.soldOut ? " sold-out" : ""));
    btn.type = "button";
    btn.dataset.itemId = item.id;
    if (item.soldOut) btn.setAttribute("aria-disabled", "true");
    btn.appendChild(renderItemAvatar(item, 48));
    const main = makeEl("span", "menu-item-main");
    const nameRow = makeEl("span", "menu-item-name-row");
    nameRow.appendChild(makeEl("span", "menu-item-name clamp-2", item.name));
    if (item.soldOut) {
      nameRow.appendChild(makeEl("span", "sold-out-pill", "SOLD OUT"));
    }
    main.appendChild(nameRow);
    const hintParts = [];
    if (item.bestSeller) hintParts.push("Best seller");
    if (item.sizes) hintParts.push("Size S/M/L");
    if (item.modifiers && item.modifiers.toppings) hintParts.push("Toppings");
    main.appendChild(makeEl("span", "menu-item-hint",
      hintParts.length ? hintParts.join(" · ") : "Tap to add"));
    btn.appendChild(main);
    btn.appendChild(makeEl("span", "menu-item-price", formatVND(itemDisplayPrice(item))));
    const plusBadge = makeEl("span", "menu-item-plus");
    plusBadge.innerHTML = iconSvg("plus");
    btn.appendChild(plusBadge);
    btn.addEventListener("click", () => {
      if (item.soldOut) {
        showToast(item.name + " is sold out");
        return;
      }
      if (itemNeedsOptions(item)) {
        pendingItem = item;
        pendingOptions = {
          size: item.sizes ? "M" : null,
          toppings: [],
          note: "",
          qty: 1,
          takeaway: ctx.kind === "takeaway",
        };
        ctxSetView(ctx, "options");
        render();
      } else {
        addOrderLine(ctx, {
          lineId: "l" + Date.now().toString(36) + "-" + (++idCounter),
          itemId: item.id, name: item.name, size: null,
          toppings: [], note: "", qty: 1, unitPrice: item.price,
          takeaway: ctx.kind === "takeaway",
        });
        ctxSetView(ctx, "bill");
        render();
      }
    });
    grid.appendChild(btn);
  }
  container.appendChild(grid);
}

function pendingUnitPrice() {
  const item = pendingItem;
  const opts = pendingOptions;
  let price = item.sizes ? item.sizes[opts.size] : item.price;
  for (const name of opts.toppings) {
    const topping = TOPPINGS.find((t) => t.name === name);
    if (topping) price += topping.price;
  }
  return price;
}

function renderOptionsSheet(ctx, container) {
  const item = pendingItem;
  const opts = pendingOptions;

  // Back button lives in the order header (see renderOrderPanel).
  const optionsHead = makeEl("div", "options-head");
  optionsHead.appendChild(renderItemAvatar(item, 56));
  const optionsTitleWrap = makeEl("div", "options-title-wrap");
  const optionsNameRow = makeEl("div", "menu-item-name-row");
  optionsNameRow.appendChild(makeEl("h3", "options-title clamp-2", item.name));
  if (item.soldOut) {
    optionsNameRow.appendChild(makeEl("span", "sold-out-pill", "SOLD OUT"));
  }
  optionsTitleWrap.appendChild(optionsNameRow);
  const optionsHint = [];
  if (item.bestSeller) optionsHint.push("Best seller");
  optionsHint.push(formatVND(itemDisplayPrice(item)));
  optionsTitleWrap.appendChild(
    makeEl("span", "menu-item-hint", optionsHint.join(" · ")));
  optionsHead.appendChild(optionsTitleWrap);
  container.appendChild(optionsHead);

  if (item.sizes) {
    container.appendChild(makeEl("div", "options-label", "Size"));
    const group = makeEl("div", "segmented");
    for (const size of ["S", "M", "L"]) {
      const label = makeEl("label", "segment" + (opts.size === size ? " active" : ""));
      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "opt-size";
      radio.value = size;
      radio.checked = opts.size === size;
      radio.addEventListener("change", () => { opts.size = size; render(); });
      label.appendChild(radio);
      label.appendChild(makeEl("span", "segment-size", size));
      label.appendChild(makeEl("span", "segment-price", formatVND(item.sizes[size])));
      group.appendChild(label);
    }
    container.appendChild(group);
  }

  if (item.modifiers && item.modifiers.toppings) {
    container.appendChild(makeEl("div", "options-label", "Toppings"));
    const group = makeEl("div", "topping-list");
    for (const topping of TOPPINGS) {
      const label = makeEl("label", "topping-row");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.dataset.topping = topping.name;
      box.checked = opts.toppings.includes(topping.name);
      box.addEventListener("change", () => {
        if (box.checked) opts.toppings.push(topping.name);
        else opts.toppings = opts.toppings.filter((n) => n !== topping.name);
        render();
      });
      label.appendChild(box);
      label.appendChild(makeEl("span", null, topping.name));
      label.appendChild(makeEl("span", "topping-price", "+" + formatVND(topping.price)));
      group.appendChild(label);
    }
    container.appendChild(group);
  }

  if (ctx.kind === "table") {
    const taRow = makeEl("div", "ta-toggle-row");
    const taChip = makeEl("button",
      "ta-toggle-chip" + (opts.takeaway ? " active" : ""));
    taChip.type = "button";
    taChip.id = "opt-takeaway";
    taChip.setAttribute("aria-pressed", String(Boolean(opts.takeaway)));
    taChip.innerHTML = iconSvg("bag");
    taChip.appendChild(makeEl("span", null, "Takeaway"));
    taChip.addEventListener("click", () => {
      opts.takeaway = !opts.takeaway;
      render();
    });
    taRow.appendChild(taChip);
    container.appendChild(taRow);
  }

  container.appendChild(makeEl("div", "options-label", "Note"));
  const note = document.createElement("input");
  note.type = "text";
  note.id = "opt-note";
  note.placeholder = "e.g. no straw, extra hot";
  note.value = opts.note;
  note.addEventListener("input", () => { opts.note = note.value; });
  container.appendChild(note);

  const qtyRow = makeEl("div", "options-qty-row");
  qtyRow.appendChild(makeEl("span", "options-label inline", "Quantity"));
  const qtyBox = makeEl("div", "qty-box");
  const minus = iconBtn("qty-btn", "minus", "Decrease quantity");
  minus.id = "opt-qty-minus";
  minus.addEventListener("click", () => { opts.qty = Math.max(1, opts.qty - 1); render(); });
  const qtyValue = makeEl("span", "qty-value", String(opts.qty));
  qtyValue.id = "opt-qty-value";
  const plus = iconBtn("qty-btn", "plus", "Increase quantity");
  plus.id = "opt-qty-plus";
  plus.addEventListener("click", () => { opts.qty += 1; render(); });
  qtyBox.appendChild(minus);
  qtyBox.appendChild(qtyValue);
  qtyBox.appendChild(plus);
  qtyRow.appendChild(qtyBox);
  container.appendChild(qtyRow);

  const addLabel = "Add to order · " + formatVND(pendingUnitPrice() * opts.qty);
  const addBtn = iconBtn("primary-btn options-add", "plus", addLabel);
  addBtn.appendChild(makeEl("span", "options-add-text", addLabel));
  addBtn.id = "opt-add-btn";
  addBtn.addEventListener("click", () => {
    if (item.soldOut) {
      showToast(item.name + " is sold out");
      return;
    }
    addOrderLine(ctx, {
      lineId: "l" + Date.now().toString(36) + "-" + (++idCounter),
      itemId: item.id,
      name: item.name,
      size: opts.size,
      toppings: opts.toppings.map((name) => {
        const topping = TOPPINGS.find((t) => t.name === name);
        return { name, price: topping ? topping.price : 0 };
      }),
      note: opts.note.trim(),
      qty: opts.qty,
      unitPrice: pendingUnitPrice(),
      takeaway: ctx.kind === "takeaway" ? true : Boolean(opts.takeaway),
    });
    pendingItem = null;
    pendingOptions = null;
    ctxSetView(ctx, "bill");
    render();
  });
  container.appendChild(addBtn);
}


/* ---------------- Takeaway panel (counter orders) ---------------- */
function openTakeawayPanel() {
  openPanel("takeaway");
  renderTakeawayPanel(true);
}

function closeTakeawayPanel() {
  const active = takeawayOrderById(activeTakeawayId);
  if (active) pruneEmptyTakeaway(active, true);
  closePanel("takeaway");
  render();
}

function setTakeawayMinimized(next) {
  if (next) minimizePanel("takeaway"); else openPanel("takeaway");
}

function openTakeawayOrder(id) {
  activeTakeawayId = id;
  takeawayView = "bill";
  pendingItem = null;
  pendingOptions = null;
  renderTakeawayPanel(true);
}

function renderTakeawayPanel(force) {
  if (panelStates.takeaway === "closed") return;
  // Never rebuild under the guest-name input while typing.
  if (!force && document.activeElement &&
      document.activeElement.id === "ta-guest-name") return;
  takeawayBody.innerHTML = "";
  const order = takeawayOrderById(activeTakeawayId);
  if (takeawayView !== "list" && !order) takeawayView = "list";

  if (takeawayView === "list" || !order) {
    const newBtn = iconBtn("primary-btn ta-new-btn", "plus", "New takeaway");
    newBtn.id = "ta-new-btn";
    newBtn.appendChild(makeEl("span", null, "New takeaway"));
    newBtn.addEventListener("click", () => {
      const created = createTakeawayOrder();
      openTakeawayOrder(created.id);
      render();
    });
    takeawayBody.appendChild(newBtn);

    if (!takeaway.orders.length) {
      takeawayBody.appendChild(makeEl("p", "panel-note ta-empty",
        "No open takeaway orders."));
      return;
    }
    const list = makeEl("div", "ta-order-list");
    const sorted = [...takeaway.orders].sort(
      (a, b) => new Date(a.openedAt) - new Date(b.openedAt));
    for (const rec of sorted) {
      const row = makeEl("button", "ta-order-row");
      row.type = "button";
      row.dataset.takeawayId = rec.id;
      const main = makeEl("span", "ta-order-main");
      const title = makeEl("span", "ta-order-code");
      title.innerHTML = iconSvg("bag");
      title.appendChild(makeEl("span", null,
        rec.code + (rec.guestName ? " · " + rec.guestName : "")));
      if (String(rec.note || "").trim()) {
        const noteIcon = makeEl("span", "ta-note-icon");
        noteIcon.title = "Order note: " + String(rec.note).trim();
        noteIcon.innerHTML = iconSvg("note");
        title.appendChild(noteIcon);
      }
      main.appendChild(title);
      main.appendChild(makeEl("span", "ta-order-meta",
        formatTime(new Date(rec.openedAt)) + " · " + elapsedMinutes(rec) +
        " min · " + orderItemCount(rec) +
        (orderItemCount(rec) === 1 ? " item" : " items")));
      row.appendChild(main);
      row.appendChild(makeEl("span", "ta-order-total",
        formatVND(orderTotal(rec))));
      const chevron = makeEl("span", "ta-order-chevron");
      chevron.innerHTML = iconSvg("chevronRight");
      row.appendChild(chevron);
      row.setAttribute("aria-label", "Open takeaway " + rec.code +
        (rec.guestName ? " for " + rec.guestName : "") + ", " +
        formatVND(orderTotal(rec)));
      row.addEventListener("click", () => openTakeawayOrder(rec.id));
      list.appendChild(row);
    }
    takeawayBody.appendChild(list);
    return;
  }

  const ctx = takeawayCtx(order);
  // Header: [Back] TA-01 · Takeaway .... [Takeaway pill]
  const head = makeEl("div", "order-head");
  const back = iconBtn("back-btn", "arrowLeft",
    takeawayView === "bill" ? "Back to takeaway list"
      : takeawayView === "add" ? "Back to bill" : "Back to menu");
  back.addEventListener("click", () => {
    if (takeawayView === "options") {
      takeawayView = "add";
      pendingItem = null;
      pendingOptions = null;
    } else if (takeawayView === "add") {
      takeawayView = "bill";
    } else {
      pruneEmptyTakeaway(order, true);
      activeTakeawayId = null;
      takeawayView = "list";
    }
    render();
  });
  head.appendChild(back);
  const title = makeEl("div", "order-title");
  const heading = makeEl("h2", "ta-heading");
  heading.innerHTML = iconSvg("bag");
  heading.appendChild(makeEl("span", null, order.code + " · Takeaway"));
  title.appendChild(heading);
  head.appendChild(title);
  head.appendChild(makeEl("span", "order-status takeaway", "Takeaway"));
  takeawayBody.appendChild(head);

  if (takeawayView === "add") { renderAddItems(ctx, takeawayBody); return; }
  if (takeawayView === "options" && pendingItem) {
    renderOptionsSheet(ctx, takeawayBody);
    return;
  }

  const guestRow = makeEl("label", "ta-guest-row");
  guestRow.appendChild(makeEl("span", null, "Guest name"));
  const guestInput = document.createElement("input");
  guestInput.type = "text";
  guestInput.id = "ta-guest-name";
  guestInput.placeholder = "Optional";
  guestInput.autocomplete = "off";
  guestInput.value = order.guestName || "";
  guestInput.addEventListener("input", () => {
    order.guestName = guestInput.value.trim();
    saveTakeaway();
  });
  guestInput.addEventListener("change", () => render());
  guestRow.appendChild(guestInput);
  takeawayBody.appendChild(guestRow);

  takeawayBody.appendChild(makeEl("p", "panel-note order-opened ta-opened",
    "Opened " + formatTime(new Date(order.openedAt)) + " · " +
    elapsedMinutes(order) + " min"));

  if (!order.items.length) {
    takeawayBody.appendChild(makeEl("p", "panel-note", "No items yet."));
  } else {
    takeawayBody.appendChild(renderReceipt(ctx, order, false));
  }
  takeawayBody.appendChild(renderOrderNoteRow(ctx, order));

  const actions = makeEl("div", "order-actions");
  const addBtn = iconBtn("primary-btn action-center", "plus", "Add items");
  addBtn.id = "ta-add-items-btn";
  addBtn.addEventListener("click", () => { takeawayView = "add"; render(); });
  actions.appendChild(addBtn);
  if (order.items.length) {
    const closeBtn = iconBtn("primary-btn action-left", "receiptCheck", "Close bill");
    closeBtn.id = "ta-close-bill-btn";
    closeBtn.addEventListener("click", () => {
      if (!window.confirm("Close bill for takeaway " + order.code + " — " +
          formatVND(orderTotal(order)) + "? Payment completed.")) return;
      const closedAt = new Date().toISOString();
      recordSaleRecord({
        id: "sale-" + order.id + "-" + new Date(closedAt).getTime(),
        tableId: "",
        tableName: "Takeaway " + order.code,
        group: "Takeaway",
        type: "takeaway",
        lines: order.items,
        total: orderTotal(order),
        openedAt: order.openedAt,
        openedBy: order.openedBy || null,
        closedAt,
        closedBy: currentOperator(),
        note: String(order.note || "").trim(),
      });
      takeaway.orders = takeaway.orders.filter((o) => o.id !== order.id);
      saveTakeaway();
      activeTakeawayId = null;
      takeawayView = "list";
      showToast("Takeaway " + order.code + " closed — " +
        formatVND(orderTotal(order)));
      render();
    });
    actions.appendChild(closeBtn);
  }
  const cancelBtn = iconBtn("danger-btn action-right", "xCircle", "Cancel order");
  cancelBtn.id = "ta-cancel-order-btn";
  cancelBtn.addEventListener("click", () => {
    if (!window.confirm("Cancel takeaway " + order.code + " without payment?")) return;
    takeaway.orders = takeaway.orders.filter((o) => o.id !== order.id);
    saveTakeaway();
    activeTakeawayId = null;
    takeawayView = "list";
    render();
  });
  actions.appendChild(cancelBtn);
  takeawayBody.appendChild(actions);
}

/* ---------------- Notes panel: feedback + handover ---------------- */
function openNotesPanel() {
  openPanel("notes");
  renderNotesPanel(true);
}

function closeNotesPanel() {
  closePanel("notes");
  render();
}

function setNotesMinimized(next) {
  if (next) minimizePanel("notes"); else openPanel("notes");
}

function noteTimeLabel(iso) {
  const date = new Date(iso);
  const today = dateKey(new Date());
  const yesterday = dateKey(addDays(new Date(), -1));
  const key = dateKey(date);
  if (key === today) return "Today " + formatTime(date);
  if (key === yesterday) return "Yesterday " + formatTime(date);
  return formatDateTime(date);
}

function renderNotesPanel(force) {
  if (panelStates.notes === "closed") return;
  // Never rebuild under a notes textarea while typing.
  const activeId = document.activeElement && document.activeElement.id;
  if (!force && (activeId === "feedback-text" || activeId === "handover-text")) return;
  notesBody.innerHTML = "";

  const tabs = makeEl("div", "staff-tabs notes-tabs");
  for (const [key, label] of [["feedback", "Feedback"], ["handover", "Handover"]]) {
    const btn = makeEl("button", "staff-tab" + (notesTab === key ? " active" : ""), label);
    btn.type = "button";
    btn.dataset.notesTab = key;
    btn.setAttribute("aria-pressed", String(notesTab === key));
    btn.addEventListener("click", () => { notesTab = key; renderNotesPanel(true); });
    tabs.appendChild(btn);
  }
  notesBody.appendChild(tabs);

  if (notesTab === "handover") renderHandoverTab();
  else renderFeedbackTab();
}

function renderFeedbackTab() {
  const manager = isManager();
  const me = loggedInUser();

  /* ---- Submit form (all staff) ---- */
  const form = makeEl("div", "notes-form");
  form.appendChild(makeEl("h3", "notes-form-title", "Share feedback"));
  const chips = makeEl("div", "notes-chips");
  for (const category of FEEDBACK_CATEGORIES) {
    const chip = makeEl("button",
      "notes-chip" + (feedbackCategory === category ? " active" : ""), category);
    chip.type = "button";
    chip.dataset.feedbackCategory = category;
    chip.setAttribute("aria-pressed", String(feedbackCategory === category));
    chip.addEventListener("click", () => {
      feedbackCategory = category;
      renderNotesPanel(true);
    });
    chips.appendChild(chip);
  }
  form.appendChild(chips);

  const text = document.createElement("textarea");
  text.id = "feedback-text";
  text.className = "notes-textarea";
  text.rows = 3;
  text.placeholder = "Your idea or feedback for the cafe…";
  text.setAttribute("aria-label", "Feedback text");
  text.value = feedbackDraft;
  text.addEventListener("input", () => { feedbackDraft = text.value; });
  form.appendChild(text);

  const anonRow = makeEl("div", "notes-anon-row");
  const anonChip = makeEl("button",
    "notes-chip notes-anon-chip" + (feedbackAnonymous ? " active" : ""));
  anonChip.type = "button";
  anonChip.id = "feedback-anonymous";
  anonChip.setAttribute("aria-pressed", String(feedbackAnonymous));
  anonChip.innerHTML = iconSvg(feedbackAnonymous ? "check" : "eye");
  anonChip.appendChild(makeEl("span", null, "Anonymous"));
  anonChip.addEventListener("click", () => {
    feedbackAnonymous = !feedbackAnonymous;
    renderNotesPanel(true);
  });
  anonRow.appendChild(anonChip);
  form.appendChild(anonRow);

  const sendBtn = iconBtn("primary-btn notes-primary-btn", "send", "Send feedback");
  sendBtn.id = "feedback-send-btn";
  sendBtn.appendChild(makeEl("span", null, "Send feedback"));
  sendBtn.addEventListener("click", () => {
    const body = feedbackDraft.trim();
    if (!body) {
      showToast("Write your feedback first");
      text.focus();
      return;
    }
    notes.feedback.push({
      id: "fb-" + Date.now().toString(36) + "-" + (++idCounter),
      category: feedbackCategory,
      text: body,
      author: feedbackAnonymous ? null : currentOperator(),
      createdAt: new Date().toISOString(),
      status: "new",
    });
    feedbackDraft = "";
    saveNotes();
    showToast("Feedback sent — thank you!");
    render();
    renderNotesPanel(true);
  });
  form.appendChild(sendBtn);
  notesBody.appendChild(form);

  /* ---- List: manager sees all, staff only their own named ones ---- */
  const heading = makeEl("h3", "notes-list-title",
    manager ? "All feedback" : "Your submissions");
  notesBody.appendChild(heading);

  if (manager) {
    const filters = makeEl("div", "notes-chips notes-filter-chips");
    for (const [key, label] of [["all", "All"], ["new", "New"], ["read", "Read"], ["done", "Done"]]) {
      const chip = makeEl("button",
        "notes-chip" + (feedbackFilter === key ? " active" : ""), label);
      chip.type = "button";
      chip.dataset.feedbackFilter = key;
      chip.setAttribute("aria-pressed", String(feedbackFilter === key));
      chip.addEventListener("click", () => {
        feedbackFilter = key;
        renderNotesPanel(true);
      });
      filters.appendChild(chip);
    }
    notesBody.appendChild(filters);
  }

  let visible = [...notes.feedback]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (manager) {
    if (feedbackFilter !== "all") {
      visible = visible.filter((f) => f.status === feedbackFilter);
    }
  } else {
    visible = visible.filter((f) => f.author && me && f.author.id === me.id);
  }

  if (!visible.length) {
    notesBody.appendChild(makeEl("p", "panel-note notes-empty",
      manager ? "No feedback here yet."
        : "Nothing yet — feedback you send with your name will show up here."));
    return;
  }

  const list = makeEl("div", "notes-list");
  for (const entry of visible) {
    const card = makeEl("div", "note-card feedback-card status-" + entry.status);
    card.dataset.feedbackId = entry.id;
    const head = makeEl("div", "note-card-head");
    head.appendChild(makeEl("span", "note-category-pill", entry.category));
    head.appendChild(makeEl("span", "note-status-pill " + entry.status,
      entry.status.charAt(0).toUpperCase() + entry.status.slice(1)));
    head.appendChild(makeEl("span", "note-card-meta",
      (entry.author ? entry.author.name : "Anonymous") + " · " +
      noteTimeLabel(entry.createdAt)));
    card.appendChild(head);
    card.appendChild(makeEl("p", "note-card-text", entry.text));
    if (manager) {
      const actions = makeEl("div", "note-card-actions");
      if (entry.status === "new") {
        const readBtn = iconBtn("small-btn", "eye", "Mark as read");
        readBtn.dataset.feedbackRead = entry.id;
        readBtn.addEventListener("click", () => {
          entry.status = "read";
          saveNotes();
          render();
          renderNotesPanel(true);
        });
        actions.appendChild(readBtn);
      }
      if (entry.status !== "done") {
        const doneBtn = iconBtn("small-btn", "check", "Mark as done");
        doneBtn.dataset.feedbackDone = entry.id;
        doneBtn.addEventListener("click", () => {
          entry.status = "done";
          saveNotes();
          render();
          renderNotesPanel(true);
        });
        actions.appendChild(doneBtn);
      }
      const delBtn = iconBtn("danger-btn small-btn", "trash", "Delete feedback");
      delBtn.dataset.feedbackDelete = entry.id;
      delBtn.addEventListener("click", () => {
        if (!window.confirm("Delete this feedback?")) return;
        notes.feedback = notes.feedback.filter((f) => f.id !== entry.id);
        saveNotes();
        render();
        renderNotesPanel(true);
      });
      actions.appendChild(delBtn);
      card.appendChild(actions);
    }
    list.appendChild(card);
  }
  notesBody.appendChild(list);
}

function renderHandoverTab() {
  const me = loggedInUser();
  const manager = isManager();

  /* ---- Add form (all staff) ---- */
  const form = makeEl("div", "notes-form");
  form.appendChild(makeEl("h3", "notes-form-title", "Leave a handover note"));
  const text = document.createElement("textarea");
  text.id = "handover-text";
  text.className = "notes-textarea";
  text.rows = 3;
  text.placeholder = "For the next shift — stock, equipment, guests to watch…";
  text.setAttribute("aria-label", "Handover note text");
  text.value = handoverDraft;
  text.addEventListener("input", () => { handoverDraft = text.value; });
  form.appendChild(text);

  const addBtn = iconBtn("primary-btn notes-primary-btn", "plus", "Add handover note");
  addBtn.id = "handover-add-btn";
  addBtn.appendChild(makeEl("span", null, "Add note"));
  addBtn.addEventListener("click", () => {
    const body = handoverDraft.trim();
    if (!body) {
      showToast("Write the handover note first");
      text.focus();
      return;
    }
    const shift = shiftForTime(new Date());
    notes.handover.push({
      id: "ho-" + Date.now().toString(36) + "-" + (++idCounter),
      text: body,
      author: currentOperator(),
      shiftName: shift ? shift.name : "Off-shift",
      createdAt: new Date().toISOString(),
      ackedBy: [],
      done: false,
    });
    handoverDraft = "";
    saveNotes();
    showToast("Handover note added");
    render();
    renderNotesPanel(true);
  });
  form.appendChild(addBtn);
  notesBody.appendChild(form);

  /* ---- Grouped list: Today / Yesterday / Earlier ---- */
  const sorted = [...notes.handover]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  if (!sorted.length) {
    notesBody.appendChild(makeEl("p", "panel-note notes-empty",
      "No handover notes yet."));
    return;
  }
  const todayKey = dateKey(new Date());
  const yesterdayKey = dateKey(addDays(new Date(), -1));
  const groups = [
    ["Today", sorted.filter((n) => dateKey(new Date(n.createdAt)) === todayKey)],
    ["Yesterday", sorted.filter((n) => dateKey(new Date(n.createdAt)) === yesterdayKey)],
    ["Earlier", sorted.filter((n) => {
      const key = dateKey(new Date(n.createdAt));
      return key !== todayKey && key !== yesterdayKey;
    })],
  ];

  for (const [label, entries] of groups) {
    if (!entries.length) continue;
    notesBody.appendChild(makeEl("h3", "notes-list-title", label));
    const list = makeEl("div", "notes-list");
    for (const entry of entries) {
      const mine = Boolean(entry.author && me && entry.author.id === me.id);
      const canManage = manager || mine;
      const ackedByMe = Boolean(me && entry.ackedBy.some((a) => a.id === me.id));
      const card = makeEl("div",
        "note-card handover-card" + (entry.done ? " done" : ""));
      card.dataset.handoverId = entry.id;
      card.appendChild(makeEl("p", "note-card-text", entry.text));
      const metaParts = [
        entry.author ? entry.author.name : "Unknown",
        entry.shiftName,
        formatTime(new Date(entry.createdAt)),
      ];
      if (entry.ackedBy.length) {
        metaParts.push(entry.ackedBy.length === 1
          ? "Acked by " + entry.ackedBy[0].name
          : "Acked by " + entry.ackedBy.length + " people");
      }
      if (entry.done) metaParts.push("Done");
      card.appendChild(makeEl("p", "note-card-meta-line", metaParts.join(" · ")));

      const actions = makeEl("div", "note-card-actions");
      const ackBtn = makeEl("button",
        "notes-ack-btn" + (ackedByMe ? " acked" : ""));
      ackBtn.type = "button";
      ackBtn.dataset.handoverAck = entry.id;
      ackBtn.disabled = ackedByMe || !me;
      ackBtn.setAttribute("aria-label",
        ackedByMe ? "Acknowledged" : "Acknowledge handover note");
      ackBtn.innerHTML = iconSvg("check");
      ackBtn.appendChild(makeEl("span", null, ackedByMe ? "Acked" : "Ack"));
      ackBtn.addEventListener("click", () => {
        if (!me || entry.ackedBy.some((a) => a.id === me.id)) return;
        entry.ackedBy.push({
          id: me.id, name: me.name, at: new Date().toISOString(),
        });
        saveNotes();
        render();
        renderNotesPanel(true);
      });
      actions.appendChild(ackBtn);
      if (canManage) {
        const doneBtn = iconBtn("small-btn", entry.done ? "undo" : "check",
          entry.done ? "Reopen note" : "Mark as done");
        doneBtn.dataset.handoverDone = entry.id;
        doneBtn.addEventListener("click", () => {
          entry.done = !entry.done;
          saveNotes();
          render();
          renderNotesPanel(true);
        });
        actions.appendChild(doneBtn);
        const delBtn = iconBtn("danger-btn small-btn", "trash",
          "Delete handover note");
        delBtn.dataset.handoverDelete = entry.id;
        delBtn.addEventListener("click", () => {
          if (!window.confirm("Delete this handover note?")) return;
          notes.handover = notes.handover.filter((n) => n.id !== entry.id);
          saveNotes();
          render();
          renderNotesPanel(true);
        });
        actions.appendChild(delBtn);
      }
      card.appendChild(actions);
      list.appendChild(card);
    }
    notesBody.appendChild(list);
  }
}

/* ---------------- Menu manager ----------------
   Category tabs filter the item list (All = grouped sections).
   Add/edit opens a dialog over the Menu dialog; category CRUD lives
   in its own small dialog behind the pencil at the end of the tabs. */
function openMenuManager() {
  openPanel("menu");
  renderMenuManager();
  menuDialog.scrollTop = 0;
}

function closeMenuManager() {
  closeMenuItemDialog();
  closeMenuCategoriesDialog();
  closePanel("menu");
  render();
}

function menuCategoryItemCount(categoryId) {
  return menu.items.filter((i) => i.categoryId === categoryId).length;
}

function renderMenuManager() {
  const prevScroll = menuDialog.scrollTop;
  const prevTabs = menuManagerBody.querySelector(".menu-manager-tabs");
  const prevTabsScroll = prevTabs ? prevTabs.scrollLeft : 0;
  if (menuManagerTab !== "all" &&
      !menu.categories.some((c) => c.id === menuManagerTab)) {
    menuManagerTab = "all";
  }
  menuManagerBody.innerHTML = "";
  const manager = isManager();
  if (!manager) {
    menuManagerBody.appendChild(makeEl("p", "panel-note readonly-note",
      "View only — managers can change prices and menu items."));
  }

  /* Category tabs: All + one tab per category with an item count.
     Horizontal scroll strip; the pencil at the end (Manager) opens
     category management. */
  const tabsWrap = makeEl("div", "menu-manager-tabs-wrap");
  const tabs = makeEl("div", "menu-manager-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Menu categories");
  const tabDefs = [{ id: "all", name: "All", count: menu.items.length }]
    .concat(menu.categories.map((cat) => ({
      id: cat.id, name: cat.name, count: menuCategoryItemCount(cat.id),
    })));
  let activeTabEl = null;
  for (const def of tabDefs) {
    const tab = makeEl("button",
      "menu-manager-tab" + (def.id === menuManagerTab ? " active" : ""));
    tab.type = "button";
    tab.dataset.menuTab = def.id;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(def.id === menuManagerTab));
    tab.appendChild(makeEl("span", "menu-manager-tab-name", def.name));
    tab.appendChild(makeEl("span", "menu-tab-count", String(def.count)));
    tab.addEventListener("click", () => {
      menuManagerTab = def.id;
      renderMenuManager();
      menuDialog.scrollTop = 0;
    });
    if (def.id === menuManagerTab) activeTabEl = tab;
    tabs.appendChild(tab);
  }
  tabsWrap.appendChild(makeScrollableStrip(tabs));
  if (manager) {
    const editCats = iconBtn("menu-categories-btn", "pencil", "Edit categories");
    editCats.id = "menu-categories-btn";
    editCats.addEventListener("click", openMenuCategoriesDialog);
    tabsWrap.appendChild(editCats);
  }
  menuManagerBody.appendChild(tabsWrap);

  if (manager) {
    const addItemBtn = makeEl("button", "icon-btn primary-btn menu-add-item-btn");
    addItemBtn.type = "button";
    addItemBtn.id = "menu-add-item-btn";
    addItemBtn.innerHTML = iconSvg("plus");
    addItemBtn.appendChild(makeEl("span", null, "Add item"));
    addItemBtn.addEventListener("click", () => {
      if (!menu.categories.length) {
        showToast("Add a category first");
        return;
      }
      const categoryId = menuManagerTab !== "all"
        ? menuManagerTab : menu.categories[0].id;
      openMenuItemDialog(null, categoryId);
    });
    menuManagerBody.appendChild(addItemBtn);
  }

  const visibleCats = menuManagerTab === "all"
    ? menu.categories
    : menu.categories.filter((c) => c.id === menuManagerTab);
  if (!menu.categories.length) {
    menuManagerBody.appendChild(makeEl("p", "panel-note",
      manager ? "No categories yet — use the pencil to add one."
        : "No menu categories yet."));
  }
  for (const cat of visibleCats) {
    const section = makeEl("div", "menu-cat");
    section.dataset.categoryId = cat.id;
    if (menuManagerTab === "all") {
      const head = makeEl("div", "menu-cat-head");
      head.appendChild(makeEl("h3", null, cat.name));
      head.appendChild(makeEl("span", "menu-cat-count",
        menuCategoryItemCount(cat.id) + " items"));
      section.appendChild(head);
    }
    const items = menu.items.filter((i) => i.categoryId === cat.id);
    if (!items.length) section.appendChild(makeEl("p", "panel-note", "No items."));
    for (const item of items) {
      const row = makeEl("div",
        "menu-manager-item" + (item.soldOut ? " sold-out" : "") +
        (manager ? " editable" : ""));
      row.dataset.itemId = item.id;
      row.appendChild(renderItemAvatar(item, 40));
      const info = makeEl("div", "menu-manager-info");
      const nameRow = makeEl("span", "menu-item-name-row");
      nameRow.appendChild(makeEl("span", "menu-manager-name clamp-2", item.name));
      if (item.soldOut) {
        nameRow.appendChild(makeEl("span", "sold-out-pill", "SOLD OUT"));
      }
      info.appendChild(nameRow);
      const metaParts = [];
      if (item.sizes) metaParts.push("Size S/M/L");
      if (item.bestSeller) metaParts.push("Best seller");
      if (item.modifiers && item.modifiers.toppings) metaParts.push("Toppings");
      if (metaParts.length) {
        info.appendChild(makeEl("span", "menu-manager-meta", metaParts.join(" · ")));
      }
      row.appendChild(info);
      const priceEl = makeEl("span", "menu-manager-price",
        formatVND(itemDisplayPrice(item)));
      if (item.sizes) priceEl.title = "Size M price";
      row.appendChild(priceEl);
      if (manager) {
        const edit = iconBtn("small-btn", "pencil", "Edit " + item.name);
        edit.dataset.editItem = item.id;
        edit.addEventListener("click", (e) => {
          e.stopPropagation();
          openMenuItemDialog(item.id);
        });
        row.appendChild(edit);
        row.title = "Edit " + item.name;
        row.setAttribute("role", "button");
        row.tabIndex = 0;
        row.addEventListener("click", (e) => {
          if (e.target.closest("button")) return;
          openMenuItemDialog(item.id);
        });
        row.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openMenuItemDialog(item.id);
          }
        });
      }
      section.appendChild(row);
    }
    menuManagerBody.appendChild(section);
  }

  /* Returning from the edit dialog (or any re-render) keeps the same
     tab, tab-strip scroll and list scroll position; the active tab
     is scrolled into view if it would be cut off. Deferred a frame
     so the strip has its real width (dialog may just have opened). */
  requestAnimationFrame(() => {
    if (!tabs.isConnected) return;
    tabs.scrollLeft = prevTabsScroll;
    scrollStripTabIntoView(tabs, activeTabEl);
  });
  menuDialog.scrollTop = prevScroll;
}

/* ----- Add / edit item dialog (over the Menu dialog) ----- */
function openMenuItemDialog(itemId, categoryId) {
  if (!requireManager()) return;
  menuItemDialog = { itemId: itemId || null, categoryId: categoryId || null };
  menuEditModal.hidden = false;
  document.body.classList.add("menu-subdialog-open");
  renderMenuItemDialog();
}

function closeMenuItemDialog() {
  if (!menuItemDialog && menuEditModal.hidden) return;
  menuItemDialog = null;
  menuEditModal.hidden = true;
  menuEditBody.innerHTML = "";
  if (!menuCategoriesDialogOpen) {
    document.body.classList.remove("menu-subdialog-open");
  }
}

function renderMenuItemDialog() {
  if (!menuItemDialog) return;
  let editing = menuItemDialog.itemId
    ? menu.items.find((i) => i.id === menuItemDialog.itemId) : null;
  if (menuItemDialog.itemId && !editing) { closeMenuItemDialog(); return; }
  menuEditTitle.textContent = editing ? "Edit item" : "Add item";
  menuEditDialog.setAttribute("aria-label", editing ? "Edit menu item" : "Add menu item");
  menuEditBody.innerHTML = "";
  const form = makeEl("div", "menu-form menu-edit-form");

  function field(labelText, input) {
    const wrap = makeEl("label", "menu-field");
    wrap.appendChild(makeEl("span", null, labelText));
    wrap.appendChild(input);
    form.appendChild(wrap);
    return input;
  }
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.id = "menu-item-name";
  nameInput.value = editing ? editing.name : "";
  field("Name", nameInput);

  const catSelect = document.createElement("select");
  catSelect.id = "menu-item-category";
  for (const cat of menu.categories) {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = cat.name;
    const selectedId = editing ? editing.categoryId : menuItemDialog.categoryId;
    if (selectedId === cat.id) opt.selected = true;
    catSelect.appendChild(opt);
  }
  field("Category", catSelect);

  /* Avatar editor: photo upload (center-cropped to a circle), preset
     picker, remove photo, plus Sold out / Best seller toggles. State
     lives in this closure until Save, so typing in other fields is
     never lost by preview updates. */
  let formAvatar = editing && validAvatar(editing.avatar)
    ? JSON.parse(JSON.stringify(editing.avatar)) : null;
  let formSoldOut = Boolean(editing && editing.soldOut);
  let formBestSeller = Boolean(editing && editing.bestSeller);

  const avatarField = makeEl("div", "menu-field avatar-field");
  avatarField.appendChild(makeEl("span", null, "Avatar"));
  const avatarEditor = makeEl("div", "avatar-editor");
  const avatarPreview = makeEl("div", "avatar-preview");
  avatarPreview.id = "menu-item-avatar-preview";
  avatarEditor.appendChild(avatarPreview);
  const avatarControls = makeEl("div", "avatar-controls");
  const avatarBtnRow = makeEl("div", "avatar-btn-row");
  const uploadBtn = makeEl("button", "avatar-upload-btn");
  uploadBtn.type = "button";
  uploadBtn.id = "menu-item-avatar-upload";
  uploadBtn.innerHTML = iconSvg("upload");
  uploadBtn.appendChild(makeEl("span", null, "Upload photo"));
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.id = "menu-item-avatar-file";
  fileInput.hidden = true;
  uploadBtn.addEventListener("click", () => fileInput.click());
  const removePhotoBtn = makeEl("button", "avatar-remove-btn", "Remove photo");
  removePhotoBtn.type = "button";
  removePhotoBtn.id = "menu-item-avatar-remove";
  avatarBtnRow.appendChild(uploadBtn);
  avatarBtnRow.appendChild(removePhotoBtn);
  avatarBtnRow.appendChild(fileInput);
  avatarControls.appendChild(avatarBtnRow);
  const presetRow = makeEl("div", "preset-row");
  const presetBtns = {};
  for (const [presetId, preset] of Object.entries(AVATAR_PRESETS)) {
    const presetBtn = makeEl("button", "preset-btn");
    presetBtn.type = "button";
    presetBtn.dataset.presetId = presetId;
    presetBtn.title = preset.label;
    presetBtn.setAttribute("aria-label", "Avatar: " + preset.label);
    presetBtn.appendChild(renderItemAvatar(
      { avatar: { type: "preset", id: presetId } }, 36));
    presetBtn.addEventListener("click", () => {
      formAvatar = { type: "preset", id: presetId };
      refreshAvatarEditor();
    });
    presetBtns[presetId] = presetBtn;
    presetRow.appendChild(presetBtn);
  }
  avatarControls.appendChild(presetRow);
  avatarControls.appendChild(makeEl("span", "avatar-note",
    "Photo is center-cropped to a circle."));
  avatarEditor.appendChild(avatarControls);
  avatarField.appendChild(avatarEditor);
  form.appendChild(avatarField);

  const flagRow = makeEl("div", "menu-flag-row");
  const soldOutChip = makeEl("button", "toggle-chip", "Sold out");
  soldOutChip.type = "button";
  soldOutChip.id = "menu-item-sold-out";
  const bestSellerChip = makeEl("button", "toggle-chip", "Best seller");
  bestSellerChip.type = "button";
  bestSellerChip.id = "menu-item-best-seller";
  soldOutChip.addEventListener("click", () => {
    formSoldOut = !formSoldOut;
    refreshAvatarEditor();
  });
  bestSellerChip.addEventListener("click", () => {
    formBestSeller = !formBestSeller;
    refreshAvatarEditor();
  });
  flagRow.appendChild(soldOutChip);
  flagRow.appendChild(bestSellerChip);
  form.appendChild(flagRow);

  function refreshAvatarEditor() {
    avatarPreview.innerHTML = "";
    avatarPreview.appendChild(renderItemAvatar({
      name: nameInput.value,
      categoryId: catSelect.value,
      avatar: formAvatar,
      soldOut: formSoldOut,
      bestSeller: formBestSeller,
    }, 72));
    for (const [presetId, presetBtn] of Object.entries(presetBtns)) {
      const selected = Boolean(formAvatar &&
        formAvatar.type === "preset" && formAvatar.id === presetId);
      presetBtn.classList.toggle("selected", selected);
      presetBtn.setAttribute("aria-pressed", String(selected));
    }
    const selectedBtn = formAvatar && formAvatar.type === "preset"
      ? presetBtns[formAvatar.id] : null;
    if (selectedBtn && typeof requestAnimationFrame === "function") {
      // Keep the selected preset visible in the scrollable row.
      requestAnimationFrame(() => {
        presetRow.scrollLeft = selectedBtn.offsetLeft - presetRow.offsetLeft -
          presetRow.clientWidth / 2 + selectedBtn.clientWidth / 2;
      });
    }
    removePhotoBtn.disabled = !(formAvatar && formAvatar.type === "photo");
    soldOutChip.classList.toggle("active", formSoldOut);
    soldOutChip.setAttribute("aria-pressed", String(formSoldOut));
    bestSellerChip.classList.toggle("active", formBestSeller);
    bestSellerChip.setAttribute("aria-pressed", String(formBestSeller));
  }
  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    processAvatarPhoto(file).then((dataUrl) => {
      formAvatar = { type: "photo", dataUrl };
      refreshAvatarEditor();
    }).catch(() => showToast("Could not read that photo"));
  });
  removePhotoBtn.addEventListener("click", () => {
    const cat = menu.categories.find((c) => c.id === catSelect.value);
    formAvatar = {
      type: "preset",
      id: presetForItem(nameInput.value, cat ? cat.name : ""),
    };
    refreshAvatarEditor();
  });
  catSelect.addEventListener("change", () => {
    if (!formAvatar) refreshAvatarEditor();
  });
  refreshAvatarEditor();

  const priceInput = document.createElement("input");
  priceInput.type = "number";
  priceInput.id = "menu-item-price";
  priceInput.min = "0";
  priceInput.step = "1000";
  priceInput.value = editing ? editing.price : "";
  field("Base price (VND)", priceInput);

  const sizesToggleWrap = makeEl("label", "menu-check");
  const sizesToggle = document.createElement("input");
  sizesToggle.type = "checkbox";
  sizesToggle.id = "menu-item-has-sizes";
  sizesToggle.checked = Boolean(editing && editing.sizes);
  sizesToggleWrap.appendChild(sizesToggle);
  sizesToggleWrap.appendChild(makeEl("span", null, "Has S / M / L sizes"));
  form.appendChild(sizesToggleWrap);

  const sizeInputs = {};
  const sizesRow = makeEl("div", "menu-sizes-row");
  for (const size of ["S", "M", "L"]) {
    const wrap = makeEl("label", "menu-field");
    wrap.appendChild(makeEl("span", null, "Size " + size));
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.step = "1000";
    input.id = "menu-item-size-" + size.toLowerCase();
    input.value = editing && editing.sizes ? editing.sizes[size] : "";
    input.disabled = !sizesToggle.checked;
    wrap.appendChild(input);
    sizesRow.appendChild(wrap);
    sizeInputs[size] = input;
  }
  form.appendChild(sizesRow);
  sizesToggle.addEventListener("change", () => {
    for (const size of ["S", "M", "L"]) sizeInputs[size].disabled = !sizesToggle.checked;
  });

  const modChecks = {};
  const modsRow = makeEl("div", "menu-mods-row");
  for (const [key, label] of [["toppings", "Toppings"]]) {
    const wrap = makeEl("label", "menu-check");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "menu-item-mod-" + key;
    box.checked = Boolean(editing && editing.modifiers[key]);
    wrap.appendChild(box);
    wrap.appendChild(makeEl("span", null, label));
    modsRow.appendChild(wrap);
    modChecks[key] = box;
  }
  form.appendChild(modsRow);

  /* Save is the centered primary; Delete left, Cancel right. */
  const formActions = makeEl("div", "order-actions menu-edit-actions");
  if (editing) {
    const deleteBtn = iconBtn("danger-btn action-left", "trash", "Delete item");
    deleteBtn.id = "menu-item-delete";
    deleteBtn.addEventListener("click", () => {
      if (!requireManager()) return;
      if (!window.confirm("Delete “" + editing.name + "” from the menu?")) return;
      menu.items = menu.items.filter((i) => i.id !== editing.id);
      saveMenu();
      closeMenuItemDialog();
      renderMenuManager();
      render();
      showToast("Item deleted");
    });
    formActions.appendChild(deleteBtn);
  }
  const saveBtn = makeEl("button", "icon-btn primary-btn action-center menu-save-btn");
  saveBtn.type = "button";
  saveBtn.id = "menu-item-save";
  saveBtn.innerHTML = iconSvg(editing ? "check" : "plus");
  saveBtn.appendChild(makeEl("span", null, editing ? "Save item" : "Add item"));
  saveBtn.addEventListener("click", () => {
    if (!requireManager()) return;
    const name = nameInput.value.trim();
    const price = Math.round(Number(priceInput.value));
    if (!name) { window.alert("Item name is required."); return; }
    if (!Number.isFinite(price) || price < 0) { window.alert("Enter a valid base price."); return; }
    let sizes = null;
    if (sizesToggle.checked) {
      sizes = {};
      for (const size of ["S", "M", "L"]) {
        const value = Math.round(Number(sizeInputs[size].value));
        if (!Number.isFinite(value) || value < 0) {
          window.alert("Enter a valid price for size " + size + ".");
          return;
        }
        sizes[size] = value;
      }
    }
    const data = {
      name,
      categoryId: catSelect.value,
      price,
      sizes,
      modifiers: {
        toppings: modChecks.toppings.checked,
      },
      avatar: formAvatar ? JSON.parse(JSON.stringify(formAvatar)) : null,
      soldOut: formSoldOut,
      bestSeller: formBestSeller,
    };
    const wasEditing = Boolean(editing);
    const menuSnapshot = JSON.stringify(menu);
    if (editing) Object.assign(editing, data);
    else menu.items.push({ id: "m-" + Date.now().toString(36) + "-" + (++idCounter), ...data });
    if (!saveMenu()) {
      // Quota (usually a photo avatar): revert the whole menu change
      // and keep the dialog open with the typed form intact.
      menu = JSON.parse(menuSnapshot);
      if (wasEditing) {
        editing = menu.items.find((i) => i.id === menuItemDialog.itemId) || null;
      }
      showToast("Could not save — photo may be too large for local storage");
      return;
    }
    closeMenuItemDialog();
    renderMenuManager();
    render();
    showToast(wasEditing ? "Item saved" : "Item added");
  });
  formActions.appendChild(saveBtn);
  const cancelBtn = iconBtn("action-right", "x", "Cancel");
  cancelBtn.id = "menu-item-cancel";
  cancelBtn.addEventListener("click", closeMenuItemDialog);
  formActions.appendChild(cancelBtn);
  form.appendChild(formActions);
  menuEditBody.appendChild(form);
  menuEditDialog.scrollTop = 0;
  if (viewportClass() !== "phone") {
    // Desktop/tablet: ready to type. Phone: don't pop the keyboard.
    nameInput.focus();
    nameInput.select();
  }
}

/* ----- Category management dialog (over the Menu dialog) ----- */
function openMenuCategoriesDialog() {
  if (!requireManager()) return;
  menuCategoriesDialogOpen = true;
  menuCategoriesModal.hidden = false;
  document.body.classList.add("menu-subdialog-open");
  renderMenuCategoriesDialog();
}

function closeMenuCategoriesDialog() {
  if (!menuCategoriesDialogOpen && menuCategoriesModal.hidden) return;
  menuCategoriesDialogOpen = false;
  menuCategoriesModal.hidden = true;
  menuCategoriesBody.innerHTML = "";
  if (!menuItemDialog) document.body.classList.remove("menu-subdialog-open");
}

function renderMenuCategoriesDialog() {
  if (!menuCategoriesDialogOpen) return;
  menuCategoriesBody.innerHTML = "";
  const list = makeEl("div", "menu-categories-list");
  if (!menu.categories.length) {
    list.appendChild(makeEl("p", "panel-note", "No categories yet."));
  }
  for (const cat of menu.categories) {
    const row = makeEl("div", "menu-category-row");
    row.dataset.categoryId = cat.id;
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "menu-category-name";
    nameInput.value = cat.name;
    nameInput.setAttribute("aria-label", "Category name");
    nameInput.addEventListener("change", () => {
      if (!requireManager()) { renderMenuCategoriesDialog(); return; }
      const name = nameInput.value.trim();
      if (!name) { nameInput.value = cat.name; return; }
      if (name === cat.name) return;
      cat.name = name;
      saveMenu();
      renderMenuManager();
      render();
      showToast("Category renamed");
    });
    row.appendChild(nameInput);
    const count = menuCategoryItemCount(cat.id);
    row.appendChild(makeEl("span", "menu-category-count",
      count + (count === 1 ? " item" : " items")));
    const delCat = iconBtn("danger-btn small-btn", "trash",
      "Delete category " + cat.name);
    delCat.dataset.deleteCategory = cat.id;
    delCat.addEventListener("click", () => {
      if (!requireManager()) return;
      if (menuCategoryItemCount(cat.id) > 0) {
        window.alert("Category “" + cat.name + "” still has items. Move or delete them first.");
        return;
      }
      if (!window.confirm("Delete category “" + cat.name + "”?")) return;
      menu.categories = menu.categories.filter((c) => c.id !== cat.id);
      if (menuManagerTab === cat.id) menuManagerTab = "all";
      if (activeCategoryId === cat.id) {
        activeCategoryId = menu.categories.length ? menu.categories[0].id : null;
      }
      saveMenu();
      renderMenuCategoriesDialog();
      renderMenuManager();
      render();
      showToast("Category deleted");
    });
    row.appendChild(delCat);
    list.appendChild(row);
  }
  menuCategoriesBody.appendChild(list);

  const addCatRow = makeEl("div", "menu-add-row");
  const newCatInput = document.createElement("input");
  newCatInput.type = "text";
  newCatInput.id = "new-category-name";
  newCatInput.placeholder = "New category name";
  const addCategory = () => {
    if (!requireManager()) return;
    const name = newCatInput.value.trim();
    if (!name) return;
    menu.categories.push({ id: "cat-" + Date.now().toString(36) + "-" + (++idCounter), name });
    saveMenu();
    renderMenuCategoriesDialog();
    renderMenuManager();
    render();
    showToast("Category added");
    const input = document.getElementById("new-category-name");
    if (input && viewportClass() !== "phone") input.focus();
  };
  newCatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); addCategory(); }
  });
  const addCatBtn = makeEl("button", "icon-btn primary-btn menu-add-category-btn");
  addCatBtn.type = "button";
  addCatBtn.id = "add-category-btn";
  addCatBtn.innerHTML = iconSvg("folderPlus");
  addCatBtn.appendChild(makeEl("span", null, "Add"));
  addCatBtn.addEventListener("click", addCategory);
  addCatRow.appendChild(newCatInput);
  addCatRow.appendChild(addCatBtn);
  menuCategoriesBody.appendChild(addCatRow);

  const doneBtn = makeEl("button", "icon-btn primary-btn menu-categories-done-btn");
  doneBtn.type = "button";
  doneBtn.id = "menu-categories-done-btn";
  doneBtn.innerHTML = iconSvg("check");
  doneBtn.appendChild(makeEl("span", null, "Done"));
  doneBtn.addEventListener("click", closeMenuCategoriesDialog);
  menuCategoriesBody.appendChild(doneBtn);
}

/* ---------------- Staff, shifts & weekly schedule ---------------- */
const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function seedStaff() {
  return [
    { id: "s-an", name: "An", role: "Manager", phone: "0901 234 501", active: true, pin: "1111" },
    { id: "s-binh", name: "Bình", role: "Barista", phone: "0901 234 502", active: true, pin: "2222" },
    { id: "s-chi", name: "Chi", role: "Cashier", phone: "0901 234 503", active: true, pin: "2222" },
    { id: "s-dung", name: "Dũng", role: "Server", phone: "0901 234 504", active: true, pin: "2222" },
    { id: "s-ha", name: "Hà", role: "Barista", phone: "0901 234 505", active: true, pin: "2222" },
    { id: "s-linh", name: "Linh", role: "Server", phone: "0901 234 506", active: true, pin: "2222" },
  ];
}

function loadStaff() {
  try {
    const raw = localStorage.getItem(STAFF_KEY);
    if (raw == null) {
      const seeded = seedStaff();
      try { localStorage.setItem(STAFF_KEY, JSON.stringify(seeded)); } catch (e) { /* ignore */ }
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      let migrated = false;
      const clean = parsed.filter((s) => s && s.id && s.name).map((s) => {
        const role = STAFF_ROLES.includes(s.role) ? s.role : "Server";
        // Migration: staff saved before PIN login get the demo default.
        const pin = isPinText(s.pin) ? s.pin : defaultPin(role);
        if (pin !== s.pin) migrated = true;
        return {
          id: String(s.id),
          name: String(s.name),
          role,
          phone: s.phone ? String(s.phone) : "",
          active: s.active !== false,
          pin,
        };
      });
      if (migrated) {
        try { localStorage.setItem(STAFF_KEY, JSON.stringify(clean)); } catch (e) { /* ignore */ }
      }
      return clean;
    }
  } catch (e) { /* fall through */ }
  return [];
}

function saveStaff() {
  try { localStorage.setItem(STAFF_KEY, JSON.stringify(staff)); } catch (e) { /* ignore */ }
}

function seedShifts() {
  return [
    { id: "shift-morning", name: "Morning", start: "06:00", end: "14:00" },
    { id: "shift-afternoon", name: "Afternoon", start: "14:00", end: "22:00" },
  ];
}

function isTimeText(v) {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

function loadShifts() {
  try {
    const raw = localStorage.getItem(SHIFTS_KEY);
    if (raw == null) {
      const seeded = seedShifts();
      try { localStorage.setItem(SHIFTS_KEY, JSON.stringify(seeded)); } catch (e) { /* ignore */ }
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const clean = parsed.filter((s) => s && s.id && s.name &&
        isTimeText(s.start) && isTimeText(s.end)).map((s) => ({
        id: String(s.id), name: String(s.name), start: s.start, end: s.end,
      }));
      if (clean.length) return clean;
    }
  } catch (e) { /* fall through */ }
  return seedShifts();
}

function saveShifts() {
  try { localStorage.setItem(SHIFTS_KEY, JSON.stringify(shifts)); } catch (e) { /* ignore */ }
}

/* Local-date helpers (schedule keys are local YYYY-MM-DD, weeks Mon–Sun). */
function dateKey(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

function parseDateKey(key) {
  const [y, m, d] = String(key).split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(date, n) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + n);
  return d;
}

function mondayOf(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (d.getDay() + 6) % 7; // Mon = 0
  d.setDate(d.getDate() - offset);
  return d;
}

/* Demo rota for the current week: two people per shift, rotating so
   everyone gets days off and nobody works both shifts on one day. */
function seedSchedule() {
  const out = {};
  const active = staff.filter((s) => s.active);
  if (!active.length || !shifts.length) return out;
  const monday = mondayOf(new Date());
  const perShift = active.length >= shifts.length * 2 ? 2 : 1;
  for (let d = 0; d < 7; d++) {
    const key = dateKey(addDays(monday, d));
    out[key] = {};
    const assignedToday = new Set();
    shifts.forEach((shift, si) => {
      const ids = [];
      for (let k = 0; k < perShift; k++) {
        const person = active[(d + si * perShift + k) % active.length];
        if (person && !assignedToday.has(person.id)) {
          ids.push(person.id);
          assignedToday.add(person.id);
        }
      }
      out[key][shift.id] = ids;
    });
  }
  return out;
}

function loadSchedule() {
  try {
    const raw = localStorage.getItem(SCHEDULE_KEY);
    if (raw == null) {
      const seeded = seedSchedule();
      try { localStorage.setItem(SCHEDULE_KEY, JSON.stringify(seeded)); } catch (e) { /* ignore */ }
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const clean = {};
      for (const [key, day] of Object.entries(parsed)) {
        if (!day || typeof day !== "object" || Array.isArray(day)) continue;
        clean[key] = {};
        for (const [shiftId, ids] of Object.entries(day)) {
          if (Array.isArray(ids)) {
            clean[key][shiftId] = ids.filter((id) => typeof id === "string");
          }
        }
      }
      return clean;
    }
  } catch (e) { /* fall through */ }
  return {};
}

function saveSchedule() {
  try { localStorage.setItem(SCHEDULE_KEY, JSON.stringify(schedule)); } catch (e) { /* ignore */ }
}

function saveCurrentStaff() {
  try {
    if (currentStaffId) localStorage.setItem(CURRENT_STAFF_KEY, currentStaffId);
    else localStorage.removeItem(CURRENT_STAFF_KEY);
  } catch (e) { /* ignore */ }
}

function staffById(id) {
  return staff.find((s) => s.id === id) || null;
}

function shiftById(id) {
  return shifts.find((s) => s.id === id) || null;
}

/* Snapshot {id, name} for bill attribution: the logged-in user. */
function currentOperator() {
  const person = loggedInUser();
  return person ? { id: person.id, name: person.name } : null;
}
/* ---------------- Login simulation & permissions ----------------
   Demo-grade only: PINs live in localStorage with the staff records.
   Only the Manager role may arrange the floor (Layout), change menu
   prices, or edit staff/shifts/schedule; everyone else gets Service
   mode plus read-only Menu / Staff panels. */
function defaultPin(role) {
  return role === "Manager" ? "1111" : "2222";
}
function isPinText(v) {
  return typeof v === "string" && /^\d{4}$/.test(v);
}
function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const person = parsed && staff.find((s) => s.id === parsed.staffId);
      if (person && person.active) {
        return { staffId: person.id, loginAt: Number(parsed.loginAt) || Date.now() };
      }
      localStorage.removeItem(SESSION_KEY);
    }
  } catch (e) { /* ignore */ }
  return null;
}
function saveSession() {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch (e) { /* ignore */ }
}
function loggedInUser() {
  const person = session ? staffById(session.staffId) : null;
  return person && person.active ? person : null;
}
function isManager() {
  const person = loggedInUser();
  return Boolean(person && person.role === "Manager");
}
let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastEl.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("show");
    toastEl.hidden = true;
  }, 2200);
}
/* Guard for manager-only actions; toasts when attempted. */
function requireManager() {
  if (isManager()) return true;
  showToast("Managers only");
  return false;
}
/* Reflect the current role in the UI; a demoted manager drops out of
   Layout immediately, a promoted user unlocks it. */
function applyPermissions() {
  const manager = isManager();
  const layoutBtn = document.querySelector('.mode-btn[data-mode="layout"]');
  if (layoutBtn) {
    layoutBtn.classList.toggle("mode-locked", !manager);
    layoutBtn.setAttribute("aria-disabled", String(!manager));
    layoutBtn.title = manager ? "Layout mode" : "Layout — managers only";
    const badge = layoutBtn.querySelector(".mode-lock-badge");
    if (badge) badge.hidden = manager;
  }
  const reportsBtn = document.getElementById("reports-btn");
  if (reportsBtn) {
    reportsBtn.classList.toggle("mode-locked", !manager);
    reportsBtn.setAttribute("aria-disabled", String(!manager));
    reportsBtn.title = manager ? "End-of-day report" : "Reports — managers only";
    const badge = reportsBtn.querySelector(".mode-lock-badge");
    if (badge) badge.hidden = manager;
  }
  if (!manager) {
    if (panelStates.report !== "closed") closePanel("report");
    if (mode === "layout") {
      mode = "service";
      tool = "select";
      hideContextMenu();
    }
    closeMenuItemDialog();
    closeMenuCategoriesDialog();
    selectedCell = null;
  }
  render();
  if (!menuModal.hidden) renderMenuManager();
  if (!staffModal.hidden) renderStaffManager();
  if (!takeawayModal.hidden) renderTakeawayPanel(true);
  if (!notesModal.hidden) renderNotesPanel(true);
}
function loginAs(person) {
  session = { staffId: person.id, loginAt: Date.now() };
  saveSession();
  currentStaffId = person.id;
  saveCurrentStaff(); // keep the operator key in sync with the session
  loginSelectedId = null;
  pinEntry = "";
  pinError = false;
  loginOverlay.hidden = true;
  mode = person.role === "Manager" ? loadMode() : "service";
  tool = mode === "layout" ? (layoutTool || "select") : "select";
  applyPermissions();
  showToast("Welcome, " + person.name);
}
function logout() {
  session = null;
  saveSession();
  currentStaffId = null;
  saveCurrentStaff();
  loginSelectedId = null;
  pinEntry = "";
  pinError = false;
  mode = "service";
  tool = "select";
  detailAutoMinimized = false;
  closeMenuItemDialog();
  closeMenuCategoriesDialog();
  closePanel("menu");
  closePanel("staff");
  closePanel("report");
  const activeTa = takeawayOrderById(activeTakeawayId);
  if (activeTa) pruneEmptyTakeaway(activeTa, true);
  closePanel("takeaway");
  closePanel("notes");
  hideContextMenu();
  render();
  renderLogin();
}
/* After any staff edit: end the session if its person vanished or was
   deactivated, otherwise re-apply permissions (role may have changed). */
function syncSessionAfterStaffChange() {
  if (session && !loggedInUser()) {
    logout();
    showToast("Session ended");
    return;
  }
  if (session) {
    currentStaffId = session.staffId;
    saveCurrentStaff();
  }
  applyPermissions();
}
function staffInitial(person) {
  return (person.name.trim().charAt(0) || "?").toUpperCase();
}
function loginAvatar(person, large) {
  const avatar = makeEl("span", "login-avatar" + (large ? " large" : ""),
    staffInitial(person));
  avatar.style.background = ROLE_COLORS[person.role] || "#8a7f63";
  return avatar;
}
function renderLogin() {
  if (loggedInUser()) {
    loginOverlay.hidden = true;
    return;
  }
  loginOverlay.hidden = false;
  loginBody.innerHTML = "";
  const person = loginSelectedId ? staffById(loginSelectedId) : null;
  if (!person || !person.active) {
    loginSelectedId = null;
    loginBody.appendChild(makeEl("h2", "login-title", "Select staff"));
    const active = staff.filter((s) => s.active);
    if (!active.length) {
      loginBody.appendChild(makeEl("p", "panel-note",
        "No active staff. Clear site data to restore the demo staff."));
      return;
    }
    const grid = makeEl("div", "login-grid");
    for (const member of active) {
      const btn = makeEl("button", "login-person");
      btn.type = "button";
      btn.dataset.staffId = member.id;
      btn.setAttribute("aria-label", "Log in as " + member.name);
      btn.appendChild(loginAvatar(member));
      btn.appendChild(makeEl("span", "login-person-name", member.name));
      btn.appendChild(makeEl("span", "login-person-role", member.role));
      btn.addEventListener("click", () => {
        loginSelectedId = member.id;
        pinEntry = "";
        pinError = false;
        renderLogin();
      });
      grid.appendChild(btn);
    }
    loginBody.appendChild(grid);
    return;
  }
  // PIN pad
  const head = makeEl("div", "login-pin-head");
  const back = iconBtn("small-btn", "arrowLeft", "Back to staff list");
  back.id = "login-back-btn";
  back.addEventListener("click", () => {
    loginSelectedId = null;
    pinEntry = "";
    pinError = false;
    renderLogin();
  });
  head.appendChild(back);
  head.appendChild(loginAvatar(person, true));
  const who = makeEl("div", "login-who");
  who.appendChild(makeEl("span", "login-person-name", person.name));
  who.appendChild(makeEl("span", "login-person-role", person.role));
  head.appendChild(who);
  loginBody.appendChild(head);
  loginBody.appendChild(makeEl("h2", "login-title", "Enter PIN"));
  const dots = makeEl("div", "pin-dots");
  dots.setAttribute("aria-label", pinEntry.length + " of 4 digits entered");
  for (let i = 0; i < 4; i++) {
    dots.appendChild(makeEl("span", "pin-dot" + (i < pinEntry.length ? " filled" : "")));
  }
  loginBody.appendChild(dots);
  const error = makeEl("p", "pin-error", pinError ? "Incorrect PIN" : "");
  error.id = "pin-error";
  loginBody.appendChild(error);
  const pad = makeEl("div", "pin-pad");
  for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "back"]) {
    if (!key) {
      pad.appendChild(makeEl("span", "pin-key-spacer"));
      continue;
    }
    const btn = makeEl("button", "pin-key");
    btn.type = "button";
    if (key === "back") {
      btn.innerHTML = iconSvg("backspace");
      btn.dataset.pinKey = "back";
      btn.setAttribute("aria-label", "Delete digit");
    } else {
      btn.textContent = key;
      btn.dataset.pinKey = key;
      btn.setAttribute("aria-label", "PIN digit " + key);
    }
    btn.addEventListener("click", () => pinPress(key));
    pad.appendChild(btn);
  }
  loginBody.appendChild(pad);
}
function pinPress(key) {
  const person = loginSelectedId ? staffById(loginSelectedId) : null;
  if (!person) return;
  if (key === "back") {
    pinEntry = pinEntry.slice(0, -1);
    pinError = false;
    renderLogin();
    return;
  }
  if (!/^\d$/.test(key) || pinEntry.length >= 4) return;
  pinEntry += key;
  pinError = false;
  if (pinEntry.length < 4) {
    renderLogin();
    return;
  }
  if (pinEntry === person.pin) {
    loginAs(person);
    return;
  }
  pinEntry = "";
  pinError = true;
  renderLogin();
  loginCard.classList.remove("shake");
  void loginCard.offsetWidth; // restart the shake animation
  loginCard.classList.add("shake");
}


function timeToMinutes(text) {
  const [h, m] = String(text).split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

/* Overnight shifts (end <= start) run past midnight. */
function shiftDurationMinutes(shift) {
  let mins = timeToMinutes(shift.end) - timeToMinutes(shift.start);
  if (mins <= 0) mins += 24 * 60;
  return mins;
}

function assignmentsFor(key, shiftId) {
  const day = schedule[key];
  return day && Array.isArray(day[shiftId]) ? day[shiftId] : [];
}

/* Shifts covering `now`, with the schedule date their assignment sits on
   (an overnight shift in its early-morning part belongs to yesterday). */
function onDutyNow(now) {
  const at = now || new Date();
  const mins = at.getHours() * 60 + at.getMinutes();
  const result = [];
  for (const shift of shifts) {
    const start = timeToMinutes(shift.start);
    const end = timeToMinutes(shift.end);
    let assignDate = null;
    if (end > start) {
      if (mins >= start && mins < end) assignDate = dateKey(at);
    } else if (mins >= start) {
      assignDate = dateKey(at);
    } else if (mins < end) {
      assignDate = dateKey(addDays(at, -1));
    }
    if (assignDate) {
      const members = assignmentsFor(assignDate, shift.id)
        .map(staffById).filter(Boolean);
      result.push({ shift, dateKey: assignDate, members });
    }
  }
  return result;
}

function weeklyHours(weekStart) {
  const hours = {};
  for (const person of staff) hours[person.id] = 0;
  for (let d = 0; d < 7; d++) {
    const key = dateKey(addDays(weekStart, d));
    for (const shift of shifts) {
      for (const id of assignmentsFor(key, shift.id)) {
        if (id in hours) hours[id] += shiftDurationMinutes(shift) / 60;
      }
    }
  }
  return hours;
}

function formatHours(h) {
  return String(Math.round(h * 100) / 100) + "h";
}

/* Status pill: logged-in user + who is on duty now. */
function renderDutyStatus() {
  if (session && !loggedInUser()) {
    // Session person deleted/deactivated elsewhere: back to login.
    logout();
    return;
  }
  const me = loggedInUser();
  statusUser.textContent = me ? me.name + " · " + me.role : "";
  statusUser.hidden = !me;
  const duty = onDutyNow();
  if (!duty.length) {
    statusDuty.textContent = "No shift now";
  } else {
    statusDuty.textContent = duty.map((d) => {
      const names = d.members.map((m) => m.name);
      const shown = names.length > 3
        ? names.slice(0, 3).join(", ") + " +" + (names.length - 3)
        : names.join(", ");
      return d.shift.name + ": " + (shown || "no staff");
    }).join(" · ");
  }


}

/* ---------------- Staff panel ---------------- */
function openStaffManager() {
  openPanel("staff");
  renderStaffManager();
}

function closeStaffManager() {
  closePanel("staff");
  render();
}

function setStaffMinimized(next) {
  if (next) minimizePanel("staff"); else openPanel("staff");
}

function roleDot(role) {
  const dot = makeEl("span", "role-dot");
  dot.style.background = ROLE_COLORS[role] || "#8a7f63";
  return dot;
}

function staffChip(person) {
  const chip = makeEl("span", "staff-chip" + (person.active ? "" : " inactive"));
  chip.style.background = tintColor(ROLE_COLORS[person.role] || "#8a7f63", 0.82);
  chip.appendChild(roleDot(person.role));
  chip.appendChild(document.createTextNode(person.name));
  return chip;
}

function weekLabel(weekStart) {
  const end = addDays(weekStart, 6);
  const sameMonth = weekStart.getMonth() === end.getMonth() &&
    weekStart.getFullYear() === end.getFullYear();
  if (sameMonth) {
    return weekStart.getDate() + "–" + end.getDate() + " " +
      MONTH_NAMES[end.getMonth()] + " " + end.getFullYear();
  }
  const startText = weekStart.getDate() + " " + MONTH_NAMES[weekStart.getMonth()] +
    (weekStart.getFullYear() !== end.getFullYear() ? " " + weekStart.getFullYear() : "");
  return startText + " – " + end.getDate() + " " +
    MONTH_NAMES[end.getMonth()] + " " + end.getFullYear();
}

function renderStaffManager() {
  staffManagerBody.innerHTML = "";
  const tabs = makeEl("div", "staff-tabs");
  for (const [key, label] of [["schedule", "Schedule"], ["staff", "Staff"], ["shifts", "Shifts"]]) {
    const btn = makeEl("button", "staff-tab" + (staffTab === key ? " active" : ""), label);
    btn.type = "button";
    btn.dataset.staffTab = key;
    btn.setAttribute("aria-pressed", String(staffTab === key));
    btn.addEventListener("click", () => { staffTab = key; renderStaffManager(); });
    tabs.appendChild(btn);
  }
  staffManagerBody.appendChild(tabs);
  if (staffTab === "staff") renderStaffTab();
  else if (staffTab === "shifts") renderShiftsTab();
  else renderScheduleTab();
}

function weekHasAssignments(weekStart) {
  for (let d = 0; d < 7; d++) {
    const day = schedule[dateKey(addDays(weekStart, d))];
    if (day && Object.values(day).some((ids) => ids && ids.length)) return true;
  }
  return false;
}

function renderScheduleTab() {
  const manager = isManager();
  const todayKey = dateKey(new Date());

  const nav = makeEl("div", "schedule-nav");
  const prevBtn = iconBtn("small-btn", "chevronLeft", "Previous week");
  prevBtn.id = "schedule-prev-btn";
  prevBtn.addEventListener("click", () => {
    scheduleWeekStart = addDays(scheduleWeekStart, -7);
    selectedCell = null;
    renderStaffManager();
  });
  nav.appendChild(prevBtn);
  nav.appendChild(makeEl("span", "schedule-week-label", weekLabel(scheduleWeekStart)));
  const nextBtn = iconBtn("small-btn", "chevronRight", "Next week");
  nextBtn.id = "schedule-next-btn";
  nextBtn.addEventListener("click", () => {
    scheduleWeekStart = addDays(scheduleWeekStart, 7);
    selectedCell = null;
    renderStaffManager();
  });
  nav.appendChild(nextBtn);
  const todayBtn = iconBtn("small-btn", "calendarDot", "Today");
  todayBtn.id = "schedule-today-btn";
  todayBtn.addEventListener("click", () => {
    scheduleWeekStart = mondayOf(new Date());
    selectedCell = null;
    renderStaffManager();
  });
  nav.appendChild(todayBtn);

  const actions = makeEl("span", "schedule-actions");
  const copyBtn = iconBtn("small-btn", "layers", "Copy previous week");
  copyBtn.id = "schedule-copy-btn";
  copyBtn.addEventListener("click", () => {
    if (!requireManager()) return;
    const prevStart = addDays(scheduleWeekStart, -7);
    if (!weekHasAssignments(prevStart)) {
      window.alert("Previous week has no assignments to copy.");
      return;
    }
    if (weekHasAssignments(scheduleWeekStart) &&
        !window.confirm("Replace this week's schedule with a copy of the previous week?")) {
      return;
    }
    for (let d = 0; d < 7; d++) {
      const from = schedule[dateKey(addDays(prevStart, d))] || {};
      const copy = {};
      for (const [shiftId, ids] of Object.entries(from)) copy[shiftId] = ids.slice();
      schedule[dateKey(addDays(scheduleWeekStart, d))] = copy;
    }
    saveSchedule();
    renderStaffManager();
    renderStatus();
  });
  actions.appendChild(copyBtn);
  const clearBtn = iconBtn("danger-btn small-btn", "eraser", "Clear week");
  clearBtn.id = "schedule-clear-btn";
  clearBtn.addEventListener("click", () => {
    if (!requireManager()) return;
    if (!weekHasAssignments(scheduleWeekStart)) return;
    if (!window.confirm("Clear all assignments for " + weekLabel(scheduleWeekStart) + "?")) return;
    for (let d = 0; d < 7; d++) delete schedule[dateKey(addDays(scheduleWeekStart, d))];
    saveSchedule();
    renderStaffManager();
    renderStatus();
  });
  actions.appendChild(clearBtn);
  if (manager) nav.appendChild(actions);
  staffManagerBody.appendChild(nav);

  const scroll = makeEl("div", "schedule-scroll");
  const grid = makeEl("table", "schedule-grid");
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  headRow.appendChild(makeEl("th", "schedule-corner", "Shift"));
  for (let d = 0; d < 7; d++) {
    const date = addDays(scheduleWeekStart, d);
    const th = makeEl("th", dateKey(date) === todayKey ? "today" : null,
      DAY_NAMES[d] + " " + date.getDate());
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  grid.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const shift of shifts) {
    const row = document.createElement("tr");
    const th = makeEl("th", "schedule-shift-head");
    th.appendChild(makeEl("div", "schedule-shift-name", shift.name));
    th.appendChild(makeEl("div", "schedule-shift-time",
      shift.start + "–" + shift.end));
    row.appendChild(th);
    for (let d = 0; d < 7; d++) {
      const date = addDays(scheduleWeekStart, d);
      const key = dateKey(date);
      const td = document.createElement("td");
      if (key === todayKey) td.className = "today";
      const cell = makeEl("button", "schedule-cell" +
        (selectedCell && selectedCell.dateKey === key &&
         selectedCell.shiftId === shift.id ? " selected" : ""));
      cell.type = "button";
      cell.dataset.date = key;
      cell.dataset.shift = shift.id;
      cell.setAttribute("aria-label",
        DAY_NAMES[d] + " " + date.getDate() + " " + shift.name);
      const members = assignmentsFor(key, shift.id).map(staffById).filter(Boolean);
      if (!members.length) {
        if (manager) {
          const emptyIcon = makeEl("span", "cell-empty");
          emptyIcon.innerHTML = iconSvg("plus");
          cell.appendChild(emptyIcon);
        }
      } else {
        for (const person of members) cell.appendChild(staffChip(person));
      }
      cell.addEventListener("click", () => {
        if (!requireManager()) return;
        selectedCell = { dateKey: key, shiftId: shift.id };
        renderStaffManager();
      });
      td.appendChild(cell);
      row.appendChild(td);
    }
    tbody.appendChild(row);
  }
  grid.appendChild(tbody);
  scroll.appendChild(grid);
  staffManagerBody.appendChild(scroll);

  const hours = weeklyHours(scheduleWeekStart);
  const summary = makeEl("div", "schedule-summary");
  summary.appendChild(makeEl("span", "schedule-summary-label", "Weekly hours:"));
  for (const person of staff) {
    if (!person.active && !hours[person.id]) continue;
    const item = makeEl("span", "summary-item");
    item.appendChild(roleDot(person.role));
    item.appendChild(document.createTextNode(
      person.name + " · " + formatHours(hours[person.id] || 0)));
    summary.appendChild(item);
  }
  staffManagerBody.appendChild(summary);

  if (manager && selectedCell && shiftById(selectedCell.shiftId)) {
    staffManagerBody.appendChild(renderCellEditor(selectedCell));
  } else {
    staffManagerBody.appendChild(makeEl("p", "panel-note",
      manager
        ? "Click a cell to assign staff to that shift."
        : "View only — managers can edit the schedule."));
  }
}

function renderCellEditor(cell) {
  const shift = shiftById(cell.shiftId);
  const date = parseDateKey(cell.dateKey);
  const dayName = DAY_NAMES[(date.getDay() + 6) % 7];
  const editor = makeEl("div", "cell-editor");
  editor.appendChild(makeEl("div", "cell-editor-title",
    dayName + " " + date.getDate() + " " + MONTH_NAMES[date.getMonth()] +
    " · " + shift.name + " " + shift.start + "–" + shift.end));

  const assigned = assignmentsFor(cell.dateKey, cell.shiftId);
  // Active staff are assignable; inactive staff already on the cell stay
  // listed (checked) so they can be removed, but cannot be re-added.
  const listed = staff.filter((s) => s.active || assigned.includes(s.id));
  if (!listed.length) {
    editor.appendChild(makeEl("p", "panel-note", "No active staff. Add staff in the Staff tab."));
  }
  const list = makeEl("div", "cell-editor-list");
  for (const person of listed) {
    const label = makeEl("label", "cell-editor-item" + (person.active ? "" : " inactive"));
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "cell-assign-box";
    box.dataset.staffId = person.id;
    box.checked = assigned.includes(person.id);
    box.addEventListener("change", () => {
      if (!requireManager()) { renderStaffManager(); return; }
      if (!schedule[cell.dateKey]) schedule[cell.dateKey] = {};
      const ids = assignmentsFor(cell.dateKey, cell.shiftId).slice();
      const at = ids.indexOf(person.id);
      if (box.checked && at === -1) ids.push(person.id);
      if (!box.checked && at !== -1) ids.splice(at, 1);
      schedule[cell.dateKey][cell.shiftId] = ids;
      saveSchedule();
      renderStaffManager();
      renderStatus();
      const again = staffManagerBody.querySelector(
        '.cell-assign-box[data-staff-id="' + person.id + '"]');
      if (again) again.focus();
    });
    label.appendChild(box);
    label.appendChild(roleDot(person.role));
    label.appendChild(makeEl("span", null,
      person.name + " · " + person.role + (person.active ? "" : " (inactive)")));
    list.appendChild(label);
  }
  editor.appendChild(list);
  return editor;
}

function renderStaffTab() {
  const manager = isManager();
  if (!manager) {
    staffManagerBody.appendChild(makeEl("p", "panel-note readonly-note",
      "View only — managers can edit staff."));
  }
  if (!staff.length) {
    staffManagerBody.appendChild(makeEl("p", "panel-note", "No staff yet."));
  }
  for (const person of staff) {
    const row = makeEl("div", "staff-row" + (person.active ? "" : " inactive"));
    row.dataset.staffId = person.id;
    row.appendChild(roleDot(person.role));
    const info = makeEl("div", "staff-info");
    info.appendChild(makeEl("span", "staff-name", person.name));
    info.appendChild(makeEl("span", "staff-meta",
      person.role + (person.phone ? " · " + person.phone : "") +
      (person.active ? "" : " · Inactive")));
    row.appendChild(info);

    const activeWrap = makeEl("label", "menu-check staff-active-wrap");
    const activeBox = document.createElement("input");
    activeBox.type = "checkbox";
    activeBox.className = "staff-active-toggle";
    activeBox.dataset.staffId = person.id;
    activeBox.checked = person.active;
    activeBox.setAttribute("aria-label", "Active: " + person.name);
    activeBox.addEventListener("change", () => {
      if (!requireManager()) { renderStaffManager(); return; }
      person.active = activeBox.checked;
      saveStaff();
      renderStaffManager();
      renderStatus();
      syncSessionAfterStaffChange();
    });
    activeWrap.appendChild(activeBox);
    activeWrap.appendChild(makeEl("span", null, "Active"));
    if (manager) row.appendChild(activeWrap);

    const edit = iconBtn("small-btn", "pencil", "Edit");
    edit.dataset.editStaff = person.id;
    edit.addEventListener("click", () => { editingStaffId = person.id; renderStaffManager(); });
    if (manager) row.appendChild(edit);

    const del = iconBtn("danger-btn small-btn", "trash", "Delete");
    del.dataset.deleteStaff = person.id;
    del.addEventListener("click", () => {
      if (!requireManager()) return;
      if (!window.confirm("Delete staff member “" + person.name +
          "”? Their shift assignments will be removed.")) return;
      staff = staff.filter((s) => s.id !== person.id);
      for (const day of Object.values(schedule)) {
        for (const shiftId of Object.keys(day)) {
          day[shiftId] = day[shiftId].filter((id) => id !== person.id);
        }
      }
      if (editingStaffId === person.id) editingStaffId = null;
      saveStaff();
      saveSchedule();
      renderStaffManager();
      renderStatus();
      syncSessionAfterStaffChange();
    });
    if (manager) row.appendChild(del);
    staffManagerBody.appendChild(row);
  }

  const editing = editingStaffId ? staffById(editingStaffId) : null;
  const form = makeEl("div", "menu-form staff-form");
  form.appendChild(makeEl("h3", null, editing ? "Edit staff" : "Add staff"));
  function field(labelText, input) {
    const wrap = makeEl("label", "menu-field");
    wrap.appendChild(makeEl("span", null, labelText));
    wrap.appendChild(input);
    form.appendChild(wrap);
    return input;
  }
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.id = "staff-name";
  nameInput.value = editing ? editing.name : "";
  field("Name", nameInput);

  const roleSelect = document.createElement("select");
  roleSelect.id = "staff-role";
  for (const role of STAFF_ROLES) {
    const opt = document.createElement("option");
    opt.value = role;
    opt.textContent = role;
    if (editing && editing.role === role) opt.selected = true;
    roleSelect.appendChild(opt);
  }
  field("Role", roleSelect);

  const phoneInput = document.createElement("input");
  phoneInput.type = "tel";
  phoneInput.id = "staff-phone";
  phoneInput.value = editing ? editing.phone : "";
  field("Phone", phoneInput);

  const pinInput = document.createElement("input");
  pinInput.type = "text";
  pinInput.id = "staff-pin";
  pinInput.inputMode = "numeric";
  pinInput.autocomplete = "off";
  pinInput.maxLength = 4;
  pinInput.placeholder = "Default by role";
  pinInput.value = editing ? editing.pin : "";
  field("PIN (4 digits)", pinInput);

  const activeWrap = makeEl("label", "menu-check");
  const activeInput = document.createElement("input");
  activeInput.type = "checkbox";
  activeInput.id = "staff-active";
  activeInput.checked = editing ? editing.active : true;
  activeWrap.appendChild(activeInput);
  activeWrap.appendChild(makeEl("span", null, "Active"));
  form.appendChild(activeWrap);

  const formActions = makeEl("div", "menu-form-actions");
  const saveBtn = iconBtn("primary-btn", editing ? "check" : "userPlus",
    editing ? "Save staff" : "Add staff");
  saveBtn.id = "staff-save-btn";
  saveBtn.addEventListener("click", () => {
    if (!requireManager()) return;
    const name = nameInput.value.trim();
    if (!name) { window.alert("Staff name is required."); return; }
    const pinRaw = pinInput.value.trim();
    if (pinRaw && !isPinText(pinRaw)) {
      window.alert("PIN must be exactly 4 digits.");
      return;
    }
    const data = {
      name, role: roleSelect.value,
      phone: phoneInput.value.trim(), active: activeInput.checked,
      pin: pinRaw || (editing ? editing.pin : defaultPin(roleSelect.value)),
    };
    if (editing) {
      Object.assign(editing, data);
    } else {
      staff.push({ id: "s-" + Date.now().toString(36) + "-" + (++idCounter), ...data });
    }
    editingStaffId = null;
    saveStaff();
    renderStaffManager();
    renderStatus();
    syncSessionAfterStaffChange();
  });
  formActions.appendChild(saveBtn);
  if (editing) {
    const cancel = iconBtn(null, "undo", "Cancel edit");
    cancel.addEventListener("click", () => { editingStaffId = null; renderStaffManager(); });
    formActions.appendChild(cancel);
  }
  form.appendChild(formActions);
  if (manager) staffManagerBody.appendChild(form);
}

function renderShiftsTab() {
  const manager = isManager();
  staffManagerBody.appendChild(makeEl("p", "panel-note",
    manager
      ? "Shift times edit inline. A shift whose end is not after its start runs overnight past midnight."
      : "View only — managers can edit shifts."));
  for (const shift of shifts) {
    const row = makeEl("div", "shift-row");
    row.dataset.shiftId = shift.id;

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "shift-name-input";
    nameInput.id = "shift-name-" + shift.id;
    nameInput.value = shift.name;
    nameInput.setAttribute("aria-label", "Shift name");
    row.appendChild(nameInput);

    const startInput = document.createElement("input");
    startInput.type = "time";
    startInput.className = "shift-start-input";
    startInput.id = "shift-start-" + shift.id;
    startInput.value = shift.start;
    startInput.setAttribute("aria-label", "Shift start");
    row.appendChild(startInput);
    row.appendChild(makeEl("span", "shift-dash", "–"));
    const endInput = document.createElement("input");
    endInput.type = "time";
    endInput.className = "shift-end-input";
    endInput.id = "shift-end-" + shift.id;
    endInput.value = shift.end;
    endInput.setAttribute("aria-label", "Shift end");
    row.appendChild(endInput);

    row.appendChild(makeEl("span", "shift-duration",
      formatHours(shiftDurationMinutes(shift) / 60)));

    nameInput.disabled = !manager;
    startInput.disabled = !manager;
    endInput.disabled = !manager;
    const applyEdit = (focusId) => {
      if (!requireManager()) { renderStaffManager(); return; }
      const name = nameInput.value.trim();
      if (!name || !isTimeText(startInput.value) || !isTimeText(endInput.value)) {
        window.alert("Enter a shift name and valid start/end times.");
        renderStaffManager();
        return;
      }
      shift.name = name;
      shift.start = startInput.value;
      shift.end = endInput.value;
      saveShifts();
      renderStaffManager();
      renderStatus();
      const again = document.getElementById(focusId);
      if (again) again.focus();
    };
    nameInput.addEventListener("change", () => applyEdit(nameInput.id));
    startInput.addEventListener("change", () => applyEdit(startInput.id));
    endInput.addEventListener("change", () => applyEdit(endInput.id));

    const del = iconBtn("danger-btn small-btn", "trash", "Delete");
    del.dataset.deleteShift = shift.id;
    del.disabled = shifts.length <= 1;
    del.title = shifts.length <= 1 ? "At least one shift is required" : "Delete shift";
    del.addEventListener("click", () => {
      if (!requireManager()) return;
      if (shifts.length <= 1) return;
      if (!window.confirm("Delete shift “" + shift.name +
          "”? Its schedule assignments will be removed.")) return;
      shifts = shifts.filter((s) => s.id !== shift.id);
      for (const day of Object.values(schedule)) delete day[shift.id];
      if (selectedCell && selectedCell.shiftId === shift.id) selectedCell = null;
      saveShifts();
      saveSchedule();
      renderStaffManager();
      renderStatus();
    });
    if (manager) row.appendChild(del);
    staffManagerBody.appendChild(row);
  }

  const form = makeEl("div", "menu-form shift-form");
  form.appendChild(makeEl("h3", null, "Add shift"));
  function field(labelText, input) {
    const wrap = makeEl("label", "menu-field");
    wrap.appendChild(makeEl("span", null, labelText));
    wrap.appendChild(input);
    form.appendChild(wrap);
    return input;
  }
  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.id = "new-shift-name";
  nameInput.placeholder = "e.g. Evening";
  field("Name", nameInput);
  const startInput = document.createElement("input");
  startInput.type = "time";
  startInput.id = "new-shift-start";
  startInput.value = "22:00";
  field("Start", startInput);
  const endInput = document.createElement("input");
  endInput.type = "time";
  endInput.id = "new-shift-end";
  endInput.value = "06:00";
  field("End", endInput);

  const addBtn = iconBtn("primary-btn", "clockPlus", "Add shift");
  addBtn.id = "add-shift-btn";
  addBtn.addEventListener("click", () => {
    if (!requireManager()) return;
    const name = nameInput.value.trim();
    if (!name || !isTimeText(startInput.value) || !isTimeText(endInput.value)) {
      window.alert("Enter a shift name and valid start/end times.");
      return;
    }
    shifts.push({
      id: "shift-" + Date.now().toString(36) + "-" + (++idCounter),
      name, start: startInput.value, end: endInput.value,
    });
    saveShifts();
    renderStaffManager();
    renderStatus();
  });
  const formActions = makeEl("div", "menu-form-actions");
  formActions.appendChild(addBtn);
  form.appendChild(formActions);
  if (manager) staffManagerBody.appendChild(form);
}

/* ---------------- Init ---------------- */
if (!isManager()) {
  mode = "service";
  tool = "select";
}
applyPermissions();
renderLogin();
if (anyTableOutsideFrame()) centerView();
/* ---------------- End-of-day report (manager only) ---------------- */
function openReport() {
  if (!requireManager()) return;
  openPanel("report");
  renderReport();
}

function closeReport() {
  closePanel("report");
  render();
}

function setReportMinimized(next) {
  if (next) minimizePanel("report"); else openPanel("report");
}

/* Inclusive local-date range for the current preset. reportFilters.date
   is the anchor day (the single day, or the end of Last 7 days). */
function reportRange() {
  const today = new Date();
  if (reportFilters.preset === "yesterday") {
    const key = dateKey(addDays(today, -1));
    return { startKey: key, endKey: key };
  }
  if (reportFilters.preset === "last7") {
    const end = parseDateKey(reportFilters.date);
    return { startKey: dateKey(addDays(end, -6)), endKey: reportFilters.date };
  }
  if (reportFilters.preset === "day") {
    return { startKey: reportFilters.date, endKey: reportFilters.date };
  }
  const key = dateKey(today);
  return { startKey: key, endKey: key };
}

function salesInRange(range) {
  return sales.filter((rec) => {
    const key = dateKey(new Date(rec.closedAt));
    return key >= range.startKey && key <= range.endKey;
  });
}

function filteredSales() {
  return salesInRange(reportRange()).filter((rec) => {
    if (reportFilters.shiftId === "off" && rec.shiftId) return false;
    if (reportFilters.shiftId !== "all" && reportFilters.shiftId !== "off" &&
        rec.shiftId !== reportFilters.shiftId) return false;
    if (reportFilters.staffId === "__none" && rec.closedBy) return false;
    if (reportFilters.staffId !== "all" && reportFilters.staffId !== "__none" &&
        (!rec.closedBy || rec.closedBy.id !== reportFilters.staffId)) return false;
    if (reportFilters.type && reportFilters.type !== "all" &&
        rec.type !== reportFilters.type) return false;
    return true;
  }).sort((a, b) => new Date(b.closedAt) - new Date(a.closedAt));
}

function csvCell(value) {
  const text = String(value == null ? "" : value);
  return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function reportCsv(bills) {
  const rows = [["date", "time", "table", "group", "type", "shift",
    "servedBy", "closedBy", "items", "total"]];
  const sorted = [...bills].sort((a, b) => new Date(a.closedAt) - new Date(b.closedAt));
  for (const rec of sorted) {
    const closed = new Date(rec.closedAt);
    rows.push([
      dateKey(closed), formatTime(closed), rec.tableName, rec.group || "",
      rec.type || "dine-in", rec.shiftName, rec.openedBy ? rec.openedBy.name : "",
      rec.closedBy ? rec.closedBy.name : "", rec.itemCount, rec.total,
    ]);
  }
  return rows.map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}

function exportReportCsv() {
  const csv = reportCsv(filteredSales());
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "cafe-report-" + reportRange().endKey + ".csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const REPORT_PALETTE = ["#2a7f76", "#3d5a99", "#b7791f", "#7d4a6b", "#c0453e", "#5a8f3e"];

function reportBarRow(label, sub, valueText, pct, color) {
  const row = makeEl("div", "report-bar-row");
  const labelEl = makeEl("div", "report-bar-label");
  labelEl.appendChild(makeEl("span", "report-bar-name", label));
  if (sub) labelEl.appendChild(makeEl("span", "report-bar-sub", sub));
  row.appendChild(labelEl);
  const track = makeEl("div", "report-bar-track");
  const fill = makeEl("div", "report-bar-fill");
  fill.style.width = Math.max(0, Math.min(100, pct)) + "%";
  fill.style.background = color;
  track.appendChild(fill);
  row.appendChild(track);
  row.appendChild(makeEl("div", "report-bar-value", valueText));
  return row;
}

function reportSection(title) {
  const section = makeEl("section", "report-section");
  section.appendChild(makeEl("h3", "report-section-title", title));
  return section;
}

function formatDayLabel(date) {
  return date.toLocaleDateString("en-GB",
    { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function renderReport() {
  if (reportsModal.hidden) return;
  const range = reportRange();
  const inRange = salesInRange(range);

  // Keep filter selections valid for the shown range.
  const hasOffShift = inRange.some((rec) => !rec.shiftId);
  if (reportFilters.shiftId === "off" && !hasOffShift) reportFilters.shiftId = "all";
  if (reportFilters.shiftId !== "all" && reportFilters.shiftId !== "off" &&
      !shiftById(reportFilters.shiftId)) reportFilters.shiftId = "all";
  const staffOptions = new Map();
  for (const person of staff) {
    if (person.active) staffOptions.set(person.id, person.name);
  }
  for (const rec of inRange) {
    if (rec.closedBy && rec.closedBy.id) {
      staffOptions.set(rec.closedBy.id, rec.closedBy.name);
    }
  }
  const hasUnknown = inRange.some((rec) => !rec.closedBy);
  if (reportFilters.staffId === "__none" && !hasUnknown) reportFilters.staffId = "all";
  if (reportFilters.staffId !== "all" && reportFilters.staffId !== "__none" &&
      !staffOptions.has(reportFilters.staffId)) reportFilters.staffId = "all";

  const bills = filteredSales();
  const revenue = bills.reduce((sum, rec) => sum + rec.total, 0);
  const itemsSold = bills.reduce((sum, rec) => sum + rec.itemCount, 0);

  reportsBody.innerHTML = "";

  /* ---- Filters ---- */
  const filters = makeEl("div", "report-filters");
  const presetRow = makeEl("div", "report-filter-row");
  const presets = makeEl("div", "category-tabs report-presets");
  for (const [key, label] of [["today", "Today"], ["yesterday", "Yesterday"],
      ["last7", "Last 7 days"]]) {
    const chip = makeEl("button",
      "category-tab" + (reportFilters.preset === key ? " active" : ""), label);
    chip.type = "button";
    chip.dataset.preset = key;
    chip.setAttribute("aria-pressed", String(reportFilters.preset === key));
    chip.addEventListener("click", () => {
      reportFilters.preset = key;
      const today = new Date();
      reportFilters.date = key === "yesterday"
        ? dateKey(addDays(today, -1)) : dateKey(today);
      expandedBillId = null;
      renderReport();
    });
    presets.appendChild(chip);
  }
  presetRow.appendChild(presets);

  const dayNav = makeEl("div", "report-day-nav");
  const prevBtn = iconBtn("small-btn", "chevronLeft", "Previous day");
  prevBtn.id = "report-prev-day";
  prevBtn.addEventListener("click", () => {
    reportFilters.date = dateKey(addDays(parseDateKey(reportFilters.date), -1));
    reportFilters.preset = "day";
    expandedBillId = null;
    renderReport();
  });
  dayNav.appendChild(prevBtn);
  const dateInput = document.createElement("input");
  dateInput.type = "date";
  dateInput.id = "report-date";
  dateInput.value = reportFilters.date;
  dateInput.setAttribute("aria-label", "Report date");
  dateInput.addEventListener("change", () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)) return;
    reportFilters.date = dateInput.value;
    reportFilters.preset = "day";
    expandedBillId = null;
    renderReport();
  });
  dayNav.appendChild(dateInput);
  const nextBtn = iconBtn("small-btn", "chevronRight", "Next day");
  nextBtn.id = "report-next-day";
  nextBtn.addEventListener("click", () => {
    reportFilters.date = dateKey(addDays(parseDateKey(reportFilters.date), 1));
    reportFilters.preset = "day";
    expandedBillId = null;
    renderReport();
  });
  dayNav.appendChild(nextBtn);
  presetRow.appendChild(dayNav);
  filters.appendChild(presetRow);

  const selectRow = makeEl("div", "report-filter-row");
  function filterSelect(id, labelText, value, options, onChange) {
    const wrap = makeEl("label", "report-filter-field");
    wrap.appendChild(makeEl("span", "report-filter-label", labelText));
    const select = document.createElement("select");
    select.id = id;
    for (const [optValue, optLabel] of options) {
      const opt = document.createElement("option");
      opt.value = optValue;
      opt.textContent = optLabel;
      if (optValue === value) opt.selected = true;
      select.appendChild(opt);
    }
    select.value = value;
    select.addEventListener("change", () => onChange(select.value));
    wrap.appendChild(select);
    return wrap;
  }
  const shiftOptions = [["all", "All shifts"],
    ...shifts.map((s) => [s.id, s.name + " " + s.start + "–" + s.end])];
  if (hasOffShift) shiftOptions.push(["off", "Off-shift"]);
  selectRow.appendChild(filterSelect("report-shift", "Shift",
    reportFilters.shiftId, shiftOptions, (value) => {
      reportFilters.shiftId = value;
      expandedBillId = null;
      renderReport();
    }));
  const staffOpts = [["all", "All staff"],
    ...[...staffOptions.entries()]
      .sort((a, b) => a[1].localeCompare(b[1]))];
  if (hasUnknown) staffOpts.push(["__none", "Unknown"]);
  selectRow.appendChild(filterSelect("report-staff", "Staff (closed by)",
    reportFilters.staffId, staffOpts, (value) => {
      reportFilters.staffId = value;
      expandedBillId = null;
      renderReport();
    }));
  selectRow.appendChild(filterSelect("report-type", "Type",
    reportFilters.type || "all",
    [["all", "All types"], ["dine-in", "Dine-in"],
     ["takeaway", "Takeaway"], ["mixed", "Mixed"]],
    (value) => {
      reportFilters.type = value;
      expandedBillId = null;
      renderReport();
    }));

  const filterActions = makeEl("div", "report-filter-actions");
  const resetBtn = iconBtn(null, "reset", "Reset filters");
  resetBtn.id = "report-reset";
  resetBtn.addEventListener("click", () => {
    reportFilters = { preset: "today", date: dateKey(new Date()),
      shiftId: "all", staffId: "all", type: "all" };
    expandedBillId = null;
    renderReport();
  });
  filterActions.appendChild(resetBtn);
  const exportBtn = iconBtn("primary-btn", "download", "Export CSV");
  exportBtn.id = "report-export";
  exportBtn.addEventListener("click", exportReportCsv);
  filterActions.appendChild(exportBtn);
  if (sales.some((rec) => rec.sample)) {
    const clearSampleBtn = iconBtn("danger-btn", "trash", "Clear sample data");
    clearSampleBtn.id = "report-clear-sample";
    clearSampleBtn.addEventListener("click", () => {
      if (!requireManager()) return;
      if (window.confirm("Delete all sample bills from the sales ledger? Real bills are kept.")) {
        sales = sales.filter((rec) => !rec.sample);
        saveSales();
        expandedBillId = null;
        renderReport();
        showToast("Sample data cleared");
      }
    });
    filterActions.appendChild(clearSampleBtn);
  }
  selectRow.appendChild(filterActions);
  filters.appendChild(selectRow);

  const rangeLabel = range.startKey === range.endKey
    ? formatDayLabel(parseDateKey(range.startKey))
    : formatDayLabel(parseDateKey(range.startKey)) + " – " +
      formatDayLabel(parseDateKey(range.endKey));
  const meta = makeEl("p", "report-meta", rangeLabel + " · " + bills.length +
    (bills.length === 1 ? " bill" : " bills"));
  if (bills.some((rec) => rec.sample)) {
    meta.appendChild(makeEl("span", "report-sample-badge", "Includes sample data"));
  }
  filters.appendChild(meta);
  reportsBody.appendChild(filters);

  /* ---- KPI cards ---- */
  const kpis = makeEl("div", "report-kpis");
  const kpiData = [
    ["Revenue", formatVND(revenue), "report-kpi-revenue"],
    ["Bills", String(bills.length), "report-kpi-bills"],
    ["Items sold", String(itemsSold), "report-kpi-items"],
    ["Average bill", bills.length ? formatVND(revenue / bills.length) : "—",
      "report-kpi-average"],
  ];
  for (const [label, value, id] of kpiData) {
    const card = makeEl("div", "report-kpi");
    card.appendChild(makeEl("div", "report-kpi-label", label));
    const valueEl = makeEl("div", "report-kpi-value", value);
    valueEl.id = id;
    card.appendChild(valueEl);
    kpis.appendChild(card);
  }
  reportsBody.appendChild(kpis);

  if (!bills.length) {
    reportsBody.appendChild(makeEl("p", "panel-note report-empty",
      "No bills match these filters."));
    return;
  }

  /* ---- Breakdowns ---- */
  const grid = makeEl("div", "report-grid");

  const byShift = reportSection("By shift");
  const shiftGroups = shifts.map((shift) => ({
    key: shift.id, label: shift.name,
    sub: shift.start + "–" + shift.end, revenue: 0, bills: 0,
  }));
  const offGroup = { key: "off", label: "Off-shift", sub: "", revenue: 0, bills: 0 };
  for (const rec of bills) {
    const group = shiftGroups.find((g) => g.key === rec.shiftId) || offGroup;
    group.revenue += rec.total;
    group.bills += 1;
  }
  const shiftRows = offGroup.bills ? [...shiftGroups, offGroup] : shiftGroups;
  const maxShiftRevenue = Math.max(1, ...shiftRows.map((g) => g.revenue));
  shiftRows.forEach((group, i) => {
    byShift.appendChild(reportBarRow(group.label,
      group.sub + (group.sub ? " · " : "") + group.bills +
        (group.bills === 1 ? " bill" : " bills"),
      formatVND(group.revenue),
      group.revenue / maxShiftRevenue * 100,
      REPORT_PALETTE[i % REPORT_PALETTE.length]));
  });
  grid.appendChild(byShift);

  const byStaff = reportSection("By staff");
  const staffGroups = new Map();
  for (const rec of bills) {
    const id = rec.closedBy && rec.closedBy.id ? rec.closedBy.id : "__none";
    if (!staffGroups.has(id)) {
      staffGroups.set(id, {
        id, name: rec.closedBy ? rec.closedBy.name : "Unknown",
        revenue: 0, bills: 0, items: 0,
      });
    }
    const group = staffGroups.get(id);
    group.revenue += rec.total;
    group.bills += 1;
    group.items += rec.itemCount;
  }
  const staffRows = [...staffGroups.values()]
    .sort((a, b) => b.revenue - a.revenue);
  const maxStaffRevenue = Math.max(1, ...staffRows.map((g) => g.revenue));
  for (const group of staffRows) {
    const person = staffById(group.id);
    byStaff.appendChild(reportBarRow(group.name,
      group.bills + (group.bills === 1 ? " bill" : " bills") +
        " · " + group.items + " items",
      formatVND(group.revenue),
      group.revenue / maxStaffRevenue * 100,
      person ? (ROLE_COLORS[person.role] || "#8a7f63") : "#9aa0a6"));
  }
  grid.appendChild(byStaff);

  const topItems = reportSection("Top items");
  const itemGroups = new Map();
  for (const rec of bills) {
    for (const line of rec.lines) {
      if (!itemGroups.has(line.name)) {
        itemGroups.set(line.name, { name: line.name, qty: 0, revenue: 0 });
      }
      const group = itemGroups.get(line.name);
      group.qty += line.qty;
      group.revenue += line.qty * line.unitPrice;
    }
  }
  const itemRows = [...itemGroups.values()]
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, 8);
  const maxItemQty = Math.max(1, ...itemRows.map((g) => g.qty));
  itemRows.forEach((group, i) => {
    topItems.appendChild(reportBarRow(group.name, "× " + group.qty,
      formatVND(group.revenue),
      group.qty / maxItemQty * 100,
      REPORT_PALETTE[i % REPORT_PALETTE.length]));
  });
  grid.appendChild(topItems);

  const byHour = reportSection("Revenue by hour");
  byHour.classList.add("report-hours-section");
  const hourRevenue = new Map();
  for (const rec of bills) {
    const hour = new Date(rec.closedAt).getHours();
    hourRevenue.set(hour, (hourRevenue.get(hour) || 0) + rec.total);
  }
  const presentHours = [...hourRevenue.keys()];
  const firstHour = Math.min(6, ...presentHours);
  const lastHour = Math.max(22, ...presentHours);
  const maxHourRevenue = Math.max(1, ...hourRevenue.values());
  const hoursEl = makeEl("div", "report-hours");
  let peakHour = firstHour;
  for (let hour = firstHour; hour <= lastHour; hour++) {
    const value = hourRevenue.get(hour) || 0;
    if (value > (hourRevenue.get(peakHour) || 0)) peakHour = hour;
    const col = makeEl("div", "report-hour");
    col.title = String(hour).padStart(2, "0") + ":00 · " + formatVND(value);
    const barWrap = makeEl("div", "report-hour-bar-wrap");
    const bar = makeEl("div", "report-hour-bar");
    bar.style.height = Math.max(value ? 4 : 0, value / maxHourRevenue * 100) + "%";
    barWrap.appendChild(bar);
    col.appendChild(barWrap);
    col.appendChild(makeEl("div", "report-hour-label", String(hour)));
    hoursEl.appendChild(col);
  }
  byHour.appendChild(hoursEl);
  byHour.appendChild(makeEl("p", "report-hour-peak",
    "Peak " + String(peakHour).padStart(2, "0") + ":00 · " +
    formatVND(hourRevenue.get(peakHour) || 0)));
  grid.appendChild(byHour);
  reportsBody.appendChild(grid);

  /* ---- Bills list ---- */
  const listSection = reportSection("Bills");
  const list = makeEl("div", "report-bills");
  const shown = bills.slice(0, 200);
  for (const rec of shown) {
    const closed = new Date(rec.closedAt);
    const row = makeEl("button", "report-bill" +
      (expandedBillId === rec.id ? " expanded" : ""));
    row.type = "button";
    row.dataset.billId = rec.id;
    row.setAttribute("aria-expanded", String(expandedBillId === rec.id));
    row.setAttribute("aria-label", "Bill " + rec.tableName + " " +
      formatTime(closed) + " " + formatVND(rec.total));
    const when = range.startKey === range.endKey
      ? formatTime(closed)
      : dateKey(closed).slice(5) + " " + formatTime(closed);
    row.appendChild(makeEl("span", "report-bill-time", when));
    const tableCell = makeEl("span", "report-bill-table", rec.tableName);
    if (rec.type === "takeaway" || rec.type === "mixed") {
      const typeBadge = makeEl("span", "report-type-badge",
        rec.type === "takeaway" ? "TA" : "Mixed");
      typeBadge.title = rec.type === "takeaway"
        ? "Takeaway bill" : "Dine-in + takeaway bill";
      tableCell.appendChild(typeBadge);
    }
    if (rec.sample) {
      tableCell.appendChild(makeEl("span", "report-sample-badge", "Sample"));
    }
    row.appendChild(tableCell);
    row.appendChild(makeEl("span", "report-bill-shift", rec.shiftName));
    row.appendChild(makeEl("span", "report-bill-staff",
      rec.closedBy ? rec.closedBy.name : "—"));
    row.appendChild(makeEl("span", "report-bill-items",
      rec.itemCount + (rec.itemCount === 1 ? " item" : " items")));
    row.appendChild(makeEl("span", "report-bill-total", formatVND(rec.total)));
    const chevron = makeEl("span", "report-bill-chevron");
    chevron.innerHTML = iconSvg("chevronRight");
    row.appendChild(chevron);
    row.addEventListener("click", () => {
      expandedBillId = expandedBillId === rec.id ? null : rec.id;
      renderReport();
    });
    list.appendChild(row);
    if (expandedBillId === rec.id) {
      const detail = makeEl("div", "report-bill-detail");
      for (const line of rec.lines) {
        const lineRow = makeEl("div", "report-bill-line");
        const summary = lineOptionsSummary(line);
        lineRow.appendChild(makeEl("span", "report-bill-line-name",
          line.name + (summary ? " (" + summary + ")" : "") +
          (line.takeaway ? " · TAKEAWAY" : "")));
        lineRow.appendChild(makeEl("span", "report-bill-line-qty",
          "× " + line.qty));
        lineRow.appendChild(makeEl("span", "report-bill-line-amount",
          formatVND(line.qty * line.unitPrice)));
        detail.appendChild(lineRow);
      }
      if (String(rec.note || "").trim()) {
        detail.appendChild(makeEl("p", "report-bill-note",
          "Note: " + String(rec.note).trim()));
      }
      detail.appendChild(makeEl("p", "report-bill-meta",
        "Opened " + formatDateTime(new Date(rec.openedAt)) +
        (rec.openedBy ? " · Served by " + rec.openedBy.name : "") +
        " · Closed " + formatDateTime(closed) +
        (rec.closedBy ? " · Closed by " + rec.closedBy.name : "") +
        (rec.group ? " · " + rec.group : "")));
      list.appendChild(detail);
    }
  }
  if (bills.length > shown.length) {
    list.appendChild(makeEl("p", "panel-note",
      "Showing first " + shown.length + " of " + bills.length + " bills."));
  }
  listSection.appendChild(list);
  reportsBody.appendChild(listSection);
}

/* Refresh elapsed / in-min / soon / long states in place only — a full
   render here would steal focus from a note / table-name / reservation
   input being typed in. Table cards live on the canvas, so rebuilding
   their inner content cannot touch panel inputs. */
function minuteTick() {
  for (const el of tablesEl.querySelectorAll(".table")) {
    const t = tableById(el.dataset.id);
    if (t) fillTableCard(el, t);
  }
  const openedEl = orderBodyEl.querySelector(".order-opened");
  const serviceOrder = serviceTableId ? orderFor(serviceTableId) : null;
  if (openedEl && serviceOrder) {
    openedEl.textContent = "Opened " + formatTime(new Date(serviceOrder.openedAt)) +
      " · " + elapsedMinutes(serviceOrder) + " min";
  }
  const timingEl = orderBodyEl.querySelector(".reservation-timing");
  const serviceReservation = serviceTableId ? reservationFor(serviceTableId) : null;
  if (timingEl && serviceReservation) {
    timingEl.textContent = reservationTimingText(serviceReservation);
    timingEl.classList.toggle("warn", reservationDiffMinutes(serviceReservation) < 0);
  }
  const taOpenedEl = takeawayBody.querySelector(".ta-opened");
  const activeTa = takeawayOrderById(activeTakeawayId);
  if (taOpenedEl && activeTa) {
    taOpenedEl.textContent = "Opened " +
      formatTime(new Date(activeTa.openedAt)) + " · " +
      elapsedMinutes(activeTa) + " min";
  }
  if (panelStates.takeaway === "open" && takeawayView === "list") {
    renderTakeawayPanel();
  }
  renderStatus();
  renderPanelChrome();
}
setInterval(minuteTick, 60000); // refresh elapsed minutes / badges

/* Small API for smoke tests / debugging. */
window.CafeManager = {
  getTables: () => tables.map((t) => ({ ...t })),
  selectTable: (id) => { selectedId = id; expandPanel(); render(); },
  minuteTick,
  isPanelCollapsed: () => panelCollapsed,
  isDetailAutoMinimized: () => detailAutoMinimized,
  getPanelStates: () => ({ ...panelStates }),
  getViewportClass: viewportClass,
  minimizePanel,
  restorePanel,
  addTableInView,
  centerView,
  getView: () => ({ viewX, viewY, grid: GRID }),
  getMode: () => mode,
  setMode,
  openTableOrder,
  getMenu: () => JSON.parse(JSON.stringify(menu)),
  openMenuManager,
  getMenuManagerTab: () => menuManagerTab,
  makeScrollableStrip,
  scrollStripTabIntoView,
  isMenuItemDialogOpen: () => Boolean(menuItemDialog),
  isMenuCategoriesDialogOpen: () => menuCategoriesDialogOpen,
  setItemAvatar,
  avatarCropRect,
  presetForItem,
  getOrders: () => JSON.parse(JSON.stringify(orders)),
  getReservations: () => JSON.parse(JSON.stringify(reservations)),
  getPaid: () => JSON.parse(JSON.stringify(paid)),
  getSales: () => JSON.parse(JSON.stringify(sales)),
  getTakeaway: () => JSON.parse(JSON.stringify(takeaway)),
  getNotes: () => JSON.parse(JSON.stringify(notes)),
  openNotesPanel,
  notesBadgeCount,
  openTakeawayPanel,
  createTakeawayOrder: () => {
    const order = createTakeawayOrder();
    openPanel("takeaway");
    openTakeawayOrder(order.id);
    render();
    return { ...order };
  },
  openReport,
  closeReport,
  reportCsv: () => reportCsv(filteredSales()),
  getTableStatus: (id) => tableStatus(tableById(id)),
  getStaff: () => JSON.parse(JSON.stringify(staff)),
  getShifts: () => JSON.parse(JSON.stringify(shifts)),
  getSchedule: () => JSON.parse(JSON.stringify(schedule)),
  getCurrentStaffId: () => currentStaffId,
  getSession: () => (session ? { ...session } : null),
  isManager,
  logout,
  openStaffManager,
  onDutyNow: () => onDutyNow().map((d) => ({
    shiftId: d.shift.id, shiftName: d.shift.name,
    staffIds: d.members.map((m) => m.id),
  })),
  shiftDurationMinutes,
  weeklyHours: (weekStartKey) => weeklyHours(
    weekStartKey ? parseDateKey(weekStartKey) : scheduleWeekStart),
};
