// Cấu hình app khung. Đổi tên app/workspace và khai báo menu ở đây —
// sidebar, command menu (⌘K) và routing tự theo cấu hình này.
export const APP = {
  name: 'App',
  workspace: 'Workspace',
};

// Mỗi mục: { id, label, icon, color } — id trùng với route trong src/app/app.js.
// Mục có `children` thành cây menu gập (kiểu Automations/Campaigns của Twenty).
export const NAV = [
  {
    section: 'Workspace',
    items: [
      { id: 'home', label: 'Home', icon: 'home', color: '#4762d5' },
      {
        id: 'examples', label: 'Examples', icon: 'layout', color: '#8e4ec6',
        children: [
          { id: 'blank', label: 'Blank page', icon: 'file', color: '#999' },
        ],
      },
    ],
  },
];

// Danh sách trang phẳng (cho command menu + kiểm tra route hợp lệ).
export const PAGES = NAV.flatMap((g) =>
  g.items.flatMap((it) => (it.children ? it.children : [it])));
