// Schema object/field — trái tim của Twenty: UI sinh từ metadata này, không hard-code từng màn.
// Thêm object mới = thêm 1 entry ở đây (+ seed), table/board/detail tự có.
export const OBJECTS = {
  companies: {
    label: 'Companies', singular: 'Company', icon: 'building', color: '#4762d5', shape: 'square',
    columns: [
      { key: 'name', label: 'Companies', icon: 'building', type: 'name', width: 240 },
      { key: 'url', label: 'Url', icon: 'link', type: 'url', width: 190 },
      { key: 'industry', label: 'Industry', icon: 'briefcase', type: 'tag', width: 150 },
      { key: 'employees', label: 'Employees', icon: 'users', type: 'number', width: 130 },
      { key: 'arr', label: 'ARR', icon: 'dollar', type: 'money', width: 130 },
      { key: 'address', label: 'Address', icon: 'mapPin', type: 'text', width: 190 },
      { key: 'owner', label: 'Account owner', icon: 'user', type: 'person', width: 180 },
      { key: 'created', label: 'Creation date', icon: 'calendar', type: 'date', width: 150 },
    ],
    filterField: 'industry', calendarField: 'created',
  },
  people: {
    label: 'People', singular: 'Person', icon: 'users', color: '#d6409f', shape: 'round',
    columns: [
      { key: 'name', label: 'People', icon: 'users', type: 'name', width: 240 },
      { key: 'email', label: 'Email', icon: 'mail', type: 'email', width: 230 },
      { key: 'phone', label: 'Phone', icon: 'phone', type: 'text', width: 160 },
      { key: 'company', label: 'Company', icon: 'building', type: 'relation', width: 200 },
      { key: 'jobTitle', label: 'Job title', icon: 'briefcase', type: 'text', width: 180 },
      { key: 'city', label: 'City', icon: 'mapPin', type: 'text', width: 150 },
      { key: 'created', label: 'Creation date', icon: 'calendar', type: 'date', width: 150 },
    ],
    filterField: 'company', calendarField: 'created',
  },
  opportunities: {
    label: 'Opportunities', singular: 'Opportunity', icon: 'target', color: '#e5484d', shape: 'square',
    columns: [
      { key: 'name', label: 'Opportunities', icon: 'target', type: 'name', width: 260 },
      { key: 'amount', label: 'Amount', icon: 'dollar', type: 'money', width: 140 },
      { key: 'stage', label: 'Stage', icon: 'layers', type: 'tag', width: 150 },
      { key: 'company', label: 'Company', icon: 'building', type: 'relation', width: 200 },
      { key: 'contact', label: 'Point of contact', icon: 'user', type: 'person', width: 190 },
      { key: 'closeDate', label: 'Close date', icon: 'calendar', type: 'date', width: 150 },
      { key: 'owner', label: 'Owner', icon: 'user', type: 'person', width: 170 },
    ],
    filterField: 'stage', boardField: 'stage', calendarField: 'closeDate',
    stages: ['New', 'Screening', 'Meeting', 'Proposal', 'Customer'],
    // Trường trên thẻ kanban (Options → Fields): thứ tự + hiện mặc định
    // khớp view "By Stage" thật (đọc qua API 2026-12-23); stage/owner ẩn sẵn.
    boardFields: [
      { key: 'amount', label: 'Amount', icon: 'dollar', visible: true },
      { key: 'createdBy', label: 'Created by', icon: 'user', visible: true },
      { key: 'closeDate', label: 'Close date', icon: 'calendar', visible: true },
      { key: 'company', label: 'Company', icon: 'building', visible: true },
      { key: 'contact', label: 'Point of contact', icon: 'user', visible: true },
      { key: 'stage', label: 'Stage', icon: 'layers', visible: false },
      { key: 'owner', label: 'Owner', icon: 'user', visible: false },
    ],
  },
  tasks: {
    label: 'Tasks', singular: 'Task', icon: 'checkSquare', color: '#30a46c', shape: 'square',
    columns: [
      { key: 'name', label: 'Tasks', icon: 'checkSquare', type: 'name', width: 320 },
      { key: 'status', label: 'Status', icon: 'layers', type: 'tag', width: 140 },
      { key: 'due', label: 'Due date', icon: 'calendar', type: 'date', width: 150 },
      { key: 'assignee', label: 'Assignee', icon: 'user', type: 'person', width: 180 },
      { key: 'related', label: 'Related to', icon: 'building', type: 'relation', width: 200 },
    ],
    filterField: 'status', calendarField: 'due',
  },
  notes: {
    label: 'Notes', singular: 'Note', icon: 'note', color: '#f76b15', shape: 'square',
    columns: [
      { key: 'name', label: 'Notes', icon: 'note', type: 'name', width: 340 },
      { key: 'body', label: 'Body', icon: 'file', type: 'text', width: 360 },
      { key: 'author', label: 'Author', icon: 'user', type: 'person', width: 180 },
      { key: 'created', label: 'Creation date', icon: 'calendar', type: 'date', width: 150 },
    ],
    filterField: 'author', calendarField: 'created',
  },
};
export const NAV = [
  { section: 'Workspace', items: ['companies', 'people', 'opportunities', 'tasks', 'notes'] },
  { section: 'Workspace', items: [
    { id: 'dashboards', label: 'Dashboards', icon: 'dashboard', color: '#0091ff' },
    { id: 'workflows', label: 'Workflows', icon: 'workflow', color: '#8e4ec6' },
  ]},
];
export const MEMBERS = ['Alex Rivera', 'Jordan Kim', 'Sam Chen', 'Taylor Nguyen', 'Morgan Lee'];
