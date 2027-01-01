import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { AppShell } from '@astryxdesign/core/AppShell';
import { TopNav } from '@astryxdesign/core/TopNav';
import { TopNavHeading } from '@astryxdesign/core/TopNav';
import { SideNav, SideNavItem } from '@astryxdesign/core/SideNav';
import { TreeList } from '@astryxdesign/core/TreeList';
import { CommandPalette } from '@astryxdesign/core/CommandPalette';
import { createStaticSource } from '@astryxdesign/core/Typeahead';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Table, useTableRowExpansion } from '@astryxdesign/core/Table';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuDivider,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { HStack } from '@astryxdesign/core/HStack';
import { LoadingDialog, useLoadingModal } from './LoadingDialog';
import { Dialog } from '@astryxdesign/core/Dialog';
import { DateInput } from '@astryxdesign/core/DateInput';
import { IconButton } from '@astryxdesign/core/IconButton';


// Icon outline tự vẽ cho SideNavItem: khi SideNav thu gọn, thư viện
// chuyển sang rail icon-only nên mỗi mục bắt buộc có icon.
function makeIcon(children) {
  return function NavIcon(props) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        {children}
      </svg>
    );
  };
}

const OverviewIcon = makeIcon(
  <>
    <rect x="4" y="4" width="7" height="7" rx="1.5" />
    <rect x="13" y="4" width="7" height="7" rx="1.5" />
    <rect x="4" y="13" width="7" height="7" rx="1.5" />
    <rect x="13" y="13" width="7" height="7" rx="1.5" />
  </>,
);
const SystemIcon = makeIcon(
  <>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M9 20h6" />
    <path d="M12 16v4" />
  </>,
);
const NotesIcon = makeIcon(
  <>
    <path d="M6 3h9l4 4v14H6z" />
    <path d="M15 3v4h4" />
    <path d="M9 12h6" />
    <path d="M9 16h6" />
  </>,
);
const SettingsIcon = makeIcon(
  <>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
  </>,
);

const FolderIcon = makeIcon(
  <>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </>,
);

const LeaveCheckIcon = makeIcon(
  <>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18" />
    <path d="M8 3v4M16 3v4" />
    <path d="m9 16 2 2 4-4" />
  </>,
);

const LeaveAddIcon = makeIcon(
  <>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M3 10h18" />
    <path d="M8 3v4M16 3v4" />
    <path d="M12 13v6M9 16h6" />
  </>,
);

const PlusIcon = makeIcon(
  <>
    <path d="M12 5v14M5 12h14" />
  </>,
);

const EditIcon = makeIcon(
  <>
    <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
  </>,
);

const TrashIcon = makeIcon(
  <>
    <path d="M4 7h16" />
    <path d="M9 7V4h6v3" />
    <path d="M6 7l1 13h10l1-13" />
    <path d="M10 11v6M14 11v6" />
  </>,
);

const CopyIcon = makeIcon(
  <>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </>,
);

const RefreshIcon = makeIcon(
  <>
    <path d="M20 12a8 8 0 1 1-2.34-5.66" />
    <path d="M20 3v5h-5" />
  </>,
);

const PAGES = [
  { id: 'overview', icon: OverviewIcon, label: 'Tổng quan', group: 'Chính', keywords: ['tong quan', 'home', 'trang chu'] },
  { id: 'system', icon: SystemIcon, label: 'Thông tin hệ thống', group: 'Chính', keywords: ['thong tin he thong', 'system', 'rust'] },
  { id: 'notes', icon: NotesIcon, label: 'Ghi chú', group: 'Công cụ', keywords: ['ghi chu', 'notes'] },
  { id: 'settings', icon: SettingsIcon, label: 'Cài đặt', group: 'Công cụ', keywords: ['cai dat', 'settings'] },
  // NSDT — nhóm Quản lý Nghỉ Phép trong sidebar chỉ có mục
  // Kiểm tra Nghỉ Phép. Trang Thêm/Sửa là trang con ẩn khỏi
  // điều hướng (inNav: false): đường vào duy nhất là nút
  // Thêm/Sửa ở header cạnh tiêu đề app, không mục sidebar hay
  // lệnh Command Palette trùng lặp. Ở trang con, mục cha
  // (parentPage) vẫn sáng active trong sidebar.
  {
    id: 'leave-check',
    icon: LeaveCheckIcon,
    label: 'Kiểm tra Nghỉ Phép',
    group: 'Quản lý Nghỉ Phép',
    keywords: ['nghi phep', 'kiem tra', 'kiem tra nghi phep', 'leave', 'nsdt', 'quan ly nghi phep'],
    // Nút hành động ngữ cảnh ở header cạnh tiêu đề app: mặc định
    // "Thêm" mở form trống; khi chọn một row đợt nghỉ trong chi
    // tiết nhân viên thì chuyển "Sửa", mở form nhiều dòng của
    // nhân viên đó với row được chọn nổi bật. Trang không khai
    // báo contextAction thì header không hiện nút.
    contextAction: { addLabel: 'Thêm', editLabel: 'Sửa', targetPage: 'leave-add' },
  },
  {
    id: 'leave-add',
    icon: LeaveAddIcon,
    label: 'Thêm dữ liệu nghỉ phép',
    group: 'Quản lý Nghỉ Phép',
    inNav: false,
    parentPage: 'leave-check',
    keywords: ['them du lieu nghi phep', 'them nghi phep', 'nhap nghi phep', 'xin phep', 'leave add', 'nsdt', 'quan ly nghi phep'],
  },
];

// Hệ menu phía trên (top menu bar) của Shell Nav, khai báo tập trung
// tại đây làm nền tảng tái sử dụng cho các hệ thống phức tạp hơn:
// thêm menu = thêm một phần tử, bớt menu = xóa phần tử, tắt tạm
// một menu = đặt enabled: false. placement 'start' nằm sau tên app,
// 'end' nằm ở cuối thanh trên. type 'pages' tự sinh mục từ PAGES
// (đánh dấu trang hiện tại); type 'account' dùng user + items bên
// dưới, mỗi mục khai báo action để App xử lý tập trung.
const TOP_MENUS = [
  {
    id: 'navigation',
    label: 'Điều hướng',
    placement: 'start',
    // Mẫu này tắt menu Điều hướng (điều hướng đã có ở SideNav),
    // chỉ giữ menu Tài khoản; app sau cần thì bật lại enabled: true.
    enabled: false,
    type: 'pages',
  },
  {
    id: 'account',
    label: 'Tài khoản',
    placement: 'end',
    enabled: true,
    type: 'account',
    // Dữ liệu demo của mẫu, app thật thay bằng người dùng đăng nhập.
    user: { name: 'Người dùng mẫu', email: 'mau@example.com', role: 'Quản trị' },
    items: [
      {
        id: 'logout',
        label: 'Đăng xuất',
        variant: 'destructive',
        dividerBefore: true,
        // Demo: mẫu chưa có đăng nhập thật, chỉ hiện thông báo.
        action: { type: 'demo-logout' },
      },
    ],
  },
];

function OverviewPage({ go, openPalette }) {
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={1}>Tổng quan</Heading>
        <Text type="supporting">
          Mẫu app desktop Rust (Tauri v2) với giao diện web React 19 + Astryx, vỏ chính theo template Shell Nav.
        </Text>
      </VStack>
      <HStack gap={3} wrap="wrap">
        <Card padding={3}>
          <VStack gap={1}>
            <Heading level={4}>Lõi Rust</Heading>
            <Text type="supporting">Tauri v2, lệnh gọi qua invoke, không cần server.</Text>
          </VStack>
        </Card>
        <Card padding={3}>
          <VStack gap={1}>
            <Heading level={4}>Giao diện Astryx</Heading>
            <Text type="supporting">AppShell, TopNav có hệ menu trên, SideNav, CommandPalette.</Text>
          </VStack>
        </Card>
        <Card padding={3}>
          <VStack gap={1}>
            <Heading level={4}>Điều hướng nhanh</Heading>
            <Text type="supporting">Bấm ô tìm kiếm hoặc nhấn Ctrl+K / Cmd+K.</Text>
          </VStack>
        </Card>
      </HStack>
      <HStack gap={2}>
        <Button variant="primary" label="Xem thông tin hệ thống" onClick={() => go('system')} />
        <Button variant="secondary" label="Mở bảng lệnh" onClick={openPalette} />
      </HStack>
    </VStack>
  );
}

function SystemPage() {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const load = async () => {
    setError('');
    try {
      setInfo(await invoke('system_info'));
    } catch (e) {
      setError(String(e));
    }
  };
  useEffect(() => { load(); }, []);
  const rows = info ? [
    ['Tên máy', info.hostname],
    ['Hệ điều hành', info.os],
    ['Kiến trúc', info.arch],
    ['Phiên bản app', info.app_version],
    ['Thư mục nhà', info.home_dir],
    ['Số mục trong thư mục nhà', String(info.home_entries)],
  ] : [];
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={1}>Thông tin hệ thống</Heading>
        <Text type="supporting">Dữ liệu lấy từ lệnh Rust <b>system_info</b> qua invoke.</Text>
      </VStack>
      {error ? <Text>{`Lỗi gọi lệnh Rust: ${error}`}</Text> : null}
      {!info && !error ? <Text type="supporting">Đang gọi lệnh Rust…</Text> : null}
      {info ? (
        <Card padding={3}>
          <VStack gap={2}>
            {rows.map(([k, v]) => (
              <HStack key={k} gap={4}>
                <Text weight="bold">{k}</Text>
                <Text>{v}</Text>
              </HStack>
            ))}
          </VStack>
        </Card>
      ) : null}
      <HStack gap={2}>
        <Button variant="secondary" label="Tải lại" onClick={load} />
      </HStack>
    </VStack>
  );
}

function NotesPage() {
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState('');
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={1}>Ghi chú</Heading>
        <Text type="supporting">Trang mẫu với TextInput và Button của Astryx.</Text>
      </VStack>
      <TextInput
        label="Nội dung ghi chú"
        value={note}
        placeholder="Nhập ghi chú…"
        onChange={(value) => setNote(value)}
      />
      <HStack gap={2}>
        <Button variant="primary" label="Lưu ghi chú" onClick={() => setSaved(note)} />
      </HStack>
      {saved ? <Text>{`Đã lưu: ${saved}`}</Text> : null}
    </VStack>
  );
}

// NSDT — Kiểm tra Nghỉ Phép (giai đoạn 2): lọc theo tháng trong
// cửa sổ tháng hiện tại ±2 tháng, dữ liệu thật từ MySQL qua lệnh
// Rust (biến môi trường NSDT_* ở backend), bảng tổng hợp theo
// nhân viên, bấm mở chi tiết từng đợt.
const MONTH_OFFSETS = [-2, -1, 0, 1, 2];

function monthLabel(offset) {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${mm}/${d.getFullYear()}`;
}

function formatDays(value) {
  const rounded = Math.round((value ?? 0) * 100) / 100;
  return String(rounded).replace('.', ',');
}

function formatDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatCacheTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function normalizeText(value) {
  return (value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function LeaveCheckPage({ onEditContextChange }) {
  const toast = useToast();
  const [monthOffset, setMonthOffset] = useState(0);
  const [unitId, setUnitId] = useState('all');
  const [typeId, setTypeId] = useState('all');
  const [search, setSearch] = useState('');
  // Lọc client theo tổng số ngày nghỉ trong tháng: phép so sánh
  // "=", ">=", "<=" với x nhập dạng number (thập phân được, VD
  // 0,5). Để trống x (null) = không lọc theo số ngày. Đổi phép
  // hoặc x lọc ngay trên dữ liệu đã tải, không gọi DB/modal;
  // chưa tải dữ liệu thì giữ giá trị, áp dụng khi Lọc xong.
  const [daysCompare, setDaysCompare] = useState('=');
  const [daysValue, setDaysValue] = useState(null);
  // Dữ liệu phụ (đơn vị, loại phép) cache trong file JSON cạnh
  // exe (nsdt-aux-cache.json, backend Rust quản lý). Vào trang nạp
  // dữ liệu phụ trước: có file thì đọc file, chưa có file backend
  // truy vấn DB và ghi file. Nạp phụ không modal, không chặn thao
  // tác; dữ liệu nhân viên vẫn chỉ load khi bấm "Lọc dữ liệu".
  // Nút "Làm mới dữ liệu hỗ trợ" truy vấn lại DB và ghi đè file.
  const [filters, setFilters] = useState({ units: [], leave_types: [] });
  const [filtersSource, setFiltersSource] = useState(null);
  const [cacheSavedAt, setCacheSavedAt] = useState(null);
  const [auxLoading, setAuxLoading] = useState(false);
  const [auxError, setAuxError] = useState('');
  const [filterNotice, setFilterNotice] = useState('');
  const [status, setStatus] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expandedKeys, setExpandedKeys] = useState(() => new Set());
  // Row đợt nghỉ được chọn để sửa: { code, index } — chỉ một row
  // tại một thời điểm. Chưa chọn row thì nút header là "Thêm";
  // chọn một row thì nút chuyển "Sửa" đúng đợt đó.
  const [selectedPeriod, setSelectedPeriod] = useState(null);
  // Bộ lọc ứng với dữ liệu đang hiển thị (null = chưa tải lần nào).
  // Vào trang KHÔNG tự load: chỉ bấm "Lọc dữ liệu" mới chạy mạch
  // tải, đổi tháng/đơn vị/loại phép chỉ đánh dấu chưa áp dụng.
  const [applied, setApplied] = useState(null);
  // Hủy load: mỗi lượt tải có generation + token riêng. Bấm
  // "Hủy bỏ" tăng generation nên kết quả trả về sau bị bỏ qua,
  // đồng thời gọi backend KILL QUERY truy vấn đang chạy.
  const loadGenRef = useRef(0);
  const loadTokenRef = useRef(null);
  const appliedRef = useRef(null);

  // Áp danh sách phụ mới (từ file cache hoặc DB) vào hai ô chọn.
  // Lựa chọn đang chọn nếu không còn trong danh sách mới thì trả
  // về "Tất cả" và báo rõ. Trả về id hiệu lực để mạch Lọc dùng.
  const applyAuxFilters = (result, currentUnitId, currentTypeId) => {
    setFilters({ units: result.units, leave_types: result.leave_types });
    setFiltersSource(result.source);
    setCacheSavedAt(result.saved_at);
    setAuxError(result.cache_error ?? '');
    let effectiveUnitId = currentUnitId;
    let effectiveTypeId = currentTypeId;
    const notices = [];
    if (
      effectiveUnitId !== 'all'
      && !result.units.some((u) => u.id === effectiveUnitId)
    ) {
      effectiveUnitId = 'all';
      setUnitId('all');
      notices.push('Đơn vị đã chọn không còn trong danh sách mới, đã trả về Tất cả đơn vị.');
    }
    if (
      effectiveTypeId !== 'all'
      && !result.leave_types.some((t) => t.id === effectiveTypeId)
    ) {
      effectiveTypeId = 'all';
      setTypeId('all');
      notices.push('Loại phép đã chọn không còn trong danh sách mới, đã trả về Tất cả loại phép.');
    }
    if (notices.length) {
      setFilterNotice(notices.join(' '));
      toast({ body: notices.join(' ') });
    }
    return { effectiveUnitId, effectiveTypeId };
  };

  // Nạp dữ liệu phụ ngay khi vào trang, không modal: backend đọc
  // file JSON cạnh exe, chưa có file thì truy vấn DB và ghi file.
  useEffect(() => {
    let alive = true;
    setAuxLoading(true);
    invoke('nsdt_aux_filters_load')
      .then((result) => {
        if (alive) applyAuxFilters(result, 'all', 'all');
      })
      .catch((e) => {
        if (alive) {
          setAuxError(`Chưa tải được danh sách đơn vị/loại phép: ${String(e)}`);
        }
      })
      .finally(() => {
        if (alive) setAuxLoading(false);
      });
    return () => { alive = false; };
    // Chỉ chạy một lần khi vào trang.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Làm mới dữ liệu hỗ trợ: truy vấn lại đơn vị + loại phép từ
  // DB, ghi đè file JSON cạnh exe, cập nhật hai ô chọn. Không
  // load lại dữ liệu nhân viên, không modal chặn.
  const refreshAux = async () => {
    if (auxLoading || loading) return;
    setAuxLoading(true);
    setFilterNotice('');
    try {
      const result = await invoke('nsdt_aux_filters_refresh');
      applyAuxFilters(result, unitId, typeId);
      if (!result.cache_error) {
        toast({ body: 'Đã làm mới dữ liệu hỗ trợ và ghi file cache.' });
      }
    } catch (e) {
      // Lỗi kết nối: giữ nguyên danh sách cũ, báo rõ.
      setAuxError(`Không làm mới được dữ liệu hỗ trợ: ${String(e)}`);
    } finally {
      setAuxLoading(false);
    }
  };

  const loadData = async () => {
    if (loading) return;
    const gen = loadGenRef.current + 1;
    loadGenRef.current = gen;
    const token = `leave-${Date.now()}-${gen}`;
    loadTokenRef.current = token;
    setLoading(true);
    setError('');
    setFilterNotice('');
    try {
      const [statusResult, filtersResult] = await Promise.all([
        invoke('nsdt_db_status').catch(() => null),
        // Bấm Lọc luôn làm mới dữ liệu phụ từ DB và ghi đè file
        // JSON cache cạnh exe.
        invoke('nsdt_aux_filters_refresh').catch(() => null),
      ]);
      if (loadGenRef.current !== gen) return;
      if (statusResult) setStatus(statusResult);
      let effectiveUnitId = unitId;
      let effectiveTypeId = typeId;
      if (filtersResult) {
        ({ effectiveUnitId, effectiveTypeId } = applyAuxFilters(
          filtersResult,
          unitId,
          typeId,
        ));
      }
      const params = {
        monthOffset,
        unitId: effectiveUnitId,
        typeId: effectiveTypeId,
      };
      const result = await invoke('nsdt_leave_month', {
        monthOffset,
        unitId: effectiveUnitId === 'all' ? null : effectiveUnitId,
        typeId: effectiveTypeId === 'all' ? null : effectiveTypeId,
        loadToken: token,
      });
      if (loadGenRef.current !== gen) return;
      appliedRef.current = params;
      setApplied(params);
      setData(result);
      setExpandedKeys(new Set());
      setSelectedPeriod(null);
      onEditContextChange?.(null);
    } catch (e) {
      if (loadGenRef.current !== gen) return;
      // Lỗi: giữ dữ liệu cũ (nếu có) và bộ lọc đã áp dụng;
      // đồng thời làm mới trạng thái kết nối để báo thiếu biến.
      invoke('nsdt_db_status')
        .then((st) => { if (loadGenRef.current === gen) setStatus(st); })
        .catch(() => {});
      setError(String(e));
    } finally {
      if (loadGenRef.current === gen) {
        loadTokenRef.current = null;
        setLoading(false);
      }
    }
  };

  const cancelLoad = () => {
    loadGenRef.current += 1;
    const token = loadTokenRef.current;
    loadTokenRef.current = null;
    if (token) {
      // Hủy thật ở backend (KILL QUERY); lỗi của lệnh hủy bỏ qua,
      // generation guard ở trên đã bảo đảm kết quả bị bỏ.
      invoke('nsdt_cancel_leave_load', { loadToken: token }).catch(() => {});
    }
    setLoading(false);
    setError('');
    const prev = appliedRef.current;
    if (prev) {
      // Trả thanh lọc về đúng bộ lọc của dữ liệu đang hiển thị.
      setMonthOffset(prev.monthOffset);
      setUnitId(prev.unitId);
      setTypeId(prev.typeId);
    }
    // Chưa có dữ liệu (hủy lần tải đầu): giữ nguyên lựa chọn,
    // trang về trạng thái trống chờ bấm "Lọc dữ liệu".
  };

  const employees = useMemo(() => {
    const list = data?.employees ?? [];
    const q = normalizeText(search.trim());
    return list.filter((e) => {
      if (q && !normalizeText(`${e.code} ${e.name} ${e.unit}`).includes(q)) {
        return false;
      }
      if (daysValue !== null && daysValue !== undefined) {
        // Sai số 0,01 tránh lệch float, áp cho cả trường hợp bằng
        // và biên của >= / <=.
        const diff = e.total_days - daysValue;
        if (daysCompare === '=' && Math.abs(diff) > 0.01) return false;
        if (daysCompare === '>=' && diff < -0.01) return false;
        if (daysCompare === '<=' && diff > 0.01) return false;
      }
      return true;
    });
  }, [data, search, daysCompare, daysValue]);

  const shownTotalDays = employees.reduce((sum, e) => sum + e.total_days, 0);
  // Tổng theo loại của đúng kết quả đang hiện (sau tìm mã/tên và
  // lọc số ngày), để dòng tổng quan khớp bảng.
  const shownTotalsByType = useMemo(() => {
    const map = new Map();
    for (const emp of employees) {
      for (const t of emp.by_type) {
        const cur = map.get(t.type_id) ?? { type_id: t.type_id, label: t.label, days: 0 };
        cur.days += t.days;
        map.set(t.type_id, cur);
      }
    }
    return [...map.values()].sort((a, b) =>
      String(a.type_id).localeCompare(String(b.type_id), undefined, { numeric: true }),
    );
  }, [employees]);
  const typeColumns = filters.leave_types.length
    ? filters.leave_types
    : (data?.totals_by_type ?? []).map((t) => ({ id: t.type_id, label: t.label }));

  // Chọn/bỏ chọn một row đợt nghỉ trong chi tiết nhân viên.
  // Chọn row thì ngữ cảnh header thành "Sửa" với toàn bộ các đợt
  // của nhân viên trong tháng đang xem + vị trí row được chọn;
  // bỏ chọn (bấm lại row đó) thì nút về "Thêm".
  const toggleSelectPeriod = (emp, index) => {
    if (selectedPeriod?.code === emp.code && selectedPeriod?.index === index) {
      setSelectedPeriod(null);
      onEditContextChange?.(null);
      return;
    }
    setSelectedPeriod({ code: emp.code, index });
    onEditContextChange?.({
      employee: { code: emp.code, name: emp.name, unit: emp.unit },
      periods: emp.periods,
      selectedIndex: index,
    });
  };

  const expansion = useTableRowExpansion({
    expandedKeys,
    onToggle: (key) => {
      const next = new Set(expandedKeys);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      setExpandedKeys(next);
      // Mở chi tiết mà chưa chọn row thì nút header vẫn "Thêm".
      // Đóng chi tiết của nhân viên đang có row được chọn thì bỏ
      // chọn, nút về "Thêm".
      if (!next.has(key) && selectedPeriod?.code === key) {
        setSelectedPeriod(null);
        onEditContextChange?.(null);
      }
    },
    getRowKey: (emp) => emp.code,
    getRowLabel: (emp) => `${emp.code} ${emp.name}`,
    hasRowClickExpansion: true,
    renderExpanded: (emp) => (
      <div className="nsdt-leave-detail">
        <VStack gap={2}>
          <Text type="supporting">
            Bấm chọn một đợt nghỉ rồi bấm Sửa ở header để sửa đúng dòng đó.
          </Text>
          {emp.periods.map((p, i) => {
            const isSelected = selectedPeriod?.code === emp.code
              && selectedPeriod?.index === i;
            return (
              <div
                key={i}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`Chọn đợt nghỉ ${formatDate(p.start)} ${p.type_label} để sửa`}
                className={isSelected
                  ? 'nsdt-leave-pill nsdt-leave-pill--selected'
                  : 'nsdt-leave-pill'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleSelectPeriod(emp, i);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    toggleSelectPeriod(emp, i);
                  }
                }}
              >
                <HStack gap={3} wrap="wrap" vAlign="center">
                  <Text>
                    {p.start === p.end
                      ? formatDate(p.start)
                      : `${formatDate(p.start)} – ${formatDate(p.end)}`}
                  </Text>
                  <Text>{p.type_label}</Text>
                  <Text>{`${formatDays(p.days)} ngày`}</Text>
                  {p.reason ? <Text type="supporting">{p.reason}</Text> : null}
                  {p.note ? <Text type="supporting">{p.note}</Text> : null}
                  <span className="nsdt-leave-pill-edit" aria-hidden="true">
                    <EditIcon width={14} height={14} />
                  </span>
                </HStack>
              </div>
            );
          })}
        </VStack>
      </div>
    ),
  });

  const columns = [
    { key: 'code', header: 'Mã', width: 110 },
    { key: 'name', header: 'Họ tên' },
    { key: 'unit', header: 'Đơn vị' },
    {
      key: 'total_days',
      header: 'Tổng ngày',
      align: 'end',
      width: 100,
      renderCell: (emp) => formatDays(emp.total_days),
    },
    ...typeColumns.map((t) => ({
      key: `type-${t.id}`,
      header: t.label,
      align: 'end',
      width: 70,
      renderCell: (emp) => {
        const found = emp.by_type.find((x) => x.type_id === t.id);
        return found ? formatDays(found.days) : '—';
      },
    })),
  ];

  const missing = status?.missing ?? [];

  // Modal chặn tương tác trong lúc tải: hiện nếu load quá 250ms,
  // giữ tối thiểu 400ms, tự đóng khi xong/lỗi/hủy.
  const loadingModal = useLoadingModal(loading);
  const filtersDirty = applied !== null && (
    applied.monthOffset !== monthOffset
    || applied.unitId !== unitId
    || applied.typeId !== typeId
  );

  return (
    <VStack gap={3}>
      <LoadingDialog
        isOpen={loadingModal.visible}
        message={`Tháng ${monthLabel(monthOffset)}, vui lòng chờ…`}
        onCancel={() => {
          loadingModal.dismiss();
          cancelLoad();
        }}
      />
      <VStack gap={1}>
        <Heading level={1}>Kiểm tra Nghỉ Phép</Heading>
        <Text type="supporting">
          Nhân viên có phép trong tháng, tổng hợp theo nhân viên. Bấm vào một
          nhân viên để xem chi tiết từng đợt.
          {status?.connected
            ? ` Đã kết nối ${status.host}:${status.port}/${status.database}.`
            : ''}
        </Text>
      </VStack>

      {/* Thanh lọc 2 dòng, ngắt theo nhóm ý nghĩa để không cuộn
          ngang: dòng 1 tháng + đơn vị + loại phép + icon làm mới
          dữ liệu hỗ trợ (button đi cùng thành phần nó liên quan);
          dòng 2 tìm + số ngày + Lọc dữ liệu. */}
      <div className="nsdt-toolbar-stack">
      <div className="nsdt-toolbar">
        <SegmentedControl
          label="Tháng"
          size="sm"
          value={String(monthOffset)}
          onChange={(value) => setMonthOffset(Number(value))}
        >
          {MONTH_OFFSETS.map((offset) => (
            <SegmentedControlItem
              key={offset}
              value={String(offset)}
              label={offset === 0 ? `${monthLabel(offset)} (hiện tại)` : monthLabel(offset)}
            />
          ))}
        </SegmentedControl>
        <Selector
          label="Đơn vị"
          size="sm"
          isLabelHidden
          options={[{ value: 'all', label: 'Tất cả đơn vị' }, ...filters.units.map((u) => ({ value: u.id, label: u.label }))]}
          value={unitId}
          onChange={(value) => { if (value) setUnitId(value); }}
          width={200}
        />
        <Selector
          label="Loại phép"
          size="sm"
          isLabelHidden
          options={[{ value: 'all', label: 'Tất cả loại phép' }, ...filters.leave_types.map((t) => ({ value: t.id, label: t.label }))]}
          value={typeId}
          onChange={(value) => { if (value) setTypeId(value); }}
          width={170}
        />
        {/* Dữ liệu hỗ trợ chỉ cần icon nhỏ; tên đầy đủ ở tooltip
            và aria-label. */}
        <IconButton
          variant="secondary"
          size="sm"
          label="Làm mới dữ liệu hỗ trợ"
          tooltip="Làm mới dữ liệu hỗ trợ"
          icon={<RefreshIcon width={16} height={16} />}
          isLoading={auxLoading}
          isDisabled={auxLoading || loading}
          onClick={refreshAux}
        />
      </div>
      <div className="nsdt-toolbar">
        <div style={{ width: 220 }}>
          <TextInput
            label="Tìm mã hoặc họ tên"
            size="sm"
            isLabelHidden
            value={search}
            placeholder="Tìm mã hoặc họ tên…"
            onChange={(value) => setSearch(value)}
          />
        </div>
        <HStack gap={1} vAlign="center">
          <Text>Số ngày nghỉ</Text>
          <Selector
            label="Phép so sánh số ngày nghỉ"
            size="sm"
            isLabelHidden
            options={[
              { value: '=', label: '=' },
              { value: '>=', label: '>=' },
              { value: '<=', label: '<=' },
            ]}
            value={daysCompare}
            onChange={(value) => { if (value) setDaysCompare(value); }}
            width={72}
          />
          <NumberInput
            label="Số ngày nghỉ"
            size="sm"
            isLabelHidden
            value={daysValue}
            onChange={(value) => setDaysValue(value)}
            placeholder="x"
            min={0}
            step={0.5}
            hasClear
            hasNumberSteppers
            width={118}
          />
        </HStack>
        <Button
          variant="primary"
          size="sm"
          label="Lọc dữ liệu"
          isDisabled={loading}
          onClick={loadData}
        />
      </div>
      </div>
      {filtersDirty ? (
        <Text type="supporting">
          Bộ lọc đã thay đổi, bấm Lọc dữ liệu để cập nhật. Bảng dưới vẫn là dữ liệu của bộ lọc trước.
        </Text>
      ) : null}
      {filterNotice ? (
        <Text type="supporting">{filterNotice}</Text>
      ) : null}
      {auxLoading && !filters.units.length && !filters.leave_types.length ? (
        <Text type="supporting">Đang nạp danh sách đơn vị/loại phép…</Text>
      ) : null}
      {cacheSavedAt && filtersSource ? (
        <Text type="supporting">
          {filtersSource === 'file'
            ? `Danh sách đơn vị/loại phép từ file cache lúc ${formatCacheTime(cacheSavedAt)}, bấm Làm mới dữ liệu hỗ trợ để cập nhật từ cơ sở dữ liệu.`
            : `Danh sách đơn vị/loại phép vừa tải từ cơ sở dữ liệu lúc ${formatCacheTime(cacheSavedAt)} và đã ghi file cache.`}
        </Text>
      ) : null}
      {auxError ? (
        <Text type="supporting">{auxError}</Text>
      ) : null}

      {missing.length ? (
        <Card padding={3}>
          <VStack gap={1}>
            <Heading level={4}>Chưa cấu hình kết nối MySQL</Heading>
            <Text type="supporting">
              {`Thiếu biến môi trường: ${missing.join(', ')}. Đặt các biến NSDT_HOST, NSDT_USER, NSDT_PORT, NSDT_PASS (NSDT_DB tùy chọn, mặc định nskl) rồi mở lại app.`}
            </Text>
          </VStack>
        </Card>
      ) : null}

      {error && !missing.length ? (
        <Card padding={3}>
          <VStack gap={1}>
            <Heading level={4}>Không tải được dữ liệu nghỉ phép</Heading>
            <Text type="supporting">{error}</Text>
          </VStack>
        </Card>
      ) : null}


      {!data && !loading && !error && !missing.length ? (
        <Card padding={3}>
          <VStack gap={1}>
            <Heading level={4}>Chưa tải dữ liệu</Heading>
            <Text type="supporting">
              Chọn tháng và bộ lọc rồi bấm Lọc dữ liệu để tải nhân viên có phép trong tháng.
            </Text>
          </VStack>
        </Card>
      ) : null}

      {data ? (
        <>
          <Text type="supporting">
            {`Tháng ${String(data.month).padStart(2, '0')}/${data.year}: ${employees.length} nhân viên ${search.trim() || daysValue !== null ? 'khớp bộ lọc' : 'có phép'}, tổng ${formatDays(shownTotalDays)} ngày nghỉ`}
            {daysValue !== null
              ? ` (lọc số ngày nghỉ ${daysCompare} ${formatDays(daysValue)})`
              : ''}
            {shownTotalsByType.length
              ? ` (${shownTotalsByType.map((t) => `${t.label}: ${formatDays(t.days)}`).join(' · ')})`
              : ''}
            .
          </Text>
          <Table
            data={employees}
            columns={columns}
            idKey="code"
            density="compact"
            hasHover
            plugins={{ expansion }}
            emptyState={
              <Text type="supporting">
                {search.trim() || daysValue !== null
                  ? 'Không có nhân viên khớp bộ lọc đang chọn.'
                  : `Tháng ${String(data.month).padStart(2, '0')}/${data.year} không có nhân viên nghỉ phép theo bộ lọc.`}
              </Text>
            }
          />
        </>
      ) : null}
    </VStack>
  );
}


// NSDT — Thêm/Sửa dữ liệu nghỉ phép: GIAI ĐOẠN UI, chưa bật ghi.
// Một nhân viên có nhiều row đợt nghỉ: form nhiều dòng, chọn row
// ở trang Kiểm tra để sửa đúng dòng đó, thêm dòng mới cho nhân
// viên đó. Dữ liệu đi kèm thật (tìm nhân viên chỉ đọc, loại phép
// từ dữ liệu phụ cache/DB). Nút Lưu chỉ báo chưa bật ghi; tuyệt
// đối không có lệnh ghi nào ở giai đoạn này.
function countWorkdaysExcludingSunday(startIso, endIso) {
  if (!startIso || !endIso || endIso < startIso) return 0;
  let count = 0;
  const d = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  while (d <= end) {
    if (d.getDay() !== 0) count += 1;
    d.setDate(d.getDate() + 1);
  }
  return count;
}

let leaveRowSeq = 0;
function newLeaveRow(partial = {}) {
  leaveRowSeq += 1;
  const { key: _ignoredKey, ...rest } = partial;
  return {
    key: `row-${leaveRowSeq}`,
    typeId: '',
    startDate: undefined,
    endDate: undefined,
    daysValue: null,
    daysEdited: false,
    reason: '',
    note: '',
    deductDate: undefined,
    deductPercent: null,
    isNew: false,
    ...rest,
  };
}

function LeaveAddPage({ seed }) {
  const toast = useToast();
  // Seed từ nút hành động ngữ cảnh ở header: "Thêm" mở form một
  // dòng trống; "Sửa" nạp mọi đợt của nhân viên trong tháng đang
  // xem thành các dòng, dòng được chọn ở trang Kiểm tra nổi bật.
  // Một nhân viên có nhiều row đợt nghỉ: sửa từng dòng, thêm
  // dòng mới cho nhân viên đó. Vẫn chỉ UI, chưa bật ghi dữ liệu.
  const isEdit = seed?.mode === 'edit' && Boolean(seed.employee);
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [employeeResults, setEmployeeResults] = useState([]);
  const [employee, setEmployee] = useState(isEdit ? seed.employee : null);
  const [employeeSearching, setEmployeeSearching] = useState(false);
  const [employeeError, setEmployeeError] = useState('');
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [auxLoading, setAuxLoading] = useState(false);
  const [auxError, setAuxError] = useState('');
  const [rows, setRows] = useState(() => {
    if (isEdit && seed.periods?.length) {
      return seed.periods.map((p) => newLeaveRow({
        typeId: p.type_id ?? '',
        startDate: p.start || undefined,
        endDate: p.end || undefined,
        daysValue: p.days ?? null,
        daysEdited: true,
        reason: p.reason ?? '',
        note: p.note ?? '',
      }));
    }
    return [newLeaveRow()];
  });
  // Dòng nổi bật: đặt trong effect dưới theo row được chọn ở
  // trang Kiểm tra (seed.selectedIndex).
  const [selectedKey, setSelectedKey] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const searchGenRef = useRef(0);
  const rowRefs = useRef(new Map());
  const didFocusSelectedRef = useRef(false);

  // Đánh dấu + cuộn tới dòng được chọn ở trang Kiểm tra.
  useEffect(() => {
    if (!isEdit || didFocusSelectedRef.current) return;
    const idx = Math.min(
      Math.max(seed.selectedIndex ?? 0, 0),
      rows.length - 1,
    );
    const row = rows[idx];
    if (!row) return;
    didFocusSelectedRef.current = true;
    setSelectedKey(row.key);
    requestAnimationFrame(() => {
      rowRefs.current.get(row.key)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
    // Chỉ chạy lần đầu khi mở form Sửa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Loại phép từ dữ liệu phụ cache/DB như trang kiểm tra, nạp
  // không modal; nút icon nhỏ làm mới nằm cạnh danh sách dòng
  // (button đi cùng thành phần liên quan là các ô Loại phép).
  const loadAux = async (refresh) => {
    setAuxLoading(true);
    try {
      const result = await invoke(
        refresh ? 'nsdt_aux_filters_refresh' : 'nsdt_aux_filters_load',
      );
      setLeaveTypes(result.leave_types ?? []);
      setAuxError(result.cache_error ?? '');
      if (refresh) {
        toast({ body: 'Đã làm mới dữ liệu hỗ trợ và ghi file cache.' });
      }
    } catch (e) {
      setAuxError(`Chưa tải được danh sách loại phép: ${String(e)}`);
    } finally {
      setAuxLoading(false);
    }
  };
  useEffect(() => {
    loadAux(false);
    // Chỉ nạp một lần khi vào trang.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tìm nhân viên chỉ đọc theo mã/họ tên, chờ gõ xong mới gọi.
  // Khi Sửa, nhân viên cố định nên không tìm.
  useEffect(() => {
    const q = employeeQuery.trim();
    if (!q || employee) {
      setEmployeeResults([]);
      return undefined;
    }
    const gen = searchGenRef.current + 1;
    searchGenRef.current = gen;
    const timer = setTimeout(async () => {
      setEmployeeSearching(true);
      setEmployeeError('');
      try {
        const rowsFound = await invoke('nsdt_employee_search', { query: q });
        if (searchGenRef.current === gen) setEmployeeResults(rowsFound ?? []);
      } catch (e) {
        if (searchGenRef.current === gen) {
          setEmployeeResults([]);
          setEmployeeError(`Chưa tìm được nhân viên: ${String(e)}`);
        }
      } finally {
        if (searchGenRef.current === gen) setEmployeeSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [employeeQuery, employee]);

  const updateRow = (key, patch) => {
    setRows((prev) => prev.map((r) => {
      if (r.key !== key) return r;
      const next = { ...r, ...patch };
      // Đổi khoảng ngày thì số ngày tự tính lại (loại Chủ nhật,
      // chưa trừ lễ), trừ khi user sửa tay số ngày sau đó.
      if (('startDate' in patch || 'endDate' in patch) && !patch.daysEdited) {
        next.daysEdited = false;
        const auto = countWorkdaysExcludingSunday(next.startDate, next.endDate);
        next.daysValue = auto > 0 ? auto : null;
      }
      return next;
    }));
  };

  const addRow = () => {
    const row = newLeaveRow({ isNew: true });
    setRows((prev) => [...prev, row]);
    setSelectedKey(row.key);
    requestAnimationFrame(() => {
      rowRefs.current.get(row.key)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    });
  };

  const duplicateRow = (row) => {
    const copy = newLeaveRow({ ...row, key: undefined, isNew: true });
    setRows((prev) => {
      const idx = prev.findIndex((r) => r.key === row.key);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedKey(copy.key);
  };

  const removeRow = (key) => {
    setRows((prev) => (prev.length <= 1
      ? prev
      : prev.filter((r) => r.key !== key)));
    if (selectedKey === key) setSelectedKey(null);
  };

  // Kiểm tra hợp lệ từng dòng + cảnh báo hai dòng chồng khoảng.
  const rowErrors = rows.map((r) => {
    const errs = [];
    if (!r.typeId) errs.push('Chưa chọn loại phép.');
    if (!r.startDate) errs.push('Chưa chọn từ ngày.');
    if (!r.endDate) errs.push('Chưa chọn đến ngày.');
    else if (r.startDate && r.endDate < r.startDate) {
      errs.push('Đến ngày phải từ ngày bắt đầu trở đi.');
    }
    if (r.daysValue === null || r.daysValue === undefined || r.daysValue <= 0) {
      errs.push('Số ngày nghỉ phải lớn hơn 0.');
    }
    if (!r.reason.trim()) errs.push('Lý do là bắt buộc.');
    if (r.deductPercent !== null && r.deductPercent !== undefined
      && (r.deductPercent < 0 || r.deductPercent > 100)) {
      errs.push('Trừ CC phải từ 0 đến 100%.');
    }
    return errs;
  });
  const overlapPairs = [];
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      const a = rows[i];
      const b = rows[j];
      if (a.startDate && a.endDate && b.startDate && b.endDate
        && a.startDate <= b.endDate && b.startDate <= a.endDate) {
        overlapPairs.push([i, j]);
      }
    }
  }
  const employeeErrorText = !employee ? 'Chưa chọn nhân viên.' : '';
  const hasErrors = Boolean(employeeErrorText)
    || rowErrors.some((errs) => errs.length);

  const totalDays = rows.reduce(
    (sum, r) => sum + (r.daysValue > 0 ? r.daysValue : 0),
    0,
  );
  const totalsByType = useMemo(() => {
    const map = new Map();
    for (const r of rows) {
      if (!r.typeId || !(r.daysValue > 0)) continue;
      const label = leaveTypes.find((t) => t.id === r.typeId)?.label ?? r.typeId;
      map.set(r.typeId, {
        label,
        days: (map.get(r.typeId)?.days ?? 0) + r.daysValue,
      });
    }
    return [...map.values()];
  }, [rows, leaveTypes]);
  // Số dòng ngày dự kiến tách khi ghi thật sau này: mỗi đợt
  // >= 1 ngày tách mỗi ngày làm việc một dòng, dưới 1 ngày một
  // dòng phân số (như hệ cũ).
  const previewDayRows = rows.reduce((sum, r) => {
    if (!(r.daysValue > 0)) return sum;
    return sum + (r.daysValue < 1
      ? 1
      : countWorkdaysExcludingSunday(r.startDate, r.endDate));
  }, 0);

  const onSave = () => {
    setSubmitted(true);
    if (hasErrors) {
      toast({ body: 'Form còn thiếu hoặc chưa hợp lệ, xem báo tại từng dòng.' });
      return;
    }
    // Giai đoạn UI: chưa bật ghi, không gọi lệnh ghi nào.
    toast({ body: 'Chưa bật ghi dữ liệu — đang chờ duyệt giao diện.' });
  };

  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={1}>
          {isEdit ? 'Sửa dữ liệu nghỉ phép' : 'Thêm dữ liệu nghỉ phép'}
        </Heading>
        <Text type="supporting">
          {isEdit
            ? `Các đợt nghỉ của ${seed.employee.code} — ${seed.employee.name} (${seed.employee.unit || '—'}) trong tháng đang xem, mỗi đợt một dòng. Dòng được chọn ở trang Kiểm tra được đánh dấu nổi bật; thêm dòng mới cho nhân viên này bằng nút Thêm dòng. Giai đoạn này chỉ dựng giao diện, chưa bật ghi dữ liệu.`
            : 'Nhập các đợt nghỉ cho một nhân viên, mỗi đợt một dòng, thêm dòng tùy ý. Giai đoạn này chỉ dựng giao diện, chưa bật ghi dữ liệu.'}
        </Text>
      </VStack>

      <Card padding={3}>
        <VStack gap={2}>
          <Heading level={4}>Nhân viên</Heading>
          {isEdit ? (
            <Text>
              {`${employee.code} — ${employee.name} · Đơn vị: ${employee.unit || '—'}`}
            </Text>
          ) : (
            <VStack gap={1}>
              <div style={{ width: 420, maxWidth: '100%' }}>
                <TextInput
                  label="Nhân viên (tìm theo mã hoặc họ tên) *"
                  value={employee ? `${employee.code} — ${employee.name}` : employeeQuery}
                  placeholder="Gõ mã hoặc họ tên nhân viên…"
                  status={submitted && employeeErrorText
                    ? { type: 'error', message: employeeErrorText }
                    : undefined}
                  hasClear={Boolean(employee || employeeQuery)}
                  onChange={(value) => {
                    setEmployee(null);
                    setEmployeeQuery(value);
                  }}
                />
              </div>
              {employee ? (
                <Text type="supporting">
                  {`Họ tên: ${employee.name} · Đơn vị: ${employee.unit || '—'}`}
                </Text>
              ) : null}
              {employeeSearching ? (
                <Text type="supporting">Đang tìm nhân viên…</Text>
              ) : null}
              {employeeError ? <Text type="supporting">{employeeError}</Text> : null}
              {!employee && employeeResults.length ? (
                <VStack gap={1}>
                  {employeeResults.map((row) => (
                    <HStack key={row.code} gap={2} vAlign="center">
                      <Button
                        variant="secondary"
                        size="sm"
                        label={`${row.code} — ${row.name}`}
                        onClick={() => {
                          setEmployee(row);
                          setEmployeeResults([]);
                        }}
                      />
                      <Text type="supporting">{row.unit}</Text>
                    </HStack>
                  ))}
                </VStack>
              ) : null}
              {!employee && employeeQuery.trim() && !employeeSearching
                && !employeeResults.length && !employeeError ? (
                  <Text type="supporting">Không thấy nhân viên khớp từ khóa.</Text>
                ) : null}
            </VStack>
          )}
        </VStack>
      </Card>

      <Card padding={3}>
        <VStack gap={3}>
          <div className="nsdt-toolbar">
            <Heading level={4}>Các dòng đợt nghỉ</Heading>
            <IconButton
              variant="secondary"
              size="sm"
              label="Làm mới dữ liệu hỗ trợ"
              tooltip="Làm mới dữ liệu hỗ trợ (loại phép)"
              icon={<RefreshIcon width={16} height={16} />}
              isLoading={auxLoading}
              isDisabled={auxLoading}
              onClick={() => loadAux(true)}
            />
            <Text type="supporting">
              {`${rows.length} dòng · tổng ${formatDays(totalDays)} ngày`}
            </Text>
          </div>
          {auxError ? <Text type="supporting">{auxError}</Text> : null}
          <Text type="supporting">
            Số ngày tự tính xem trước theo ngày làm việc, đã loại Chủ nhật,
            chưa trừ ngày lễ vì chưa nối calendar ở bước giao diện này.
            Sửa tay được như hệ cũ.
          </Text>

          {rows.map((row, idx) => {
            const isSelected = selectedKey === row.key;
            return (
              <div
                key={row.key}
                ref={(el) => {
                  if (el) rowRefs.current.set(row.key, el);
                  else rowRefs.current.delete(row.key);
                }}
                className={isSelected
                  ? 'nsdt-leave-row nsdt-leave-row--selected'
                  : 'nsdt-leave-row'}
                onClick={() => setSelectedKey(row.key)}
              >
                <VStack gap={2}>
                  <div className="nsdt-toolbar">
                    <Text>{`Dòng ${idx + 1}`}</Text>
                    {isSelected ? (
                      <span className="nsdt-leave-row-badge nsdt-leave-row-badge--selected">
                        Dòng đang chọn
                      </span>
                    ) : null}
                    {row.isNew ? (
                      <span className="nsdt-leave-row-badge nsdt-leave-row-badge--new">
                        Dòng mới
                      </span>
                    ) : null}
                    <span style={{ flex: 1 }} />
                    <IconButton
                      variant="secondary"
                      size="sm"
                      label={`Nhân bản dòng ${idx + 1}`}
                      tooltip="Nhân bản dòng"
                      icon={<CopyIcon width={16} height={16} />}
                      onClick={(e) => {
                        e?.stopPropagation?.();
                        duplicateRow(row);
                      }}
                    />
                    <IconButton
                      variant="secondary"
                      size="sm"
                      label={`Xóa dòng ${idx + 1}`}
                      tooltip="Xóa dòng"
                      icon={<TrashIcon width={16} height={16} />}
                      isDisabled={rows.length <= 1}
                      onClick={(e) => {
                        e?.stopPropagation?.();
                        removeRow(row.key);
                      }}
                    />
                  </div>

                  <div className="nsdt-form-row">
                    <Selector
                      label="Loại phép *"
                      options={leaveTypes.map((t) => ({ value: t.id, label: t.label }))}
                      value={row.typeId || undefined}
                      placeholder="Chọn loại phép"
                      onChange={(value) => {
                        if (value) updateRow(row.key, { typeId: value });
                      }}
                      width={180}
                    />
                    <DateInput
                      label="Từ ngày *"
                      value={row.startDate}
                      format="system_date"
                      hasClear
                      onChange={(value) => updateRow(row.key, { startDate: value })}
                      width={190}
                    />
                    <DateInput
                      label="Đến ngày *"
                      value={row.endDate}
                      format="system_date"
                      hasClear
                      onChange={(value) => updateRow(row.key, { endDate: value })}
                      width={190}
                    />
                    <NumberInput
                      label="Số ngày nghỉ *"
                      value={row.daysValue}
                      onChange={(value) => updateRow(row.key, {
                        daysValue: value,
                        daysEdited: true,
                      })}
                      placeholder="0"
                      min={0}
                      step={0.5}
                      hasClear
                      hasNumberSteppers
                      width={150}
                    />
                  </div>

                  <div className="nsdt-form-row">
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <TextInput
                        label="Lý do *"
                        value={row.reason}
                        placeholder="Lý do nghỉ phép"
                        onChange={(value) => updateRow(row.key, { reason: value })}
                      />
                    </div>
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <TextInput
                        label="Ghi chú"
                        value={row.note}
                        placeholder="Ghi chú (không bắt buộc)"
                        onChange={(value) => updateRow(row.key, { note: value })}
                      />
                    </div>
                  </div>

                  <div className="nsdt-form-row">
                    <DateInput
                      label="Ngày trừ chuyên cần"
                      value={row.deductDate}
                      format="system_date"
                      hasClear
                      onChange={(value) => updateRow(row.key, { deductDate: value })}
                      width={210}
                    />
                    <NumberInput
                      label="Trừ CC %"
                      value={row.deductPercent}
                      onChange={(value) => updateRow(row.key, { deductPercent: value })}
                      placeholder="0"
                      min={0}
                      max={100}
                      step={1}
                      hasClear
                      hasNumberSteppers
                      width={140}
                    />
                  </div>

                  {submitted && rowErrors[idx].length ? (
                    <Text type="supporting">
                      {`Dòng ${idx + 1}: ${rowErrors[idx].join(' ')}`}
                    </Text>
                  ) : null}
                </VStack>
              </div>
            );
          })}

          {overlapPairs.length ? (
            <Text type="supporting">
              {`Cảnh báo: ${overlapPairs
                .map(([i, j]) => `dòng ${i + 1} chồng khoảng ngày với dòng ${j + 1}`)
                .join('; ')}.`}
            </Text>
          ) : null}

          <HStack gap={2} vAlign="center">
            <Button
              variant="secondary"
              label="Thêm dòng"
              icon={<PlusIcon width={16} height={16} />}
              onClick={addRow}
            />
            <Text type="supporting">
              Thêm một đợt nghỉ nữa cho nhân viên này.
            </Text>
          </HStack>
        </VStack>
      </Card>

      <Card padding={3}>
        <VStack gap={2}>
          <Heading level={4}>Xem trước tổng</Heading>
          <Text type="supporting">
            {employee
              ? `Nhân viên: ${employee.code} — ${employee.name} (${employee.unit || '—'})`
              : 'Nhân viên: chưa chọn'}
          </Text>
          <Text type="supporting">
            {`${rows.length} dòng đợt nghỉ · tổng ${formatDays(totalDays)} ngày${
              totalsByType.length
                ? ` (${totalsByType.map((t) => `${t.label}: ${formatDays(t.days)}`).join(' · ')})`
                : ''
            } · số dòng ngày dự kiến tách: ${previewDayRows} (chưa trừ ngày lễ).`}
          </Text>
          <HStack gap={2} vAlign="center">
            <Button variant="primary" label="Lưu dữ liệu" onClick={onSave} />
            <Text type="supporting">
              Chưa bật ghi dữ liệu — đang chờ duyệt giao diện.
            </Text>
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}

// Chế độ giao diện dùng chung cho trang Cài đặt và bảng lệnh.
// Giá trị khớp ThemeMode của Astryx: 'system' | 'light' | 'dark'.
const THEME_OPTIONS = [
  { value: 'system', label: 'Theo hệ thống' },
  { value: 'light', label: 'Sáng' },
  { value: 'dark', label: 'Tối' },
];


// NSDT — đặt biến môi trường trong Cài đặt, bảo vệ TẠM THỜI bằng
// dialog đăng nhập (kiểm tra ở backend Rust); khi app chính thức
// hoàn chỉnh sẽ thay bằng cơ chế xác thực thật. Lưu vào phạm vi
// USER (HKCU\Environment) và áp dụng ngay cho tiến trình app.
const ENV_FIELDS = [
  { key: 'host', name: 'NSDT_HOST', placeholder: 'VD: 192.168.1.10 hoặc tên máy chủ MySQL' },
  { key: 'user', name: 'NSDT_USER', placeholder: 'Tên đăng nhập MySQL' },
  { key: 'port', name: 'NSDT_PORT', placeholder: 'VD: 3306' },
  { key: 'pass', name: 'NSDT_PASS', placeholder: 'Mật khẩu MySQL', isPassword: true },
  { key: 'db', name: 'NSDT_DB', placeholder: 'Để trống dùng mặc định nskl' },
];
const EMPTY_ENV = { host: '', user: '', port: '', pass: '', db: '' };

function EnvSettingsCard() {
  const toast = useToast();
  const [token, setToken] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginError, setLoginError] = useState('');
  const [values, setValues] = useState(EMPTY_ENV);
  const [loaded, setLoaded] = useState(EMPTY_ENV);
  const [showPass, setShowPass] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const tokenRef = useRef('');

  const lock = () => {
    if (tokenRef.current) {
      invoke('nsdt_env_lock', { token: tokenRef.current }).catch(() => {});
    }
    tokenRef.current = '';
    setToken('');
    setValues(EMPTY_ENV);
    setLoaded(EMPTY_ENV);
    setShowPass(false);
    setLoginPass('');
  };

  // Rời trang Cài đặt (component bị gỡ) thì khóa lại và xóa giá
  // trị khỏi state.
  useEffect(() => () => {
    if (tokenRef.current) {
      invoke('nsdt_env_lock', { token: tokenRef.current }).catch(() => {});
    }
  }, []);

  const submitLogin = async () => {
    setLoginError('');
    try {
      const issued = await invoke('nsdt_env_unlock', {
        username,
        password: loginPass,
      });
      const current = await invoke('nsdt_env_get', { token: issued });
      tokenRef.current = issued;
      setToken(issued);
      setValues(current);
      setLoaded(current);
      setLoginOpen(false);
      setLoginPass('');
    } catch (e) {
      setLoginError(String(e));
    }
  };

  const doSave = async () => {
    setSaving(true);
    try {
      const result = await invoke('nsdt_env_save', { token, values });
      setLoaded(values);
      setConfirmDelete(null);
      // Backend đã xóa file cache đơn vị/loại phép cạnh exe để
      // lần nạp phụ tiếp theo lấy từ DB mới.
      toast({
        body: result?.cache_warning
          ? `Đã lưu biến môi trường NSDT và áp dụng ngay. ${result.cache_warning}`
          : 'Đã lưu biến môi trường NSDT và áp dụng ngay. File cache đơn vị/loại phép đã xóa.',
      });
    } catch (e) {
      toast({ body: `Không lưu được: ${String(e)}` });
    } finally {
      setSaving(false);
    }
  };

  const requestSave = () => {
    const port = values.port.trim();
    if (port && !/^\d+$/.test(port)) {
      toast({ body: 'NSDT_PORT phải là số cổng từ 1 đến 65535.' });
      return;
    }
    const removed = ENV_FIELDS
      .filter((f) => loaded[f.key] && !values[f.key])
      .map((f) => f.name);
    if (removed.length) {
      setConfirmDelete(removed);
    } else {
      doSave();
    }
  };

  return (
    <Card padding={3}>
      <VStack gap={2}>
        <VStack gap={1}>
          <Heading level={4}>Biến môi trường NSDT</Heading>
          <Text type="supporting">
            Kết nối MySQL của NSDT: NSDT_HOST, NSDT_USER, NSDT_PORT,
            NSDT_PASS, NSDT_DB. Lưu ở phạm vi USER của Windows và áp
            dụng ngay cho app.
          </Text>
          <Text type="supporting">Bảo vệ tạm thời bằng đăng nhập quản trị.</Text>
        </VStack>

        {!token ? (
          <HStack gap={2}>
            <Button
              variant="primary"
              label="Mở khóa"
              onClick={() => {
                setLoginError('');
                setLoginOpen(true);
              }}
            />
          </HStack>
        ) : (
          <VStack gap={2}>
            {ENV_FIELDS.map((field) => (
              <HStack key={field.key} gap={2} align="end">
                <div style={{ flex: 1 }}>
                  <TextInput
                    label={field.name}
                    type={field.isPassword && !showPass ? 'password' : 'text'}
                    value={values[field.key]}
                    placeholder={field.placeholder}
                    autoComplete="off"
                    onChange={(value) =>
                      setValues((prev) => ({ ...prev, [field.key]: value }))}
                  />
                </div>
                {field.isPassword ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    label={showPass ? 'Ẩn' : 'Hiện'}
                    onClick={() => setShowPass((v) => !v)}
                  />
                ) : null}
              </HStack>
            ))}
            <Text type="supporting">
              Trường để trống nghĩa là xóa biến đó khỏi phạm vi USER.
            </Text>
            <HStack gap={2}>
              <Button
                variant="primary"
                label={saving ? 'Đang lưu…' : 'Lưu'}
                isDisabled={saving}
                onClick={requestSave}
              />
              <Button
                variant="secondary"
                label="Hủy thay đổi"
                isDisabled={saving}
                onClick={() => setValues(loaded)}
              />
              <Button variant="secondary" label="Khóa lại" onClick={lock} />
            </HStack>
          </VStack>
        )}
      </VStack>

      <Dialog
        isOpen={loginOpen}
        onOpenChange={(open) => {
          if (!open) {
            setLoginOpen(false);
            setLoginPass('');
            setLoginError('');
          }
        }}
        width={360}
        padding={4}
      >
        <VStack gap={3}>
          <VStack gap={1}>
            <Heading level={4}>Đăng nhập quản trị</Heading>
            <Text type="supporting">
              Bảo vệ tạm thời cho phần đặt biến môi trường NSDT.
            </Text>
          </VStack>
          <TextInput
            label="Tên đăng nhập"
            value={username}
            placeholder="Tên đăng nhập"
            autoComplete="off"
            hasAutoFocus
            onChange={(value) => setUsername(value)}
            onEnter={submitLogin}
          />
          <TextInput
            label="Mật khẩu"
            type="password"
            value={loginPass}
            placeholder="Mật khẩu"
            autoComplete="off"
            status={loginError ? { type: 'error', message: loginError } : undefined}
            onChange={(value) => setLoginPass(value)}
            onEnter={submitLogin}
          />
          <HStack gap={2}>
            <Button variant="primary" label="Đăng nhập" onClick={submitLogin} />
            <Button
              variant="secondary"
              label="Hủy"
              onClick={() => {
                setLoginOpen(false);
                setLoginPass('');
                setLoginError('');
              }}
            />
          </HStack>
        </VStack>
      </Dialog>

      <Dialog
        isOpen={Boolean(confirmDelete)}
        onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}
        width={380}
        padding={4}
      >
        <VStack gap={3}>
          <VStack gap={1}>
            <Heading level={4}>Xóa biến môi trường?</Heading>
            <Text type="supporting">
              {`Các biến sau đang có giá trị và sẽ bị xóa khỏi phạm vi USER: ${(confirmDelete ?? []).join(', ')}.`}
            </Text>
          </VStack>
          <HStack gap={2}>
            <Button variant="primary" label="Lưu và xóa" onClick={doSave} />
            <Button
              variant="secondary"
              label="Quay lại"
              onClick={() => setConfirmDelete(null)}
            />
          </HStack>
        </VStack>
      </Dialog>
    </Card>
  );
}

function SettingsPage({ themeMode, setThemeMode }) {
  return (
    <VStack gap={3}>
      <VStack gap={1}>
        <Heading level={1}>Cài đặt</Heading>
        <Text type="supporting">Trang mẫu với cài đặt giao diện thật.</Text>
      </VStack>
      <Card padding={3}>
        <VStack gap={2}>
          <VStack gap={1}>
            <Heading level={4}>Giao diện</Heading>
            <Text type="supporting">
              Theme neutral của Astryx. Lựa chọn được lưu lại, mở app sau vẫn giữ nguyên.
            </Text>
          </VStack>
          <Selector
            label="Chế độ giao diện"
            options={THEME_OPTIONS}
            value={themeMode}
            onChange={(value) => { if (value) setThemeMode(value); }}
            width={240}
          />
        </VStack>
      </Card>
      <EnvSettingsCard />
    </VStack>
  );
}

export default function App({ themeMode, setThemeMode }) {
  const [page, setPage] = useState('overview');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
  // Ngữ cảnh nút Thêm/Sửa ở header: row đợt nghỉ được chọn ở
  // trang Kiểm tra Nghỉ Phép (null = nút "Thêm" form trống) gồm
  // nhân viên + mọi đợt trong tháng + vị trí row được chọn, và
  // seed điền sẵn cho form nhiều dòng Thêm/Sửa.
  const [leaveEditContext, setLeaveEditContext] = useState(null);
  const [leaveFormSeed, setLeaveFormSeed] = useState({
    mode: 'add',
    employee: null,
    periods: [],
    selectedIndex: 0,
    nonce: 0,
  });
  const toast = useToast();

  // Điều hướng tập trung: rời trang kiểm tra thì ngữ cảnh Sửa
  // trở về Thêm. Form Thêm/Sửa chỉ vào bằng nút header cạnh
  // tiêu đề app (không sidebar, không Command Palette).
  const goPage = (id) => {
    if (id !== 'leave-check') setLeaveEditContext(null);
    if (id === 'leave-add') {
      setLeaveFormSeed((seed) => ({
        mode: 'add',
        employee: null,
        periods: [],
        selectedIndex: 0,
        nonce: seed.nonce + 1,
      }));
    }
    setPage(id);
  };

  // Nút hành động ngữ cảnh khai báo trong PAGES (contextAction):
  // hiện ở header phía trái, ngay sau tiêu đề app, một line canh
  // đúng center dọc. Thêm nền xanh lá, Sửa nền cam (nsdt.css).
  const currentContextAction = PAGES.find((p) => p.id === page)?.contextAction;
  // Trang con ẩn khỏi điều hướng thắp sáng mục cha trong
  // sidebar/menu để biết đang thuộc mục chính nào.
  const selectedNavPage = PAGES.find((p) => p.id === page)?.parentPage ?? page;
  const isEditContext = Boolean(leaveEditContext);
  const onContextAction = () => {
    if (!currentContextAction) return;
    setLeaveFormSeed((seed) => ({
      mode: isEditContext ? 'edit' : 'add',
      employee: isEditContext ? leaveEditContext.employee : null,
      periods: isEditContext ? leaveEditContext.periods : [],
      selectedIndex: isEditContext ? leaveEditContext.selectedIndex : 0,
      nonce: seed.nonce + 1,
    }));
    setLeaveEditContext(null);
    setPage(currentContextAction.targetPage);
  };

  // Xử lý hành động của mục menu trên, khai báo trong TOP_MENUS.
  const handleMenuAction = (action) => {
    if (!action) return;
    if (action.type === 'page') {
      goPage(action.page);
    } else if (action.type === 'demo-logout') {
      toast({ body: 'Đăng xuất (demo): mẫu chưa có đăng nhập thật.' });
    }
  };

  // Render một menu trên từ cấu hình TOP_MENUS; menu tắt
  // (enabled: false) không hiển thị.
  const renderTopMenu = (menu) => {
    if (!menu.enabled) return null;
    if (menu.type === 'pages') {
      return (
        <DropdownMenu
          key={menu.id}
          button={{ label: menu.label, variant: 'ghost' }}
          alignment="start"
        >
          <DropdownMenuRadioGroup
            label={menu.label}
            value={selectedNavPage}
            onChange={(value) => goPage(value)}
          >
            {PAGES.filter((p) => p.inNav !== false).map((p) => {
              const Icon = p.icon;
              return (
                <DropdownMenuRadioItem
                  key={p.id}
                  value={p.id}
                  label={p.label}
                  icon={<Icon width={16} height={16} />}
                />
              );
            })}
          </DropdownMenuRadioGroup>
        </DropdownMenu>
      );
    }
    if (menu.type === 'account') {
      return (
        <DropdownMenu
          key={menu.id}
          button={{ label: menu.label, variant: 'ghost' }}
          alignment="end"
          menuWidth={240}
          header={(
            <VStack gap={0}>
              <Text weight="bold">{menu.user.name}</Text>
              <Text type="supporting">{menu.user.email}</Text>
              <Text type="supporting">{`Vai trò: ${menu.user.role}`}</Text>
            </VStack>
          )}
        >
          {menu.items.flatMap((item) => {
            const Icon = item.icon;
            const rows = [];
            if (item.dividerBefore) {
              rows.push(<DropdownMenuDivider key={`${item.id}-divider`} />);
            }
            rows.push(
              <DropdownMenuItem
                key={item.id}
                label={item.label}
                variant={item.variant}
                icon={Icon ? <Icon width={16} height={16} /> : undefined}
                onClick={() => handleMenuAction(item.action)}
              />,
            );
            return rows;
          })}
        </DropdownMenu>
      );
    }
    return null;
  };

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const searchSource = useMemo(
    () => createStaticSource(
      [
        // Trang con inNav: false không có lệnh Command Palette:
        // đường vào duy nhất là nút Thêm/Sửa ở header.
        ...PAGES.filter((p) => p.inNav !== false).map((p) => ({
          id: p.id,
          label: p.label,
          auxiliaryData: { group: p.group, keywords: p.keywords },
        })),
        ...THEME_OPTIONS.map((o) => ({
          id: `theme-${o.value}`,
          label: `Giao diện: ${o.label}`,
          auxiliaryData: {
            group: 'Giao diện',
            keywords: ['giao dien', 'theme', 'dark', 'light', 'sang', 'toi', 'che do'],
          },
        })),
      ],
      { keywords: (item) => item.auxiliaryData?.keywords ?? [] },
    ),
    [],
  );

  const topNav = (
    <TopNav
      heading={<TopNavHeading heading="Tauri Astryx ShellNav" subheading="Mẫu Shell Nav" />}
      startContent={(
        <HStack gap={2} vAlign="center">
          {TOP_MENUS.filter((m) => m.placement === 'start').map(renderTopMenu)}
          {currentContextAction ? (
            <Button
              variant="primary"
              className={isEditContext
                ? 'nsdt-context-action nsdt-context-action--edit'
                : 'nsdt-context-action nsdt-context-action--add'}
              label={isEditContext
                ? currentContextAction.editLabel
                : currentContextAction.addLabel}
              icon={isEditContext
                ? <EditIcon width={16} height={16} />
                : <PlusIcon width={16} height={16} />}
              onClick={onContextAction}
            />
          ) : null}
        </HStack>
      )}
      endContent={(
        <HStack gap={2} vAlign="center">
          <div style={{ width: 320 }} onClick={() => setPaletteOpen(true)}>
            <TextInput
              label="Tìm kiếm hoặc lệnh"
              isLabelHidden
              isReadOnly
              value=""
              placeholder="Tìm kiếm hoặc lệnh (Ctrl+K)"
              onChange={() => {}}
            />
          </div>
          {TOP_MENUS.filter((m) => m.placement === 'end').map(renderTopMenu)}
        </HStack>
      )}
    />
  );

  // Sidebar dạng tree folder như template Shell Nav: khi mở rộng,
  // nhóm là mục cha mở/thu gọn được, trang là mục con thụt cấp kèm
  // đường nối cấp bậc (TreeList variant lineGuides). Khi thu gọn,
  // chuyển sang rail icon-only bằng SideNavItem có icon — TreeList
  // không biết trạng thái thu gọn nên để nguyên sẽ bóp vỡ nhãn.
  // Không thêm mục nào: cây chỉ gồm đúng các trang đang có trong
  // điều hướng; trang con ẩn Thêm/Sửa vẫn sáng mục Kiểm tra.
  const navPages = PAGES.filter((p) => p.inNav !== false);
  const groups = [...new Set(navPages.map((p) => p.group))];
  const treeItems = groups.map((group) => ({
    id: `group-${group}`,
    label: group,
    startContent: <FolderIcon width={16} height={16} />,
    // Nhóm chứa trang hiện tại luôn mở; các nhóm khác mở sẵn để
    // thấy toàn bộ menu, user tự thu gọn khi muốn.
    isExpanded: true,
    children: navPages
      .filter((p) => p.group === group)
      .map((p) => {
        const PageIcon = p.icon;
        return {
          id: p.id,
          label: p.label,
          startContent: <PageIcon width={16} height={16} />,
          isSelected: selectedNavPage === p.id,
          onClick: () => goPage(p.id),
        };
      }),
  }));
  const sideNav = (
    <SideNav
      resizable
      collapsible={{ isCollapsed: navCollapsed, onCollapsedChange: setNavCollapsed }}
      footer={navCollapsed ? null : <Text type="supporting">Tauri v2 + Astryx 0.7.36</Text>}
    >
      {navCollapsed
        ? navPages.map((p) => (
            <SideNavItem
              key={p.id}
              label={p.label}
              icon={p.icon}
              isSelected={selectedNavPage === p.id}
              onClick={() => goPage(p.id)}
            />
          ))
        : (
            <TreeList
              aria-label="Điều hướng chính"
              density="compact"
              variant="lineGuides"
              items={treeItems}
            />
          )}
    </SideNav>
  );

  return (
    <>
      {/* Bo cong vùng content khá to: đệm nền 12px (contentPadding
          3) cộng thêm 12px trái/trên qua wrapper dùng chung, tổng
          trái/trên 24px, phải/dưới 12px — cụm nội dung lùi khỏi
          đường bo, vẫn giữ mật độ hiển thị. */}
      <AppShell topNav={topNav} sideNav={sideNav} contentPadding={3}>
        <div style={{ paddingLeft: 12, paddingTop: 12 }}>
        {page === 'overview' && <OverviewPage go={goPage} openPalette={() => setPaletteOpen(true)} />}
        {page === 'system' && <SystemPage />}
        {page === 'notes' && <NotesPage />}
        {page === 'settings' && <SettingsPage themeMode={themeMode} setThemeMode={setThemeMode} />}
        {page === 'leave-check' && (
          <LeaveCheckPage onEditContextChange={setLeaveEditContext} />
        )}
        {page === 'leave-add' && (
          <LeaveAddPage key={leaveFormSeed.nonce} seed={leaveFormSeed} />
        )}
        </div>
      </AppShell>
      <CommandPalette
        isOpen={paletteOpen}
        onOpenChange={setPaletteOpen}
        searchSource={searchSource}
        label="Bảng lệnh"
        emptySearchText="Không có kết quả"
        emptyBootstrapText="Nhập để tìm trang"
        onValueChange={(id) => {
          if (id.startsWith('theme-')) {
            setThemeMode(id.slice('theme-'.length));
          } else {
            goPage(id);
          }
          setPaletteOpen(false);
        }}
        renderItem={(item) => (
          <HStack gap={2}>
            <Text>{item.label}</Text>
            <Text type="supporting">{item.auxiliaryData?.group}</Text>
          </HStack>
        )}
      />
    </>
  );
}
