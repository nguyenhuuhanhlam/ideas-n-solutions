'use strict';
/* App demo bán hàng phân bón & thuốc BVTV — vanilla JS, dữ liệu localStorage. */
var LS_KEY = 'agri-sales-demo-v1';

/* ================= Tiện ích ================= */
function $(sel, root) { return (root || document).querySelector(sel); }
function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function fmtMoney(n) {
  n = Math.round(Number(n) || 0);
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
}
function fmtNum(n) {
  n = Math.round(Number(n) || 0);
  return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function todayISO() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function addDays(iso, days) {
  var p = iso.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2] + days);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function daysBetween(a, b) { // b - a, theo ngày
  var pa = a.split('-'), pb = b.split('-');
  return Math.round((new Date(+pb[0], +pb[1] - 1, +pb[2]) - new Date(+pa[0], +pa[1] - 1, +pa[2])) / 86400000);
}
function fmtDate(iso) {
  if (!iso) return '—';
  var p = iso.split('-');
  return p[2] + '/' + p[1] + '/' + p[0];
}
function uid(prefix, seq) { return prefix + '-' + String(seq).padStart(4, '0'); }
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ================= Danh mục cố định ================= */
var ROLES = {
  admin: 'Quản trị', manager: 'Quản lý', sales: 'Nhân viên thị trường',
  tech: 'Nhân viên kỹ thuật', warehouse: 'Thủ kho', accountant: 'Kế toán công nợ'
};
/* Icon nét 16px kiểu Twenty (SVG stroke, currentColor). */
function navIcon(paths) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
}
var MODULES = [
  { id: 'dashboard', color: '#3b82f6', label: 'Tổng quan', roles: ['admin', 'manager', 'sales', 'tech', 'warehouse', 'accountant'],
    icon: navIcon('<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>') },
  { id: 'sales', color: '#16a34a', label: 'Bán hàng', roles: ['admin', 'manager', 'sales', 'accountant'],
    icon: navIcon('<circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/><path d="M3 3h2l2.4 12.2a1.5 1.5 0 0 0 1.5 1.2h7.9a1.5 1.5 0 0 0 1.5-1.2L20 7H6"/>') },
  { id: 'stock', color: '#d97706', label: 'Sản phẩm & Kho', roles: ['admin', 'manager', 'sales', 'tech', 'warehouse', 'accountant'],
    icon: navIcon('<path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z"/><path d="M4 7l8 4 8-4"/><path d="M12 11v10"/>') },
  { id: 'customers', color: '#8b5cf6', label: 'Khách hàng & Công nợ', roles: ['admin', 'manager', 'sales', 'accountant'],
    icon: navIcon('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M16 5.4a3.2 3.2 0 0 1 0 5.9M17.8 15.4c1.6.7 2.5 2.2 2.9 4.6"/>') },
  { id: 'suppliers', color: '#0d9488', label: 'Nhà cung cấp & Phải trả', roles: ['admin', 'manager', 'warehouse', 'accountant'],
    icon: navIcon('<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7z"/><circle cx="7" cy="18.5" r="1.8"/><circle cx="17" cy="18.5" r="1.8"/>') },
  { id: 'promos', color: '#e11d48', label: 'Khuyến mại', roles: ['admin', 'manager', 'sales', 'accountant'],
    icon: navIcon('<path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="8" cy="8" r="1.6"/>') },
  { id: 'employees', color: '#6366f1', label: 'Nhân viên', roles: ['admin', 'manager'],
    icon: navIcon('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.8 17c.5-1.8 1.7-2.7 3.2-2.7s2.7.9 3.2 2.7M15.5 9.5h3M15.5 13h3"/>') },
  { id: 'reports', color: '#0891b2', label: 'Báo cáo', roles: ['admin', 'manager', 'accountant'],
    icon: navIcon('<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>') }
];
var CUSTOMER_TYPES = ['Đại lý cấp 1', 'Đại lý cấp 2', 'Cửa hàng VTNN', 'Hợp tác xã', 'Nông dân'];
function isDealerType(t) { return t !== 'Nông dân'; }

/* Sản phẩm mẫu: [sku, tên, nhóm, hoạt chất/hàm lượng, quy cách, đơn vị, giá nhập, giá lẻ, giá đại lý, tồn tối thiểu, ghi chú cây trồng/dịch hại] */
var PRODUCT_SEED = [
  ['PB-NPK16168', 'NPK 16-16-8 Nông Phát', 'Phân bón vô cơ', '16%N – 16%P₂O₅ – 8%K₂O', 'Bao 50kg', 'bao', 735000, 880000, 825000, 120, 'Lúa, cây ăn trái'],
  ['PB-NPK202015', 'NPK 20-20-15 Đồng Xanh', 'Phân bón vô cơ', '20%N – 20%P₂O₅ – 15%K₂O', 'Bao 50kg', 'bao', 890000, 1050000, 985000, 100, 'Lúa, rau màu'],
  ['PB-NPK151515', 'NPK 15-15-15 Mùa Vàng', 'Phân bón vô cơ', '15%N – 15%P₂O₅ – 15%K₂O', 'Bao 50kg', 'bao', 760000, 905000, 850000, 100, 'Đa cây trồng'],
  ['PB-URE46', 'Urê 46%N Sông Hậu', 'Phân bón vô cơ', '46%N', 'Bao 50kg', 'bao', 495000, 595000, 555000, 150, 'Lúa, ngô'],
  ['PB-DAP1846', 'DAP 18-46 Nông Phát', 'Phân bón vô cơ', '18%N – 46%P₂O₅', 'Bao 50kg', 'bao', 985000, 1160000, 1090000, 80, 'Bón lót lúa, rau'],
  ['PB-KALI60', 'Kali clorua 60%K₂O', 'Phân bón vô cơ', '60%K₂O', 'Bao 50kg', 'bao', 640000, 760000, 715000, 80, 'Lúa, cây ăn trái'],
  ['PB-SULAN', 'Super lân Đồng Xanh', 'Phân bón vô cơ', '16%P₂O₅', 'Bao 50kg', 'bao', 285000, 350000, 325000, 60, 'Bón lót'],
  ['PB-NPK250505', 'NPK 25-5-5 chuyên thúc lúa', 'Phân bón vô cơ', '25%N – 5%P₂O₅ – 5%K₂O', 'Bao 50kg', 'bao', 690000, 820000, 770000, 80, 'Thúc đẻ nhánh lúa'],
  ['PB-SA21', 'Phân SA 21%N', 'Phân bón vô cơ', '21%N – 24%S', 'Bao 50kg', 'bao', 340000, 415000, 385000, 60, 'Lúa, mía'],
  ['PB-NPK180422', 'NPK 18-4-22 nuôi trái', 'Phân bón vô cơ', '18%N – 4%P₂O₅ – 22%K₂O', 'Bao 50kg', 'bao', 815000, 965000, 905000, 60, 'Cây ăn trái, nuôi trái'],
  ['PB-HC-VIEN', 'Phân hữu cơ viên nén Nông Phát', 'Phân hữu cơ & vi sinh', 'Hữu cơ ≥45%', 'Bao 25kg', 'bao', 215000, 275000, 250000, 100, 'Rau màu, cây ăn trái'],
  ['PB-HCVS', 'Phân hữu cơ vi sinh Đồng Xanh', 'Phân hữu cơ & vi sinh', 'Hữu cơ + vi sinh vật có ích', 'Bao 25kg', 'bao', 185000, 240000, 218000, 100, 'Cải tạo đất'],
  ['PB-PHANGA', 'Phân gà xử lý Mùa Vàng', 'Phân hữu cơ & vi sinh', 'Phân gà ủ hoai', 'Bao 25kg', 'bao', 145000, 190000, 172000, 80, 'Rau, cây ăn trái'],
  ['PB-HUMIC', 'Humic acid 70% dạng vảy', 'Phân hữu cơ & vi sinh', 'Axit humic 70%', 'Gói 1kg', 'gói', 68000, 95000, 85000, 100, 'Kích rễ, cải tạo đất'],
  ['PB-TRICHO', 'Trichoderma spp. 10⁸ CFU/g', 'Phân hữu cơ & vi sinh', 'Nấm Trichoderma', 'Gói 1kg', 'gói', 42000, 65000, 56000, 40, 'Phòng nấm bệnh trong đất'],
  ['PB-VS-DAM', 'Vi sinh cố định đạm', 'Phân hữu cơ & vi sinh', 'Azotobacter + Azospirillum', 'Gói 500g', 'gói', 36000, 55000, 47000, 60, 'Lúa, rau màu'],
  ['PB-BL202020', 'Phân bón lá NPK 20-20-20+TE', 'Phân bón lá', '20-20-20 + vi lượng', 'Gói 500g', 'gói', 54000, 78000, 68000, 120, 'Phun lá đa cây trồng'],
  ['PB-BL-CABO', 'Canxi – Bo dạng lỏng', 'Phân bón lá', 'Ca 12% – B 1%', 'Chai 500ml', 'chai', 62000, 92000, 80000, 60, 'Chống rụng trái, nứt trái'],
  ['PB-BL-AMINO', 'Amino acid thủy phân', 'Phân bón lá', 'Amino acid 15%', 'Chai 500ml', 'chai', 78000, 115000, 100000, 60, 'Phục hồi cây sau stress'],
  ['PB-BL-RONGBIEN', 'Chiết xuất rong biển', 'Phân bón lá', 'Rong biển + cytokinin tự nhiên', 'Chai 500ml', 'chai', 71000, 105000, 92000, 60, 'Kích thích sinh trưởng'],
  ['PB-BL-SILIC', 'Silic dạng lỏng', 'Phân bón lá', 'SiO₂ 20%', 'Chai 1 lít', 'chai', 88000, 128000, 112000, 50, 'Cứng cây lúa, chống đổ ngã'],
  ['BV-EMA5', 'Emamectin benzoate 5% EC', 'Thuốc trừ sâu', 'Emamectin benzoate 5%', 'Chai 500ml', 'chai', 168000, 235000, 205000, 100, 'Sâu cuốn lá, sâu đục thân lúa · 0,4 lít/ha · ĐK hư cấu 1001/CNĐKT'],
  ['BV-ABA36', 'Abamectin 3.6% EC', 'Thuốc trừ sâu', 'Abamectin 3,6%', 'Chai 500ml', 'chai', 92000, 138000, 120000, 100, 'Nhện đỏ, sâu vẽ bùa · 0,5 lít/ha · ĐK hư cấu 1002/CNĐKT'],
  ['BV-CHLORAN', 'Chlorantraniliprole 35% WG', 'Thuốc trừ sâu', 'Chlorantraniliprole 35%', 'Gói 100g', 'gói', 145000, 198000, 175000, 80, 'Sâu đục thân, sâu cuốn lá lúa · 100g/ha · ĐK hư cấu 1003/CNĐKT'],
  ['BV-LAMBDA', 'Lambda-cyhalothrin 25% EC', 'Thuốc trừ sâu', 'Lambda-cyhalothrin 25%', 'Chai 250ml', 'chai', 58000, 85000, 74000, 80, 'Rầy, bọ trĩ · 0,3 lít/ha · ĐK hư cấu 1004/CNĐKT'],
  ['BV-IMIDA', 'Imidacloprid 20% SL', 'Thuốc trừ sâu', 'Imidacloprid 200g/lít', 'Chai 500ml', 'chai', 84000, 122000, 106000, 80, 'Rầy nâu, rệp · 0,4 lít/ha · ĐK hư cấu 1005/CNĐKT'],
  ['BV-PROFE', 'Profenofos 50% EC', 'Thuốc trừ sâu', 'Profenofos 500g/lít', 'Chai 500ml', 'chai', 99000, 142000, 124000, 60, 'Sâu ăn lá rau màu · 0,8 lít/ha · ĐK hư cấu 1006/CNĐKT'],
  ['BV-DAUKHOANG', 'Dầu khoáng SK 99% EC', 'Thuốc trừ sâu', 'Dầu khoáng 99%', 'Chai 1 lít', 'chai', 76000, 110000, 96000, 50, 'Nhện, rệp sáp cây ăn trái · 1 lít/200 lít nước · ĐK hư cấu 1007/CNĐKT'],
  ['BV-AZODIFE', 'Azoxystrobin + Difenoconazole 325SC', 'Thuốc trừ bệnh', 'Azoxystrobin 200 + Difenoconazole 125g/lít', 'Chai 250ml', 'chai', 186000, 258000, 228000, 80, 'Đạo ôn, lem lép hạt lúa · 0,5 lít/ha · ĐK hư cấu 2001/CNĐKT'],
  ['BV-TRICY', 'Tricyclazole 75% WP', 'Thuốc trừ bệnh', 'Tricyclazole 75%', 'Gói 100g', 'gói', 39000, 58000, 50000, 100, 'Đạo ôn lá, cổ bông lúa · 300g/ha · ĐK hư cấu 2002/CNĐKT'],
  ['BV-MANCO', 'Mancozeb 80% WP', 'Thuốc trừ bệnh', 'Mancozeb 80%', 'Gói 1kg', 'gói', 96000, 135000, 118000, 60, 'Sương mai, thán thư · 2kg/ha · ĐK hư cấu 2003/CNĐKT'],
  ['BV-HEXA', 'Hexaconazole 5% SC', 'Thuốc trừ bệnh', 'Hexaconazole 50g/lít', 'Chai 500ml', 'chai', 88000, 126000, 110000, 80, 'Khô vằn lúa · 0,8 lít/ha · ĐK hư cấu 2004/CNĐKT'],
  ['BV-METALA', 'Metalaxyl 35% WP', 'Thuốc trừ bệnh', 'Metalaxyl 35%', 'Gói 100g', 'gói', 47000, 70000, 60000, 60, 'Thối rễ, sương mai · 400g/ha · ĐK hư cấu 2005/CNĐKT'],
  ['BV-DONG', 'Copper hydroxide 77% WP', 'Thuốc trừ bệnh', 'Copper hydroxide 77%', 'Gói 500g', 'gói', 82000, 118000, 102000, 50, 'Vi khuẩn, nấm bệnh cây ăn trái · 1kg/ha · ĐK hư cấu 2006/CNĐKT'],
  ['BV-PROPI', 'Propiconazole 25% EC', 'Thuốc trừ bệnh', 'Propiconazole 250g/lít', 'Chai 250ml', 'chai', 104000, 148000, 130000, 60, 'Đốm vằn, gỉ sắt · 0,5 lít/ha · ĐK hư cấu 2007/CNĐKT'],
  ['BV-GLUFO', 'Glufosinate ammonium 20% SL', 'Thuốc trừ cỏ', 'Glufosinate ammonium 200g/lít', 'Chai 1 lít', 'chai', 132000, 185000, 162000, 80, 'Cỏ dại vườn cây, bờ ruộng · 2 lít/ha · ĐK hư cấu 3001/CNĐKT'],
  ['BV-BISPY', 'Bispyribac sodium 10% SC', 'Thuốc trừ cỏ', 'Bispyribac sodium 100g/lít', 'Chai 250ml', 'chai', 118000, 165000, 145000, 60, 'Cỏ lồng vực, cỏ chác lúa · 0,3 lít/ha · ĐK hư cấu 3002/CNĐKT'],
  ['BV-PRETILA', 'Pretilachlor 30% EC', 'Thuốc trừ cỏ', 'Pretilachlor 300g/lít', 'Chai 500ml', 'chai', 79000, 112000, 98000, 80, 'Cỏ tiền nảy mầm ruộng lúa · 1 lít/ha · ĐK hư cấu 3003/CNĐKT'],
  ['BV-GA3', 'Gibberellic acid GA3 20% TB', 'Điều hòa sinh trưởng', 'GA3 20%', 'Gói 10g (hộp 10 gói)', 'gói', 26000, 40000, 34000, 60, 'Kích thích trổ, giãn trái · theo nhãn · ĐK hư cấu 4001/CNĐKT'],
  ['BV-NAA', 'NAA 2% SL chống rụng trái', 'Điều hòa sinh trưởng', 'Naphthalene acetic acid 2%', 'Chai 100ml', 'chai', 34000, 52000, 45000, 50, 'Chống rụng trái non · 100ml/200 lít nước · ĐK hư cấu 4002/CNĐKT']
];

var EMPLOYEE_SEED = [
  ['NV01', 'Nguyễn Văn An', 'Giám đốc', 'admin', 'Toàn vùng', 0],
  ['NV02', 'Trần Thị Bình', 'Trưởng phòng kinh doanh', 'manager', 'Toàn vùng', 0.3],
  ['NV03', 'Lê Văn Cường', 'Nhân viên thị trường', 'sales', 'An Giang – Kiên Giang', 1.5],
  ['NV04', 'Phạm Thị Dung', 'Nhân viên thị trường', 'sales', 'Đồng Tháp – Cần Thơ', 1.2],
  ['NV05', 'Hoàng Văn Em', 'Nhân viên thị trường', 'sales', 'Hậu Giang – Sóc Trăng', 1.0],
  ['NV06', 'Vũ Thị Phượng', 'Nhân viên kỹ thuật', 'tech', 'Hỗ trợ kỹ thuật toàn vùng', 0],
  ['NV07', 'Đỗ Văn Giang', 'Thủ kho', 'warehouse', 'Kho chính', 0],
  ['NV08', 'Bùi Thị Hà', 'Kế toán công nợ', 'accountant', 'Văn phòng', 0]
];

/* [tên, loại, địa bàn, NV phụ trách, hạn mức (triệu), kỳ hạn ngày (0 = sau thu hoạch)] */
var CUSTOMER_SEED = [
  ['Đại lý VTNN Tân Tiến', 'Đại lý cấp 1', 'Long Xuyên, An Giang', 'NV03', 600, 60],
  ['Đại lý Minh Khai', 'Đại lý cấp 1', 'Châu Đốc, An Giang', 'NV03', 500, 60],
  ['Cửa hàng VTNN Sáu Huệ', 'Cửa hàng VTNN', 'Thoại Sơn, An Giang', 'NV03', 180, 30],
  ['Đại lý Phú Cường', 'Đại lý cấp 2', 'Rạch Giá, Kiên Giang', 'NV03', 300, 45],
  ['HTX Nông nghiệp Hòa Bình', 'Hợp tác xã', 'Tri Tôn, An Giang', 'NV03', 250, 0],
  ['Đại lý VTNN Đồng Tâm', 'Đại lý cấp 1', 'Cao Lãnh, Đồng Tháp', 'NV04', 550, 60],
  ['Đại lý Bảy Lúa', 'Đại lý cấp 2', 'Tháp Mười, Đồng Tháp', 'NV04', 280, 45],
  ['Cửa hàng VTNN Út Nhỏ', 'Cửa hàng VTNN', 'Cờ Đỏ, Cần Thơ', 'NV04', 150, 30],
  ['HTX Lúa Chất Lượng Cao', 'Hợp tác xã', 'Vĩnh Thạnh, Cần Thơ', 'NV04', 320, 0],
  ['Đại lý VTNN Hậu Giang', 'Đại lý cấp 1', 'Vị Thanh, Hậu Giang', 'NV05', 480, 60],
  ['Đại lý Tư Sang', 'Đại lý cấp 2', 'Ngã Bảy, Hậu Giang', 'NV05', 260, 45],
  ['Cửa hàng VTNN Năm Căn', 'Cửa hàng VTNN', 'Mỹ Xuyên, Sóc Trăng', 'NV05', 140, 30],
  ['Anh Ba Lúa (nông dân)', 'Nông dân', 'Châu Thành, An Giang', 'NV03', 30, 30],
  ['Chị Tư Sen (nông dân)', 'Nông dân', 'Lấp Vò, Đồng Tháp', 'NV04', 25, 30],
  ['Anh Út Xoài (nông dân)', 'Nông dân', 'Kế Sách, Sóc Trăng', 'NV05', 40, 0]
];

var SUPPLIER_SEED = [
  ['Công ty Phân bón Miền Tây (demo)', 'Phân bón vô cơ', 'Cần Thơ', 45],
  ['Công ty Hữu cơ Xanh (demo)', 'Phân hữu cơ, vi sinh, bón lá', 'Long An', 30],
  ['Công ty BVTV An Nông (demo)', 'Thuốc trừ sâu/bệnh', 'TP. Hồ Chí Minh', 60],
  ['Công ty Hóa chất Nông nghiệp Mekong (demo)', 'Thuốc trừ cỏ, điều hòa sinh trưởng', 'Cần Thơ', 45],
  ['Công ty Vật tư Tổng hợp Sông Hậu (demo)', 'Hàng tổng hợp', 'An Giang', 30]
];
function supplierForGroup(group) {
  if (group === 'Phân bón vô cơ') return 'NCC01';
  if (group === 'Thuốc trừ sâu' || group === 'Thuốc trừ bệnh') return 'NCC03';
  if (group === 'Thuốc trừ cỏ' || group === 'Điều hòa sinh trưởng') return 'NCC04';
  return 'NCC02';
}

/* ================= Logic lõi ================= */
function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
function batchesOf(state, productId) {
  return state.batches.filter(function (b) { return b.productId === productId; })
    .sort(function (a, b) { return a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0; });
}
function stockOf(state, productId) {
  return state.batches.reduce(function (s, b) { return b.productId === productId ? s + b.qty : s; }, 0);
}
function sellableStock(state, productId, date) {
  date = date || todayISO();
  return state.batches.reduce(function (s, b) {
    return (b.productId === productId && b.expiry >= date) ? s + b.qty : s;
  }, 0);
}
function priceFor(product, customer) { return isDealerType(customer.type) ? product.dealerPrice : product.retailPrice; }
function orderRemaining(o) { return Math.max(0, o.total - o.paid); }
function receiptRemaining(r) { return Math.max(0, r.total - r.paid); }
function customerDebt(state, customerId) {
  return state.orders.reduce(function (s, o) { return o.customerId === customerId ? s + orderRemaining(o) : s; }, 0);
}
function customerOverdue(state, customerId, date) {
  date = date || todayISO();
  return state.orders.reduce(function (s, o) {
    return (o.customerId === customerId && o.dueDate < date) ? s + orderRemaining(o) : s;
  }, 0);
}
function supplierDebt(state, supplierId) {
  return state.receipts.reduce(function (s, r) { return r.supplierId === supplierId ? s + receiptRemaining(r) : s; }, 0);
}
function promoActiveOn(p, date) { return p.active && p.start <= date && date <= p.end; }
function promoForCustomer(p, customer) {
  return !p.customerTypes || !p.customerTypes.length || p.customerTypes.indexOf(customer.type) >= 0;
}

function quoteOrder(state, input) {
  var customer = byId(state.customers, input.customerId);
  var date = input.date || todayISO();
  var merged = {}, order = [];
  (input.lines || []).forEach(function (l) {
    if (!l.productId || !(l.qty > 0)) return;
    if (!merged[l.productId]) { merged[l.productId] = { productId: l.productId, qty: 0 }; order.push(merged[l.productId]); }
    merged[l.productId].qty += Number(l.qty);
  });
  var lines = [], giftLines = [], promoDiscounts = [], subtotal = 0, discount = 0;
  order.forEach(function (l) {
    var product = byId(state.products, l.productId);
    var price = priceFor(product, customer);
    var amount = price * l.qty;
    var line = { productId: l.productId, qty: l.qty, price: price, amount: amount, discount: 0, promoId: null, cost: product.importPrice, returnedQty: 0, batchAlloc: [] };
    var candidates = state.promos.filter(function (p) {
      if (!promoActiveOn(p, date) || !promoForCustomer(p, customer)) return false;
      if (p.type === 'percent_qty') return l.qty >= (p.minQty || 0) && (p.productId === l.productId || (p.group && p.group === product.group));
      if (p.type === 'gift_qty') return p.productId === l.productId && l.qty >= (p.minQty || 0);
      return false;
    }).sort(function (a, b) { return a.priority - b.priority; });
    if (candidates.length) {
      var p = candidates[0];
      line.promoId = p.id;
      if (p.type === 'percent_qty') {
        line.discount = Math.round(amount * (p.percent || 0) / 100);
        promoDiscounts.push({ promoId: p.id, name: p.name, amount: line.discount, desc: 'Giảm ' + p.percent + '% cho ' + product.name });
      } else {
        var giftQty = (p.giftQty || 0) * Math.floor(l.qty / p.minQty);
        var giftProduct = byId(state.products, p.giftProductId || p.productId);
        giftLines.push({ productId: giftProduct.id, qty: giftQty, price: 0, amount: 0, discount: 0, promoId: p.id, cost: giftProduct.importPrice, returnedQty: 0, batchAlloc: [], isGift: true });
        promoDiscounts.push({ promoId: p.id, name: p.name, amount: giftQty * priceFor(giftProduct, customer), desc: 'Tặng ' + giftQty + ' ' + giftProduct.unit + ' ' + giftProduct.name });
      }
    }
    subtotal += amount; discount += line.discount;
    lines.push(line);
  });
  var orderCandidates = state.promos.filter(function (p) {
    if (!promoActiveOn(p, date) || !promoForCustomer(p, customer)) return false;
    if (p.type === 'gift_amount' || p.type === 'percent_amount') return subtotal >= (p.minAmount || 0);
    if (p.type === 'early') return !!input.payFull;
    return false;
  }).sort(function (a, b) { return a.priority - b.priority; });
  if (orderCandidates.length && lines.length) {
    var op = orderCandidates[0];
    if (op.type === 'gift_amount') {
      var gp = byId(state.products, op.giftProductId);
      giftLines.push({ productId: gp.id, qty: op.giftQty || 0, price: 0, amount: 0, discount: 0, promoId: op.id, cost: gp.importPrice, returnedQty: 0, batchAlloc: [], isGift: true });
      promoDiscounts.push({ promoId: op.id, name: op.name, amount: (op.giftQty || 0) * priceFor(gp, customer), desc: 'Tặng kèm ' + op.giftQty + ' ' + gp.unit + ' ' + gp.name });
    } else {
      var od = Math.round((subtotal - discount) * (op.percent || 0) / 100);
      discount += od;
      promoDiscounts.push({ promoId: op.id, name: op.name, amount: od, desc: (op.type === 'early' ? 'Giảm thanh toán sớm ' : 'Giảm theo giá trị đơn ') + op.percent + '%' });
    }
  }
  return { customer: customer, date: date, lines: lines, giftLines: giftLines, subtotal: subtotal, discount: discount, total: subtotal - discount, promoDiscounts: promoDiscounts };
}

function deductFEFO(state, productId, qty, date, ref) {
  var alloc = [], left = qty;
  var batches = batchesOf(state, productId).filter(function (b) { return b.qty > 0 && b.expiry >= date; });
  for (var i = 0; i < batches.length && left > 0; i++) {
    var take = Math.min(batches[i].qty, left);
    batches[i].qty -= take; left -= take;
    alloc.push({ batchId: batches[i].id, batchCode: batches[i].code, expiry: batches[i].expiry, qty: take });
    state.movements.push({ id: 'MV' + (++state.seq.movement), date: date, type: 'Xuất bán', productId: productId, batchId: batches[i].id, batchCode: batches[i].code, qty: -take, ref: ref, note: '' });
  }
  return alloc;
}

function createOrder(state, input) {
  var quote = quoteOrder(state, input);
  if (!quote.customer) return { ok: false, error: 'Chưa chọn khách hàng.' };
  if (!quote.lines.length) return { ok: false, error: 'Đơn hàng chưa có sản phẩm.' };
  var need = {};
  quote.lines.concat(quote.giftLines).forEach(function (l) { need[l.productId] = (need[l.productId] || 0) + l.qty; });
  for (var pid in need) {
    var avail = sellableStock(state, pid, quote.date);
    if (need[pid] > avail) {
      var prod = byId(state.products, pid);
      return { ok: false, error: 'Tồn khả dụng của ' + prod.name + ' chỉ còn ' + fmtNum(avail) + ' ' + prod.unit + ' (đã loại lô hết hạn), không đủ cho đơn này.', quote: quote };
    }
  }
  var paid = input.payFull ? quote.total : Math.min(Math.max(0, Number(input.paid) || 0), quote.total);
  var debtAfter = customerDebt(state, quote.customer.id) + (quote.total - paid);
  if (debtAfter > quote.customer.creditLimit && !input.allowOverLimit) {
    return { ok: false, needConfirm: true, quote: quote, error: 'Dư nợ sau đơn là ' + fmtMoney(debtAfter) + ', vượt hạn mức ' + fmtMoney(quote.customer.creditLimit) + ' của khách. Cần quản lý duyệt để bán tiếp.' };
  }
  var orderId = uid('DH', ++state.seq.order);
  quote.lines.concat(quote.giftLines).forEach(function (l) {
    l.batchAlloc = deductFEFO(state, l.productId, l.qty, quote.date, orderId);
  });
  var term = quote.customer.termDays > 0 ? quote.customer.termDays : 120;
  var order = {
    id: orderId, date: quote.date, customerId: quote.customer.id,
    employeeId: input.employeeId || quote.customer.employeeId,
    lines: quote.lines, giftLines: quote.giftLines,
    subtotal: quote.subtotal, discount: quote.discount, total: quote.total,
    paid: paid, dueDate: addDays(quote.date, term),
    termLabel: quote.customer.termDays > 0 ? quote.customer.termDays + ' ngày' : 'Sau thu hoạch',
    promoDiscounts: quote.promoDiscounts, returnedAmount: 0, note: input.note || ''
  };
  state.orders.push(order);
  if (paid > 0) {
    state.payments.push({
      id: uid('PT', ++state.seq.payment), date: quote.date, customerId: quote.customer.id,
      amount: paid, employeeId: order.employeeId, note: 'Thu khi giao hàng ' + orderId,
      allocations: [{ orderId: orderId, amount: paid }]
    });
  }
  return { ok: true, order: order, quote: quote, overLimit: debtAfter > quote.customer.creditLimit };
}

function createPayment(state, input) {
  var amount = Number(input.amount) || 0;
  if (amount <= 0) return { ok: false, error: 'Số tiền thu phải lớn hơn 0.' };
  var debt = customerDebt(state, input.customerId);
  if (amount > debt) return { ok: false, error: 'Số tiền thu vượt dư nợ hiện tại (' + fmtMoney(debt) + ').' };
  var unpaid = state.orders.filter(function (o) { return o.customerId === input.customerId && orderRemaining(o) > 0; })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : (a.date < b.date ? -1 : 1); });
  var left = amount, allocations = [];
  unpaid.forEach(function (o) {
    if (left <= 0) return;
    var take = Math.min(orderRemaining(o), left);
    o.paid += take; left -= take;
    allocations.push({ orderId: o.id, amount: take });
  });
  var payment = {
    id: uid('PT', ++state.seq.payment), date: input.date || todayISO(), customerId: input.customerId,
    amount: amount, employeeId: input.employeeId, note: input.note || '', allocations: allocations
  };
  state.payments.push(payment);
  return { ok: true, payment: payment };
}

function createSupplierPayment(state, input) {
  var amount = Number(input.amount) || 0;
  if (amount <= 0) return { ok: false, error: 'Số tiền chi phải lớn hơn 0.' };
  var debt = supplierDebt(state, input.supplierId);
  if (amount > debt) return { ok: false, error: 'Số tiền chi vượt dư nợ phải trả (' + fmtMoney(debt) + ').' };
  var unpaid = state.receipts.filter(function (r) { return r.supplierId === input.supplierId && receiptRemaining(r) > 0; })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : (a.date < b.date ? -1 : 1); });
  var left = amount, allocations = [];
  unpaid.forEach(function (r) {
    if (left <= 0) return;
    var take = Math.min(receiptRemaining(r), left);
    r.paid += take; left -= take;
    allocations.push({ receiptId: r.id, amount: take });
  });
  var payment = {
    id: uid('PC', ++state.seq.supplierPayment), date: input.date || todayISO(), supplierId: input.supplierId,
    amount: amount, note: input.note || '', allocations: allocations
  };
  state.supplierPayments.push(payment);
  return { ok: true, payment: payment };
}

function createReceipt(state, input) {
  var supplier = byId(state.suppliers, input.supplierId);
  var date = input.date || todayISO();
  var lines = (input.lines || []).filter(function (l) { return l.productId && l.qty > 0; });
  if (!supplier) return { ok: false, error: 'Chưa chọn nhà cung cấp.' };
  if (!lines.length) return { ok: false, error: 'Phiếu nhập chưa có sản phẩm.' };
  var receiptId = uid('PN', ++state.seq.receipt);
  var total = 0;
  var receiptLines = lines.map(function (l) {
    var batch = {
      id: 'LO' + (++state.seq.batch), productId: l.productId,
      code: l.batchCode || ('L' + date.replace(/-/g, '').slice(2) + '-' + state.seq.batch),
      expiry: l.expiry || addDays(date, 365), qty: Number(l.qty),
      importPrice: Number(l.price) || byId(state.products, l.productId).importPrice,
      importDate: date, supplierId: supplier.id
    };
    state.batches.push(batch);
    state.movements.push({ id: 'MV' + (++state.seq.movement), date: date, type: 'Nhập kho', productId: l.productId, batchId: batch.id, batchCode: batch.code, qty: batch.qty, ref: receiptId, note: 'HSD ' + fmtDate(batch.expiry) });
    total += batch.qty * batch.importPrice;
    return { productId: l.productId, qty: batch.qty, price: batch.importPrice, batchId: batch.id, batchCode: batch.code, expiry: batch.expiry };
  });
  var paid = Math.min(Math.max(0, Number(input.paid) || 0), total);
  var receipt = {
    id: receiptId, date: date, supplierId: supplier.id, lines: receiptLines,
    total: total, paid: paid, dueDate: addDays(date, supplier.termDays), note: input.note || ''
  };
  state.receipts.push(receipt);
  if (paid > 0) {
    state.supplierPayments.push({
      id: uid('PC', ++state.seq.supplierPayment), date: date, supplierId: supplier.id,
      amount: paid, note: 'Trả khi nhập hàng ' + receiptId, allocations: [{ receiptId: receiptId, amount: paid }]
    });
  }
  return { ok: true, receipt: receipt };
}

function returnOrder(state, orderId, returnLines, date) {
  var order = byId(state.orders, orderId);
  date = date || todayISO();
  if (!order) return { ok: false, error: 'Không tìm thấy đơn hàng.' };
  var credit = 0, done = [];
  for (var i = 0; i < returnLines.length; i++) {
    var rl = returnLines[i];
    if (!(rl.qty > 0)) continue;
    var line = null;
    order.lines.forEach(function (l) { if (l.productId === rl.productId) line = l; });
    if (!line) return { ok: false, error: 'Sản phẩm không có trong đơn.' };
    if (rl.qty > line.qty - line.returnedQty) return { ok: false, error: 'Số lượng trả vượt số lượng đã bán của ' + byId(state.products, rl.productId).name + '.' };
    var left = rl.qty;
    for (var j = line.batchAlloc.length - 1; j >= 0 && left > 0; j--) {
      var alloc = line.batchAlloc[j];
      var alreadyBack = alloc.returnedQty || 0;
      var canBack = alloc.qty - alreadyBack;
      if (canBack <= 0) continue;
      var take = Math.min(canBack, left);
      alloc.returnedQty = alreadyBack + take;
      var batch = byId(state.batches, alloc.batchId);
      if (batch) batch.qty += take;
      state.movements.push({ id: 'MV' + (++state.seq.movement), date: date, type: 'Trả hàng', productId: rl.productId, batchId: alloc.batchId, batchCode: alloc.batchCode, qty: take, ref: orderId, note: 'Khách trả hàng' });
      left -= take;
    }
    line.returnedQty += rl.qty;
    credit += Math.round(rl.qty * line.price - line.discount * rl.qty / line.qty);
    done.push({ productId: rl.productId, qty: rl.qty });
  }
  if (!done.length) return { ok: false, error: 'Chưa nhập số lượng trả.' };
  order.total = Math.max(0, order.total - credit);
  order.returnedAmount = (order.returnedAmount || 0) + credit;
  var refund = 0;
  if (order.paid > order.total) { refund = order.paid - order.total; order.paid = order.total; }
  return { ok: true, order: order, credit: credit, refund: refund };
}

function adjustBatch(state, batchId, newQty, reason, date) {
  var batch = byId(state.batches, batchId);
  if (!batch) return { ok: false, error: 'Không tìm thấy lô.' };
  newQty = Number(newQty);
  if (!(newQty >= 0)) return { ok: false, error: 'Số lượng mới không hợp lệ.' };
  var diff = newQty - batch.qty;
  batch.qty = newQty;
  state.movements.push({ id: 'MV' + (++state.seq.movement), date: date || todayISO(), type: 'Điều chỉnh', productId: batch.productId, batchId: batch.id, batchCode: batch.code, qty: diff, ref: 'Kiểm kê', note: reason || '' });
  return { ok: true, batch: batch, diff: diff };
}

/* ================= Dữ liệu demo (seed) ================= */
function seedState() {
  var today = todayISO();
  var rng = mulberry32(20261217);
  function ri(min, max) { return min + Math.floor(rng() * (max - min + 1)); }
  function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

  var state = {
    version: 1, currentUserId: 'NV01',
    products: [], batches: [], customers: [], suppliers: [], employees: [],
    orders: [], receipts: [], payments: [], supplierPayments: [], promos: [], movements: [],
    seq: { order: 0, receipt: 0, payment: 0, supplierPayment: 0, batch: 0, movement: 0, promo: 5, customer: 15, employee: 8 }
  };
  PRODUCT_SEED.forEach(function (p, i) {
    state.products.push({
      id: 'P' + String(i + 1).padStart(2, '0'), sku: p[0], name: p[1], group: p[2], active: p[3],
      pack: p[4], unit: p[5], importPrice: p[6], retailPrice: p[7], dealerPrice: p[8], minStock: p[9], note: p[10]
    });
  });
  function productBySku(sku) { return state.products.filter(function (p) { return p.sku === sku; })[0]; }
  EMPLOYEE_SEED.forEach(function (e) {
    state.employees.push({ id: e[0], name: e[1], title: e[2], role: e[3], area: e[4], commissionRate: e[5], phone: '09' + ri(10000000, 99999999) });
  });
  CUSTOMER_SEED.forEach(function (c, i) {
    state.customers.push({
      id: 'KH' + String(i + 1).padStart(2, '0'), name: c[0], type: c[1], area: c[2],
      employeeId: c[3], creditLimit: c[4] * 1000000, termDays: c[5],
      phone: '09' + ri(10000000, 99999999), promiseDate: null
    });
  });
  SUPPLIER_SEED.forEach(function (s, i) {
    state.suppliers.push({ id: 'NCC0' + (i + 1), name: s[0], field: s[1], area: s[2], termDays: s[3], phone: '02' + ri(100000000, 999999999) });
  });
  var dealerTypes = ['Đại lý cấp 1', 'Đại lý cấp 2', 'Cửa hàng VTNN', 'Hợp tác xã'];
  state.promos = [
    { id: 'KM01', name: 'Chiết khấu NPK từ 50 bao', type: 'percent_qty', productId: productBySku('PB-NPK16168').id, group: '', minQty: 50, minAmount: 0, percent: 3, giftProductId: '', giftQty: 0, priority: 1, active: true, start: addDays(today, -45), end: addDays(today, 45), customerTypes: dealerTypes, desc: 'Mua từ 50 bao NPK 16-16-8 giảm 3% trên dòng hàng, áp cho đại lý/HTX/cửa hàng.' },
    { id: 'KM02', name: 'Mua 10 thùng thuốc sâu tặng 1 thùng', type: 'gift_qty', productId: productBySku('BV-EMA5').id, group: '', minQty: 200, minAmount: 0, percent: 0, giftProductId: productBySku('BV-EMA5').id, giftQty: 20, priority: 2, active: true, start: addDays(today, -30), end: addDays(today, 60), customerTypes: dealerTypes, desc: 'Emamectin 5% EC thùng 20 chai: mua 200 chai (10 thùng) tặng 20 chai (1 thùng).' },
    { id: 'KM03', name: 'Đơn từ 40 triệu tặng phân bón lá', type: 'gift_amount', productId: '', group: '', minQty: 0, minAmount: 40000000, percent: 0, giftProductId: productBySku('PB-BL202020').id, giftQty: 12, priority: 3, active: true, start: addDays(today, -20), end: addDays(today, 40), customerTypes: [], desc: 'Đơn hàng từ 40 triệu tặng 12 gói phân bón lá NPK 20-20-20+TE.' },
    { id: 'KM04', name: 'Chiết khấu doanh số vụ cho đại lý', type: 'season', productId: '', group: '', minQty: 0, minAmount: 500000000, percent: 2, giftProductId: '', giftQty: 0, priority: 5, active: true, start: addDays(today, -60), end: addDays(today, 90), customerTypes: dealerTypes, desc: 'Đại lý đạt doanh số vụ từ 500 triệu được chiết khấu 2% cuối vụ (ghi nhận ở báo cáo, không trừ từng đơn).' },
    { id: 'KM05', name: 'Giảm 2% thanh toán ngay', type: 'early', productId: '', group: '', minQty: 0, minAmount: 0, percent: 2, giftProductId: '', giftQty: 0, priority: 4, active: true, start: addDays(today, -60), end: addDays(today, 90), customerTypes: [], desc: 'Thanh toán toàn bộ khi giao hàng giảm 2% giá trị đơn sau chiết khấu dòng hàng.' }
  ];

  /* --- Lô hàng ban đầu + phiếu nhập tương ứng --- */
  var lowStockQty = { 'PB-TRICHO': 18, 'PB-BL-CABO': 25, 'BV-PRETILA': 30 };
  var initialQty = { 'PB-NPK16168': 1100, 'PB-URE46': 800, 'BV-EMA5': 900, 'BV-AZODIFE': 520 };
  var batchSpecs = [];
  state.products.forEach(function (p, idx) {
    var supplierId = supplierForGroup(p.group);
    var importDate = addDays(today, [-72, -64, -56][idx % 3]);
    if (lowStockQty[p.sku]) {
      batchSpecs.push({ product: p, qty: lowStockQty[p.sku], expiry: addDays(today, ri(200, 420)), importDate: importDate, supplierId: supplierId });
      return;
    }
    var total = initialQty[p.sku] || (p.unit === 'bao' ? ri(380, 620) : p.unit === 'chai' ? ri(280, 480) : ri(220, 380));
    var nBatch = ri(1, 3), left = total;
    for (var i = 0; i < nBatch; i++) {
      var qty = i === nBatch - 1 ? left : Math.round(total * (0.3 + rng() * 0.3));
      left -= qty;
      var expiryDays = p.group.indexOf('Thuốc') === 0 || p.group === 'Điều hòa sinh trưởng' ? ri(200, 620) : ri(320, 760);
      batchSpecs.push({ product: p, qty: qty, expiry: addDays(today, expiryDays), importDate: importDate, supplierId: supplierId });
    }
  });
  /* Lô đặc biệt: sắp hết hạn + hết hạn để thấy cảnh báo */
  batchSpecs.push({ product: productBySku('BV-EMA5'), qty: 850, expiry: addDays(today, 21), importDate: addDays(today, -50), supplierId: 'NCC03' });
  batchSpecs.push({ product: productBySku('BV-HEXA'), qty: 420, expiry: addDays(today, 58), importDate: addDays(today, -48), supplierId: 'NCC03' });
  batchSpecs.push({ product: productBySku('BV-MANCO'), qty: 36, expiry: addDays(today, -6), importDate: addDays(today, -16), supplierId: 'NCC03' });

  var receiptGroups = {};
  batchSpecs.forEach(function (bs) {
    var key = bs.supplierId + '|' + bs.importDate;
    if (!receiptGroups[key]) receiptGroups[key] = { supplierId: bs.supplierId, date: bs.importDate, lines: [] };
    receiptGroups[key].lines.push({
      productId: bs.product.id, qty: bs.qty, price: bs.product.importPrice,
      batchCode: 'L' + bs.importDate.replace(/-/g, '').slice(2) + '-' + bs.product.sku.slice(3, 9),
      expiry: bs.expiry
    });
  });
  Object.keys(receiptGroups).sort().forEach(function (key) {
    var g = receiptGroups[key];
    createReceipt(state, { supplierId: g.supplierId, date: g.date, lines: g.lines, paid: 0 });
  });

  /* --- Đơn bán 60 ngày --- */
  var excluded = { 'PB-TRICHO': 1, 'PB-BL-CABO': 1, 'BV-PRETILA': 1, 'BV-MANCO': 1 };
  var pool = state.products.filter(function (p) { return !excluded[p.sku]; });
  pool = pool.concat([productBySku('PB-NPK16168'), productBySku('PB-NPK16168'), productBySku('PB-URE46'), productBySku('BV-EMA5'), productBySku('BV-AZODIFE')]);
  var orderSpecs = [];
  for (var i = 0; i < 56; i++) {
    var customer = pick(state.customers.concat(state.customers.slice(0, 12)));
    var dealer = isDealerType(customer.type);
    var nLines = ri(1, 3), lines = [], used = {};
    for (var j = 0; j < nLines; j++) {
      var prod = pick(pool);
      if (used[prod.id]) continue;
      used[prod.id] = 1;
      var qty;
      if (prod.unit === 'bao') qty = dealer ? ri(4, 18) * 5 : ri(2, 10);
      else if (prod.unit === 'chai') qty = dealer ? ri(2, 10) * 12 : ri(2, 12);
      else qty = dealer ? ri(2, 10) * 10 : ri(2, 20);
      lines.push({ productId: prod.id, qty: qty });
    }
    orderSpecs.push({ date: addDays(today, -ri(1, 59)), customer: customer, lines: lines });
  }
  /* Đơn mẫu kích hoạt khuyến mại tặng thùng thuốc */
  orderSpecs.push({ date: addDays(today, -9), customer: state.customers[0], lines: [{ productId: productBySku('BV-EMA5').id, qty: 200 }, { productId: productBySku('PB-NPK16168').id, qty: 60 }] });
  orderSpecs.push({ date: addDays(today, -3), customer: state.customers[5], lines: [{ productId: productBySku('PB-NPK16168').id, qty: 80 }, { productId: productBySku('PB-URE46').id, qty: 40 }] });
  orderSpecs.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  orderSpecs.forEach(function (spec) {
    var dealer = isDealerType(spec.customer.type);
    var quote = quoteOrder(state, { customerId: spec.customer.id, lines: spec.lines, date: spec.date });
    var payFull = !dealer && rng() < 0.6;
    var paidRatio = dealer ? pick([0, 0, 0.2, 0.3, 0.5]) : pick([0.5, 0.7, 1]);
    createOrder(state, {
      customerId: spec.customer.id, lines: spec.lines, date: spec.date,
      employeeId: spec.customer.employeeId, payFull: payFull,
      paid: Math.round(quote.total * paidRatio / 100000) * 100000,
      allowOverLimit: true
    });
  });

  /* --- Thu tiền sau bán (một số khách chậm trả để có quá hạn) --- */
  var slowPayers = { KH04: 1, KH11: 1, KH07: 1 };
  var paymentSpecs = [];
  state.orders.forEach(function (o) {
    if (orderRemaining(o) <= 0) return;
    var customer = byId(state.customers, o.customerId);
    var chance = slowPayers[o.customerId] ? 0.15 : 0.62;
    if (rng() > chance) return;
    var payDate = addDays(o.date, ri(7, 42));
    if (payDate > today) payDate = today;
    paymentSpecs.push({ date: payDate, customer: customer, ratio: pick([0.4, 0.6, 0.8, 1]) });
  });
  paymentSpecs.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  paymentSpecs.forEach(function (spec) {
    var debt = customerDebt(state, spec.customer.id);
    if (debt <= 0) return;
    var amount = Math.min(debt, Math.round(debt * spec.ratio / 100000) * 100000 || debt);
    createPayment(state, { customerId: spec.customer.id, amount: amount, date: spec.date, employeeId: spec.customer.employeeId, note: 'Thu tiền hàng' });
  });
  /* Đơn nợ quá hạn mẫu (tạo sau đợt thu tiền để chắc chắn còn quá hạn khi mở demo) */
  [
    { customer: state.customers[2], date: addDays(today, -52), lines: [{ productId: productBySku('PB-NPK16168').id, qty: 30 }] },
    { customer: state.customers[6], date: addDays(today, -58), lines: [{ productId: productBySku('PB-URE46').id, qty: 40 }] },
    { customer: state.customers[11], date: addDays(today, -47), lines: [{ productId: productBySku('BV-EMA5').id, qty: 60 }] }
  ].forEach(function (spec) {
    createOrder(state, {
      customerId: spec.customer.id, lines: spec.lines, date: spec.date,
      employeeId: spec.customer.employeeId, paid: 0, allowOverLimit: true
    });
  });
  /* Ngày hứa trả cho khách quá hạn */
  state.customers.forEach(function (c, idx) {
    if (customerOverdue(state, c.id, today) > 0) c.promiseDate = addDays(today, [4, 7, 10, 14][idx % 4]);
  });

  /* --- Trả hàng mẫu --- */
  var returnable = state.orders.filter(function (o) {
    return o.lines.some(function (l) { return l.qty >= 20; }) && orderRemaining(o) > 2000000;
  }).slice(0, 2);
  returnable.forEach(function (o) {
    var line = o.lines.filter(function (l) { return l.qty >= 20; })[0];
    returnOrder(state, o.id, [{ productId: line.productId, qty: 5 }], addDays(o.date, 6) <= today ? addDays(o.date, 6) : today);
  });

  /* --- Trả nhà cung cấp: phiếu cũ trả gần hết, phiếu gần đây còn nợ --- */
  state.suppliers.forEach(function (s) {
    var debt = supplierDebt(state, s.id);
    if (debt <= 0) return;
    var ratio = s.id === 'NCC03' ? 0.8 : 0.9;
    createSupplierPayment(state, { supplierId: s.id, amount: Math.round(debt * ratio / 1000000) * 1000000, date: addDays(today, -ri(5, 20)), note: 'Thanh toán tiền hàng' });
  });

  state.movements.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  return state;
}

/* ================= Trạng thái & lưu trữ ================= */
var S = null;
var UI = { module: 'dashboard', search: {}, filter: {}, orderDraft: null, receiptDraft: null, settingsPage: 'experience' };
function loadState() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (raw) { var parsed = JSON.parse(raw); if (parsed && parsed.version === 1) return parsed; }
  } catch (e) { /* localStorage không khả dụng (file:// một số trình duyệt) -> dùng bộ nhớ */ }
  return seedState();
}
function saveState() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(S)); } catch (e) { /* bỏ qua */ }
}
function resetDemo() {
  S = seedState();
  UI.module = 'dashboard'; UI.orderDraft = null; UI.receiptDraft = null; UI.search = {}; UI.filter = {};
  UI.panel = null; UI.selected = {}; UI.menu = null;
  saveState(); render();
  toast('Đã khôi phục dữ liệu demo ban đầu.');
}
function currentUser() { return byId(S.employees, S.currentUserId) || S.employees[0]; }
function canSee(moduleId) {
  var m = MODULES.filter(function (x) { return x.id === moduleId; })[0];
  return m && m.roles.indexOf(currentUser().role) >= 0;
}
function canEditPromo() { return ['admin', 'manager'].indexOf(currentUser().role) >= 0; }
function canEditStock() { return ['admin', 'manager', 'warehouse'].indexOf(currentUser().role) >= 0; }
function canSell() { return ['admin', 'manager', 'sales'].indexOf(currentUser().role) >= 0; }
function canCollect() { return ['admin', 'manager', 'sales', 'accountant'].indexOf(currentUser().role) >= 0; }

/* ================= Giao diện chung ================= */
function toast(msg, isError) {
  var root = $('#toast-root');
  var el = document.createElement('div');
  el.className = 'toast' + (isError ? ' error' : '');
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(function () { el.remove(); }, 4200);
}
function openModal(html, wide) {
  $('#modal-root').innerHTML =
    '<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">' +
    '<div class="modal' + (wide ? ' wide' : '') + '">' + html + '</div></div>';
}
function closeModal() { $('#modal-root').innerHTML = ''; }
function modalHead(title) {
  return '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="modal-x" onclick="closeModal()" aria-label="Đóng">×</button></div>';
}
function badge(text, kind) { return '<span class="badge badge-' + kind + '">' + esc(text) + '</span>'; }
function expiryBadge(expiry) {
  var d = daysBetween(todayISO(), expiry);
  if (d < 0) return badge('Hết hạn ' + fmtDate(expiry), 'red');
  if (d <= 30) return badge('Còn ' + d + ' ngày · ' + fmtDate(expiry), 'red');
  if (d <= 90) return badge('Còn ' + d + ' ngày · ' + fmtDate(expiry), 'amber');
  return badge(fmtDate(expiry), 'gray');
}
function orderStatus(o) {
  var remain = orderRemaining(o);
  if (remain <= 0) return badge('Đã thanh toán', 'green');
  if (o.dueDate < todayISO()) return badge('Quá hạn ' + daysBetween(o.dueDate, todayISO()) + ' ngày', 'red');
  if (o.paid > 0) return badge('Thanh toán một phần', 'amber');
  return badge('Chưa thanh toán', 'gray');
}
function searchBox(module, placeholder) {
  return '<input class="input search" id="search-' + module + '" placeholder="' + esc(placeholder) + '" value="' + esc(UI.search[module] || '') + '" oninput="onSearch(\'' + module + '\', this.value)">';
}
function onSearch(module, value) { UI.search[module] = value; renderContent(true); }
function matchSearch(text, module) {
  var q = (UI.search[module] || '').trim().toLowerCase();
  return !q || text.toLowerCase().indexOf(q) >= 0;
}
function employeeName(id) { var e = byId(S.employees, id); return e ? e.name : '—'; }
function customerName(id) { var c = byId(S.customers, id); return c ? c.name : '—'; }
function productName(id) { var p = byId(S.products, id); return p ? p.name : '—'; }

/* ================= Lưới record + side panel kiểu Twenty ================= */
UI.selected = {};      /* module -> {id: true} */
UI.sort = {};          /* module -> {key, dir} */
UI.hiddenCols = {};    /* module -> [key] */
UI.filterOpen = {};    /* module -> bool (mặc định mở hàng filter) */
UI.menu = null;        /* {module, kind: 'sort'|'options'} */
UI.panel = null;       /* {type, id} */
UI.panelEnter = false; /* vừa mở panel -> chạy animation trượt */
UI.panelSwitch = false;

var FIELD_ICONS = {
  text: '<path d="M5 6h14M5 12h14M5 18h8"/>',
  hash: '<path d="M9 4 7 20M17 4l-2 16M4 9h17M3 15h17"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M16 5.4a3.2 3.2 0 0 1 0 5.9M17.8 15.4c1.6.7 2.5 2.2 2.9 4.6"/>',
  money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/>',
  tag: '<path d="M4 4h7l9 9-7 7-9-9V4Z"/><circle cx="8" cy="8" r="1.6"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/>',
  map: '<path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11Z"/><circle cx="12" cy="10" r="2.6"/>',
  box: '<path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z"/><path d="M4 7l8 4 8-4"/><path d="M12 11v10"/>',
  percent: '<path d="M19 5 5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  filter: '<path d="M4 5h16l-6.5 7.5V19l-3 1.5v-8L4 5Z"/>',
  sort: '<path d="M7 4v13M4 14l3 3 3-3M17 20V7M14 10l3-3 3 3"/>',
  eye: '<path d="M3 12s3.2-6 9-6 9 6 9 6-3.2 6-9 6-9-6-9-6Z"/><circle cx="12" cy="12" r="2.8"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  panel: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M15 4v16"/>'
};
function fieldIcon(name) { return navIcon(FIELD_ICONS[name] || FIELD_ICONS.text); }

var AVATAR_COLORS = ['#737373', '#6b7280', '#78716c', '#64748b', '#71717a', '#6d6a63']; /* xám trung tính, ít màu */
function avatar(name, shape, size) {
  size = size || 20;
  var words = String(name || '?').trim().split(/\s+/);
  var initials = (words[0][0] || '?') + (words.length > 1 ? words[words.length - 1][0] : '');
  var hash = 0, str = String(name || '');
  for (var i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  return '<span class="avatar ' + (shape === 'round' ? 'round' : 'square') + '" style="width:' + size + 'px;height:' + size +
    'px;font-size:' + Math.round(size * 0.42) + 'px;background:' + AVATAR_COLORS[hash % AVATAR_COLORS.length] + '">' +
    esc(initials.toUpperCase()) + '</span>';
}
function recordChip(name, shape) {
  return '<span class="chip">' + avatar(name, shape, 18) + '<span class="ellipsis">' + esc(name) + '</span></span>';
}
function chipButton(type, id, name, shape) {
  return '<button class="chip" onclick="openPanel(\'' + type + '\',\'' + id + '\')">' +
    avatar(name, shape, 18) + '<span class="ellipsis">' + esc(name) + '</span></button>';
}
function personCell(name) {
  return '<span class="person-cell">' + avatar(name, 'round', 20) + '<span class="ellipsis">' + esc(name) + '</span></span>';
}

/* --- Chọn hàng / sắp xếp / ẩn cột / menu --- */
function selectedIds(module) { return Object.keys(UI.selected[module] || {}); }
function toggleSelected(module, id, checked) {
  if (!UI.selected[module]) UI.selected[module] = {};
  if (checked) UI.selected[module][id] = true; else delete UI.selected[module][id];
  renderContent(true);
}
function toggleSelectAll(module, idsCsv, checked) {
  if (!UI.selected[module]) UI.selected[module] = {};
  idsCsv.split(',').filter(Boolean).forEach(function (id) {
    if (checked) UI.selected[module][id] = true; else delete UI.selected[module][id];
  });
  renderContent(true);
}
function clearSelected(module) { UI.selected[module] = {}; renderContent(true); }
function sortBy(module, key) {
  var cur = UI.sort[module];
  if (cur && cur.key === key) UI.sort[module] = { key: key, dir: -cur.dir };
  else UI.sort[module] = { key: key, dir: 1 };
  UI.menu = null;
  renderContent(true);
}
function setSort(module, key, dir) {
  if (key) UI.sort[module] = { key: key, dir: dir }; else delete UI.sort[module];
  UI.menu = null;
  renderContent(true);
}
function toggleColumn(module, key) {
  var hidden = UI.hiddenCols[module] || [];
  UI.hiddenCols[module] = hidden.indexOf(key) >= 0
    ? hidden.filter(function (k) { return k !== key; }) : hidden.concat([key]);
  renderContent(true);
}
function toggleMenu(module, kind) {
  UI.menu = (UI.menu && UI.menu.module === module && UI.menu.kind === kind) ? null : { module: module, kind: kind };
  renderContent(true);
}
function toggleFilterRow(module) {
  UI.filterOpen[module] = UI.filterOpen[module] === false ? true : false;
  renderContent(true);
}
function rowClick(event, type, id) {
  if (event.target.closest('input,button,select,a,label')) return;
  openPanel(type, id);
}

/* Lưới record: view bar + hàng filter + bảng checkbox/aggregate + hàng thêm mới + bulk bar.
   opts: {module, viewName, panelType, columns, rows, filterHtml, actionsHtml, newRow, emptyText, flushTop, defaultHidden}
   column: {key,label,width,icon,num,agg:'money'|'num'|fn(rows)}
   row: {id, cells:{key:html}, sort:{key:value}} */
function recordGrid(opts) {
  var module = opts.module;
  if (!UI.hiddenCols[module] && opts.defaultHidden) UI.hiddenCols[module] = opts.defaultHidden.slice();
  var hidden = UI.hiddenCols[module] || [];
  var cols = opts.columns.filter(function (c, i) { return i === 0 || hidden.indexOf(c.key) < 0; });
  var rows = opts.rows.slice();
  var sort = UI.sort[module];
  if (sort) {
    rows.sort(function (a, b) {
      var va = a.sort[sort.key], vb = b.sort[sort.key];
      if (va == null) va = ''; if (vb == null) vb = '';
      var cmp = (typeof va === 'number' && typeof vb === 'number') ? va - vb : String(va).localeCompare(String(vb), 'vi');
      return cmp * sort.dir;
    });
  }
  var sel = UI.selected[module] || {};
  var selCount = selectedIds(module).length;
  var allChecked = rows.length > 0 && rows.every(function (r) { return sel[r.id]; });
  var filterOpen = UI.filterOpen[module] !== false;
  var menuKind = UI.menu && UI.menu.module === module ? UI.menu.kind : null;

  var html = '<div class="record-index' + (opts.flushTop ? ' flush-top' : '') + '">';
  html += '<div class="view-bar"><span class="view-picker">' + fieldIcon('list') + esc(opts.viewName) +
    ' <span class="count">· ' + rows.length + '</span></span>' +
    '<div class="view-tools">' +
    '<button class="view-tool' + (filterOpen ? ' on' : '') + '" onclick="toggleFilterRow(\'' + module + '\')">' + fieldIcon('filter') + 'Filter</button>' +
    '<button class="view-tool' + (sort ? ' on' : '') + '" onclick="toggleMenu(\'' + module + '\',\'sort\')">' + fieldIcon('sort') + 'Sort</button>' +
    '<button class="view-tool" onclick="toggleMenu(\'' + module + '\',\'options\')">' + fieldIcon('eye') + 'Options</button>' +
    (menuKind === 'sort' ? '<div class="menu"><div class="menu-head">Sắp xếp theo</div>' +
      opts.columns.map(function (c) {
        return '<button class="menu-item" onclick="setSort(\'' + module + '\',\'' + c.key + '\',1)"><span class="check">' +
          (sort && sort.key === c.key && sort.dir === 1 ? '✓' : '') + '</span>' + esc(c.label) + ' ↑</button>' +
          '<button class="menu-item" onclick="setSort(\'' + module + '\',\'' + c.key + '\',-1)"><span class="check">' +
          (sort && sort.key === c.key && sort.dir === -1 ? '✓' : '') + '</span>' + esc(c.label) + ' ↓</button>';
      }).join('') +
      '<div class="menu-sep"></div><button class="menu-item" onclick="setSort(\'' + module + '\',null,1)"><span class="check"></span>Bỏ sắp xếp</button></div>' : '') +
    (menuKind === 'options' ? '<div class="menu"><div class="menu-head">Cột hiển thị</div>' +
      opts.columns.slice(1).map(function (c) {
        return '<button class="menu-item" onclick="toggleColumn(\'' + module + '\',\'' + c.key + '\')"><span class="check">' +
          (hidden.indexOf(c.key) < 0 ? '✓' : '') + '</span>' + esc(c.label) + '</button>';
      }).join('') + '</div>' : '') +
    '</div>' + (opts.actionsHtml || '') + '</div>';
  if (filterOpen && opts.filterHtml) html += '<div class="filter-row">' + opts.filterHtml + '</div>';

  html += '<div class="records-wrap"><table class="records"><thead><tr>' +
    '<th class="check-cell"><input type="checkbox" class="row-check" aria-label="Chọn tất cả"' + (allChecked ? ' checked' : '') +
    ' onchange="toggleSelectAll(\'' + module + '\',\'' + rows.map(function (r) { return r.id; }).join(',') + '\',this.checked)"></th>' +
    cols.map(function (c) {
      var arrow = sort && sort.key === c.key ? '<span class="sort-arrow">' + (sort.dir === 1 ? '↑' : '↓') + '</span>' : '';
      return '<th style="width:' + (c.width || 140) + 'px" onclick="sortBy(\'' + module + '\',\'' + c.key + '\')" title="Sắp xếp theo ' + esc(c.label) + '">' +
        '<span class="th-in"><span class="th-ico">' + fieldIcon(c.icon) + '</span>' + esc(c.label) + arrow + '</span></th>';
    }).join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.map(function (r) {
      var isOpen = UI.panel && UI.panel.type === opts.panelType && UI.panel.id === r.id;
      return '<tr data-panel-type="' + opts.panelType + '" data-panel-id="' + r.id + '"' +
        ' class="' + (sel[r.id] ? 'selected' : '') + (isOpen ? ' open-row' : '') + '"' +
        ' onclick="rowClick(event,\'' + opts.panelType + '\',\'' + r.id + '\')">' +
        '<td class="check-cell"><input type="checkbox" class="row-check" aria-label="Chọn bản ghi"' + (sel[r.id] ? ' checked' : '') +
        ' onchange="toggleSelected(\'' + module + '\',\'' + r.id + '\',this.checked)"></td>' +
        cols.map(function (c) {
          return '<td' + (c.num ? ' class="num"' : '') + ' title="' + esc(r.titles && r.titles[c.key] || '') + '">' + (r.cells[c.key] || '') + '</td>';
        }).join('') + '</tr>';
    }).join('') : '<tr><td colspan="' + (cols.length + 1) + '"><div class="empty">' + esc(opts.emptyText || 'Không có bản ghi phù hợp.') + '</div></td></tr>') +
    '</tbody><tfoot><tr class="aggregate-row"><td class="check-cell"></td>' +
    cols.map(function (c, i) {
      var text = '';
      if (i === 0) text = 'Đếm · ' + rows.length;
      else if (typeof c.agg === 'function') text = c.agg(rows);
      else if (c.agg === 'money') text = 'Tổng · ' + fmtMoney(rows.reduce(function (s, r) { return s + (Number(r.sort[c.key]) || 0); }, 0));
      else if (c.agg === 'num') text = 'Tổng · ' + fmtNum(rows.reduce(function (s, r) { return s + (Number(r.sort[c.key]) || 0); }, 0));
      return '<td' + (c.num ? ' class="num"' : '') + '>' + esc(text) + '</td>';
    }).join('') + '</tr></tfoot></table>' +
    (opts.newRow ? '<button class="new-row-btn" onclick="' + opts.newRow.onclick + '">+ ' + esc(opts.newRow.label) + '</button>' : '') +
    '</div>';
  if (selCount) {
    html += '<div class="bulk-bar"><span><b>' + selCount + '</b> đã chọn</span>' +
      '<button class="btn btn-sm" onclick="clearSelected(\'' + module + '\')">Bỏ chọn</button></div>';
  }
  html += '</div>';
  return html;
}

/* --- Side panel --- */
function openPanel(type, id) {
  var switching = !!UI.panel && (UI.panel.type !== type || UI.panel.id !== id);
  UI.panelEnter = !UI.panel;
  UI.panelSwitch = switching;
  UI.panel = { type: type, id: id };
  renderPanel();
  syncOpenRow();
}
function closePanel() {
  if (!UI.panel) return;
  UI.panel = null; UI.panelEnter = false; UI.panelSwitch = false;
  renderPanel();
  syncOpenRow();
}
function syncOpenRow() {
  $all('tr[data-panel-id]').forEach(function (tr) {
    var on = UI.panel && tr.getAttribute('data-panel-type') === UI.panel.type &&
      tr.getAttribute('data-panel-id') === UI.panel.id;
    tr.classList.toggle('open-row', !!on);
  });
}
function renderPanel() {
  var root = $('#panel-root');
  if (!root) return;
  if (!UI.panel) { root.innerHTML = ''; return; }
  var builders = {
    order: panelOrder, product: panelProduct, customer: panelCustomer,
    supplier: panelSupplier, promo: panelPromo, employee: panelEmployee
  };
  var view = builders[UI.panel.type] ? builders[UI.panel.type](UI.panel.id) : null;
  if (!view) { UI.panel = null; root.innerHTML = ''; return; }
  root.innerHTML = '<aside class="side-panel' + (UI.panelEnter ? ' panel-enter' : '') +
    (UI.panelSwitch ? ' panel-switch' : '') + '" aria-label="Chi tiết bản ghi">' +
    '<div class="sp-header"><button class="icon-btn lg" onclick="closePanel()" title="Thu gọn panel (Esc)" aria-label="Thu gọn panel">' +
    fieldIcon('panel') + '</button><div class="sp-title">' + view.titleHtml + '</div></div>' +
    '<div class="sp-body">' + view.bodyHtml + '</div>' +
    (view.footerHtml ? '<div class="sp-footer">' + view.footerHtml + '</div>' : '') + '</aside>';
  UI.panelEnter = false; UI.panelSwitch = false;
}
function spSection(title) { return '<div class="sp-section">' + esc(title) + '</div>'; }
function fieldRow(label, valueHtml, icon) {
  return '<div class="field-row"><span class="fl">' + fieldIcon(icon || 'text') + esc(label) +
    '</span><span class="fv">' + valueHtml + '</span></div>';
}
function relatedItem(type, id, name, shape, sub, rightHtml) {
  return '<button class="related-item" onclick="openPanel(\'' + type + '\',\'' + id + '\')">' +
    avatar(name, shape, 22) + '<span class="grow"><span class="ellipsis">' + esc(name) + '</span>' +
    (sub ? '<span class="muted ellipsis">' + esc(sub) + '</span>' : '') + '</span>' +
    (rightHtml ? '<span class="nowrap">' + rightHtml + '</span>' : '') + '</button>';
}
function spLine(mainHtml, subHtml, rightHtml) {
  return '<div class="sp-line"><div class="row"><span class="grow">' + mainHtml + '</span>' +
    (rightHtml ? '<span class="nowrap">' + rightHtml + '</span>' : '') + '</div>' +
    (subHtml ? '<div class="muted">' + subHtml + '</div>' : '') + '</div>';
}

function panelOrder(orderId) {
  var o = byId(S.orders, orderId); if (!o) return null;
  var c = byId(S.customers, o.customerId);
  var payments = S.payments.filter(function (p) {
    return p.allocations.some(function (a) { return a.orderId === orderId; });
  }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  var body = spSection('Thông tin đơn') +
    fieldRow('Khách hàng', chipButton('customer', c.id, c.name, 'square'), 'users') +
    fieldRow('Loại khách', badge(c.type, 'gray'), 'tag') +
    fieldRow('Nhân viên bán', chipButton('employee', o.employeeId, employeeName(o.employeeId), 'round'), 'user') +
    fieldRow('Ngày bán', fmtDate(o.date), 'calendar') +
    fieldRow('Hạn trả', fmtDate(o.dueDate) + ' <span class="muted">(' + esc(o.termLabel) + ')</span>', 'clock') +
    fieldRow('Trạng thái', orderStatus(o), 'tag') +
    (o.note ? fieldRow('Ghi chú', esc(o.note), 'text') : '') +
    spSection('Dòng hàng') +
    o.lines.concat(o.giftLines).map(function (l) {
      var p = byId(S.products, l.productId);
      return spLine(chipButton('product', p.id, p.name, 'square') + (l.isGift ? ' ' + badge('Tặng KM', 'green') : '') +
        (l.returnedQty ? ' ' + badge('Đã trả ' + fmtNum(l.returnedQty) + ' ' + p.unit, 'amber') : ''),
        fmtNum(l.qty) + ' ' + esc(p.unit) + ' × ' + fmtMoney(l.price) + ' · ' + esc(p.pack) +
        '<br>Lô xuất: ' + l.batchAlloc.map(function (a) {
          return esc(a.batchCode) + ' (' + fmtNum(a.qty) + ', HSD ' + fmtDate(a.expiry) + ')';
        }).join('; '),
        '<span class="strong">' + fmtMoney(l.amount - l.discount) + '</span>');
    }).join('') +
    spSection('Khuyến mại') +
    (o.promoDiscounts.length ? o.promoDiscounts.map(function (pd) {
      return spLine(esc(pd.desc), esc(pd.name), '<span class="muted">−' + fmtMoney(pd.amount) + '</span>');
    }).join('') : '<div class="muted">Không áp khuyến mại.</div>') +
    spSection('Thanh toán') +
    fieldRow('Tạm tính', fmtMoney(o.subtotal), 'money') +
    fieldRow('Giảm khuyến mại', '−' + fmtMoney(o.discount), 'percent') +
    (o.returnedAmount ? fieldRow('Trả hàng', '−' + fmtMoney(o.returnedAmount), 'money') : '') +
    fieldRow('Tổng thanh toán', '<span class="strong">' + fmtMoney(o.total) + '</span>', 'money') +
    fieldRow('Đã thu', fmtMoney(o.paid), 'money') +
    fieldRow('Còn nợ', '<span class="strong">' + fmtMoney(orderRemaining(o)) + '</span>', 'money') +
    spSection('Phiếu thu liên quan') +
    (payments.length ? payments.map(function (p) {
      var alloc = p.allocations.filter(function (a) { return a.orderId === orderId; })[0];
      return spLine('<span class="strong">' + p.id + '</span> <span class="muted">' + fmtDate(p.date) + ' · ' +
        esc(employeeName(p.employeeId)) + '</span>', esc(p.note), fmtMoney(alloc.amount));
    }).join('') : '<div class="muted">Chưa có phiếu thu.</div>');
  var footer = (canSell() ? '<button class="btn" onclick="openReturnForm(\'' + o.id + '\')">Trả hàng</button>' : '') +
    (canCollect() && orderRemaining(o) > 0 ? '<button class="btn" onclick="openPaymentForm(\'' + c.id + '\',' + orderRemaining(o) + ')">Thu tiền</button>' : '') +
    '<button class="btn btn-primary" onclick="openOrderDetail(\'' + o.id + '\')">Xem hóa đơn</button>';
  return {
    titleHtml: avatar(o.id, 'square', 22) + '<span class="ellipsis">Đơn ' + o.id + '</span>',
    bodyHtml: body, footerHtml: footer
  };
}

function panelProduct(productId) {
  var p = byId(S.products, productId); if (!p) return null;
  var batches = batchesOf(S, productId);
  var movements = S.movements.filter(function (m) { return m.productId === productId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 10);
  var stock = stockOf(S, productId), avail = sellableStock(S, productId, todayISO());
  var body = spSection('Thông tin sản phẩm') +
    fieldRow('SKU', esc(p.sku), 'hash') +
    fieldRow('Nhóm hàng', badge(p.group, 'blue'), 'tag') +
    fieldRow('Hoạt chất', esc(p.active), 'text') +
    fieldRow('Quy cách', esc(p.pack) + ' · đơn vị: ' + esc(p.unit), 'box') +
    fieldRow('Giá nhập', fmtMoney(p.importPrice), 'money') +
    fieldRow('Giá đại lý', fmtMoney(p.dealerPrice), 'money') +
    fieldRow('Giá bán lẻ', fmtMoney(p.retailPrice), 'money') +
    fieldRow('Tồn tối thiểu', fmtNum(p.minStock) + ' ' + esc(p.unit), 'box') +
    (p.note ? fieldRow('Cây trồng / dịch hại', esc(p.note), 'text') : '') +
    spSection('Tồn kho') +
    fieldRow('Tổng tồn', '<span class="strong">' + fmtNum(stock) + ' ' + esc(p.unit) + '</span>' +
      (stock <= p.minStock ? ' ' + badge('Tồn thấp', 'amber') : ''), 'box') +
    fieldRow('Khả dụng', fmtNum(avail) + ' ' + esc(p.unit) + ' <span class="muted">(đã loại lô hết hạn)</span>', 'box') +
    fieldRow('Giá trị tồn', fmtMoney(stock * p.importPrice) + ' <span class="muted">(theo giá nhập)</span>', 'money') +
    spSection('Tồn theo lô (FEFO)') +
    (batches.length ? batches.map(function (b) {
      return spLine('<span class="strong">' + esc(b.code) + '</span> ' + expiryBadge(b.expiry),
        'Nhập ' + fmtDate(b.importDate) + ' · giá nhập ' + fmtMoney(b.importPrice) +
        (canEditStock() ? ' · <a href="#" onclick="openAdjust(\'' + b.id + '\');return false">Kiểm kê/điều chỉnh</a>' : ''),
        '<span class="strong">' + fmtNum(b.qty) + ' ' + esc(p.unit) + '</span>');
    }).join('') : '<div class="muted">Chưa có lô hàng.</div>') +
    spSection('Biến động gần đây') +
    (movements.length ? movements.map(function (m) {
      return spLine(badge(m.type, m.qty >= 0 ? 'green' : 'amber') + ' <span class="muted">' + fmtDate(m.date) +
        ' · ' + esc(m.ref) + ' · lô ' + esc(m.batchCode) + '</span>', esc(m.note),
        '<span class="strong">' + (m.qty > 0 ? '+' : '') + fmtNum(m.qty) + ' ' + esc(p.unit) + '</span>');
    }).join('') : '<div class="muted">Chưa có biến động.</div>');
  var footer = (canEditStock() ? '<button class="btn" onclick="openReceiptForm()">Phiếu nhập mới</button>' : '') +
    '<button class="btn btn-primary" onclick="openBatches(\'' + p.id + '\')">Xem lô đầy đủ</button>';
  return {
    titleHtml: avatar(p.name, 'square', 22) + '<span class="ellipsis">' + esc(p.name) + '</span>',
    bodyHtml: body, footerHtml: footer
  };
}

function panelCustomer(customerId) {
  var c = byId(S.customers, customerId); if (!c) return null;
  var aging = agingBuckets(customerId);
  var debt = customerDebt(S, customerId), overdue = customerOverdue(S, customerId, todayISO());
  var orders = S.orders.filter(function (o) { return o.customerId === customerId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 8);
  var payments = S.payments.filter(function (p) { return p.customerId === customerId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 8);
  var body = spSection('Thông tin khách hàng') +
    fieldRow('Loại khách', badge(c.type, 'gray'), 'tag') +
    fieldRow('Địa bàn', esc(c.area), 'map') +
    fieldRow('Điện thoại', esc(c.phone), 'phone') +
    fieldRow('NV phụ trách', chipButton('employee', c.employeeId, employeeName(c.employeeId), 'round'), 'user') +
    fieldRow('Hạn mức nợ', fmtMoney(c.creditLimit) + (debt > c.creditLimit ? ' ' + badge('Vượt hạn mức', 'red') : ''), 'money') +
    fieldRow('Kỳ hạn', c.termDays ? c.termDays + ' ngày' : 'Sau thu hoạch', 'clock') +
    (c.promiseDate ? fieldRow('Ngày hứa trả', fmtDate(c.promiseDate), 'calendar') : '') +
    spSection('Công nợ phải thu') +
    fieldRow('Tổng dư nợ', '<span class="strong">' + fmtMoney(debt) + '</span>', 'money') +
    fieldRow('Quá hạn', overdue > 0 ? badge(fmtMoney(overdue), 'red') : '<span class="muted">Không có</span>', 'clock') +
    fieldRow('Chưa đến hạn', fmtMoney(aging.current), 'money') +
    fieldRow('Quá hạn 1–30', fmtMoney(aging.d1_30), 'money') +
    fieldRow('Quá hạn 31–60', fmtMoney(aging.d31_60), 'money') +
    fieldRow('Quá hạn >60 ngày', fmtMoney(aging.d61_90 + aging.over90), 'money') +
    spSection('Đơn hàng gần đây') +
    (orders.length ? orders.map(function (o) {
      return relatedItem('order', o.id, 'Đơn ' + o.id, 'square',
        fmtDate(o.date) + ' · hạn ' + fmtDate(o.dueDate) + ' · còn nợ ' + fmtMoney(orderRemaining(o)),
        '<span class="strong">' + fmtMoney(o.total) + '</span>');
    }).join('') : '<div class="muted">Chưa có đơn hàng.</div>') +
    spSection('Phiếu thu gần đây') +
    (payments.length ? payments.map(function (p) {
      return spLine('<span class="strong">' + p.id + '</span> <span class="muted">' + fmtDate(p.date) + ' · ' +
        esc(employeeName(p.employeeId)) + '</span>',
        'Phân bổ: ' + p.allocations.map(function (a) { return a.orderId + ': ' + fmtMoney(a.amount); }).join(' · '),
        '<span class="strong">' + fmtMoney(p.amount) + '</span>');
    }).join('') : '<div class="muted">Chưa có phiếu thu.</div>');
  var footer = '<button class="btn" onclick="openCustomerDetail(\'' + c.id + '\')">Sổ nợ đầy đủ</button>' +
    (canSell() ? '<button class="btn" onclick="openOrderForm(\'' + c.id + '\')">Tạo đơn</button>' : '') +
    (canCollect() && debt > 0 ? '<button class="btn btn-primary" onclick="openPaymentForm(\'' + c.id + '\')">Lập phiếu thu</button>' : '');
  return {
    titleHtml: avatar(c.name, 'square', 22) + '<span class="ellipsis">' + esc(c.name) + '</span>',
    bodyHtml: body, footerHtml: footer
  };
}

function panelSupplier(supplierId) {
  var s = byId(S.suppliers, supplierId); if (!s) return null;
  var receipts = S.receipts.filter(function (r) { return r.supplierId === supplierId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  var payments = S.supplierPayments.filter(function (p) { return p.supplierId === supplierId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 8);
  var debt = supplierDebt(S, supplierId);
  var overdue = receipts.reduce(function (sum, r) {
    return r.dueDate < todayISO() ? sum + receiptRemaining(r) : sum;
  }, 0);
  var totalImport = receipts.reduce(function (sum, r) { return sum + r.total; }, 0);
  var body = spSection('Thông tin nhà cung cấp') +
    fieldRow('Ngành hàng', esc(s.field), 'tag') +
    fieldRow('Địa bàn', esc(s.area), 'map') +
    fieldRow('Điện thoại', esc(s.phone), 'phone') +
    fieldRow('Kỳ hạn', s.termDays + ' ngày', 'clock') +
    spSection('Công nợ phải trả') +
    fieldRow('Tổng nhập', fmtMoney(totalImport) + ' <span class="muted">(' + receipts.length + ' phiếu)</span>', 'money') +
    fieldRow('Dư nợ phải trả', '<span class="strong">' + fmtMoney(debt) + '</span>', 'money') +
    fieldRow('Quá hạn', overdue > 0 ? badge(fmtMoney(overdue), 'red') : '<span class="muted">Không có</span>', 'clock') +
    spSection('Phiếu nhập') +
    (receipts.length ? receipts.slice(0, 8).map(function (r) {
      return spLine('<span class="strong">' + r.id + '</span> <span class="muted">' + fmtDate(r.date) +
        ' · hạn ' + fmtDate(r.dueDate) + '</span>',
        r.lines.map(function (l) { return esc(productName(l.productId)) + ' × ' + fmtNum(l.qty); }).join(' · ') +
        '<br>Đã trả ' + fmtMoney(r.paid) + ' · còn nợ ' + fmtMoney(receiptRemaining(r)),
        '<span class="strong">' + fmtMoney(r.total) + '</span>');
    }).join('') : '<div class="muted">Chưa có phiếu nhập.</div>') +
    spSection('Phiếu chi gần đây') +
    (payments.length ? payments.map(function (p) {
      return spLine('<span class="strong">' + p.id + '</span> <span class="muted">' + fmtDate(p.date) + '</span>',
        'Phân bổ: ' + p.allocations.map(function (a) { return a.receiptId + ': ' + fmtMoney(a.amount); }).join(' · '),
        '<span class="strong">' + fmtMoney(p.amount) + '</span>');
    }).join('') : '<div class="muted">Chưa có phiếu chi.</div>');
  var canPay = debt > 0 && ['admin', 'manager', 'accountant'].indexOf(currentUser().role) >= 0;
  var footer = '<button class="btn" onclick="openSupplierDetail(\'' + s.id + '\')">Chi tiết đầy đủ</button>' +
    (canPay ? '<button class="btn btn-primary" onclick="openSupplierPaymentForm(\'' + s.id + '\')">Chi trả</button>' : '');
  return {
    titleHtml: avatar(s.name, 'square', 22) + '<span class="ellipsis">' + esc(s.name) + '</span>',
    bodyHtml: body, footerHtml: footer
  };
}

function promoStatusBadge(p) {
  if (!p.active) return badge('Đang tắt', 'gray');
  if (todayISO() < p.start) return badge('Sắp diễn ra', 'blue');
  if (todayISO() > p.end) return badge('Đã hết hạn', 'red');
  return badge('Đang chạy', 'green');
}
function panelPromo(promoId) {
  var p = byId(S.promos, promoId); if (!p) return null;
  var usage = promoUsage(p.id);
  var body = spSection('Thông tin chương trình') +
    fieldRow('Mã', esc(p.id), 'hash') +
    fieldRow('Loại', badge(PROMO_TYPES[p.type] || p.type, 'blue'), 'tag') +
    fieldRow('Trạng thái', promoStatusBadge(p), 'tag') +
    (p.desc ? fieldRow('Mô tả', esc(p.desc), 'text') : '') +
    spSection('Điều kiện') +
    fieldRow('Tóm tắt', esc(promoConditionText(p) || '—'), 'text') +
    (p.productId ? fieldRow('Sản phẩm', chipButton('product', p.productId, productName(p.productId), 'square'), 'box') : '') +
    (p.group ? fieldRow('Nhóm hàng', esc(p.group), 'tag') : '') +
    (p.minQty ? fieldRow('SL tối thiểu', fmtNum(p.minQty) + ' đơn vị', 'hash') : '') +
    (p.minAmount ? fieldRow('Giá trị tối thiểu', fmtMoney(p.minAmount), 'money') : '') +
    (p.percent ? fieldRow('Phần trăm giảm', p.percent + '%', 'percent') : '') +
    (p.giftQty && p.giftProductId ? fieldRow('Quà tặng',
      chipButton('product', p.giftProductId, productName(p.giftProductId), 'square') +
      ' <span class="muted">× ' + fmtNum(p.giftQty) + '</span>', 'box') : '') +
    fieldRow('Đối tượng', p.customerTypes && p.customerTypes.length ? esc(p.customerTypes.join(', ')) : 'Mọi khách hàng', 'users') +
    spSection('Hiệu lực') +
    fieldRow('Từ ngày', fmtDate(p.start), 'calendar') +
    fieldRow('Đến ngày', fmtDate(p.end), 'calendar') +
    fieldRow('Ưu tiên', p.priority + ' <span class="muted">(số nhỏ thắng, không cộng dồn)</span>', 'hash') +
    spSection('Đã sử dụng') +
    fieldRow('Số đơn đã áp', usage.orders + ' đơn', 'hash') +
    fieldRow('Tổng giảm/tặng', '<span class="strong">' + fmtMoney(usage.amount) + '</span>', 'money');
  var footer = canEditPromo()
    ? '<button class="btn" onclick="togglePromo(\'' + p.id + '\')">' + (p.active ? 'Tắt chương trình' : 'Bật chương trình') + '</button>' +
      '<button class="btn btn-primary" onclick="openPromoForm(\'' + p.id + '\')">Sửa chương trình</button>'
    : '<span class="muted">Vai trò của bạn chỉ xem, không sửa khuyến mại.</span>';
  return {
    titleHtml: avatar(p.name, 'square', 22) + '<span class="ellipsis">' + esc(p.name) + '</span>',
    bodyHtml: body, footerHtml: footer
  };
}

function panelEmployee(employeeId) {
  var e = byId(S.employees, employeeId); if (!e) return null;
  var st = employeeStats(e.id);
  var customers = S.customers.filter(function (c) { return c.employeeId === e.id; });
  var orders = S.orders.filter(function (o) { return o.employeeId === e.id; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 8);
  var body = spSection('Hồ sơ nhân viên') +
    fieldRow('Mã nhân viên', esc(e.id), 'hash') +
    fieldRow('Chức vụ', esc(e.title), 'text') +
    fieldRow('Vai trò', badge(ROLES[e.role], 'blue'), 'tag') +
    fieldRow('Địa bàn / tuyến', esc(e.area), 'map') +
    fieldRow('Điện thoại', esc(e.phone), 'phone') +
    fieldRow('Hoa hồng', e.commissionRate ? e.commissionRate + '% <span class="muted">trên tiền đã thu</span>' : '<span class="muted">Không hưởng</span>', 'percent') +
    spSection('Hiệu quả') +
    fieldRow('Đơn hàng', st.orderCount + ' đơn', 'hash') +
    fieldRow('Doanh số', fmtMoney(st.revenue), 'money') +
    fieldRow('Tiền đã thu', '<span class="strong">' + fmtMoney(st.collected) + '</span>', 'money') +
    fieldRow('Hoa hồng', e.commissionRate ? '<span class="strong">' + fmtMoney(st.commission) + '</span>' : '<span class="muted">—</span>', 'money') +
    spSection('Khách hàng phụ trách') +
    (customers.length ? customers.map(function (c) {
      return relatedItem('customer', c.id, c.name, 'square', c.type + ' · ' + c.area,
        customerDebt(S, c.id) > 0 ? '<span class="muted">nợ ' + fmtMoney(customerDebt(S, c.id)) + '</span>' : '');
    }).join('') : '<div class="muted">Không phụ trách khách hàng nào.</div>') +
    spSection('Đơn hàng gần đây') +
    (orders.length ? orders.map(function (o) {
      return relatedItem('order', o.id, 'Đơn ' + o.id, 'square',
        customerName(o.customerId) + ' · ' + fmtDate(o.date),
        '<span class="strong">' + fmtMoney(o.total) + '</span>');
    }).join('') : '<div class="muted">Chưa có đơn hàng.</div>');
  return {
    titleHtml: avatar(e.name, 'round', 22) + '<span class="ellipsis">' + esc(e.name) + '</span>',
    bodyHtml: body,
    footerHtml: '<button class="btn btn-primary" onclick="openEmployeeForm(\'' + e.id + '\')">Sửa nhân viên</button>'
  };
}

function render() {
  var user = currentUser();
  if (UI.module !== 'settings' && !canSee(UI.module)) UI.module = 'dashboard';
  var counts = {
    sales: S.orders.length, stock: S.products.length, customers: S.customers.length,
    suppliers: S.suppliers.length, promos: S.promos.length, employees: S.employees.length
  };
  $('#nav').innerHTML = '<div class="sb-section">Không gian làm việc</div>' +
    MODULES.filter(function (m) { return canSee(m.id); }).map(function (m) {
      return '<button class="nav-item' + (UI.module === m.id ? ' active' : '') + '" title="' + esc(m.label) +
        '" onclick="goModule(\'' + m.id + '\')">' +
        '<span class="nav-ico" style="color:' + (m.color || 'inherit') + '">' + m.icon + '</span><span class="nav-label">' + esc(m.label) + '</span>' +
        (counts[m.id] != null ? '<span class="nav-count">' + counts[m.id] + '</span>' : '') + '</button>';
    }).join('');
  var sel = $('#user-select');
  sel.innerHTML = S.employees.map(function (e) {
    return '<option value="' + e.id + '"' + (e.id === user.id ? ' selected' : '') + '>' + esc(e.name) + ' — ' + esc(ROLES[e.role]) + '</option>';
  }).join('');
  $('#user-name').textContent = user.name;
  $('#user-avatar').innerHTML = avatar(user.name, 'round', 24);
  var mod = MODULES.filter(function (m) { return m.id === UI.module; })[0];
  $('#page-title').textContent = UI.module === 'settings' ? 'Cài đặt' : (mod ? mod.label : '');
  $('#btn-settings').classList.toggle('active', UI.module === 'settings');
  renderContent(false);
  renderPanel();
}
function renderContent(keepFocus) {
  var activeId = keepFocus && document.activeElement ? document.activeElement.id : null;
  var views = {
    dashboard: viewDashboard, sales: viewSales, stock: viewStock, customers: viewCustomers,
    suppliers: viewSuppliers, promos: viewPromos, employees: viewEmployees, reports: viewReports,
    settings: viewSettings
  };
  $('#content').innerHTML = views[UI.module]();
  if (activeId) {
    var el = document.getElementById(activeId);
    if (el) { el.focus(); if (el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length); }
  }
}
function goModule(id) {
  UI.module = id; UI.orderDraft = null; UI.receiptDraft = null; UI.menu = null;
  $('#sidebar').classList.remove('open');
  render();
}


/* ================= Cài đặt (kiểu Twenty: nav trái, section, Appearance ở Trải nghiệm) ================= */
function setColorScheme(pref) {
  try { localStorage.setItem('agri-theme', pref); } catch (e) {}
  if (window.__applyTheme) window.__applyTheme();
  renderContent(false);
}
function currentColorScheme() {
  try { return localStorage.getItem('agri-theme') || 'System'; } catch (e) { return 'System'; }
}
function settingsSection(title, desc, body) {
  return '<section class="settings-section"><h2>' + title + '</h2>' +
    (desc ? '<p class="desc">' + desc + '</p>' : '') +
    '<div class="settings-card">' + body + '</div></section>';
}
function settingsRow(title, sub, control) {
  return '<div class="settings-row"><div class="grow"><div class="settings-row-title">' + title + '</div>' +
    (sub ? '<div class="sub">' + sub + '</div>' : '') + '</div>' + (control || '') + '</div>';
}
function appearanceOption(value, label) {
  var seg = function (scheme) {
    return '<span class="appearance-segment ' + scheme.toLowerCase() + '">' +
      '<span class="appearance-content">Aa</span></span>';
  };
  return '<button class="appearance-option" role="radio" aria-checked="' +
    (currentColorScheme() === value) + '" onclick="setColorScheme(\'' + value + '\')">' +
    '<span class="appearance-preview">' +
    (value === 'System' ? seg('Light') + seg('Dark') : seg(value)) +
    '<span class="appearance-check"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="m4.5 12.5 5 5 10-11"/></svg></span></span>' +
    '<span class="appearance-label">' + label + '</span></button>';
}
function viewSettings() {
  var user = currentUser();
  var pages = [
    { group: 'Không gian làm việc', items: [['general', 'Chung'], ['members', 'Thành viên']] },
    { group: 'Người dùng', items: [['profile', 'Hồ sơ'], ['experience', 'Trải nghiệm']] }
  ];
  var nav = pages.map(function (g) {
    return '<div class="sb-section">' + g.group + '</div>' + g.items.map(function (it) {
      return '<button class="sb-item' + (UI.settingsPage === it[0] ? ' active' : '') +
        '" onclick="UI.settingsPage=\'' + it[0] + '\';renderContent(false)">' +
        '<span class="sb-label">' + it[1] + '</span></button>';
    }).join('');
  }).join('');
  var body = '';
  if (UI.settingsPage === 'general') {
    body = '<h1>Chung</h1>' +
      settingsSection('Không gian làm việc', 'Tên và lĩnh vực hiển thị với đội của bạn.',
        settingsRow('Tên công ty', 'Phân bón &amp; thuốc bảo vệ thực vật',
          '<input class="input" style="width:200px" value="Nông Phát" readonly>') +
        settingsRow('Dữ liệu', 'Dữ liệu mẫu hư cấu, lưu trên trình duyệt này', '')) +
      settingsSection('Vùng nguy hiểm', 'Hành động không hoàn tác được cho không gian này.',
        settingsRow('Khôi phục dữ liệu demo', 'Đưa toàn bộ dữ liệu mẫu về ban đầu',
          '<button class="btn" style="color:var(--t-red)" onclick="document.getElementById(\'btn-reset\').click()">Khôi phục</button>'));
  } else if (UI.settingsPage === 'members') {
    body = '<h1>Thành viên</h1>' +
      settingsSection('Thành viên không gian làm việc', 'Nhân viên có quyền truy cập demo này.',
        S.employees.map(function (e) {
          return settingsRow(esc(e.name), esc(e.territory || ''),
            '<span class="settings-member">' + avatar(e.name, 'round', 26) +
            badge(ROLES[e.role], 'gray') + '</span>');
        }).join(''));
  } else if (UI.settingsPage === 'profile') {
    body = '<h1>Hồ sơ</h1>' +
      settingsSection('Thông tin cá nhân', 'Tài khoản demo đang đăng nhập.',
        settingsRow('Tên', '', '<input class="input" style="width:220px" value="' + esc(user.name) + '" readonly>') +
        settingsRow('Vai trò', 'Đổi tài khoản ở cuối thanh bên', badge(ROLES[user.role], 'gray')) +
        settingsRow('Địa bàn', '', '<span class="muted">' + esc(user.territory || '—') + '</span>'));
  } else {
    body = '<h1>Trải nghiệm</h1>' +
      '<section class="settings-section"><h2>Giao diện</h2>' +
      '<div class="appearance-choices" role="radiogroup" aria-label="Giao diện">' +
      appearanceOption('Light', 'Sáng') +
      appearanceOption('Dark', 'Tối') +
      appearanceOption('System', 'Cài đặt hệ thống') +
      '</div></section>' +
      settingsSection('Giao diện làm việc', 'Cách mở và xem bản ghi.',
        settingsRow('Mở bản ghi trong', 'Panel bên giữ nguyên vị trí trong danh sách',
          '<select class="input" style="width:180px"><option>Panel bên</option></select>') +
        settingsRow('Ngôn ngữ', '', '<select class="input" style="width:180px"><option>Tiếng Việt</option></select>') +
        settingsRow('Định dạng ngày', '', '<select class="input" style="width:180px"><option>DD/MM/YYYY</option></select>'));
  }
  return '<div class="settings-wrap"><nav class="settings-nav">' + nav + '</nav>' +
    '<div class="settings-body"><div class="settings-inner">' + body + '</div></div></div>';
}

/* ================= 1. Tổng quan ================= */
function viewDashboard() {
  var today = todayISO(), monthPrefix = today.slice(0, 7);
  var monthOrders = S.orders.filter(function (o) { return o.date.slice(0, 7) === monthPrefix; });
  var monthRevenue = monthOrders.reduce(function (s, o) { return s + o.total; }, 0);
  var receivable = S.customers.reduce(function (s, c) { return s + customerDebt(S, c.id); }, 0);
  var overdue = S.customers.reduce(function (s, c) { return s + customerOverdue(S, c.id, today); }, 0);
  var payable = S.suppliers.reduce(function (s, x) { return s + supplierDebt(S, x.id); }, 0);
  var lowStock = S.products.filter(function (p) { return stockOf(S, p.id) <= p.minStock; });
  var expiring = S.batches.filter(function (b) { return b.qty > 0 && daysBetween(today, b.expiry) <= 90; })
    .sort(function (a, b) { return a.expiry < b.expiry ? -1 : 1; });
  var overdueCustomers = S.customers.map(function (c) {
    return { c: c, overdue: customerOverdue(S, c.id, today), debt: customerDebt(S, c.id) };
  }).filter(function (x) { return x.overdue > 0; }).sort(function (a, b) { return b.overdue - a.overdue; });

  var soldBy = {};
  S.orders.forEach(function (o) {
    o.lines.forEach(function (l) {
      if (!soldBy[l.productId]) soldBy[l.productId] = { qty: 0, revenue: 0 };
      soldBy[l.productId].qty += l.qty - l.returnedQty;
      soldBy[l.productId].revenue += (l.qty - l.returnedQty) * l.price;
    });
  });
  var topProducts = Object.keys(soldBy).map(function (pid) {
    return { p: byId(S.products, pid), qty: soldBy[pid].qty, revenue: soldBy[pid].revenue };
  }).sort(function (a, b) { return b.revenue - a.revenue; }).slice(0, 6);

  var months = [];
  for (var i = 5; i >= 0; i--) {
    var base = new Date(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1);
    var key = base.getFullYear() + '-' + String(base.getMonth() + 1).padStart(2, '0');
    var rev = S.orders.filter(function (o) { return o.date.slice(0, 7) === key; })
      .reduce(function (s, o) { return s + o.total; }, 0);
    months.push({ label: 'T' + (base.getMonth() + 1) + '/' + String(base.getFullYear()).slice(2), revenue: rev });
  }
  var maxRev = Math.max.apply(null, months.map(function (m) { return m.revenue; }).concat([1]));

  var html = '<div class="grid grid-kpi">' +
    kpi('Doanh thu tháng này', fmtMoney(monthRevenue), monthOrders.length + ' đơn hàng') +
    kpi('Công nợ phải thu', fmtMoney(receivable), 'Quá hạn: ' + fmtMoney(overdue), overdue > 0 ? 'bad' : '') +
    kpi('Công nợ phải trả NCC', fmtMoney(payable), S.suppliers.length + ' nhà cung cấp') +
    kpi('Sản phẩm tồn thấp', lowStock.length + ' sản phẩm', 'Dưới hoặc bằng tồn tối thiểu', lowStock.length ? 'warn' : '') +
    kpi('Lô sắp/hết hạn (≤90 ngày)', expiring.length + ' lô', expiring.filter(function (b) { return b.expiry < today; }).length + ' lô đã hết hạn', expiring.length ? 'warn' : '') +
    '</div>';

  html += '<div class="grid grid-2"><div class="card"><h3>Doanh thu 6 tháng gần nhất</h3><div class="chart">' +
    months.map(function (m) {
      return '<div class="chart-col"><div class="chart-val">' + (m.revenue ? fmtNum(Math.round(m.revenue / 1000000)) + 'tr' : '0') + '</div>' +
        '<div class="chart-bar" style="height:' + Math.max(2, Math.round(m.revenue / maxRev * 120)) + 'px"></div>' +
        '<div class="chart-lab">' + m.label + '</div></div>';
    }).join('') + '</div></div>';

  html += '<div class="card"><h3>Sản phẩm bán chạy (60 ngày)</h3><ul class="alert-list">' +
    topProducts.map(function (x) {
      return '<li><span class="grow"><span class="strong">' + esc(x.p.name) + '</span><br><span class="muted">' + fmtNum(x.qty) + ' ' + esc(x.p.unit) + ' đã bán</span></span><span class="strong nowrap">' + fmtMoney(x.revenue) + '</span></li>';
    }).join('') + '</ul></div></div>';

  html += '<div class="grid grid-2"><div class="card"><h3>⚠ Khách nợ quá hạn (' + overdueCustomers.length + ')</h3>' +
    (overdueCustomers.length ? '<ul class="alert-list">' + overdueCustomers.slice(0, 6).map(function (x) {
      return '<li><span class="grow"><span class="strong">' + esc(x.c.name) + '</span><br><span class="muted">' + esc(x.c.type) + ' · ' + esc(x.c.area) + (x.c.promiseDate ? ' · hứa trả ' + fmtDate(x.c.promiseDate) : '') + '</span></span>' +
        '<span class="nowrap">' + badge(fmtMoney(x.overdue), 'red') + '</span></li>';
    }).join('') + '</ul>' : '<div class="empty">Không có khách quá hạn.</div>') + '</div>';

  html += '<div class="card"><h3>⚠ Tồn thấp &amp; lô sắp hết hạn</h3><ul class="alert-list">' +
    lowStock.map(function (p) {
      return '<li><span class="grow"><span class="strong">' + esc(p.name) + '</span><br><span class="muted">Tồn ' + fmtNum(stockOf(S, p.id)) + '/' + fmtNum(p.minStock) + ' ' + esc(p.unit) + ' tối thiểu</span></span>' + badge('Tồn thấp', 'amber') + '</li>';
    }).join('') +
    expiring.slice(0, 6).map(function (b) {
      return '<li><span class="grow"><span class="strong">' + esc(productName(b.productId)) + '</span><br><span class="muted">Lô ' + esc(b.code) + ' · còn ' + fmtNum(b.qty) + ' ' + esc(byId(S.products, b.productId).unit) + '</span></span>' + expiryBadge(b.expiry) + '</li>';
    }).join('') + '</ul></div></div>';
  return html;
}
function kpi(label, value, sub, cls) {
  return '<div class="kpi ' + (cls || '') + '"><div class="kpi-label">' + esc(label) + '</div><div class="kpi-value">' + esc(value) + '</div><div class="kpi-sub">' + esc(sub) + '</div></div>';
}

/* ================= 2. Bán hàng ================= */
function viewSales() {
  if (UI.orderDraft) return viewOrderForm();
  var statusFilter = UI.filter.salesStatus || 'all';
  var orders = S.orders.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).filter(function (o) {
    if (!matchSearch(o.id + ' ' + customerName(o.customerId) + ' ' + employeeName(o.employeeId), 'sales')) return false;
    if (statusFilter === 'unpaid') return orderRemaining(o) > 0;
    if (statusFilter === 'overdue') return orderRemaining(o) > 0 && o.dueDate < todayISO();
    if (statusFilter === 'paid') return orderRemaining(o) <= 0;
    return true;
  });
  return recordGrid({
    module: 'sales', viewName: 'Tất cả đơn hàng', panelType: 'order', flushTop: true,
    emptyText: 'Không có đơn hàng phù hợp.',
    filterHtml: searchBox('sales', 'Tìm mã đơn, khách hàng, nhân viên…') +
      '<select class="input" onchange="UI.filter.salesStatus=this.value;renderContent(false)">' +
      [['all', 'Tất cả đơn'], ['unpaid', 'Còn nợ'], ['overdue', 'Quá hạn'], ['paid', 'Đã thanh toán']].map(function (o) {
        return '<option value="' + o[0] + '"' + (statusFilter === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>',
    actionsHtml: canSell() ? '<button class="btn btn-primary" onclick="openOrderForm()">+ Tạo đơn hàng</button>' : '',
    newRow: canSell() ? { label: 'Thêm đơn hàng', onclick: 'openOrderForm()' } : null,
    columns: [
      { key: 'id', label: 'Mã đơn', width: 110, icon: 'hash' },
      { key: 'date', label: 'Ngày', width: 110, icon: 'calendar' },
      { key: 'customer', label: 'Khách hàng', width: 230, icon: 'users' },
      { key: 'employee', label: 'Nhân viên', width: 190, icon: 'user' },
      { key: 'total', label: 'Tổng tiền', width: 150, icon: 'money', num: true, agg: 'money' },
      { key: 'paid', label: 'Đã thu', width: 140, icon: 'money', num: true, agg: 'money' },
      { key: 'remain', label: 'Còn nợ', width: 140, icon: 'money', num: true, agg: 'money' },
      { key: 'due', label: 'Hạn trả', width: 120, icon: 'clock' },
      { key: 'status', label: 'Trạng thái', width: 170, icon: 'tag' }
    ],
    rows: orders.map(function (o) {
      var c = byId(S.customers, o.customerId);
      return {
        id: o.id,
        cells: {
          id: '<span class="strong">' + o.id + '</span>',
          date: fmtDate(o.date),
          customer: recordChip(c.name, 'square'),
          employee: personCell(employeeName(o.employeeId)),
          total: '<span class="strong">' + fmtMoney(o.total) + '</span>',
          paid: fmtMoney(o.paid),
          remain: fmtMoney(orderRemaining(o)),
          due: fmtDate(o.dueDate),
          status: orderStatus(o)
        },
        titles: { customer: c.name + ' · ' + c.type, total: o.discount ? 'Đã giảm KM ' + fmtMoney(o.discount) : '', due: o.termLabel },
        sort: {
          id: o.id, date: o.date, customer: c.name, employee: employeeName(o.employeeId),
          total: o.total, paid: o.paid, remain: orderRemaining(o), due: o.dueDate,
          status: orderRemaining(o) <= 0 ? 'Đã thanh toán' : o.dueDate < todayISO() ? 'Quá hạn' : o.paid > 0 ? 'Thanh toán một phần' : 'Chưa thanh toán'
        }
      };
    })
  });
}

function openOrderForm(customerId) {
  var customer = byId(S.customers, customerId) || S.customers[0];
  UI.module = 'sales';
  UI.orderDraft = { customerId: customer.id, lines: [{ productId: S.products[0].id, qty: 50 }], paid: 0, payFull: false, employeeId: currentUser().role === 'sales' ? currentUser().id : customer.employeeId };
  render();
}
function draftQuote() {
  var d = UI.orderDraft;
  return quoteOrder(S, { customerId: d.customerId, lines: d.lines, payFull: d.payFull });
}
function viewOrderForm() {
  var d = UI.orderDraft;
  var customer = byId(S.customers, d.customerId);
  var quote = draftQuote();
  var debt = customerDebt(S, d.customerId);
  var paid = d.payFull ? quote.total : Math.min(Number(d.paid) || 0, quote.total);
  var html = '<div class="card"><h3>Tạo đơn hàng mới</h3><div class="form-grid">' +
    '<div class="field"><label>Khách hàng</label><select class="input" onchange="draftSetCustomer(this.value)">' +
    S.customers.map(function (c) {
      return '<option value="' + c.id + '"' + (c.id === d.customerId ? ' selected' : '') + '>' + esc(c.name) + ' (' + esc(c.type) + ')</option>';
    }).join('') + '</select><div class="muted">Giá ' + (isDealerType(customer.type) ? 'đại lý' : 'bán lẻ') + ' · Dư nợ hiện tại ' + fmtMoney(debt) + ' / hạn mức ' + fmtMoney(customer.creditLimit) + ' · Kỳ hạn ' + (customer.termDays ? customer.termDays + ' ngày' : 'sau thu hoạch') + '</div></div>' +
    '<div class="field"><label>Nhân viên bán</label><select class="input" onchange="UI.orderDraft.employeeId=this.value;renderContent(false)">' +
    S.employees.filter(function (e) { return ['sales', 'manager', 'admin'].indexOf(e.role) >= 0; }).map(function (e) {
      return '<option value="' + e.id + '"' + (e.id === d.employeeId ? ' selected' : '') + '>' + esc(e.name) + ' — ' + esc(ROLES[e.role]) + '</option>';
    }).join('') + '</select></div></div>';

  html += '<div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>Sản phẩm</th><th class="num">Tồn khả dụng</th><th class="num">Đơn giá</th><th style="width:130px">Số lượng</th><th class="num">Thành tiền</th><th>Khuyến mại</th><th></th></tr></thead><tbody>';
  d.lines.forEach(function (l, idx) {
    var p = byId(S.products, l.productId);
    var ql = quote.lines.filter(function (x) { return x.productId === l.productId; })[0];
    var avail = sellableStock(S, l.productId, todayISO());
    html += '<tr><td><select class="input" style="width:100%" onchange="draftSetProduct(' + idx + ',this.value)">' +
      S.products.map(function (x) {
        return '<option value="' + x.id + '"' + (x.id === l.productId ? ' selected' : '') + '>' + esc(x.name) + ' (' + esc(x.pack) + ')</option>';
      }).join('') + '</select><div class="muted">' + esc(p.sku) + ' · ' + esc(p.group) + '</div></td>' +
      '<td class="num">' + fmtNum(avail) + ' ' + esc(p.unit) + (l.qty > avail ? '<br>' + badge('Vượt tồn', 'red') : '') + '</td>' +
      '<td class="num">' + fmtMoney(priceFor(p, customer)) + '</td>' +
      '<td><input class="input" type="number" min="1" value="' + l.qty + '" style="width:110px" onchange="draftSetQty(' + idx + ',this.value)"></td>' +
      '<td class="num strong">' + fmtMoney(ql ? ql.amount - ql.discount : 0) + '</td>' +
      '<td>' + (ql && ql.promoId ? badge(byId(S.promos, ql.promoId).name, 'blue') : '<span class="muted">—</span>') + '</td>' +
      '<td><button class="btn btn-sm" onclick="draftRemoveLine(' + idx + ')">Xóa</button></td></tr>';
  });
  quote.giftLines.forEach(function (g) {
    var p = byId(S.products, g.productId);
    html += '<tr><td>' + esc(p.name) + ' ' + badge('Quà tặng KM', 'green') + '</td><td class="num">' + fmtNum(sellableStock(S, g.productId, todayISO())) + ' ' + esc(p.unit) + '</td>' +
      '<td class="num">0đ</td><td>' + fmtNum(g.qty) + ' ' + esc(p.unit) + '</td><td class="num strong">0đ</td>' +
      '<td>' + badge(byId(S.promos, g.promoId).name, 'blue') + '</td><td></td></tr>';
  });
  html += '</tbody></table></div>';
  html += '<div style="margin-top:10px"><button class="btn" onclick="draftAddLine()">+ Thêm sản phẩm</button></div>';

  html += '<div class="grid grid-2" style="margin-top:16px"><div>' +
    '<label style="display:flex;gap:8px;align-items:center;margin-bottom:10px"><input type="checkbox" ' + (d.payFull ? 'checked' : '') + ' onchange="UI.orderDraft.payFull=this.checked;renderContent(false)"> Thanh toán toàn bộ khi giao hàng (áp giảm thanh toán sớm nếu đủ điều kiện)</label>' +
    '<div class="field"><label>Số tiền thu trước (đ)</label><input class="input" type="number" min="0" value="' + d.paid + '" ' + (d.payFull ? 'disabled' : '') + ' onchange="UI.orderDraft.paid=Number(this.value)||0;renderContent(false)"></div>' +
    '<div class="muted" style="margin-top:6px">Phần chưa thu sẽ ghi công nợ, hạn trả ' + fmtDate(addDays(todayISO(), customer.termDays || 120)) + '.</div></div>' +
    '<div class="summary-box">' +
    '<div class="row"><span>Tạm tính</span><span>' + fmtMoney(quote.subtotal) + '</span></div>' +
    quote.promoDiscounts.map(function (pd) {
      return '<div class="row"><span class="muted">🎁 ' + esc(pd.desc) + '</span><span class="muted">−' + fmtMoney(pd.amount) + '</span></div>';
    }).join('') +
    '<div class="row"><span>Giảm giá khuyến mại</span><span>−' + fmtMoney(quote.discount) + '</span></div>' +
    '<div class="row total"><span>Tổng thanh toán</span><span>' + fmtMoney(quote.total) + '</span></div>' +
    '<div class="row"><span>Thu trước</span><span>' + fmtMoney(paid) + '</span></div>' +
    '<div class="row"><span>Ghi nợ</span><span class="strong">' + fmtMoney(quote.total - paid) + '</span></div>' +
    (debt + quote.total - paid > customer.creditLimit ? '<div class="row"><span>' + badge('Vượt hạn mức nợ — cần quản lý duyệt', 'red') + '</span></div>' : '') +
    '</div></div>';

  html += '<div class="modal-foot"><button class="btn" onclick="UI.orderDraft=null;renderContent(false)">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitOrder(false)">Lưu đơn hàng</button></div></div>';
  return html;
}
function draftSetCustomer(id) {
  UI.orderDraft.customerId = id;
  UI.orderDraft.employeeId = byId(S.customers, id).employeeId;
  renderContent(false);
}
function draftSetProduct(idx, id) { UI.orderDraft.lines[idx].productId = id; renderContent(false); }
function draftSetQty(idx, value) { UI.orderDraft.lines[idx].qty = Math.max(0, Number(value) || 0); renderContent(false); }
function draftAddLine() { UI.orderDraft.lines.push({ productId: S.products[3].id, qty: 10 }); renderContent(false); }
function draftRemoveLine(idx) { UI.orderDraft.lines.splice(idx, 1); renderContent(false); }
function submitOrder(allowOverLimit) {
  var d = UI.orderDraft;
  var result = createOrder(S, {
    customerId: d.customerId, lines: d.lines, paid: d.paid, payFull: d.payFull,
    employeeId: d.employeeId, allowOverLimit: allowOverLimit
  });
  if (!result.ok && result.needConfirm) {
    openModal(modalHead('Vượt hạn mức công nợ') + '<p>' + esc(result.error) + '</p>' +
      '<div class="modal-foot"><button class="btn" onclick="closeModal()">Quay lại</button>' +
      '<button class="btn btn-danger" onclick="closeModal();submitOrder(true)">Quản lý duyệt — vẫn bán</button></div>');
    return;
  }
  if (!result.ok) { toast(result.error, true); return; }
  saveState();
  UI.orderDraft = null;
  render();
  toast('Đã tạo đơn ' + result.order.id + ' · Tổng ' + fmtMoney(result.order.total) + ' · Ghi nợ ' + fmtMoney(orderRemaining(result.order)) + '.');
  openPanel('order', result.order.id);
}
function openOrderDetail(orderId) {
  var o = byId(S.orders, orderId);
  var c = byId(S.customers, o.customerId);
  var rows = o.lines.concat(o.giftLines).map(function (l) {
    var p = byId(S.products, l.productId);
    return '<tr><td>' + esc(p.name) + (l.isGift ? ' ' + badge('Tặng KM', 'green') : '') +
      '<br><span class="muted">' + esc(p.pack) + ' · Lô xuất: ' + l.batchAlloc.map(function (a) { return esc(a.batchCode) + ' (' + fmtNum(a.qty) + ', HSD ' + fmtDate(a.expiry) + ')'; }).join('; ') + '</span>' +
      (l.returnedQty ? '<br>' + badge('Đã trả ' + fmtNum(l.returnedQty) + ' ' + p.unit, 'amber') : '') + '</td>' +
      '<td class="num">' + fmtNum(l.qty) + ' ' + esc(p.unit) + '</td><td class="num">' + fmtMoney(l.price) + '</td>' +
      '<td class="num">' + fmtMoney(l.amount - l.discount) + '</td></tr>';
  }).join('');
  openModal(modalHead('Hóa đơn bán hàng ' + o.id) +
    '<div class="invoice"><h4>Công ty Nông Phát (demo) — Phân bón &amp; thuốc BVTV</h4>' +
    '<div class="muted">Ngày ' + fmtDate(o.date) + ' · Nhân viên: ' + esc(employeeName(o.employeeId)) + '</div>' +
    '<div style="margin:8px 0"><span class="strong">' + esc(c.name) + '</span> · ' + esc(c.type) + ' · ' + esc(c.area) + ' · ' + esc(c.phone) + '</div>' +
    '<div class="table-wrap"><table><thead><tr><th>Sản phẩm</th><th class="num">Số lượng</th><th class="num">Đơn giá</th><th class="num">Thành tiền</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="summary-box" style="margin-top:12px">' +
    '<div class="row"><span>Tạm tính</span><span>' + fmtMoney(o.subtotal) + '</span></div>' +
    o.promoDiscounts.map(function (pd) { return '<div class="row"><span class="muted">🎁 ' + esc(pd.desc) + '</span><span class="muted">−' + fmtMoney(pd.amount) + '</span></div>'; }).join('') +
    (o.returnedAmount ? '<div class="row"><span>Trả hàng</span><span>−' + fmtMoney(o.returnedAmount) + '</span></div>' : '') +
    '<div class="row total"><span>Tổng thanh toán</span><span>' + fmtMoney(o.total) + '</span></div>' +
    '<div class="row"><span>Đã thu</span><span>' + fmtMoney(o.paid) + '</span></div>' +
    '<div class="row"><span>Còn nợ (hạn ' + fmtDate(o.dueDate) + ')</span><span class="strong">' + fmtMoney(orderRemaining(o)) + '</span></div></div></div>' +
    '<div class="modal-foot"><button class="btn" onclick="window.print()">In hóa đơn</button><button class="btn btn-primary" onclick="closeModal()">Đóng</button></div>', true);
}
function openReturnForm(orderId) {
  var o = byId(S.orders, orderId);
  var rows = o.lines.map(function (l, idx) {
    var p = byId(S.products, l.productId);
    var maxQty = l.qty - l.returnedQty;
    return '<tr><td>' + esc(p.name) + '<br><span class="muted">Đã bán ' + fmtNum(l.qty) + ' ' + esc(p.unit) + ', đã trả ' + fmtNum(l.returnedQty) + '</span></td>' +
      '<td><input class="input return-qty" type="number" min="0" max="' + maxQty + '" value="0" data-product="' + l.productId + '" style="width:110px"> ' + esc(p.unit) + '</td></tr>';
  }).join('');
  openModal(modalHead('Trả hàng — đơn ' + orderId) +
    '<p class="muted">Hàng trả được hoàn về đúng lô đã xuất và giảm công nợ của đơn. Nếu khách đã thanh toán vượt giá trị còn lại, phần chênh lệch được hoàn tiền mặt.</p>' +
    '<div class="table-wrap"><table><thead><tr><th>Sản phẩm</th><th>Số lượng trả</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<div class="modal-foot"><button class="btn" onclick="closeModal()">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitReturn(\'' + orderId + '\')">Xác nhận trả hàng</button></div>');
}
function submitReturn(orderId) {
  var lines = $all('.return-qty').map(function (el) {
    return { productId: el.getAttribute('data-product'), qty: Number(el.value) || 0 };
  });
  var result = returnOrder(S, orderId, lines, todayISO());
  if (!result.ok) { toast(result.error, true); return; }
  saveState(); closeModal(); render();
  toast('Đã trả hàng, giảm công nợ ' + fmtMoney(result.credit) + (result.refund ? ', hoàn tiền mặt ' + fmtMoney(result.refund) : '') + '.');
}

/* ================= 3. Sản phẩm & Kho ================= */
function viewStock() {
  if (UI.receiptDraft) return viewReceiptForm();
  var tab = UI.filter.stockTab || 'products';
  var tabs = [['products', 'Sản phẩm & tồn kho'], ['receipts', 'Phiếu nhập'], ['movements', 'Thẻ kho / biến động']];
  var html = '<div class="toolbar">' + tabs.map(function (t) {
    return '<button class="btn' + (tab === t[0] ? ' btn-primary' : '') + '" onclick="UI.filter.stockTab=\'' + t[0] + '\';renderContent(false)">' + t[1] + '</button>';
  }).join('') + '<span class="spacer"></span>' +
    (canEditStock() ? '<button class="btn btn-primary" onclick="openReceiptForm()">+ Phiếu nhập mới</button>' : '') + '</div>';

  if (tab === 'products') {
    var groups = [];
    S.products.forEach(function (p) { if (groups.indexOf(p.group) < 0) groups.push(p.group); });
    var groupFilter = UI.filter.stockGroup || 'all';
    var products = S.products.filter(function (p) {
      return (groupFilter === 'all' || p.group === groupFilter) &&
        matchSearch(p.sku + ' ' + p.name + ' ' + p.active + ' ' + p.group, 'stock');
    });
    html += recordGrid({
      module: 'stock', viewName: 'Tất cả sản phẩm', panelType: 'product',
      emptyText: 'Không có sản phẩm phù hợp.',
      defaultHidden: ['active', 'importPrice', 'retailPrice'],
      filterHtml: searchBox('stock', 'Tìm tên, SKU, hoạt chất…') +
        '<select class="input" onchange="UI.filter.stockGroup=this.value;renderContent(false)"><option value="all">Tất cả nhóm hàng</option>' +
        groups.map(function (g) { return '<option' + (groupFilter === g ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '</select>',
      newRow: canEditStock() ? { label: 'Thêm phiếu nhập', onclick: 'openReceiptForm()' } : null,
      columns: [
        { key: 'name', label: 'Sản phẩm', width: 260, icon: 'box' },
        { key: 'sku', label: 'SKU', width: 140, icon: 'hash' },
        { key: 'group', label: 'Nhóm', width: 170, icon: 'tag' },
        { key: 'active', label: 'Hoạt chất', width: 220, icon: 'text' },
        { key: 'pack', label: 'Quy cách', width: 130, icon: 'box' },
        { key: 'importPrice', label: 'Giá nhập', width: 130, icon: 'money', num: true,
          agg: function (rows) {
            return 'Giá trị tồn · ' + fmtMoney(rows.reduce(function (s, r) { return s + r.stockValue; }, 0));
          } },
        { key: 'dealerPrice', label: 'Giá đại lý', width: 130, icon: 'money', num: true },
        { key: 'retailPrice', label: 'Giá lẻ', width: 130, icon: 'money', num: true },
        { key: 'stock', label: 'Tồn kho', width: 150, icon: 'box', num: true },
        { key: 'avail', label: 'Khả dụng', width: 130, icon: 'box', num: true },
        { key: 'expiry', label: 'HSD gần nhất', width: 190, icon: 'calendar' }
      ],
      rows: products.map(function (p) {
        var stock = stockOf(S, p.id), avail = sellableStock(S, p.id, todayISO());
        var batches = batchesOf(S, p.id).filter(function (b) { return b.qty > 0; });
        var nearest = batches.length ? batches[0].expiry : null;
        return {
          id: p.id, stockValue: stock * p.importPrice,
          cells: {
            name: recordChip(p.name, 'square'),
            sku: esc(p.sku),
            group: badge(p.group, 'gray'),
            active: esc(p.active),
            pack: esc(p.pack),
            importPrice: fmtMoney(p.importPrice),
            dealerPrice: fmtMoney(p.dealerPrice),
            retailPrice: fmtMoney(p.retailPrice),
            stock: '<span class="strong">' + fmtNum(stock) + ' ' + esc(p.unit) + '</span>' +
              (stock <= p.minStock ? ' ' + badge('Tồn thấp', 'amber') : ''),
            avail: fmtNum(avail) + ' ' + esc(p.unit),
            expiry: nearest ? expiryBadge(nearest) : '<span class="muted">—</span>'
          },
          titles: { name: p.name + (p.note ? ' · ' + p.note : ''), stock: 'Tồn tối thiểu ' + fmtNum(p.minStock) + ' ' + p.unit },
          sort: {
            name: p.name, sku: p.sku, group: p.group, active: p.active, pack: p.pack,
            importPrice: p.importPrice, dealerPrice: p.dealerPrice, retailPrice: p.retailPrice,
            stock: stock, avail: avail, expiry: nearest || '9999'
          }
        };
      })
    });
  } else if (tab === 'receipts') {
    var receipts = S.receipts.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).filter(function (r) {
      return matchSearch(r.id + ' ' + byId(S.suppliers, r.supplierId).name, 'stock');
    });
    html = html.replace('<span class="spacer"></span>', searchBox('stock', 'Tìm mã phiếu, nhà cung cấp…') + '<span class="spacer"></span>');
    html += '<div class="table-wrap"><table><thead><tr><th>Mã phiếu</th><th>Ngày nhập</th><th>Nhà cung cấp</th><th>Sản phẩm</th><th class="num">Tổng tiền</th><th class="num">Đã trả</th><th class="num">Còn nợ</th><th>Hạn trả</th></tr></thead><tbody>' +
      receipts.map(function (r) {
        return '<tr><td class="strong nowrap">' + r.id + '</td><td class="nowrap">' + fmtDate(r.date) + '</td>' +
          '<td>' + esc(byId(S.suppliers, r.supplierId).name) + '</td>' +
          '<td>' + r.lines.map(function (l) { return esc(productName(l.productId)) + ' × ' + fmtNum(l.qty); }).join('<br>') + '</td>' +
          '<td class="num strong">' + fmtMoney(r.total) + '</td><td class="num">' + fmtMoney(r.paid) + '</td>' +
          '<td class="num">' + fmtMoney(receiptRemaining(r)) + '</td><td class="nowrap">' + fmtDate(r.dueDate) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  } else {
    var movements = S.movements.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).filter(function (m) {
      return matchSearch(m.ref + ' ' + productName(m.productId) + ' ' + m.type + ' ' + m.batchCode, 'stock');
    }).slice(0, 200);
    html = html.replace('<span class="spacer"></span>', searchBox('stock', 'Tìm chứng từ, sản phẩm, lô…') + '<span class="spacer"></span>');
    html += '<div class="table-wrap"><table><thead><tr><th>Ngày</th><th>Loại</th><th>Sản phẩm</th><th>Lô</th><th class="num">Số lượng</th><th>Chứng từ</th><th>Ghi chú</th></tr></thead><tbody>' +
      movements.map(function (m) {
        var p = byId(S.products, m.productId);
        return '<tr><td class="nowrap">' + fmtDate(m.date) + '</td><td>' + badge(m.type, m.qty >= 0 ? 'green' : 'amber') + '</td>' +
          '<td>' + esc(p.name) + '</td><td class="nowrap">' + esc(m.batchCode) + '</td>' +
          '<td class="num strong">' + (m.qty > 0 ? '+' : '') + fmtNum(m.qty) + ' ' + esc(p.unit) + '</td>' +
          '<td class="nowrap">' + esc(m.ref) + '</td><td class="muted">' + esc(m.note) + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="muted" style="margin-top:8px">Hiển thị tối đa 200 biến động gần nhất.</div>';
  }
  return html;
}
function openBatches(productId) {
  var p = byId(S.products, productId);
  var batches = batchesOf(S, productId);
  openModal(modalHead('Tồn theo lô — ' + p.name) +
    '<p class="muted">' + esc(p.sku) + ' · ' + esc(p.active) + ' · ' + esc(p.pack) + ' · Tổng tồn ' + fmtNum(stockOf(S, productId)) + ' ' + esc(p.unit) +
    ', khả dụng ' + fmtNum(sellableStock(S, productId, todayISO())) + ' ' + esc(p.unit) + ' (xuất theo FEFO: hết hạn trước xuất trước).</p>' +
    '<div class="table-wrap"><table><thead><tr><th>Lô</th><th>Ngày nhập</th><th>Hạn sử dụng</th><th class="num">Số lượng</th><th class="num">Giá nhập</th><th></th></tr></thead><tbody>' +
    (batches.length ? batches.map(function (b) {
      return '<tr><td class="strong nowrap">' + esc(b.code) + '</td><td class="nowrap">' + fmtDate(b.importDate) + '</td>' +
        '<td>' + expiryBadge(b.expiry) + '</td><td class="num strong">' + fmtNum(b.qty) + ' ' + esc(p.unit) + '</td>' +
        '<td class="num">' + fmtMoney(b.importPrice) + '</td>' +
        '<td class="nowrap">' + (canEditStock() ? '<button class="btn btn-sm" onclick="openAdjust(\'' + b.id + '\')">Kiểm kê/điều chỉnh</button>' : '') + '</td></tr>';
    }).join('') : '<tr><td colspan="6"><div class="empty">Chưa có lô hàng.</div></td></tr>') +
    '</tbody></table></div><div class="modal-foot"><button class="btn btn-primary" onclick="closeModal()">Đóng</button></div>', true);
}
function openAdjust(batchId) {
  var b = byId(S.batches, batchId);
  var p = byId(S.products, b.productId);
  openModal(modalHead('Kiểm kê / điều chỉnh lô ' + b.code) +
    '<p>' + esc(p.name) + ' · HSD ' + fmtDate(b.expiry) + ' · Tồn hệ thống: <span class="strong">' + fmtNum(b.qty) + ' ' + esc(p.unit) + '</span></p>' +
    '<div class="form-grid"><div class="field"><label>Số lượng thực tế</label><input class="input" id="adjust-qty" type="number" min="0" value="' + b.qty + '"></div>' +
    '<div class="field"><label>Lý do</label><select class="input" id="adjust-reason"><option>Kiểm kê định kỳ</option><option>Hư hỏng, rách bao/vỡ chai</option><option>Hủy hàng hết hạn</option><option>Nhập sai số lượng</option></select></div></div>' +
    '<div class="modal-foot"><button class="btn" onclick="openBatches(\'' + p.id + '\')">Quay lại</button>' +
    '<button class="btn btn-primary" onclick="submitAdjust(\'' + batchId + '\')">Lưu điều chỉnh</button></div>');
}
function submitAdjust(batchId) {
  var result = adjustBatch(S, batchId, $('#adjust-qty').value, $('#adjust-reason').value, todayISO());
  if (!result.ok) { toast(result.error, true); return; }
  saveState(); render();
  toast('Đã điều chỉnh lô ' + result.batch.code + ' (' + (result.diff > 0 ? '+' : '') + fmtNum(result.diff) + ').');
  openBatches(result.batch.productId);
}
function openReceiptForm() {
  UI.receiptDraft = {
    supplierId: S.suppliers[0].id, paid: 0,
    lines: [{ productId: S.products[0].id, qty: 100, price: S.products[0].importPrice, batchCode: '', expiry: addDays(todayISO(), 540) }]
  };
  renderContent(false);
}
function viewReceiptForm() {
  var d = UI.receiptDraft;
  var total = d.lines.reduce(function (s, l) { return s + (Number(l.qty) || 0) * (Number(l.price) || 0); }, 0);
  var html = '<div class="card"><h3>Phiếu nhập kho mới</h3><div class="form-grid">' +
    '<div class="field"><label>Nhà cung cấp</label><select class="input" onchange="UI.receiptDraft.supplierId=this.value;renderContent(false)">' +
    S.suppliers.map(function (s) { return '<option value="' + s.id + '"' + (s.id === d.supplierId ? ' selected' : '') + '>' + esc(s.name) + '</option>'; }).join('') +
    '</select><div class="muted">Kỳ hạn thanh toán ' + byId(S.suppliers, d.supplierId).termDays + ' ngày</div></div>' +
    '<div class="field"><label>Số tiền trả trước (đ)</label><input class="input" type="number" min="0" value="' + d.paid + '" onchange="UI.receiptDraft.paid=Number(this.value)||0;renderContent(false)">' +
    '<div class="muted">Phần còn lại ghi công nợ phải trả.</div></div></div>';
  html += '<div class="table-wrap" style="margin-top:14px"><table><thead><tr><th>Sản phẩm</th><th style="width:120px">Số lượng</th><th style="width:150px">Giá nhập (đ)</th><th style="width:150px">Mã lô</th><th style="width:160px">Hạn sử dụng</th><th class="num">Thành tiền</th><th></th></tr></thead><tbody>';
  d.lines.forEach(function (l, idx) {
    var p = byId(S.products, l.productId);
    html += '<tr><td><select class="input" style="width:100%" onchange="receiptSetProduct(' + idx + ',this.value)">' +
      S.products.map(function (x) { return '<option value="' + x.id + '"' + (x.id === l.productId ? ' selected' : '') + '>' + esc(x.name) + ' (' + esc(x.pack) + ')</option>'; }).join('') +
      '</select><div class="muted">Đơn vị: ' + esc(p.unit) + '</div></td>' +
      '<td><input class="input" type="number" min="1" value="' + l.qty + '" style="width:100px" onchange="receiptSet(' + idx + ',\'qty\',this.value)"></td>' +
      '<td><input class="input" type="number" min="0" value="' + l.price + '" style="width:130px" onchange="receiptSet(' + idx + ',\'price\',this.value)"></td>' +
      '<td><input class="input" value="' + esc(l.batchCode) + '" placeholder="Tự sinh" style="width:130px" onchange="receiptSet(' + idx + ',\'batchCode\',this.value)"></td>' +
      '<td><input class="input" type="date" value="' + l.expiry + '" onchange="receiptSet(' + idx + ',\'expiry\',this.value)"></td>' +
      '<td class="num strong">' + fmtMoney(l.qty * l.price) + '</td>' +
      '<td><button class="btn btn-sm" onclick="UI.receiptDraft.lines.splice(' + idx + ',1);renderContent(false)">Xóa</button></td></tr>';
  });
  html += '</tbody></table></div><div style="margin-top:10px"><button class="btn" onclick="receiptAddLine()">+ Thêm sản phẩm</button></div>' +
    '<div class="summary-box" style="margin-top:16px"><div class="row total"><span>Tổng phiếu nhập</span><span>' + fmtMoney(total) + '</span></div>' +
    '<div class="row"><span>Trả trước</span><span>' + fmtMoney(Math.min(d.paid, total)) + '</span></div>' +
    '<div class="row"><span>Ghi nợ phải trả</span><span class="strong">' + fmtMoney(total - Math.min(d.paid, total)) + '</span></div></div>' +
    '<div class="modal-foot"><button class="btn" onclick="UI.receiptDraft=null;renderContent(false)">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitReceipt()">Lưu phiếu nhập</button></div></div>';
  return html;
}
function receiptSetProduct(idx, id) {
  UI.receiptDraft.lines[idx].productId = id;
  UI.receiptDraft.lines[idx].price = byId(S.products, id).importPrice;
  renderContent(false);
}
function receiptSet(idx, field, value) {
  UI.receiptDraft.lines[idx][field] = (field === 'qty' || field === 'price') ? Number(value) || 0 : value;
  renderContent(false);
}
function receiptAddLine() {
  UI.receiptDraft.lines.push({ productId: S.products[3].id, qty: 50, price: S.products[3].importPrice, batchCode: '', expiry: addDays(todayISO(), 540) });
  renderContent(false);
}
function submitReceipt() {
  var d = UI.receiptDraft;
  var result = createReceipt(S, { supplierId: d.supplierId, lines: d.lines, paid: d.paid, date: todayISO() });
  if (!result.ok) { toast(result.error, true); return; }
  saveState(); UI.receiptDraft = null; UI.filter.stockTab = 'receipts'; render();
  toast('Đã nhập kho phiếu ' + result.receipt.id + ' · Tổng ' + fmtMoney(result.receipt.total) + ' · Còn nợ NCC ' + fmtMoney(receiptRemaining(result.receipt)) + '.');
}

/* ================= 4. Khách hàng & Công nợ phải thu ================= */
function agingBuckets(customerId) {
  var today = todayISO();
  var buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
  S.orders.forEach(function (o) {
    if (o.customerId !== customerId) return;
    var remain = orderRemaining(o);
    if (remain <= 0) return;
    var overdueDays = daysBetween(o.dueDate, today);
    if (overdueDays <= 0) buckets.current += remain;
    else if (overdueDays <= 30) buckets.d1_30 += remain;
    else if (overdueDays <= 60) buckets.d31_60 += remain;
    else if (overdueDays <= 90) buckets.d61_90 += remain;
    else buckets.over90 += remain;
  });
  return buckets;
}
function viewCustomers() {
  var tab = UI.filter.customerTab || 'list';
  var html = '<div class="toolbar">' +
    [['list', 'Danh sách khách hàng'], ['remind', 'Nhắc nợ quá hạn']].map(function (t) {
      return '<button class="btn' + (tab === t[0] ? ' btn-primary' : '') + '" onclick="UI.filter.customerTab=\'' + t[0] + '\';renderContent(false)">' + t[1] + '</button>';
    }).join('') + '<span class="spacer"></span>' +
    (canCollect() ? '<button class="btn" onclick="openCustomerForm()">+ Thêm khách hàng</button>' : '') + '</div>';
  if (tab === 'remind') {
    var rows = S.customers.map(function (c) {
      return { c: c, overdue: customerOverdue(S, c.id, todayISO()), debt: customerDebt(S, c.id) };
    }).filter(function (x) { return x.overdue > 0; }).sort(function (a, b) { return b.overdue - a.overdue; });
    html += '<div class="table-wrap"><table><thead><tr><th>Khách hàng</th><th>Nhân viên phụ trách</th><th class="num">Nợ quá hạn</th><th class="num">Tổng dư nợ</th><th>Ngày hứa trả</th><th></th></tr></thead><tbody>' +
      (rows.length ? rows.map(function (x) {
        return '<tr data-panel-type="customer" data-panel-id="' + x.c.id + '" onclick="rowClick(event,\'customer\',\'' + x.c.id + '\')"><td><span class="strong">' + esc(x.c.name) + '</span><br><span class="muted">' + esc(x.c.type) + ' · ' + esc(x.c.area) + ' · ' + esc(x.c.phone) + '</span></td>' +
          '<td>' + esc(employeeName(x.c.employeeId)) + '</td>' +
          '<td class="num strong">' + fmtMoney(x.overdue) + '</td><td class="num">' + fmtMoney(x.debt) + '</td>' +
          '<td><input class="input" type="date" value="' + (x.c.promiseDate || '') + '" onchange="setPromiseDate(\'' + x.c.id + '\',this.value)"></td>' +
          '<td class="nowrap">' +
          (canCollect() ? '<button class="btn btn-sm btn-primary" onclick="openPaymentForm(\'' + x.c.id + '\')">Thu tiền</button>' : '') + '</td></tr>';
      }).join('') : '<tr><td colspan="6"><div class="empty">Không có khách nợ quá hạn.</div></td></tr>') +
      '</tbody></table></div>';
    return html;
  }
  var typeFilter = UI.filter.customerType || 'all';
  var customers = S.customers.filter(function (c) {
    return (typeFilter === 'all' || c.type === typeFilter) && matchSearch(c.name + ' ' + c.area + ' ' + c.type, 'customers');
  });
  html += recordGrid({
    module: 'customers', viewName: 'Tất cả khách hàng', panelType: 'customer',
    emptyText: 'Không có khách hàng phù hợp.',
    filterHtml: searchBox('customers', 'Tìm tên khách, địa bàn…') +
      '<select class="input" onchange="UI.filter.customerType=this.value;renderContent(false)"><option value="all">Tất cả loại khách</option>' +
      CUSTOMER_TYPES.map(function (t) { return '<option' + (typeFilter === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>',
    newRow: canCollect() ? { label: 'Thêm khách hàng', onclick: 'openCustomerForm()' } : null,
    columns: [
      { key: 'name', label: 'Khách hàng', width: 250, icon: 'users' },
      { key: 'type', label: 'Loại khách', width: 150, icon: 'tag' },
      { key: 'area', label: 'Địa bàn', width: 200, icon: 'map' },
      { key: 'employee', label: 'NV phụ trách', width: 180, icon: 'user' },
      { key: 'phone', label: 'Điện thoại', width: 130, icon: 'phone' },
      { key: 'creditLimit', label: 'Hạn mức', width: 150, icon: 'money', num: true, agg: 'money' },
      { key: 'term', label: 'Kỳ hạn', width: 130, icon: 'clock' },
      { key: 'debt', label: 'Dư nợ', width: 150, icon: 'money', num: true, agg: 'money' },
      { key: 'overdue', label: 'Quá hạn', width: 150, icon: 'clock', num: true, agg: 'money' }
    ],
    rows: customers.map(function (c) {
      var debt = customerDebt(S, c.id), overdue = customerOverdue(S, c.id, todayISO());
      return {
        id: c.id,
        cells: {
          name: recordChip(c.name, 'square'),
          type: badge(c.type, 'gray'),
          area: esc(c.area),
          employee: personCell(employeeName(c.employeeId)),
          phone: esc(c.phone),
          creditLimit: fmtMoney(c.creditLimit) + (debt > c.creditLimit ? ' ' + badge('Vượt', 'red') : ''),
          term: c.termDays ? c.termDays + ' ngày' : 'Sau thu hoạch',
          debt: '<span class="strong">' + fmtMoney(debt) + '</span>',
          overdue: overdue > 0 ? badge(fmtMoney(overdue), 'red') : '<span class="muted">—</span>'
        },
        titles: { creditLimit: debt > c.creditLimit ? 'Dư nợ vượt hạn mức' : '' },
        sort: {
          name: c.name, type: c.type, area: c.area, employee: employeeName(c.employeeId),
          phone: c.phone, creditLimit: c.creditLimit, term: c.termDays || 999,
          debt: debt, overdue: overdue
        }
      };
    })
  });
  return html;
}
function setPromiseDate(customerId, value) {
  byId(S.customers, customerId).promiseDate = value || null;
  saveState(); toast('Đã cập nhật ngày hứa trả của ' + customerName(customerId) + '.');
}
function openCustomerDetail(customerId) {
  var c = byId(S.customers, customerId);
  var aging = agingBuckets(customerId);
  var orders = S.orders.filter(function (o) { return o.customerId === customerId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  var payments = S.payments.filter(function (p) { return p.customerId === customerId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  openModal(modalHead('Sổ công nợ — ' + c.name) +
    '<p class="muted">' + esc(c.type) + ' · ' + esc(c.area) + ' · ' + esc(c.phone) + ' · NV phụ trách: ' + esc(employeeName(c.employeeId)) +
    ' · Hạn mức ' + fmtMoney(c.creditLimit) + ' · Kỳ hạn ' + (c.termDays ? c.termDays + ' ngày' : 'sau thu hoạch') +
    (c.promiseDate ? ' · Hứa trả ' + fmtDate(c.promiseDate) : '') + '</p>' +
    '<div class="grid grid-kpi">' +
    kpi('Tổng dư nợ', fmtMoney(customerDebt(S, customerId)), orders.length + ' đơn hàng') +
    kpi('Chưa đến hạn', fmtMoney(aging.current), '') +
    kpi('Quá hạn 1–30 ngày', fmtMoney(aging.d1_30), '', aging.d1_30 ? 'warn' : '') +
    kpi('Quá hạn 31–60 ngày', fmtMoney(aging.d31_60), '', aging.d31_60 ? 'warn' : '') +
    kpi('Quá hạn trên 60 ngày', fmtMoney(aging.d61_90 + aging.over90), '', aging.d61_90 + aging.over90 ? 'bad' : '') +
    '</div>' +
    '<h4>Đơn hàng</h4><div class="table-wrap"><table><thead><tr><th>Mã đơn</th><th>Ngày</th><th class="num">Tổng tiền</th><th class="num">Đã thu</th><th class="num">Còn nợ</th><th>Hạn trả</th><th>Trạng thái</th></tr></thead><tbody>' +
    orders.map(function (o) {
      return '<tr><td class="strong nowrap">' + o.id + '</td><td class="nowrap">' + fmtDate(o.date) + '</td>' +
        '<td class="num">' + fmtMoney(o.total) + '</td><td class="num">' + fmtMoney(o.paid) + '</td>' +
        '<td class="num strong">' + fmtMoney(orderRemaining(o)) + '</td><td class="nowrap">' + fmtDate(o.dueDate) + '</td><td>' + orderStatus(o) + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    '<h4>Phiếu thu gần đây</h4><div class="table-wrap"><table><thead><tr><th>Mã phiếu</th><th>Ngày</th><th class="num">Số tiền</th><th>Phân bổ vào đơn</th><th>Người thu</th></tr></thead><tbody>' +
    (payments.length ? payments.slice(0, 12).map(function (p) {
      return '<tr><td class="strong nowrap">' + p.id + '</td><td class="nowrap">' + fmtDate(p.date) + '</td>' +
        '<td class="num strong">' + fmtMoney(p.amount) + '</td>' +
        '<td>' + p.allocations.map(function (a) { return a.orderId + ': ' + fmtMoney(a.amount); }).join('<br>') + '</td>' +
        '<td>' + esc(employeeName(p.employeeId)) + '</td></tr>';
    }).join('') : '<tr><td colspan="5"><div class="empty">Chưa có phiếu thu.</div></td></tr>') +
    '</tbody></table></div>' +
    '<div class="modal-foot"><button class="btn" onclick="closeModal()">Đóng</button>' +
    (canCollect() && customerDebt(S, customerId) > 0 ? '<button class="btn btn-primary" onclick="openPaymentForm(\'' + customerId + '\')">Lập phiếu thu</button>' : '') + '</div>', true);
}
function openCustomerForm() {
  openModal(modalHead('Thêm khách hàng') +
    '<div class="form-grid">' +
    '<div class="field"><label>Tên khách hàng</label><input class="input" id="cf-name"></div>' +
    '<div class="field"><label>Loại khách</label><select class="input" id="cf-type">' + CUSTOMER_TYPES.map(function (t) { return '<option>' + esc(t) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Địa bàn</label><input class="input" id="cf-area"></div>' +
    '<div class="field"><label>Điện thoại</label><input class="input" id="cf-phone"></div>' +
    '<div class="field"><label>Nhân viên phụ trách</label><select class="input" id="cf-employee">' +
    S.employees.filter(function (e) { return e.role === 'sales'; }).map(function (e) { return '<option value="' + e.id + '">' + esc(e.name) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Hạn mức nợ (đ)</label><input class="input" id="cf-limit" type="number" value="100000000"></div>' +
    '<div class="field"><label>Kỳ hạn thanh toán</label><select class="input" id="cf-term"><option value="30">30 ngày</option><option value="45">45 ngày</option><option value="60">60 ngày</option><option value="90">90 ngày</option><option value="0">Sau thu hoạch</option></select></div>' +
    '</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitCustomer()">Lưu khách hàng</button></div>');
}
function submitCustomer() {
  var name = $('#cf-name').value.trim();
  if (!name) { toast('Chưa nhập tên khách hàng.', true); return; }
  S.customers.push({
    id: 'KH' + String(++S.seq.customer).padStart(2, '0'), name: name, type: $('#cf-type').value,
    area: $('#cf-area').value.trim(), phone: $('#cf-phone').value.trim(), employeeId: $('#cf-employee').value,
    creditLimit: Number($('#cf-limit').value) || 0, termDays: Number($('#cf-term').value), promiseDate: null
  });
  saveState(); closeModal(); render(); toast('Đã thêm khách hàng ' + name + '.');
}
function allocationPreview(customerId, amount) {
  var unpaid = S.orders.filter(function (o) { return o.customerId === customerId && orderRemaining(o) > 0; })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : (a.date < b.date ? -1 : 1); });
  var left = amount, rows = [];
  unpaid.forEach(function (o) {
    if (left <= 0) return;
    var take = Math.min(orderRemaining(o), left);
    rows.push({ order: o, take: take }); left -= take;
  });
  return rows;
}
function openPaymentForm(customerId, amount) {
  var c = byId(S.customers, customerId);
  var debt = customerDebt(S, customerId);
  amount = amount == null ? debt : amount;
  var preview = allocationPreview(customerId, amount);
  openModal(modalHead('Lập phiếu thu — ' + c.name) +
    '<p class="muted">Dư nợ hiện tại <span class="strong">' + fmtMoney(debt) + '</span>. Tiền thu được phân bổ vào đơn nợ đến hạn cũ nhất trước.</p>' +
    '<div class="form-grid"><div class="field"><label>Số tiền thu (đ)</label>' +
    '<input class="input" id="pay-amount" type="number" min="0" value="' + amount + '" onchange="openPaymentForm(\'' + customerId + '\', Number(this.value)||0)"></div>' +
    '<div class="field"><label>Người thu</label><select class="input" id="pay-employee">' +
    S.employees.filter(function (e) { return ['sales', 'accountant', 'manager', 'admin'].indexOf(e.role) >= 0; }).map(function (e) {
      return '<option value="' + e.id + '"' + (e.id === c.employeeId ? ' selected' : '') + '>' + esc(e.name) + ' — ' + esc(ROLES[e.role]) + '</option>';
    }).join('') + '</select></div></div>' +
    '<h4>Phân bổ dự kiến</h4><div class="table-wrap"><table><thead><tr><th>Đơn hàng</th><th>Hạn trả</th><th class="num">Còn nợ</th><th class="num">Thu lần này</th></tr></thead><tbody>' +
    (preview.length ? preview.map(function (r) {
      return '<tr><td class="strong nowrap">' + r.order.id + '</td><td class="nowrap">' + fmtDate(r.order.dueDate) + '</td>' +
        '<td class="num">' + fmtMoney(orderRemaining(r.order)) + '</td><td class="num strong">' + fmtMoney(r.take) + '</td></tr>';
    }).join('') : '<tr><td colspan="4"><div class="empty">Chưa có phân bổ.</div></td></tr>') +
    '</tbody></table></div>' +
    '<div class="modal-foot"><button class="btn" onclick="closeModal()">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitPayment(\'' + customerId + '\')">Lưu phiếu thu</button></div>');
}
function submitPayment(customerId) {
  var result = createPayment(S, {
    customerId: customerId, amount: Number($('#pay-amount').value) || 0,
    employeeId: $('#pay-employee').value, date: todayISO(), note: 'Thu tiền hàng'
  });
  if (!result.ok) { toast(result.error, true); return; }
  saveState(); closeModal(); render();
  toast('Đã lập phiếu thu ' + result.payment.id + ' · ' + fmtMoney(result.payment.amount) + ' · Dư nợ còn ' + fmtMoney(customerDebt(S, customerId)) + '.');
}

/* ================= 5. Nhà cung cấp & Công nợ phải trả ================= */
function viewSuppliers() {
  var suppliers = S.suppliers.filter(function (s) { return matchSearch(s.name + ' ' + s.field + ' ' + s.area, 'suppliers'); });
  return recordGrid({
    module: 'suppliers', viewName: 'Tất cả nhà cung cấp', panelType: 'supplier', flushTop: true,
    emptyText: 'Không có nhà cung cấp phù hợp.',
    filterHtml: searchBox('suppliers', 'Tìm nhà cung cấp…'),
    columns: [
      { key: 'name', label: 'Nhà cung cấp', width: 280, icon: 'users' },
      { key: 'field', label: 'Ngành hàng', width: 220, icon: 'tag' },
      { key: 'area', label: 'Địa bàn', width: 160, icon: 'map' },
      { key: 'phone', label: 'Điện thoại', width: 140, icon: 'phone' },
      { key: 'term', label: 'Kỳ hạn', width: 100, icon: 'clock' },
      { key: 'totalImport', label: 'Tổng nhập', width: 150, icon: 'money', num: true, agg: 'money' },
      { key: 'debt', label: 'Dư nợ phải trả', width: 160, icon: 'money', num: true, agg: 'money' },
      { key: 'overdue', label: 'Quá hạn', width: 150, icon: 'clock', num: true, agg: 'money' },
      { key: 'nextDue', label: 'Đến hạn gần nhất', width: 170, icon: 'calendar' }
    ],
    rows: suppliers.map(function (s) {
      var receipts = S.receipts.filter(function (r) { return r.supplierId === s.id; });
      var totalImport = receipts.reduce(function (sum, r) { return sum + r.total; }, 0);
      var debt = supplierDebt(S, s.id);
      var overdue = receipts.reduce(function (sum, r) { return r.dueDate < todayISO() ? sum + receiptRemaining(r) : sum; }, 0);
      var nextDue = receipts.filter(function (r) { return receiptRemaining(r) > 0; })
        .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; })[0];
      return {
        id: s.id,
        cells: {
          name: recordChip(s.name, 'square'),
          field: esc(s.field),
          area: esc(s.area),
          phone: esc(s.phone),
          term: s.termDays + ' ngày',
          totalImport: fmtMoney(totalImport),
          debt: '<span class="strong">' + fmtMoney(debt) + '</span>',
          overdue: overdue > 0 ? badge(fmtMoney(overdue), 'red') : '<span class="muted">—</span>',
          nextDue: nextDue ? fmtDate(nextDue.dueDate) + ' <span class="muted">(' + nextDue.id + ')</span>' : '—'
        },
        sort: {
          name: s.name, field: s.field, area: s.area, phone: s.phone, term: s.termDays,
          totalImport: totalImport, debt: debt, overdue: overdue,
          nextDue: nextDue ? nextDue.dueDate : '9999'
        }
      };
    })
  });
}

function openSupplierDetail(supplierId) {
  var s = byId(S.suppliers, supplierId);
  var receipts = S.receipts.filter(function (r) { return r.supplierId === supplierId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  var payments = S.supplierPayments.filter(function (p) { return p.supplierId === supplierId; })
    .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  openModal(modalHead('Công nợ phải trả — ' + s.name) +
    '<p class="muted">' + esc(s.field) + ' · ' + esc(s.area) + ' · Kỳ hạn ' + s.termDays + ' ngày · Dư nợ <span class="strong">' + fmtMoney(supplierDebt(S, supplierId)) + '</span></p>' +
    '<h4>Phiếu nhập</h4><div class="table-wrap"><table><thead><tr><th>Mã phiếu</th><th>Ngày</th><th class="num">Tổng tiền</th><th class="num">Đã trả</th><th class="num">Còn nợ</th><th>Hạn trả</th></tr></thead><tbody>' +
    receipts.map(function (r) {
      return '<tr><td class="strong nowrap">' + r.id + '</td><td class="nowrap">' + fmtDate(r.date) + '</td>' +
        '<td class="num">' + fmtMoney(r.total) + '</td><td class="num">' + fmtMoney(r.paid) + '</td>' +
        '<td class="num strong">' + fmtMoney(receiptRemaining(r)) + '</td><td class="nowrap">' + fmtDate(r.dueDate) + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    '<h4>Phiếu chi gần đây</h4><div class="table-wrap"><table><thead><tr><th>Mã phiếu</th><th>Ngày</th><th class="num">Số tiền</th><th>Phân bổ</th></tr></thead><tbody>' +
    (payments.length ? payments.slice(0, 10).map(function (p) {
      return '<tr><td class="strong nowrap">' + p.id + '</td><td class="nowrap">' + fmtDate(p.date) + '</td>' +
        '<td class="num strong">' + fmtMoney(p.amount) + '</td>' +
        '<td>' + p.allocations.map(function (a) { return a.receiptId + ': ' + fmtMoney(a.amount); }).join('<br>') + '</td></tr>';
    }).join('') : '<tr><td colspan="4"><div class="empty">Chưa có phiếu chi.</div></td></tr>') +
    '</tbody></table></div><div class="modal-foot"><button class="btn btn-primary" onclick="closeModal()">Đóng</button></div>', true);
}
function openSupplierPaymentForm(supplierId, amount) {
  var s = byId(S.suppliers, supplierId);
  var debt = supplierDebt(S, supplierId);
  amount = amount == null ? debt : amount;
  var unpaid = S.receipts.filter(function (r) { return r.supplierId === supplierId && receiptRemaining(r) > 0; })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; });
  var left = amount, rows = [];
  unpaid.forEach(function (r) {
    if (left <= 0) return;
    var take = Math.min(receiptRemaining(r), left);
    rows.push({ r: r, take: take }); left -= take;
  });
  openModal(modalHead('Phiếu chi trả nhà cung cấp — ' + s.name) +
    '<p class="muted">Dư nợ phải trả <span class="strong">' + fmtMoney(debt) + '</span>. Tiền chi phân bổ vào phiếu nhập đến hạn cũ nhất trước.</p>' +
    '<div class="field"><label>Số tiền chi (đ)</label><input class="input" id="spay-amount" type="number" min="0" value="' + amount + '" onchange="openSupplierPaymentForm(\'' + supplierId + '\', Number(this.value)||0)"></div>' +
    '<h4>Phân bổ dự kiến</h4><div class="table-wrap"><table><thead><tr><th>Phiếu nhập</th><th>Hạn trả</th><th class="num">Còn nợ</th><th class="num">Chi lần này</th></tr></thead><tbody>' +
    (rows.length ? rows.map(function (x) {
      return '<tr><td class="strong nowrap">' + x.r.id + '</td><td class="nowrap">' + fmtDate(x.r.dueDate) + '</td>' +
        '<td class="num">' + fmtMoney(receiptRemaining(x.r)) + '</td><td class="num strong">' + fmtMoney(x.take) + '</td></tr>';
    }).join('') : '<tr><td colspan="4"><div class="empty">Chưa có phân bổ.</div></td></tr>') +
    '</tbody></table></div><div class="modal-foot"><button class="btn" onclick="closeModal()">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitSupplierPayment(\'' + supplierId + '\')">Lưu phiếu chi</button></div>');
}
function submitSupplierPayment(supplierId) {
  var result = createSupplierPayment(S, {
    supplierId: supplierId, amount: Number($('#spay-amount').value) || 0, date: todayISO(), note: 'Thanh toán tiền hàng'
  });
  if (!result.ok) { toast(result.error, true); return; }
  saveState(); closeModal(); render();
  toast('Đã lập phiếu chi ' + result.payment.id + ' · ' + fmtMoney(result.payment.amount) + ' · Dư nợ còn ' + fmtMoney(supplierDebt(S, supplierId)) + '.');
}

/* ================= 6. Khuyến mại ================= */
var PROMO_TYPES = {
  percent_qty: 'Giảm % theo số lượng', gift_qty: 'Mua tặng hàng',
  gift_amount: 'Tặng kèm theo giá trị đơn', percent_amount: 'Giảm % theo giá trị đơn',
  early: 'Giảm thanh toán sớm', season: 'Chiết khấu doanh số vụ'
};
function promoUsage(promoId) {
  var orders = 0, amount = 0;
  S.orders.forEach(function (o) {
    var hit = false;
    o.promoDiscounts.forEach(function (pd) { if (pd.promoId === promoId) { amount += pd.amount; hit = true; } });
    if (hit) orders++;
  });
  return { orders: orders, amount: amount };
}
function promoConditionText(p) {
  var parts = [];
  if (p.productId) parts.push(productName(p.productId));
  if (p.group) parts.push('Nhóm ' + p.group);
  if (p.minQty) parts.push('từ ' + fmtNum(p.minQty) + ' đơn vị');
  if (p.minAmount) parts.push('đơn/doanh số từ ' + fmtMoney(p.minAmount));
  if (p.percent) parts.push('giảm ' + p.percent + '%');
  if (p.giftQty) parts.push('tặng ' + fmtNum(p.giftQty) + ' ' + (byId(S.products, p.giftProductId) || {}).unit + ' ' + productName(p.giftProductId));
  if (p.customerTypes && p.customerTypes.length) parts.push('áp cho: ' + p.customerTypes.join(', '));
  return parts.join(' · ');
}
function viewPromos() {
  var statusFilter = UI.filter.promoStatus || 'all';
  var promos = S.promos.slice().sort(function (a, b) { return a.priority - b.priority; }).filter(function (p) {
    if (!matchSearch(p.name + ' ' + p.desc + ' ' + (PROMO_TYPES[p.type] || ''), 'promos')) return false;
    if (statusFilter === 'running') return p.active && p.start <= todayISO() && todayISO() <= p.end;
    if (statusFilter === 'off') return !p.active;
    if (statusFilter === 'expired') return p.active && todayISO() > p.end;
    return true;
  });
  return recordGrid({
    module: 'promos', viewName: 'Tất cả chương trình', panelType: 'promo', flushTop: true,
    emptyText: 'Không có chương trình phù hợp.',
    filterHtml: searchBox('promos', 'Tìm chương trình…') +
      '<select class="input" onchange="UI.filter.promoStatus=this.value;renderContent(false)">' +
      [['all', 'Mọi trạng thái'], ['running', 'Đang chạy'], ['off', 'Đang tắt'], ['expired', 'Đã hết hạn']].map(function (o) {
        return '<option value="' + o[0] + '"' + (statusFilter === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select>' +
      '<span class="muted">Không cộng dồn trên cùng một sản phẩm — ưu tiên số nhỏ thắng.' +
      (canEditPromo() ? '' : ' Vai trò của bạn chỉ xem, không sửa khuyến mại.') + '</span>',
    actionsHtml: canEditPromo() ? '<button class="btn btn-primary" onclick="openPromoForm()">+ Tạo chương trình</button>' : '',
    newRow: canEditPromo() ? { label: 'Thêm chương trình', onclick: 'openPromoForm()' } : null,
    columns: [
      { key: 'name', label: 'Chương trình', width: 280, icon: 'tag' },
      { key: 'type', label: 'Loại', width: 200, icon: 'tag' },
      { key: 'condition', label: 'Điều kiện', width: 340, icon: 'text' },
      { key: 'start', label: 'Từ ngày', width: 110, icon: 'calendar' },
      { key: 'end', label: 'Đến ngày', width: 110, icon: 'calendar' },
      { key: 'priority', label: 'Ưu tiên', width: 90, icon: 'hash', num: true },
      { key: 'usageOrders', label: 'Đơn đã áp', width: 110, icon: 'hash', num: true, agg: 'num' },
      { key: 'usageAmount', label: 'Tổng giảm/tặng', width: 160, icon: 'money', num: true, agg: 'money' },
      { key: 'status', label: 'Trạng thái', width: 140, icon: 'tag' }
    ],
    rows: promos.map(function (p) {
      var usage = promoUsage(p.id);
      return {
        id: p.id,
        cells: {
          name: recordChip(p.name, 'square'),
          type: badge(PROMO_TYPES[p.type] || p.type, 'blue'),
          condition: esc(promoConditionText(p)),
          start: fmtDate(p.start),
          end: fmtDate(p.end),
          priority: p.priority,
          usageOrders: usage.orders + ' đơn',
          usageAmount: fmtMoney(usage.amount),
          status: promoStatusBadge(p)
        },
        titles: { name: p.desc, condition: promoConditionText(p) },
        sort: {
          name: p.name, type: PROMO_TYPES[p.type] || p.type, condition: promoConditionText(p),
          start: p.start, end: p.end, priority: p.priority,
          usageOrders: usage.orders, usageAmount: usage.amount,
          status: !p.active ? 'Đang tắt' : todayISO() < p.start ? 'Sắp diễn ra' : todayISO() > p.end ? 'Đã hết hạn' : 'Đang chạy'
        }
      };
    })
  });
}

function togglePromo(promoId) {
  var p = byId(S.promos, promoId);
  p.active = !p.active;
  saveState(); render();
  toast('Đã ' + (p.active ? 'bật' : 'tắt') + ' chương trình ' + p.name + '.');
}
function openPromoForm(promoId) {
  var p = promoId ? byId(S.promos, promoId) : {
    id: '', name: '', type: 'percent_qty', productId: '', group: '', minQty: 50, minAmount: 0,
    percent: 3, giftProductId: '', giftQty: 0, priority: 6, active: true,
    start: todayISO(), end: addDays(todayISO(), 60), customerTypes: [], desc: ''
  };
  var groups = [];
  S.products.forEach(function (x) { if (groups.indexOf(x.group) < 0) groups.push(x.group); });
  var dealerOnly = p.customerTypes && p.customerTypes.length;
  openModal(modalHead(promoId ? 'Sửa chương trình khuyến mại' : 'Tạo chương trình khuyến mại') +
    '<div class="form-grid">' +
    '<div class="field"><label>Tên chương trình</label><input class="input" id="pf-name" value="' + esc(p.name) + '"></div>' +
    '<div class="field"><label>Loại</label><select class="input" id="pf-type">' +
    Object.keys(PROMO_TYPES).map(function (t) { return '<option value="' + t + '"' + (p.type === t ? ' selected' : '') + '>' + PROMO_TYPES[t] + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Sản phẩm áp dụng (nếu có)</label><select class="input" id="pf-product"><option value="">— Không theo sản phẩm —</option>' +
    S.products.map(function (x) { return '<option value="' + x.id + '"' + (p.productId === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Nhóm hàng áp dụng (nếu có)</label><select class="input" id="pf-group"><option value="">— Không theo nhóm —</option>' +
    groups.map(function (g) { return '<option' + (p.group === g ? ' selected' : '') + '>' + esc(g) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Số lượng tối thiểu</label><input class="input" id="pf-minqty" type="number" min="0" value="' + (p.minQty || 0) + '"></div>' +
    '<div class="field"><label>Giá trị đơn tối thiểu (đ)</label><input class="input" id="pf-minamount" type="number" min="0" value="' + (p.minAmount || 0) + '"></div>' +
    '<div class="field"><label>Phần trăm giảm (%)</label><input class="input" id="pf-percent" type="number" min="0" step="0.5" value="' + (p.percent || 0) + '"></div>' +
    '<div class="field"><label>Sản phẩm tặng kèm</label><select class="input" id="pf-giftproduct"><option value="">— Không tặng —</option>' +
    S.products.map(function (x) { return '<option value="' + x.id + '"' + (p.giftProductId === x.id ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Số lượng tặng</label><input class="input" id="pf-giftqty" type="number" min="0" value="' + (p.giftQty || 0) + '"></div>' +
    '<div class="field"><label>Ưu tiên (số nhỏ thắng)</label><input class="input" id="pf-priority" type="number" min="1" value="' + p.priority + '"></div>' +
    '<div class="field"><label>Đối tượng</label><select class="input" id="pf-scope"><option value="all"' + (!dealerOnly ? ' selected' : '') + '>Mọi khách hàng</option><option value="dealer"' + (dealerOnly ? ' selected' : '') + '>Đại lý / HTX / cửa hàng</option></select></div>' +
    '<div class="field"><label>Từ ngày</label><input class="input" id="pf-start" type="date" value="' + p.start + '"></div>' +
    '<div class="field"><label>Đến ngày</label><input class="input" id="pf-end" type="date" value="' + p.end + '"></div>' +
    '<div class="field"><label>Mô tả</label><input class="input" id="pf-desc" value="' + esc(p.desc) + '"></div>' +
    '</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitPromo(\'' + (promoId || '') + '\')">Lưu chương trình</button></div>', true);
}
function submitPromo(promoId) {
  var name = $('#pf-name').value.trim();
  if (!name) { toast('Chưa nhập tên chương trình.', true); return; }
  var data = {
    name: name, type: $('#pf-type').value, productId: $('#pf-product').value, group: $('#pf-group').value,
    minQty: Number($('#pf-minqty').value) || 0, minAmount: Number($('#pf-minamount').value) || 0,
    percent: Number($('#pf-percent').value) || 0, giftProductId: $('#pf-giftproduct').value,
    giftQty: Number($('#pf-giftqty').value) || 0, priority: Number($('#pf-priority').value) || 9,
    start: $('#pf-start').value || todayISO(), end: $('#pf-end').value || addDays(todayISO(), 60),
    customerTypes: $('#pf-scope').value === 'dealer' ? ['Đại lý cấp 1', 'Đại lý cấp 2', 'Cửa hàng VTNN', 'Hợp tác xã'] : [],
    desc: $('#pf-desc').value.trim()
  };
  if (promoId) {
    var p = byId(S.promos, promoId);
    Object.keys(data).forEach(function (k) { p[k] = data[k]; });
  } else {
    data.id = 'KM' + String(++S.seq.promo).padStart(2, '0');
    data.active = true;
    S.promos.push(data);
  }
  saveState(); closeModal(); render();
  toast('Đã lưu chương trình ' + name + '.');
}

/* ================= 7. Nhân viên ================= */
function employeeStats(employeeId) {
  var revenue = S.orders.filter(function (o) { return o.employeeId === employeeId; })
    .reduce(function (s, o) { return s + o.total; }, 0);
  var orderCount = S.orders.filter(function (o) { return o.employeeId === employeeId; }).length;
  var collected = S.payments.filter(function (p) { return p.employeeId === employeeId; })
    .reduce(function (s, p) { return s + p.amount; }, 0);
  var emp = byId(S.employees, employeeId);
  return { revenue: revenue, orderCount: orderCount, collected: collected, commission: Math.round(collected * (emp.commissionRate || 0) / 100) };
}
function viewEmployees() {
  var employees = S.employees.filter(function (e) {
    return matchSearch(e.name + ' ' + e.title + ' ' + e.area + ' ' + ROLES[e.role], 'employees');
  });
  return recordGrid({
    module: 'employees', viewName: 'Tất cả nhân viên', panelType: 'employee', flushTop: true,
    emptyText: 'Không có nhân viên phù hợp.',
    filterHtml: searchBox('employees', 'Tìm nhân viên, địa bàn…') +
      '<span class="muted">Hoa hồng tính trên <span class="strong">tiền đã thu</span>, không tính trên doanh thu ghi nợ.</span>',
    actionsHtml: '<button class="btn btn-primary" onclick="openEmployeeForm()">+ Thêm nhân viên</button>',
    newRow: { label: 'Thêm nhân viên', onclick: 'openEmployeeForm()' },
    columns: [
      { key: 'name', label: 'Nhân viên', width: 220, icon: 'user' },
      { key: 'id', label: 'Mã NV', width: 90, icon: 'hash' },
      { key: 'title', label: 'Chức vụ', width: 220, icon: 'text' },
      { key: 'role', label: 'Vai trò', width: 170, icon: 'tag' },
      { key: 'area', label: 'Địa bàn / tuyến', width: 220, icon: 'map' },
      { key: 'phone', label: 'Điện thoại', width: 130, icon: 'phone' },
      { key: 'orderCount', label: 'Đơn hàng', width: 100, icon: 'hash', num: true, agg: 'num' },
      { key: 'revenue', label: 'Doanh số', width: 150, icon: 'money', num: true, agg: 'money' },
      { key: 'collected', label: 'Tiền đã thu', width: 150, icon: 'money', num: true, agg: 'money' },
      { key: 'commission', label: 'Hoa hồng', width: 160, icon: 'percent', num: true, agg: 'money' }
    ],
    rows: employees.map(function (e) {
      var st = employeeStats(e.id);
      return {
        id: e.id,
        cells: {
          name: personCell(e.name),
          id: e.id,
          title: esc(e.title),
          role: badge(ROLES[e.role], 'blue'),
          area: esc(e.area),
          phone: esc(e.phone),
          orderCount: st.orderCount,
          revenue: fmtMoney(st.revenue),
          collected: '<span class="strong">' + fmtMoney(st.collected) + '</span>',
          commission: e.commissionRate ? fmtMoney(st.commission) : '<span class="muted">—</span>'
        },
        titles: { commission: e.commissionRate ? e.commissionRate + '% tiền thu' : '' },
        sort: {
          name: e.name, id: e.id, title: e.title, role: ROLES[e.role], area: e.area, phone: e.phone,
          orderCount: st.orderCount, revenue: st.revenue, collected: st.collected, commission: st.commission
        }
      };
    })
  });
}

function openEmployeeForm(employeeId) {
  var e = employeeId ? byId(S.employees, employeeId) : { name: '', title: '', role: 'sales', area: '', commissionRate: 1, phone: '' };
  openModal(modalHead(employeeId ? 'Sửa nhân viên' : 'Thêm nhân viên') +
    '<div class="form-grid">' +
    '<div class="field"><label>Họ tên</label><input class="input" id="ef-name" value="' + esc(e.name) + '"></div>' +
    '<div class="field"><label>Chức vụ</label><input class="input" id="ef-title" value="' + esc(e.title) + '"></div>' +
    '<div class="field"><label>Vai trò (phân quyền)</label><select class="input" id="ef-role">' +
    Object.keys(ROLES).map(function (r) { return '<option value="' + r + '"' + (e.role === r ? ' selected' : '') + '>' + ROLES[r] + '</option>'; }).join('') + '</select></div>' +
    '<div class="field"><label>Địa bàn / tuyến đại lý</label><input class="input" id="ef-area" value="' + esc(e.area) + '"></div>' +
    '<div class="field"><label>Điện thoại</label><input class="input" id="ef-phone" value="' + esc(e.phone) + '"></div>' +
    '<div class="field"><label>Hoa hồng (% tiền đã thu)</label><input class="input" id="ef-commission" type="number" min="0" step="0.1" value="' + (e.commissionRate || 0) + '"></div>' +
    '</div><div class="modal-foot"><button class="btn" onclick="closeModal()">Hủy</button>' +
    '<button class="btn btn-primary" onclick="submitEmployee(\'' + (employeeId || '') + '\')">Lưu nhân viên</button></div>');
}
function submitEmployee(employeeId) {
  var name = $('#ef-name').value.trim();
  if (!name) { toast('Chưa nhập họ tên nhân viên.', true); return; }
  var data = {
    name: name, title: $('#ef-title').value.trim(), role: $('#ef-role').value,
    area: $('#ef-area').value.trim(), phone: $('#ef-phone').value.trim(),
    commissionRate: Number($('#ef-commission').value) || 0
  };
  if (employeeId) {
    var e = byId(S.employees, employeeId);
    Object.keys(data).forEach(function (k) { e[k] = data[k]; });
  } else {
    data.id = 'NV' + String(++S.seq.employee).padStart(2, '0');
    S.employees.push(data);
  }
  saveState(); closeModal(); render(); toast('Đã lưu nhân viên ' + name + '.');
}

/* ================= 8. Báo cáo ================= */
function viewReports() {
  var today = todayISO();
  var html = '';
  /* Doanh thu + lãi gộp theo tháng */
  var months = [];
  for (var i = 5; i >= 0; i--) {
    var base = new Date(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1);
    var key = base.getFullYear() + '-' + String(base.getMonth() + 1).padStart(2, '0');
    var orders = S.orders.filter(function (o) { return o.date.slice(0, 7) === key; });
    var revenue = orders.reduce(function (s, o) { return s + o.total; }, 0);
    var cogs = orders.reduce(function (s, o) {
      return s + o.lines.concat(o.giftLines).reduce(function (x, l) { return x + (l.qty - l.returnedQty) * l.cost; }, 0);
    }, 0);
    months.push({ label: 'Tháng ' + (base.getMonth() + 1) + '/' + base.getFullYear(), count: orders.length, revenue: revenue, cogs: cogs });
  }
  html += '<div class="card"><h3>Doanh thu &amp; lãi gộp theo tháng</h3><div class="muted" style="margin-bottom:8px">Giá vốn theo giá nhập bình quân của sản phẩm.</div>' +
    '<div class="table-wrap"><table><thead><tr><th>Tháng</th><th class="num">Đơn hàng</th><th class="num">Doanh thu</th><th class="num">Giá vốn</th><th class="num">Lãi gộp</th><th class="num">Biên lãi</th></tr></thead><tbody>' +
    months.map(function (m) {
      var gross = m.revenue - m.cogs;
      return '<tr><td class="strong">' + m.label + '</td><td class="num">' + m.count + '</td>' +
        '<td class="num strong">' + fmtMoney(m.revenue) + '</td><td class="num">' + fmtMoney(m.cogs) + '</td>' +
        '<td class="num strong">' + fmtMoney(gross) + '</td><td class="num">' + (m.revenue ? (gross / m.revenue * 100).toFixed(1) + '%' : '—') + '</td></tr>';
    }).join('') + '</tbody></table></div></div>';

  /* Theo nhóm hàng */
  var byGroup = {};
  S.orders.forEach(function (o) {
    o.lines.forEach(function (l) {
      var p = byId(S.products, l.productId);
      if (!byGroup[p.group]) byGroup[p.group] = { revenue: 0, cogs: 0, qty: 0 };
      byGroup[p.group].revenue += (l.qty - l.returnedQty) * l.price - l.discount;
      byGroup[p.group].cogs += (l.qty - l.returnedQty) * l.cost;
      byGroup[p.group].qty += l.qty - l.returnedQty;
    });
  });
  html += '<div class="grid grid-2"><div class="card"><h3>Doanh thu theo nhóm hàng (60 ngày)</h3>' +
    '<div class="table-wrap"><table><thead><tr><th>Nhóm hàng</th><th class="num">Doanh thu</th><th class="num">Lãi gộp</th></tr></thead><tbody>' +
    Object.keys(byGroup).sort(function (a, b) { return byGroup[b].revenue - byGroup[a].revenue; }).map(function (g) {
      return '<tr><td class="strong">' + esc(g) + '</td><td class="num">' + fmtMoney(byGroup[g].revenue) + '</td>' +
        '<td class="num">' + fmtMoney(byGroup[g].revenue - byGroup[g].cogs) + '</td></tr>';
    }).join('') + '</tbody></table></div></div>';

  /* Tuổi nợ */
  var agingTotal = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, over90: 0 };
  S.customers.forEach(function (c) {
    var a = agingBuckets(c.id);
    Object.keys(agingTotal).forEach(function (k) { agingTotal[k] += a[k]; });
  });
  html += '<div class="card"><h3>Công nợ phải thu theo tuổi nợ</h3>' +
    '<div class="table-wrap"><table><thead><tr><th>Nhóm tuổi nợ</th><th class="num">Số tiền</th></tr></thead><tbody>' +
    [['Chưa đến hạn', agingTotal.current], ['Quá hạn 1–30 ngày', agingTotal.d1_30], ['Quá hạn 31–60 ngày', agingTotal.d31_60],
     ['Quá hạn 61–90 ngày', agingTotal.d61_90], ['Quá hạn trên 90 ngày', agingTotal.over90]].map(function (r) {
      return '<tr><td>' + r[0] + '</td><td class="num strong">' + fmtMoney(r[1]) + '</td></tr>';
    }).join('') + '</tbody></table></div></div></div>';

  /* Xuất nhập tồn theo sản phẩm */
  var periodStart = addDays(today, -60);
  var ioBy = {};
  S.movements.forEach(function (m) {
    if (m.date < periodStart) return;
    if (!ioBy[m.productId]) ioBy[m.productId] = { inQty: 0, outQty: 0 };
    if (m.qty > 0) ioBy[m.productId].inQty += m.qty; else ioBy[m.productId].outQty += -m.qty;
  });
  html += '<div class="card"><h3>Xuất nhập tồn theo sản phẩm (60 ngày gần nhất)</h3>' +
    '<div class="table-wrap"><table><thead><tr><th>Sản phẩm</th><th class="num">Nhập</th><th class="num">Xuất</th><th class="num">Tồn hiện tại</th><th class="num">Giá trị tồn (giá nhập)</th></tr></thead><tbody>' +
    S.products.map(function (p) {
      var io = ioBy[p.id] || { inQty: 0, outQty: 0 };
      var stock = stockOf(S, p.id);
      return { p: p, io: io, stock: stock };
    }).sort(function (a, b) { return b.io.outQty - a.io.outQty; }).slice(0, 15).map(function (x) {
      return '<tr><td><span class="strong">' + esc(x.p.name) + '</span><br><span class="muted">' + esc(x.p.group) + '</span></td>' +
        '<td class="num">' + fmtNum(x.io.inQty) + ' ' + esc(x.p.unit) + '</td><td class="num">' + fmtNum(x.io.outQty) + ' ' + esc(x.p.unit) + '</td>' +
        '<td class="num strong">' + fmtNum(x.stock) + ' ' + esc(x.p.unit) + '</td><td class="num">' + fmtMoney(x.stock * x.p.importPrice) + '</td></tr>';
    }).join('') + '</tbody></table></div><div class="muted" style="margin-top:8px">15 sản phẩm xuất nhiều nhất trong kỳ.</div></div>';

  /* Hiệu quả nhân viên + khuyến mại */
  html += '<div class="grid grid-2"><div class="card"><h3>Hiệu quả nhân viên</h3>' +
    '<div class="table-wrap"><table><thead><tr><th>Nhân viên</th><th class="num">Doanh số</th><th class="num">Đã thu</th><th class="num">Hoa hồng</th></tr></thead><tbody>' +
    S.employees.filter(function (e) { return e.commissionRate > 0; }).map(function (e) {
      var st = employeeStats(e.id);
      return '<tr><td><span class="strong">' + esc(e.name) + '</span><br><span class="muted">' + esc(e.area) + '</span></td>' +
        '<td class="num">' + fmtMoney(st.revenue) + '</td><td class="num strong">' + fmtMoney(st.collected) + '</td>' +
        '<td class="num">' + fmtMoney(st.commission) + '</td></tr>';
    }).join('') + '</tbody></table></div></div>';

  var seasonPromo = S.promos.filter(function (p) { return p.type === 'season' && p.active; })[0];
  var seasonRows = '';
  if (seasonPromo) {
    seasonRows = S.customers.filter(function (c) { return isDealerType(c.type); }).map(function (c) {
      var rev = S.orders.filter(function (o) { return o.customerId === c.id; }).reduce(function (s, o) { return s + o.total; }, 0);
      return { c: c, rev: rev, rebate: rev >= seasonPromo.minAmount ? Math.round(rev * seasonPromo.percent / 100) : 0 };
    }).filter(function (x) { return x.rev > 0; }).sort(function (a, b) { return b.rev - a.rev; }).slice(0, 5)
      .map(function (x) {
        return '<tr><td>' + esc(x.c.name) + '<br><span class="muted">Doanh số vụ ' + fmtMoney(x.rev) + '</span></td>' +
          '<td class="num">' + (x.rebate ? badge('Chiết khấu dự kiến ' + fmtMoney(x.rebate), 'green') : badge('Chưa đạt ' + fmtMoney(seasonPromo.minAmount), 'gray')) + '</td></tr>';
      }).join('');
  }
  html += '<div class="card"><h3>Khuyến mại đã áp dụng</h3>' +
    '<div class="table-wrap"><table><thead><tr><th>Chương trình</th><th class="num">Số đơn</th><th class="num">Tổng giảm/tặng</th></tr></thead><tbody>' +
    S.promos.map(function (p) {
      var u = promoUsage(p.id);
      return '<tr><td><span class="strong">' + esc(p.name) + '</span></td><td class="num">' + u.orders + '</td><td class="num strong">' + fmtMoney(u.amount) + '</td></tr>';
    }).join('') + '</tbody></table></div>' +
    (seasonRows ? '<h4>Chiết khấu doanh số vụ (dự kiến)</h4><div class="table-wrap"><table><tbody>' + seasonRows + '</tbody></table></div>' : '') +
    '</div></div>';
  return html;
}

/* ================= Khởi tạo ================= */
function init() {
  S = loadState();
  saveState();
  $('#user-select').addEventListener('change', function () {
    S.currentUserId = this.value;
    saveState(); render();
    toast('Đã chuyển sang tài khoản ' + currentUser().name + ' (' + ROLES[currentUser().role] + ').');
  });
  $('#btn-settings').addEventListener('click', function () { goModule('settings'); });
  $('#btn-search').addEventListener('click', function () {
    var input = document.querySelector('#content .search');
    if (!input) { goModule('sales'); input = document.querySelector('#content .search'); }
    if (input) { input.focus(); input.select(); }
  });
  $('#btn-reset').addEventListener('click', function () {
    openModal(modalHead('Khôi phục dữ liệu demo') +
      '<p>Toàn bộ dữ liệu hiện tại (kể cả đơn hàng bạn vừa tạo) sẽ được thay bằng dữ liệu demo ban đầu.</p>' +
      '<div class="modal-foot"><button class="btn" onclick="closeModal()">Hủy</button>' +
      '<button class="btn btn-danger" onclick="closeModal();resetDemo()">Khôi phục</button></div>');
  });
  $('#btn-menu').addEventListener('click', function () { $('#sidebar').classList.toggle('open'); });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if ($('#modal-root').innerHTML) closeModal();
    else if (UI.menu) { UI.menu = null; renderContent(true); }
    else closePanel();
  });
  document.addEventListener('click', function (e) {
    if (UI.menu && !e.target.closest('.view-tools')) { UI.menu = null; renderContent(true); }
  });
  render();
}
if (typeof document !== 'undefined' && document.getElementById('content')) init();

/* API cho kiểm chứng tự động */
var AgriApp = {
  getState: function () { return S; },
  seedState: seedState, createOrder: createOrder, createPayment: createPayment,
  createSupplierPayment: createSupplierPayment, createReceipt: createReceipt,
  returnOrder: returnOrder, quoteOrder: quoteOrder, stockOf: stockOf,
  sellableStock: sellableStock, customerDebt: customerDebt, supplierDebt: supplierDebt,
  orderRemaining: orderRemaining, batchesOf: batchesOf
};
if (typeof window !== 'undefined') window.AgriApp = AgriApp;
