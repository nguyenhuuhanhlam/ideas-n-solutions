import catalog from './data/catalog.json'

const nodes = []
const byId = new Map()

function add(node) {
  const full = {
    facts: [],
    status: 'chuẩn',
    source: 'Phụ lục II, TT 16/2025/TT-BXD',
    ...node,
  }
  nodes.push(full)
  byId.set(full.id, full)
  return full
}

function child(parent, id, title, subtitle, kind, description, options = {}) {
  return add({ id, parent, title, subtitle, kind, description, ...options })
}

add({
  id: 'root',
  parent: null,
  title: 'Hệ thống hồ sơ GIS quy hoạch',
  subtitle: 'Phụ lục II · TT 16/2025/TT-BXD',
  kind: 'root',
  description:
    'Mô hình cấu trúc đầy đủ của sản phẩm cơ sở dữ liệu quy hoạch đô thị và nông thôn: hồ sơ giấy pháp lý, hồ sơ điện tử, bốn CSDL địa lý, 29 nhóm chuyên đề, 149 lớp thực tế trong bảng, trường thuộc tính, mã định danh và các điểm chưa thống nhất cần giữ nguyên khi triển khai.',
  facts: [
    ['Hồ sơ điện tử', 'HoSoBASIC · HoSoScan · HoSoGIS'],
    ['CSDL địa lý', 'NenDiaHinh · HienTrang · QuyHoach · MocGioi'],
    ['Nhóm chuyên đề', '29 nhóm có danh sách lớp'],
    ['Lớp thực tế', '149 lớp: Hiện trạng 67 · Quy hoạch 79 · Mốc giới 3'],
    ['Trường tối thiểu', '6 trường cho mọi lớp địa lý'],
  ],
})

child(
  'root',
  'paper',
  'Hồ sơ giấy pháp lý',
  'Bản in xác nhận pháp lý',
  'paper',
  'Tập hồ sơ giấy được xác nhận tính pháp lý và nộp lưu trữ. Đây là đối tượng được số hóa thành HoSoScan.',
  {
    facts: [
      ['Thành phần', 'Thuyết minh · bản vẽ · tài liệu văn bản in'],
      ['Vai trò', 'Xác nhận tính pháp lý · nộp lưu trữ'],
    ],
  },
)
for (const [id, title, desc] of [
  ['paper-thuyet-minh', 'Thuyết minh', 'Tài liệu thuyết minh của đồ án quy hoạch.'],
  ['paper-ban-ve', 'Bản vẽ', 'Các bản vẽ quy hoạch bản giấy.'],
  ['paper-van-ban', 'Văn bản in', 'Các tài liệu, văn bản in đi kèm hồ sơ.'],
  ['paper-xac-nhan', 'Xác nhận pháp lý', 'Ký, đóng dấu và xác nhận tính pháp lý trước khi lưu trữ.'],
]) {
  child('paper', id, title, 'Hồ sơ giấy', 'file', desc)
}

child(
  'root',
  'electronic',
  'Hồ sơ điện tử',
  'CSDL_<Tên đồ án quy hoạch>',
  'electronic',
  'Thư mục gốc của đồ án gồm đúng ba thư mục dữ liệu: HoSoBASIC, HoSoScan và HoSoGIS. Ký tự trong các CSDL dùng Unicode theo TCVN 6909:2001.',
  {
    facts: [
      ['Thư mục gốc', 'CSDL_<Tên đồ án quy hoạch>'],
      ['Ba thành phần', 'HoSoBASIC · HoSoScan · HoSoGIS'],
      ['Mã ký tự', 'Unicode · TCVN 6909:2001'],
    ],
  },
)

child(
  'electronic',
  'basic',
  'HoSoBASIC',
  'CSDL số cơ bản',
  'component',
  'Các tệp bản vẽ và văn bản gốc được in để ký, đóng dấu xác nhận tính pháp lý.',
)
child('basic', 'basic-banve', 'BanVe/', 'Bản vẽ gốc', 'folder', 'Lưu các tệp bản vẽ gốc; bản vẽ có nhiều tệp đính kèm thì lưu trong các thư mục con.')
child('basic', 'basic-vanban', 'VanBan/', 'Văn bản gốc', 'folder', 'Lưu các tệp văn bản gốc của đồ án.')

child(
  'electronic',
  'scan',
  'HoSoScan',
  'CSDL số pháp lý',
  'component',
  'Các tệp số hóa của toàn bộ hồ sơ giấy pháp lý, kèm tệp đặc tả <MaHoSo>.xlsx.',
)
child(
  'scan',
  'scan-banve',
  'BanVe/',
  'Bản vẽ đã số hóa',
  'folder',
  'Mỗi bản vẽ là một thư mục con. Các tờ hoặc mảnh bản đồ nằm trong thư mục đó; tên tệp trùng tên thư mục và bổ sung số thứ tự mảnh, riêng trường hợp chỉ có một tờ thì không đánh số.',
  {
    facts: [
      ['Định dạng', 'JPG'],
      ['Độ phân giải', 'Từ 300 dpi trở lên'],
      ['Tỷ lệ quét', '1:1'],
      ['Đặt tên', 'Trùng tên thư mục + số thứ tự mảnh nếu có nhiều tờ'],
    ],
  },
)
child(
  'scan',
  'scan-vanban',
  'VanBan/',
  'Văn bản đã số hóa',
  'folder',
  'Chứa tệp PDF của từng văn bản, thuyết minh hoặc báo cáo đã số hóa.',
  {
    facts: [
      ['Định dạng', 'PDF / PDF/A'],
      ['Độ phân giải tối thiểu', '200 dpi'],
      ['Màu', 'Ảnh màu nếu tài liệu gốc có màu'],
      ['Tỷ lệ quét', '1:1'],
    ],
  },
)
child(
  'scan',
  'scan-xlsx',
  '<MaHoSo>.xlsx',
  'Tệp đặc tả hồ sơ',
  'file',
  'Tệp thông tin đặc tả của hồ sơ, gồm ba sheet HoSo, BanVe và VanBan. Mã hồ sơ trong tệp này phải khớp mã hồ sơ dùng trong HoSoGIS.',
  { facts: [['Số sheet', '3'], ['Sheet', 'HoSo · BanVe · VanBan']] },
)

const sheetColumns = {
  'sheet-hoso': [
    'Mã hồ sơ', 'Mã thông tin quy hoạch', 'Tên đồ án', 'Loại quy hoạch', 'Tỷ lệ',
    'Số quyết định phê duyệt nhiệm vụ quy hoạch',
    'Ngày quyết định phê duyệt nhiệm vụ quy hoạch',
    'Số quyết định phê duyệt quy hoạch',
    'Ngày ra quyết định phê duyệt quy hoạch',
    'Đơn vị tư vấn lập quy hoạch', 'Đơn vị ra quyết định phê duyệt quy hoạch',
    'Tình trạng', 'Hệ tọa độ', 'Địa điểm', 'Chủ đầu tư', 'Thư mục',
    'Có HoSoBASIC', 'Có HoSoGIS', 'Từ khóa', 'Ghi chú',
  ],
  'sheet-banve': [
    'Mã hồ sơ', 'Số hiệu bản vẽ', 'Tên rút gọn', 'Tên bản vẽ',
    'Số tờ', 'Tên thư mục', 'Tỷ lệ', 'Ghi chú',
  ],
  'sheet-vanban': [
    'Mã hồ sơ', 'Mã văn bản / Tên file', 'Tên văn bản', 'Loại văn bản',
    'Số hiệu văn bản', 'Trích yếu', 'Ngày ký', 'Đơn vị ban hành',
    'Số trang', 'Ghi chú',
  ],
}

for (const [id, title, subtitle, desc] of [
  ['sheet-hoso', 'Sheet HoSo', '19 cột công bố · 20 tên cột liệt kê', 'Thông tin tổng thể của hồ sơ và đồ án quy hoạch. Văn bản ghi 19 cột nhưng liệt kê 20 tên cột; mô hình giữ đủ 20 tên và đánh dấu điểm chưa thống nhất.'],
  ['sheet-banve', 'Sheet BanVe', '8 cột thông tin', 'Danh mục bản vẽ đã số hóa và thư mục lưu trữ tương ứng.'],
  ['sheet-vanban', 'Sheet VanBan', '10 cột thông tin', 'Danh mục văn bản đã số hóa.'],
]) {
  child('scan-xlsx', id, title, subtitle, 'sheet', desc, {
    status: id === 'sheet-hoso' ? 'chưa chốt' : 'chuẩn',
    facts: id === 'sheet-hoso'
      ? [['Số cột công bố', '19'], ['Tên cột liệt kê', '20']]
      : [['Số cột', String(sheetColumns[id].length)]],
  })
  sheetColumns[id].forEach((column, index) => {
    child(id, `${id}-col-${index + 1}`, column, `Cột ${index + 1}`, 'column', `Cột “${column}” trong ${title.toLowerCase()} của tệp <MaHoSo>.xlsx.`)
  })
}

child(
  'electronic',
  'gis',
  'HoSoGIS',
  'CSDL số địa lý',
  'component',
  'Các tệp bản vẽ gốc được chuyển đổi sang dữ liệu địa lý, đóng gói thành bốn CSDL chính và một tệp trình bày tổng hợp duy nhất.',
  {
    facts: [
      ['Đóng gói', '*.gdb · *.gpkg · định dạng địa lý phù hợp khác'],
      ['Bốn CSDL', 'NenDiaHinh · HienTrang · QuyHoach · MocGioi'],
      ['Trình bày', 'Một tệp tổng hợp duy nhất'],
    ],
  },
)

const databaseInfo = {
  NenDiaHinh: {
    title: 'NenDiaHinh.*',
    subtitle: 'CSDL nền địa hình',
    description:
      'Chứa các lớp dữ liệu địa lý của CSDL nền địa hình. Phụ lục II không quy định danh sách lớp chi tiết cho CSDL này.',
    facts: [
      ['Nhóm/lớp quy định', 'Không có danh sách lớp trong Phần 3'],
      ['Nền địa lý được cấp', 'Giữ nguyên và tích hợp'],
      ['Dữ liệu số khác', 'Chuyển đổi thành CSDL địa lý, bảo đảm chất lượng và kỹ thuật đo đạc, bản đồ'],
    ],
  },
  HienTrang: {
    title: 'HienTrang.*',
    subtitle: 'CSDL hiện trạng · 14 nhóm · 67 lớp thực tế',
    description:
      'Các lớp dữ liệu được chuyển đổi từ bản vẽ hiện trạng quy hoạch đô thị và nông thôn.',
    facts: [['Nhóm chuyên đề', '14'], ['Lớp công bố', '70'], ['Lớp thực tế trong bảng', '67']],
  },
  QuyHoach: {
    title: 'QuyHoach.*',
    subtitle: 'CSDL quy hoạch · 14 nhóm · 79 lớp thực tế',
    description:
      'Các lớp dữ liệu được chuyển đổi từ bản vẽ quy hoạch đô thị và nông thôn.',
    facts: [['Nhóm chuyên đề', '14'], ['Lớp công bố', '81'], ['Lớp thực tế trong bảng', '79']],
  },
  MocGioi: {
    title: 'MocGioi.*',
    subtitle: 'CSDL mốc giới · 1 nhóm · 3 lớp',
    description: 'Các lớp dữ liệu được chuyển đổi từ bản vẽ của hồ sơ mốc giới quy hoạch.',
    facts: [['Nhóm chuyên đề', '1'], ['Lớp công bố', '3'], ['Lớp thực tế trong bảng', '3']],
  },
}

for (const key of ['NenDiaHinh', 'HienTrang', 'QuyHoach', 'MocGioi']) {
  const info = databaseInfo[key]
  child('gis', `db-${key}`, info.title, info.subtitle, 'database', info.description, { facts: info.facts })
}

child(
  'db-NenDiaHinh',
  'nen-nguon-cap',
  'Nền địa lý do ngành NN&MT cung cấp',
  'Giữ nguyên · tích hợp',
  'rule',
  'Nếu CSDL nền địa hình là CSDL nền địa lý do ngành Nông nghiệp và Môi trường cung cấp theo Luật Đo đạc và Bản đồ thì giữ nguyên và tích hợp vào CSDL.',
)
child(
  'db-NenDiaHinh',
  'nen-du-lieu-khac',
  'Nền từ dữ liệu số khác',
  'Khảo sát · đo đạc bổ sung',
  'rule',
  'Nếu nền địa hình căn cứ vào dữ liệu số khác thì phải chuyển đổi thành CSDL địa lý, bảo đảm yêu cầu chất lượng và kỹ thuật theo quy định về hoạt động đo đạc và bản đồ.',
)
child(
  'db-NenDiaHinh',
  'nen-lop-thuc-hanh',
  'NenDiaHinh_L',
  'Lớp thực hành của app · không phải lớp chuẩn',
  'layer',
  'Lớp đường nền địa hình đang được app gis-tt16 tạo để chứa dữ liệu nền. Đây là lựa chọn triển khai, không phải một trong 149 lớp trích từ bảng Phụ lục II.',
  {
    status: 'thực hành',
    source: 'Quy ước triển khai gis-tt16',
    facts: [['Kiểu hình học', 'Đường (L)'], ['Thuộc 149 lớp chuẩn', 'Không']],
  },
)

for (const group of catalog.groups) {
  const topicTitle = group.topic.replace(/^\d+\.\s*/, '')
  child(
    `db-${group.database}`,
    `dataset-${group.database}-${group.dataset}`,
    group.dataset,
    `${group.topicNumber}. ${topicTitle} · ${group.layerCount} lớp`,
    'dataset',
    group.description,
    {
      facts: [
        ['CSDL', group.database],
        ['Chuyên đề', group.topic],
        ['Feature Dataset', group.dataset],
        ['Số lớp', String(group.layerCount)],
      ],
    },
  )
}

for (const layer of catalog.layers) {
  child(
    `dataset-${layer.database}-${layer.dataset}`,
    `layer-${layer.database}-${layer.dataset}-${layer.name}`,
    layer.alias,
    `${layer.name} · ${layer.geometry} (${layer.geometryCode})`,
    'layer',
    `Lớp ${layer.geometry.toLowerCase()} thuộc chuyên đề “${layer.topic}” trong CSDL ${layer.database}. Phần 3 của Phụ lục II ghi bảng lớp chi tiết là nội dung tham khảo cho địa phương.`,
    {
      status: 'tham khảo',
      facts: [
        ['CSDL', layer.database],
        ['Chuyên đề', layer.topic],
        ['Feature Dataset', layer.dataset],
        ['Feature Class', layer.name],
        ['Alias', layer.alias],
        ['Kiểu dữ liệu', `${layer.geometry} (${layer.geometryCode})`],
        ['Số thứ tự gốc', String(layer.sequence)],
        ['Trường tối thiểu', '6 trường bắt buộc'],
        ...(layer.note ? [['Ghi chú nguồn', layer.note]] : []),
      ],
    },
  )
}

child(
  'gis',
  'presentation',
  '<Tên đồ án>.**',
  'Tệp trình bày tổng hợp duy nhất',
  'file',
  'Kết quả trình bày tổng hợp CSDL địa lý theo các nhóm Hiện trạng, Quy hoạch, Nền địa hình và các chuyên đề, lưu vào một tệp duy nhất để tích hợp vào hệ thống CSDL quy hoạch.',
  {
    facts: [
      ['Định dạng', '*.aprx · *.ppkx · *.mxd · *.mpk · *.qgz · tương đương'],
      ['Số tệp', '01 tệp duy nhất'],
      ['Ký hiệu', 'Tham chiếu Phụ lục I'],
    ],
  },
)
child('presentation', 'presentation-groups', 'Tổ chức theo nhóm và chuyên đề', 'Hiện trạng · Quy hoạch · Nền địa hình', 'rule', 'Nội dung trình bày tổng hợp được tổ chức theo các nhóm và chuyên đề của CSDL địa lý.')
child(
  'presentation',
  'presentation-symbology',
  'Ký hiệu trình bày',
  'Tham chiếu Phụ lục I',
  'standard',
  'Ký hiệu trình bày và thể hiện tổng hợp dữ liệu tham chiếu các mục tại Phụ lục I của Thông tư.',
  { facts: [['Nguồn ký hiệu', 'Phụ lục I'], ['Liên hệ thuộc tính', 'phanLoai nhập theo bảng ký hiệu/chú giải bản vẽ']] },
)
child(
  'gis',
  'geotiff',
  'Bản vẽ dạng ảnh',
  'Nắn chỉnh · GeoTIFF',
  'file',
  'Bản vẽ quy hoạch là tệp ảnh phải được nắn chỉnh về đúng tọa độ địa lý, lưu định dạng GeoTIFF và đặt tên theo chuyên đề.',
  { facts: [['Định dạng', 'GeoTIFF'], ['Yêu cầu', 'Nắn chỉnh đúng tọa độ địa lý'], ['Đặt tên', 'Theo chuyên đề']] },
)
child(
  'gis',
  'new-layer',
  'Lớp phát sinh chưa được quy định',
  'Tạo mới theo nguyên tắc đặt tên',
  'rule',
  'Khi phát sinh lớp dữ liệu chưa được quy định, tạo mới theo nguyên tắc đặt tên nhóm và lớp dữ liệu địa lý tại Phần 1, mục 6, khoản b.',
)

child(
  'root',
  'standards',
  'Chuẩn dùng chung',
  'Tên · kiểu · trường · mã',
  'standard',
  'Các quy tắc áp dụng xuyên suốt hồ sơ và mọi lớp dữ liệu địa lý.',
)
child('standards', 'unicode', 'Unicode', 'TCVN 6909:2001', 'standard', 'Định dạng trình bày ký tự trong các CSDL sử dụng bộ mã ký tự Unicode theo TCVN 6909:2001.')
child(
  'standards',
  'naming',
  'Nguyên tắc đặt tên',
  'Tiếng Việt không dấu · CamelCase',
  'standard',
  'Tên nhóm và tên lớp viết tiếng Việt không dấu, liền nhau; các từ được phân biệt bằng chữ cái hoa đầu tiên của từ. Alias hiển thị có thể dùng tiếng Việt có dấu.',
  {
    facts: [
      ['Nhóm dữ liệu', '<Tên nhóm dữ liệu>'],
      ['Lớp dữ liệu', '<Tên lớp>_<Kiểu dữ liệu>'],
      ['Ví dụ', 'QuyHoachSuDungDat · ChucNangSuDungDat_A'],
    ],
  },
)
for (const [code, title] of [['A', 'A — Vùng'], ['P', 'P — Điểm'], ['L', 'L — Đường']]) {
  const count = catalog.meta.geometryCounts[code]
  child('naming', `geometry-${code}`, title, `${count} lớp trong bảng`, 'geometry', `Hậu tố ${code} xác định kiểu dữ liệu ${title.split('— ')[1].toLowerCase()} của Feature Class.`, {
    facts: [['Mã kiểu', code], ['Số lớp thực tế', String(count)]],
  })
}

child(
  'standards',
  'fields',
  'Trường thuộc tính tối thiểu',
  '6 trường cho mọi lớp',
  'standard',
  'Mọi lớp dữ liệu địa lý phải có sáu trường thuộc tính tối thiểu. Mã hồ sơ phải trùng mã hồ sơ trong HoSoScan; mã thông tin quy hoạch nhập theo Nghị định 111/2024/NĐ-CP.',
)
for (const field of catalog.fields) {
  child(
    'fields',
    `field-${field.name}`,
    field.name,
    `${field.description} · ${field.type} ${field.length}`,
    'field',
    field.input,
    {
      facts: [
        ['Mô tả', field.description],
        ['Kiểu dữ liệu', field.type],
        ['Độ dài', String(field.length)],
        ['Cách nhập', field.input],
      ],
    },
  )
}
child(
  'standards',
  'extra-fields',
  'Trường bổ sung theo đối tượng',
  'Thông số chi tiết của từng lớp',
  'standard',
  'Ngoài sáu trường tối thiểu, mỗi lớp cần có các trường bổ sung về thông số chi tiết của đối tượng. Tên hiển thị có dấu trong tài liệu minh họa nhiều khả năng là alias; tên vật lý cần đối chiếu bảng chi tiết trước khi tạo trường.',
  { status: 'minh họa', source: 'Phụ lục II + tài liệu minh họa ACST' },
)
child(
  'extra-fields',
  'extra-sdd',
  'Ví dụ ChucNangSuDungDat_A',
  'Trường chi tiết sử dụng đất',
  'example',
  'Ví dụ trường bổ sung nhìn thấy trong tài liệu minh họa cho lớp chức năng sử dụng đất.',
  {
    status: 'minh họa',
    source: 'Tài liệu minh họa ACST',
    facts: [[
      'Trường ví dụ',
      'Chức năng sử dụng đất mức 3 · Ký hiệu lô đất · Diện tích (m2) · Dân số · Mật độ xây dựng (%) · Tầng cao xây dựng · Hệ số sử dụng đất (lần) · Trạng thái quy hoạch',
    ]],
  },
)
child(
  'extra-fields',
  'extra-road',
  'Ví dụ MangLuoiGiaoThongDuongBo_L',
  'Trường chi tiết giao thông đường bộ',
  'example',
  'Ví dụ trường bổ sung nhìn thấy trong tài liệu minh họa cho lớp mạng lưới giao thông đường bộ dạng đường.',
  {
    status: 'minh họa',
    source: 'Tài liệu minh họa ACST',
    facts: [[
      'Trường ví dụ',
      'Tên đường · Loại chất liệu trải mặt · Chiều dài (m) · Độ dốc dọc đường · Lộ giới (m) · Ký hiệu mặt cắt · Lòng đường (m) · Số phần đường xe chạy · Dải phân cách (m) · Vỉa hè (m) · Trạng thái quy hoạch',
    ]],
  },
)

child(
  'standards',
  'code-hoso',
  'Mã hồ sơ quy hoạch',
  'maHoSoQH · 12 ký tự',
  'code',
  'Cấu trúc mã gồm mã đơn vị hành chính, loại quy hoạch, mã điều chỉnh tổng thể, mã điều chỉnh cục bộ và số thứ tự hồ sơ. Trường lưu trữ là TEXT 15.',
  {
    facts: [
      ['Cấu trúc', '<Mã ĐVHC><Loại QH><x><xx><xxxx>'],
      ['Độ dài cấu trúc', '12 ký tự'],
      ['Trường lưu trữ', 'TEXT 15'],
      ['Ví dụ minh họa', '04QHC1010001 · 91QCT1000005'],
    ],
  },
)
for (const [id, title, subtitle, desc] of [
  ['code-dvhc', 'Mã ĐVHC', '2 chữ số', 'Mã đơn vị hành chính cấp tỉnh của 34 tỉnh, thành.'],
  ['code-loai', 'Loại quy hoạch', 'QHC · QPK · QCT', 'QHC là quy hoạch chung, QPK là quy hoạch phân khu, QCT là quy hoạch chi tiết.'],
  ['code-tong-the', 'Điều chỉnh tổng thể <x>', '1 chữ số', 'Định nghĩa ghi 1 là quy hoạch lần đầu hoặc lập mới; 2–9 là các lần điều chỉnh tổng thể tiếp theo. Ví dụ trong văn bản gốc lại dùng 0 cho lần lập đầu.'],
  ['code-cuc-bo', 'Điều chỉnh cục bộ <xx>', '2 chữ số', '00 là quy hoạch lần đầu hoặc điều chỉnh tổng thể; 01 là điều chỉnh cục bộ lần 1, các lần sau tăng dần.'],
  ['code-stt', 'Số thứ tự hồ sơ <xxxx>', '4 chữ số', 'Số thứ tự hồ sơ của đồ án trên địa bàn tỉnh, do Sở Xây dựng xác định tại thời điểm phê duyệt nhiệm vụ quy hoạch.'],
]) {
  child('code-hoso', id, title, subtitle, 'code', desc, id === 'code-tong-the' ? { status: 'chưa chốt' } : {})
}
child(
  'standards',
  'coordinate-context',
  'Hệ tọa độ của đồ án',
  'Khai trong đặc tả HoSo',
  'standard',
  'Sheet HoSo có cột Hệ tọa độ. Phụ lục II không tự ấn định một kinh tuyến trục chung cho mọi đồ án; khi triển khai phải dùng hệ tọa độ của đồ án và địa phương tương ứng.',
  {
    status: 'thực hành',
    source: 'Phụ lục II + quy ước triển khai',
    facts: [
      ['Trong Phụ lục II', 'Cột Hệ tọa độ ở sheet HoSo'],
      ['Khi triển khai', 'Không hardcode một kinh tuyến trục cho mọi tỉnh'],
    ],
  },
)

child(
  'root',
  'sources',
  'Nguồn và thứ tự ưu tiên',
  'Không trộn chuẩn với minh họa',
  'source',
  'Mô hình phân biệt văn bản chuẩn, tài liệu minh họa và quy ước thực hành. Khi có mâu thuẫn, Phụ lục II là nguồn chính.',
)
for (const [id, title, subtitle, desc, status] of [
  ['source-pl2', 'Phụ lục II TT 16/2025/TT-BXD', 'Nguồn chuẩn chính', 'Quy định chi tiết về CSDL quy hoạch đô thị và nông thôn.', 'chuẩn'],
  ['source-acst', 'Slide minh họa ACST', 'Minh họa, không phải thông tư', 'Tài liệu hướng dẫn minh họa cấu trúc, ví dụ đặt tên có tiền tố mã hồ sơ, thuộc tính bổ sung và hệ thống quản lý.', 'minh họa'],
  ['source-pl1', 'Phụ lục I', 'Ký hiệu trình bày', 'Nguồn tham chiếu ký hiệu trình bày; bản tìm được cần đối chiếu bản chính thức trước khi nộp hồ sơ.', 'tham khảo'],
  ['source-practice', 'Quy ước triển khai gis-tt16', 'Không phải quy định của thông tư', 'Các lựa chọn như NenDiaHinh_L, hậu tố tên GDB và quy ước ghiChu được ghi riêng để không nhầm với chuẩn.', 'thực hành'],
]) {
  child('sources', id, title, subtitle, 'source', desc, { status, source: title })
}

child(
  'root',
  'conflicts',
  'Điểm mâu thuẫn và chưa chốt',
  'Giữ nguyên, không tự sửa',
  'warning',
  'Các điểm dưới đây ảnh hưởng trực tiếp tới việc tạo cấu trúc và kiểm tra hồ sơ; mô hình đánh dấu rõ để không biến suy luận thành quy định.',
  { status: 'chưa chốt' },
)
for (const [id, title, subtitle, desc, facts] of [
  [
    'conflict-count', '154 lớp công bố / 149 lớp thực tế', 'Thiếu số thứ tự trong bảng',
    'Văn bản công bố 70 + 81 + 3 = 154 lớp, nhưng bảng chi tiết chỉ có 67 + 79 + 3 = 149 lớp thật. Không nên báo thiếu năm lớp không tồn tại trong bảng.',
    [['Hiện trạng', 'Thiếu STT 42, 43, 51'], ['Quy hoạch', 'Thiếu STT 52, 54']],
  ],
  [
    'conflict-code', 'Mã điều chỉnh tổng thể 0 hay 1', 'Định nghĩa khác ví dụ',
    'Định nghĩa ghi 1 là lập lần đầu hoặc lập mới; ví dụ 04QHC0010001 lại giải thích 0 là lập lần đầu. Cần xác nhận của Sở Xây dựng hoặc cơ quan thẩm định trước khi tự gán mã hàng loạt.',
    [['Định nghĩa', '1 = lần đầu / lập mới'], ['Ví dụ gốc', '0 = lập lần đầu']],
  ],
  [
    'conflict-prefix', 'Tiền tố mã hồ sơ trong tên tệp', 'Minh họa ACST',
    'Slide minh họa đặt tên GDB, thư mục và tệp trình bày kèm tiền tố <maHoSoQH>_. Cách làm hiện tại dùng tên trần hoặc hậu tố; cần xác nhận yêu cầu của cơ quan thẩm định.',
    [['Ví dụ', '04QHC1010001_HienTrang.gdb'], ['Trạng thái', 'Chưa chốt']],
  ],
  [
    'conflict-reference', 'Bảng lớp là nội dung tham khảo', 'Phần 3, Phụ lục II',
    'Phần 3 ghi bảng quy định chi tiết lớp dữ liệu là nội dung tham khảo cho địa phương trong quá trình thực hiện; lớp phát sinh tạo mới theo nguyên tắc đặt tên.',
    [['Hệ quả', 'Không coi danh sách 149 lớp là đóng kín tuyệt đối']],
  ],
  [
    'conflict-xlsx-columns', 'Sheet HoSo: 19 hay 20 cột', 'Số công bố khác danh sách tên cột',
    'Phụ lục II ghi sheet HoSo gồm 19 cột thông tin nhưng liệt kê 20 tên cột, từ Mã hồ sơ đến Ghi chú. Mô hình giữ đủ 20 tên cột và chờ xác nhận khi tạo tệp đặc tả thật.',
    [['Số cột công bố', '19'], ['Tên cột liệt kê', '20']],
  ],
  [
    'conflict-symbology', 'Bản Phụ lục I cần đối chiếu chính thức', 'Ký hiệu trình bày',
    'Bản Phụ lục I đã tìm được có dấu hiệu là bản trước ban hành; chỉ dùng tra ký hiệu và phải đối chiếu văn bản chính thức trước khi nộp.',
    [['Trạng thái', 'Cần đối chiếu']],
  ],
]) {
  child('conflicts', id, title, subtitle, 'warning', desc, { status: 'chưa chốt', facts })
}

child(
  'root',
  'validation',
  'Điều kiện cấu trúc hợp lệ',
  'Suy ra từ quy định',
  'checklist',
  'Các kiểm tra tối thiểu để xác nhận một bộ hồ sơ khớp mô hình cấu trúc.',
  { status: 'thực hành', source: 'Checklist suy ra từ Phụ lục II' },
)
for (const [id, title, desc] of [
  ['valid-folders', 'Đủ cây thư mục và tệp đặc tả', 'Đủ HoSoBASIC, HoSoScan, HoSoGIS; HoSoScan có <MaHoSo>.xlsx với ba sheet đúng số cột.'],
  ['valid-formats', 'Đúng định dạng và độ phân giải scan', 'Văn bản PDF/PDF/A tối thiểu 200 dpi; bản vẽ JPG từ 300 dpi; tỷ lệ quét 1:1.'],
  ['valid-gis', 'Đủ bốn CSDL và tệp trình bày', 'HoSoGIS có NenDiaHinh, HienTrang, QuyHoach, MocGioi và một tệp trình bày tổng hợp duy nhất.'],
  ['valid-layers', 'Đúng nhóm, lớp và kiểu hình học', 'Đối chiếu 29 nhóm và 149 lớp thực tế; hậu tố _A, _P, _L khớp kiểu Vùng, Điểm, Đường.'],
  ['valid-fields', 'Đủ sáu trường tối thiểu', 'Mọi lớp có đúng tên trường, kiểu TEXT và độ dài quy định; có thêm trường chi tiết của đối tượng.'],
  ['valid-codes', 'Mã hồ sơ và mã đối tượng khớp nhau', 'maHoSoQH trùng mã trong HoSoScan; maDoiTuong đúng mẫu <maHoSoQH>-<Tên lớp>-<ObjectID>.'],
]) {
  child('validation', id, title, 'Kiểm tra cấu trúc', 'checklist', desc, { status: 'thực hành', source: 'Checklist suy ra từ Phụ lục II' })
}

export const MODEL_NODES = nodes
export const MODEL_BY_ID = byId
export const MODEL_CHILDREN = new Map()
for (const node of nodes) {
  if (!MODEL_CHILDREN.has(node.id)) MODEL_CHILDREN.set(node.id, [])
  if (node.parent) {
    if (!MODEL_CHILDREN.has(node.parent)) MODEL_CHILDREN.set(node.parent, [])
    MODEL_CHILDREN.get(node.parent).push(node.id)
  }
}

export const CROSS_LINKS = [
  ['paper', 'scan', 'số hóa'],
  ['basic', 'paper', 'in để ký, đóng dấu'],
  ['basic', 'gis', 'chuyển đổi sang dữ liệu địa lý'],
  ['scan-xlsx', 'basic', 'cờ Có HoSoBASIC'],
  ['scan-xlsx', 'gis', 'cờ Có HoSoGIS'],
  ['presentation', 'db-NenDiaHinh', 'trình bày tổng hợp'],
  ['presentation', 'db-HienTrang', 'trình bày tổng hợp'],
  ['presentation', 'db-QuyHoach', 'trình bày tổng hợp'],
  ['presentation', 'db-MocGioi', 'trình bày tổng hợp'],
  ['fields', 'db-HienTrang', 'áp dụng mọi lớp'],
  ['fields', 'db-QuyHoach', 'áp dụng mọi lớp'],
  ['fields', 'db-MocGioi', 'áp dụng mọi lớp'],
  ['code-hoso', 'field-maHoSoQH', 'định nghĩa mã'],
  ['code-hoso', 'scan-xlsx', 'mã hồ sơ trùng khớp'],
  ['field-maDoiTuong', 'code-hoso', 'dùng mã hồ sơ'],
  ['presentation-symbology', 'field-phanLoai', 'bảng ký hiệu/chú giải'],
  ['conflict-count', 'gis', '149 lớp thực tế'],
  ['conflict-code', 'code-tong-the', '0 hay 1'],
  ['conflict-prefix', 'gis', 'cách đặt tên tệp'],
  ['conflict-xlsx-columns', 'sheet-hoso', '19 hay 20 cột'],
]

export const MODEL_STATS = {
  totalNodes: nodes.length,
  layers: catalog.meta.actualLayerCount,
  datasets: catalog.meta.datasetCount,
  fields: catalog.fields.length,
  geometryCounts: catalog.meta.geometryCounts,
}
