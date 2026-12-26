// Schema dữ liệu đặc thù — trái tim của khung, theo cách Twenty sinh UI từ metadata.
// Hiện để RỖNG: chưa có nghiệp vụ. Khi xây nghiệp vụ, khai báo object ở đây là
// sidebar, bảng record, side panel chi tiết và command menu tự có theo.
//
// Ví dụ (bỏ comment và đổi tên theo nghiệp vụ thật):
//
// export const OBJECTS = {
//   items: {
//     label: 'Items', singular: 'Item', icon: 'list', color: '#4762d5', shape: 'square',
//     columns: [
//       { key: 'name',   label: 'Items',  icon: 'list',     type: 'name',   width: 260 },
//       { key: 'status', label: 'Status', icon: 'layers',   type: 'tag',    width: 140,
//         options: ['Todo', 'In progress', 'Done'] },
//       { key: 'amount', label: 'Amount', icon: 'dollar',   type: 'money',  width: 130 },
//       { key: 'due',    label: 'Due',    icon: 'calendar', type: 'date',   width: 150 },
//       { key: 'owner',  label: 'Owner',  icon: 'user',     type: 'person', width: 170 },
//     ],
//   },
// };
//
// type hỗ trợ: name | text | number | money | date | tag (kèm options) |
//              email | url | person | relation.
// Mỗi record tự có id + createdAt/updatedAt do repository cấp.
export const OBJECTS = {};

export const FIELD_TYPES = ['name', 'text', 'number', 'money', 'date', 'tag',
  'email', 'url', 'person', 'relation'];
