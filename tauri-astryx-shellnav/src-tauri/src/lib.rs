use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

use chrono::{Datelike, Local};
use mysql::prelude::*;
use mysql::{Conn, OptsBuilder};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

// ---------------------------------------------------------------------------
// NSDT — kết nối MySQL qua biến môi trường.
// NSDT_HOST / NSDT_USER / NSDT_PORT / NSDT_PASS bắt buộc,
// NSDT_DB tùy chọn (mặc định "nskl" như hệ cũ).
// Mật khẩu chỉ tồn tại ở backend: không gửi xuống frontend, không log.
// ---------------------------------------------------------------------------

struct DbConfig {
    host: String,
    user: String,
    port: u16,
    pass: String,
    database: String,
}

fn read_config() -> Result<DbConfig, Vec<String>> {
    let mut missing = Vec::new();
    let mut get = |name: &str| -> String {
        // Uu tien bien cua tien trinh; thieu thi doc noi luu ben
        // (Windows: registry USER; macOS: khoi NSDT trong ~/.zprofile)
        // de app mo tu Finder van co bien.
        let v = std::env::var(name).unwrap_or_else(|_| read_user_env(name));
        if v.trim().is_empty() {
            missing.push(name.to_string());
            String::new()
        } else {
            v.trim().to_string()
        }
    };
    let host = get("NSDT_HOST");
    let user = get("NSDT_USER");
    let port_raw = get("NSDT_PORT");
    let pass = get("NSDT_PASS");
    let database = std::env::var("NSDT_DB")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .or_else(|| Some(read_user_env("NSDT_DB")))
        .filter(|v| !v.trim().is_empty())
        .map(|v| v.trim().to_string())
        .unwrap_or_else(|| "nskl".to_string());
    let port = port_raw.parse::<u16>().unwrap_or(0);
    if port == 0 && !port_raw.is_empty() {
        missing.push("NSDT_PORT (không phải số cổng hợp lệ)".to_string());
    }
    if missing.is_empty() {
        Ok(DbConfig { host, user, port, pass, database })
    } else {
        Err(missing)
    }
}

fn connect(cfg: &DbConfig) -> Result<Conn, String> {
    let opts = OptsBuilder::new()
        .ip_or_hostname(Some(cfg.host.clone()))
        .tcp_port(cfg.port)
        .user(Some(cfg.user.clone()))
        .pass(Some(cfg.pass.clone()))
        .db_name(Some(cfg.database.clone()))
        .tcp_connect_timeout(Some(std::time::Duration::from_secs(10)))
        .init(vec!["SET NAMES utf8".to_string()]);
    Conn::new(opts).map_err(|e| sanitize_error(&e.to_string(), cfg))
}

// Làm sạch thông báo lỗi: không để lộ mật khẩu/user trong chuỗi lỗi
// trả xuống giao diện.
fn sanitize_error(msg: &str, cfg: &DbConfig) -> String {
    let mut out = msg.to_string();
    if !cfg.pass.is_empty() {
        out = out.replace(&cfg.pass, "***");
    }
    if !cfg.user.is_empty() {
        out = out.replace(&cfg.user, "***");
    }
    out
}

#[derive(Serialize)]
struct DbStatus {
    missing: Vec<String>,
    host: Option<String>,
    port: Option<u16>,
    database: String,
    connected: bool,
    error: Option<String>,
}

fn db_status_blocking() -> DbStatus {
    match read_config() {
        Err(missing) => DbStatus {
            missing,
            host: None,
            port: None,
            database: std::env::var("NSDT_DB")
                .ok()
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "nskl".to_string()),
            connected: false,
            error: None,
        },
        Ok(cfg) => {
            let (connected, error) = match connect(&cfg) {
                Ok(mut conn) => match conn.query_first::<i64, _>("SELECT 1") {
                    Ok(_) => (true, None),
                    Err(e) => (false, Some(sanitize_error(&e.to_string(), &cfg))),
                },
                Err(e) => (false, Some(e)),
            };
            DbStatus {
                missing: Vec::new(),
                host: Some(cfg.host.clone()),
                port: Some(cfg.port),
                database: cfg.database.clone(),
                connected,
                error,
            }
        }
    }
}

#[tauri::command]
async fn nsdt_db_status() -> DbStatus {
    tauri::async_runtime::spawn_blocking(db_status_blocking)
        .await
        .unwrap_or(DbStatus {
            missing: Vec::new(),
            host: None,
            port: None,
            database: "nskl".to_string(),
            connected: false,
            error: Some("Không kiểm tra được trạng thái kết nối.".to_string()),
        })
}

#[derive(Serialize, Deserialize, Clone)]
struct FilterItem {
    id: String,
    label: String,
}

#[derive(Serialize, Clone)]
struct LeaveFilters {
    units: Vec<FilterItem>,
    leave_types: Vec<FilterItem>,
}

fn leave_filters_from_db() -> Result<LeaveFilters, String> {
    let cfg = read_config()
        .map_err(|m| format!("Thiếu biến môi trường: {}", m.join(", ")))?;
    let mut conn = connect(&cfg)?;
    let units: Vec<(String, String)> = conn
        .query("SELECT CAST(id_donvi AS CHAR), donvi FROM ns_donvi ORDER BY id_donvi")
        .map_err(|e| sanitize_error(&e.to_string(), &cfg))?;
    let leave_types: Vec<(String, String)> = conn
        .query("SELECT CAST(id_phepnam AS CHAR), phepnam FROM ns_phepnam ORDER BY id_phepnam")
        .map_err(|e| sanitize_error(&e.to_string(), &cfg))?;
    Ok(LeaveFilters {
        units: units.into_iter().map(|(id, label)| FilterItem { id, label }).collect(),
        leave_types: leave_types
            .into_iter()
            .map(|(id, label)| FilterItem { id, label })
            .collect(),
    })
}

// ---------------------------------------------------------------------------
// Cache dữ liệu phụ (đơn vị + loại phép) trong file JSON bên ngoài
// app, cùng thư mục với file exe: nsdt-aux-cache.json. Chỉ cache
// dữ liệu phụ ít thay đổi, KHÔNG cache dữ liệu nghỉ phép nhân viên.
// Vào trang: có file thì đọc file hiện ngay; chưa có file thì truy
// vấn DB, ghi file rồi trả về. Nút "Làm mới dữ liệu hỗ trợ" và nút
// "Lọc dữ liệu" luôn truy vấn DB và ghi đè file. Lưu biến môi
// trường NSDT thì xóa file để tránh dùng danh sách của DB cũ.
// ---------------------------------------------------------------------------

const AUX_CACHE_FILE: &str = "nsdt-aux-cache.json";
const AUX_CACHE_VERSION: u32 = 1;

#[derive(Serialize, Deserialize)]
struct AuxCacheFile {
    version: u32,
    saved_at: String,
    units: Vec<FilterItem>,
    leave_types: Vec<FilterItem>,
}

#[derive(Serialize)]
struct AuxFiltersResult {
    units: Vec<FilterItem>,
    leave_types: Vec<FilterItem>,
    // "file" = đọc từ file cache, "db" = vừa truy vấn DB.
    source: String,
    saved_at: String,
    cache_path: String,
    // Lỗi ghi file cache (VD thư mục cạnh exe không có quyền ghi):
    // dữ liệu vẫn trả về dùng được, giao diện báo rõ lỗi này.
    cache_error: Option<String>,
}

fn aux_cache_path() -> Result<std::path::PathBuf, String> {
    // macOS: exe nam trong .app/Contents/MacOS, ghi file vao do pha
    // chu ky bundle va co the khong co quyen. Dung thu muc du lieu
    // chuan ~/Library/Application Support/Tauri Astryx ShellNav/.
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var("HOME")
            .map_err(|_| "Không xác định được thư mục HOME.".to_string())?;
        let dir = std::path::PathBuf::from(home)
            .join("Library/Application Support/Tauri Astryx ShellNav");
        std::fs::create_dir_all(&dir).map_err(|e| {
            format!("Không tạo được thư mục dữ liệu {}: {}", dir.display(), e)
        })?;
        return Ok(dir.join(AUX_CACHE_FILE));
    }
    #[cfg(not(target_os = "macos"))]
    {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Không xác định được thư mục của file exe: {}", e))?;
        let dir = exe
            .parent()
            .ok_or_else(|| "Không xác định được thư mục của file exe.".to_string())?;
        return Ok(dir.join(AUX_CACHE_FILE));
    }
    #[allow(unreachable_code)]
    Err("Không xác định được thư mục cache.".to_string())
}

fn sanitize_filter_items(items: Vec<FilterItem>) -> Vec<FilterItem> {
    let mut seen = HashSet::new();
    items
        .into_iter()
        .filter(|item| !item.id.trim().is_empty() && seen.insert(item.id.clone()))
        .collect()
}

// Đọc file cache. Thiếu file/hỏng/sai phiên bản/rỗng đều coi như
// chưa có cache (None) để nạp lại từ DB.
fn read_aux_cache(path: &std::path::Path) -> Option<AuxCacheFile> {
    let raw = std::fs::read_to_string(path).ok()?;
    let parsed: AuxCacheFile = serde_json::from_str(&raw).ok()?;
    if parsed.version != AUX_CACHE_VERSION {
        return None;
    }
    let units = sanitize_filter_items(parsed.units);
    let leave_types = sanitize_filter_items(parsed.leave_types);
    if units.is_empty() && leave_types.is_empty() {
        return None;
    }
    Some(AuxCacheFile {
        version: parsed.version,
        saved_at: parsed.saved_at,
        units,
        leave_types,
    })
}

// Ghi file cache an toàn: ghi file tạm cùng thư mục rồi đổi tên đè
// file chính, tránh file dở dang nếu app bị tắt giữa lúc ghi.
fn write_aux_cache(
    path: &std::path::Path,
    filters: &LeaveFilters,
) -> Result<String, String> {
    let saved_at = Local::now().format("%Y-%m-%dT%H:%M:%S%:z").to_string();
    let content = AuxCacheFile {
        version: AUX_CACHE_VERSION,
        saved_at: saved_at.clone(),
        units: filters.units.clone(),
        leave_types: filters.leave_types.clone(),
    };
    let json = serde_json::to_string_pretty(&content)
        .map_err(|e| format!("Không tạo được nội dung file cache: {}", e))?;
    let tmp_path = path.with_extension("json.tmp");
    std::fs::write(&tmp_path, json).map_err(|e| {
        format!(
            "Không ghi được file cache {}: {}",
            path.display(),
            e
        )
    })?;
    std::fs::rename(&tmp_path, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp_path);
        format!(
            "Không ghi được file cache {}: {}",
            path.display(),
            e
        )
    })?;
    Ok(saved_at)
}

// Truy vấn DB + ghi đè file cache. Ghi file lỗi không làm mất dữ
// liệu vừa tải: trả dữ liệu kèm cache_error để giao diện báo rõ.
fn refresh_aux_filters_blocking() -> Result<AuxFiltersResult, String> {
    let filters = leave_filters_from_db()?;
    let path = aux_cache_path()?;
    let (saved_at, cache_error) = match write_aux_cache(&path, &filters) {
        Ok(saved_at) => (saved_at, None),
        Err(e) => (
            Local::now().format("%Y-%m-%dT%H:%M:%S%:z").to_string(),
            Some(e),
        ),
    };
    Ok(AuxFiltersResult {
        units: filters.units,
        leave_types: filters.leave_types,
        source: "db".to_string(),
        saved_at,
        cache_path: path.display().to_string(),
        cache_error,
    })
}

// Nạp dữ liệu phụ trước khi vào trang: ưu tiên file cache cạnh
// exe, chưa có file mới truy vấn DB và ghi file.
fn load_aux_filters_blocking() -> Result<AuxFiltersResult, String> {
    let path = aux_cache_path()?;
    if let Some(cached) = read_aux_cache(&path) {
        return Ok(AuxFiltersResult {
            units: cached.units,
            leave_types: cached.leave_types,
            source: "file".to_string(),
            saved_at: cached.saved_at,
            cache_path: path.display().to_string(),
            cache_error: None,
        });
    }
    refresh_aux_filters_blocking()
}

#[tauri::command]
async fn nsdt_aux_filters_load() -> Result<AuxFiltersResult, String> {
    tauri::async_runtime::spawn_blocking(load_aux_filters_blocking)
        .await
        .map_err(|_| "Không tải được dữ liệu hỗ trợ.".to_string())?
}

#[tauri::command]
async fn nsdt_aux_filters_refresh() -> Result<AuxFiltersResult, String> {
    tauri::async_runtime::spawn_blocking(refresh_aux_filters_blocking)
        .await
        .map_err(|_| "Không làm mới được dữ liệu hỗ trợ.".to_string())?
}

// Xóa file cache cạnh exe (khi lưu biến môi trường NSDT). File
// chưa tồn tại coi như đã xóa; lỗi khác trả về để báo rõ.
fn delete_aux_cache() -> Result<(), String> {
    let path = aux_cache_path()?;
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!(
            "Không xóa được file cache {}: {}",
            path.display(),
            e
        )),
    }
}


// ---------------------------------------------------------------------------
// NSDT — tìm nhân viên cho form Thêm dữ liệu nghỉ phép (giai đoạn
// UI). CHỈ ĐỌC: tra mã/họ tên/đơn vị tối thiểu để chọn và đối
// chiếu, tuyệt đối không ghi dữ liệu ở giai đoạn này.
// ---------------------------------------------------------------------------

#[derive(Serialize)]
struct EmployeeOption {
    code: String,
    name: String,
    unit: String,
}

fn employee_search_blocking(query: String) -> Result<Vec<EmployeeOption>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let cfg = read_config()
        .map_err(|m| format!("Thiếu biến môi trường: {}", m.join(", ")))?;
    let mut conn = connect(&cfg)?;
    // Thoát ký tự đặc biệt của LIKE, mẫu tìm chứa từ khóa.
    let escaped = q
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    let pattern = format!("%{}%", escaped);
    let rows: Vec<(String, String, String)> = conn
        .exec(
            "SELECT CAST(n.ma_nhanvien AS CHAR), \
             TRIM(CONCAT(IFNULL(n.ho, ''), ' ', IFNULL(n.ten, ''))), \
             IFNULL(d.donvi, '') \
             FROM ns_nhansu n \
             LEFT JOIN ns_donvi d ON d.id_donvi = n.id_donvi \
             WHERE CAST(n.ma_nhanvien AS CHAR) LIKE ? \
                OR CONCAT(IFNULL(n.ho, ''), ' ', IFNULL(n.ten, '')) LIKE ? \
             ORDER BY n.id_donvi, n.ten, n.ho \
             LIMIT 20",
            (pattern.clone(), pattern),
        )
        .map_err(|e| sanitize_error(&e.to_string(), &cfg))?;
    Ok(rows
        .into_iter()
        .map(|(code, name, unit)| EmployeeOption { code, name, unit })
        .collect())
}

#[tauri::command]
async fn nsdt_employee_search(query: String) -> Result<Vec<EmployeeOption>, String> {
    tauri::async_runtime::spawn_blocking(move || employee_search_blocking(query))
        .await
        .map_err(|_| "Không tìm được nhân viên.".to_string())?
}

#[derive(Serialize, Clone)]
struct TypeTotal {
    type_id: String,
    label: String,
    days: f64,
}

#[derive(Serialize, Clone)]
struct LeavePeriod {
    start: String,
    end: String,
    days: f64,
    type_id: String,
    type_label: String,
    reason: String,
    note: String,
}

#[derive(Serialize)]
struct EmployeeLeave {
    code: String,
    name: String,
    unit: String,
    total_days: f64,
    by_type: Vec<TypeTotal>,
    periods: Vec<LeavePeriod>,
}

#[derive(Serialize)]
struct LeaveMonth {
    year: i32,
    month: u32,
    employees: Vec<EmployeeLeave>,
    total_employees: usize,
    total_days: f64,
    totals_by_type: Vec<TypeTotal>,
    raw_rows: usize,
}

// Đổi ngày yyyy-mm-dd thành số ngày (thuật toán civil) để gộp các
// dòng ngày liên tục thành một đợt.
fn date_to_days(s: &str) -> Option<i64> {
    let mut it = s.split('-');
    let y: i64 = it.next()?.parse().ok()?;
    let m: i64 = it.next()?.parse().ok()?;
    let d: i64 = it.next()?.parse().ok()?;
    let y_adj = if m <= 2 { y - 1 } else { y };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = y_adj - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146097 + doe)
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

// Hủy tải thật ở backend: mỗi lượt tải đăng ký connection id của
// truy vấn theo token frontend gửi kèm; lệnh hủy mở kết nối thứ
// hai và KILL QUERY id đó (MySQL 5.1 hỗ trợ, cùng user được hủy
// truy vấn của chính mình). Token đã hủy được ghi nhớ để lượt tải
// đến sau lệnh hủy (chưa kịp đăng ký) tự dừng trước khi truy vấn.
fn active_loads() -> &'static Mutex<HashMap<String, u64>> {
    static ACTIVE: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();
    ACTIVE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cancelled_loads() -> &'static Mutex<HashSet<String>> {
    static CANCELLED: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    CANCELLED.get_or_init(|| Mutex::new(HashSet::new()))
}

fn take_cancelled(token: &Option<String>) -> bool {
    match token {
        Some(t) => cancelled_loads()
            .lock()
            .map(|mut set| set.remove(t))
            .unwrap_or(false),
        None => false,
    }
}

fn leave_month_blocking(
    month_offset: i32,
    unit_id: Option<String>,
    type_id: Option<String>,
    load_token: Option<String>,
) -> Result<LeaveMonth, String> {
    if !(-2..=2).contains(&month_offset) {
        return Err("Chỉ xem được tháng hiện tại và 2 tháng trước/sau.".to_string());
    }
    let cfg = read_config()
        .map_err(|m| format!("Thiếu biến môi trường: {}", m.join(", ")))?;

    let today = Local::now().date_naive();
    let total_months = today.year() * 12 + (today.month() as i32 - 1) + month_offset;
    let year = total_months.div_euclid(12);
    let month = (total_months.rem_euclid(12) + 1) as u32;
    let first = format!("{:04}-{:02}-01", year, month);
    let (next_year, next_month) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    let next_first = format!("{:04}-{:02}-01", next_year, next_month);

    let mut sql = String::from(
        "SELECT CAST(x.ma_nhanvien AS CHAR), CONCAT(ns.ho, ' ', ns.ten), dv.donvi, \
                CAST(x.id_phepnam AS CHAR), pn.phepnam, \
                DATE_FORMAT(x.ngay_batdau, '%Y-%m-%d'), \
                DATE_FORMAT(x.ngay_ketthuc, '%Y-%m-%d'), \
                (x.songaynghi + 0.0), \
                IFNULL(x.lydo, ''), IFNULL(x.ghichu, '') \
         FROM ns_xinphep x \
         JOIN ns_nhansu ns ON ns.ma_nhanvien = x.ma_nhanvien \
         JOIN ns_donvi dv ON dv.id_donvi = ns.id_donvi \
         JOIN ns_phepnam pn ON pn.id_phepnam = x.id_phepnam \
         WHERE x.ngay_ketthuc >= ? AND x.ngay_batdau < ?",
    );
    let mut params: Vec<mysql::Value> = vec![first.clone().into(), next_first.clone().into()];
    if let Some(u) = unit_id.filter(|v| !v.trim().is_empty()) {
        sql.push_str(" AND ns.id_donvi = ?");
        params.push(u.into());
    }
    if let Some(t) = type_id.filter(|v| !v.trim().is_empty()) {
        sql.push_str(" AND x.id_phepnam = ?");
        params.push(t.into());
    }
    sql.push_str(" ORDER BY ns.id_donvi, ns.ten, ns.ho, x.ma_nhanvien, x.ngay_batdau, x.id_phepnam");

    if take_cancelled(&load_token) {
        return Err("Đã hủy tải dữ liệu.".to_string());
    }
    let mut conn = connect(&cfg)?;
    if let Some(token) = &load_token {
        if let Ok(Some(conn_id)) = conn.query_first::<u64, _>("SELECT CONNECTION_ID()") {
            if let Ok(mut active) = active_loads().lock() {
                active.insert(token.clone(), conn_id);
            }
        }
        if take_cancelled(&load_token) {
            if let Ok(mut active) = active_loads().lock() {
                active.remove(token);
            }
            return Err("Đã hủy tải dữ liệu.".to_string());
        }
    }
    let rows_result: Result<
        Vec<(
            String,
            String,
            String,
            String,
            String,
            String,
            String,
            f64,
            String,
            String,
        )>,
        String,
    > = conn
        .exec(sql, params)
        .map_err(|e| sanitize_error(&e.to_string(), &cfg));
    if let Some(token) = &load_token {
        if let Ok(mut active) = active_loads().lock() {
            active.remove(token);
        }
        take_cancelled(&load_token);
    }
    let rows = rows_result?;
    let raw_rows = rows.len();

    // Gộp theo nhân viên, giữ thứ tự đơn vị/họ tên của truy vấn.
    let mut order: Vec<String> = Vec::new();
    let mut by_code: BTreeMap<String, EmployeeLeave> = BTreeMap::new();
    let mut totals_map: BTreeMap<String, TypeTotal> = BTreeMap::new();
    let mut total_days = 0.0f64;

    for (code, name, unit, tid, tlabel, start, end, days, reason, note) in rows {
        total_days += days;
        let tt = totals_map.entry(tid.clone()).or_insert(TypeTotal {
            type_id: tid.clone(),
            label: tlabel.clone(),
            days: 0.0,
        });
        tt.days += days;

        if !by_code.contains_key(&code) {
            order.push(code.clone());
            by_code.insert(
                code.clone(),
                EmployeeLeave {
                    code: code.clone(),
                    name: name.clone(),
                    unit: unit.clone(),
                    total_days: 0.0,
                    by_type: Vec::new(),
                    periods: Vec::new(),
                },
            );
        }
        let emp = by_code.get_mut(&code).expect("employee exists");
        emp.total_days += days;
        match emp.by_type.iter_mut().find(|t| t.type_id == tid) {
            Some(t) => t.days += days,
            None => emp.by_type.push(TypeTotal {
                type_id: tid.clone(),
                label: tlabel.clone(),
                days,
            }),
        }
        // Gộp dòng ngày liên tục cùng loại + lý do + ghi chú thành đợt.
        let merged = match emp.periods.last_mut() {
            Some(last)
                if last.type_id == tid
                    && last.reason == reason
                    && last.note == note
                    && match (date_to_days(&last.end), date_to_days(&start)) {
                        (Some(prev_end), Some(cur_start)) => cur_start <= prev_end + 1,
                        _ => false,
                    } =>
            {
                if end > last.end {
                    last.end = end.clone();
                }
                last.days += days;
                true
            }
            _ => false,
        };
        if !merged {
            emp.periods.push(LeavePeriod {
                start,
                end,
                days,
                type_id: tid,
                type_label: tlabel,
                reason,
                note,
            });
        }
    }

    let mut employees: Vec<EmployeeLeave> = order
        .into_iter()
        .filter_map(|code| by_code.remove(&code))
        .collect();
    for emp in &mut employees {
        emp.total_days = round2(emp.total_days);
        for t in &mut emp.by_type {
            t.days = round2(t.days);
        }
        emp.by_type.sort_by(|a, b| a.type_id.cmp(&b.type_id));
        for p in &mut emp.periods {
            p.days = round2(p.days);
        }
    }
    let mut totals_by_type: Vec<TypeTotal> = totals_map.into_values().collect();
    for t in &mut totals_by_type {
        t.days = round2(t.days);
    }
    totals_by_type.sort_by(|a, b| a.type_id.cmp(&b.type_id));

    Ok(LeaveMonth {
        year,
        month,
        total_employees: employees.len(),
        employees,
        total_days: round2(total_days),
        totals_by_type,
        raw_rows,
    })
}

#[tauri::command]
async fn nsdt_leave_month(
    month_offset: i32,
    unit_id: Option<String>,
    type_id: Option<String>,
    load_token: Option<String>,
) -> Result<LeaveMonth, String> {
    tauri::async_runtime::spawn_blocking(move || {
        leave_month_blocking(month_offset, unit_id, type_id, load_token)
    })
    .await
    .map_err(|_| "Không tải được dữ liệu nghỉ phép.".to_string())?
}

fn cancel_leave_load_blocking(load_token: String) -> Result<bool, String> {
    if let Ok(mut cancelled) = cancelled_loads().lock() {
        cancelled.insert(load_token.clone());
    }
    let conn_id = active_loads()
        .lock()
        .ok()
        .and_then(|active| active.get(&load_token).copied());
    match conn_id {
        Some(id) => {
            let cfg = read_config()
                .map_err(|m| format!("Thiếu biến môi trường: {}", m.join(", ")))?;
            let mut conn = connect(&cfg)?;
            // id là số nguyên lấy từ CONNECTION_ID(), không phải
            // dữ liệu người dùng nên nội suy trực tiếp an toàn.
            conn.query_drop(format!("KILL QUERY {}", id))
                .map_err(|e| sanitize_error(&e.to_string(), &cfg))?;
            Ok(true)
        }
        // Truy vấn chưa đăng ký hoặc đã xong: token đã ghi vào
        // danh sách hủy, lượt tải sẽ tự dừng trước khi truy vấn.
        None => Ok(false),
    }
}

#[tauri::command]
async fn nsdt_cancel_leave_load(load_token: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || cancel_leave_load_blocking(load_token))
        .await
        .map_err(|_| "Không hủy được lượt tải.".to_string())?
}


// ---------------------------------------------------------------------------
// NSDT — đặt biến môi trường trong trang Cài đặt.
// Bảo vệ TẠM THỜI bằng dialog đăng nhập (tài khoản do user cấp);
// khi app chính thức hoàn chỉnh sẽ thay bằng cơ chế xác thực thật.
// Backend chỉ lưu băm SHA-256 của "user\0password", không lưu mật
// khẩu dạng rõ; frontend không chứa thông tin đăng nhập. Mở khóa
// đúng mới cấp token phiên, các lệnh đọc/lưu biến môi trường đều
// đòi token này. Giá trị biến (nhất là NSDT_PASS) không log.
// ---------------------------------------------------------------------------

const ENV_UNLOCK_HASH: &str =
    "d26175b61a7fe573d7ea2030af14b94850151201ab4ad925320c93e84d969d6b";

fn env_session_token() -> &'static Mutex<Option<String>> {
    static TOKEN: OnceLock<Mutex<Option<String>>> = OnceLock::new();
    TOKEN.get_or_init(|| Mutex::new(None))
}

fn check_env_token(token: &str) -> Result<(), String> {
    let guard = env_session_token()
        .lock()
        .map_err(|_| "Không kiểm tra được phiên mở khóa.".to_string())?;
    match guard.as_deref() {
        Some(current) if current == token && !token.is_empty() => Ok(()),
        _ => Err("Phiên mở khóa đã hết. Hãy mở khóa lại.".to_string()),
    }
}

#[tauri::command]
fn nsdt_env_unlock(username: String, password: String) -> Result<String, String> {
    let mut hasher = Sha256::new();
    hasher.update(username.trim().as_bytes());
    hasher.update([0u8]);
    hasher.update(password.as_bytes());
    let digest = format!("{:x}", hasher.finalize());
    // So khớp toàn chuỗi, không dừng sớm theo từng ký tự.
    let ok = digest.len() == ENV_UNLOCK_HASH.len()
        && digest
            .bytes()
            .zip(ENV_UNLOCK_HASH.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0;
    if !ok {
        return Err("Tên đăng nhập hoặc mật khẩu không đúng.".to_string());
    }
    let seed = format!(
        "{}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0),
        digest
    );
    let token = format!("{:x}", Sha256::digest(seed.as_bytes()));
    if let Ok(mut guard) = env_session_token().lock() {
        *guard = Some(token.clone());
    }
    Ok(token)
}

#[tauri::command]
fn nsdt_env_lock(token: String) {
    if let Ok(mut guard) = env_session_token().lock() {
        if guard.as_deref() == Some(token.as_str()) {
            *guard = None;
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct NsdtEnvValues {
    host: String,
    user: String,
    port: String,
    pass: String,
    db: String,
}

impl NsdtEnvValues {
    fn pairs(&self) -> [(&'static str, &str); 5] {
        [
            ("NSDT_HOST", self.host.trim()),
            ("NSDT_USER", self.user.trim()),
            ("NSDT_PORT", self.port.trim()),
            // Mật khẩu giữ nguyên, không cắt khoảng trắng.
            ("NSDT_PASS", self.pass.as_str()),
            ("NSDT_DB", self.db.trim()),
        ]
    }
}

#[cfg(windows)]
fn read_user_env(name: &str) -> String {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey("Environment")
        .and_then(|key| key.get_value::<String, _>(name))
        .unwrap_or_default()
}

// macOS: luu ben bang khoi danh dau rieng trong ~/.zprofile (app tu
// ghi/doc khoi nay, khong dung phan con lai cua file) + launchctl
// setenv de app GUI mo sau do nhan bien. Gioi han: launchctl mat
// khi khoi dong lai may, nhung app doc thang khoi ~/.zprofile nen
// van co bien khi mo tu Finder.
#[cfg(target_os = "macos")]
const ZPROFILE_BEGIN: &str = "# >>> NSDT env (app ghi, dung sua tay) >>>";
#[cfg(target_os = "macos")]
const ZPROFILE_END: &str = "# <<< NSDT env <<<";

#[cfg(target_os = "macos")]
fn zprofile_path() -> std::path::PathBuf {
    let home = std::env::var("HOME").unwrap_or_default();
    std::path::PathBuf::from(home).join(".zprofile")
}

#[cfg(target_os = "macos")]
fn read_user_env(name: &str) -> String {
    if let Ok(v) = std::env::var(name) {
        if !v.is_empty() {
            return v;
        }
    }
    let Ok(content) = std::fs::read_to_string(zprofile_path()) else {
        return String::new();
    };
    let mut in_block = false;
    for line in content.lines() {
        let line = line.trim();
        if line == ZPROFILE_BEGIN {
            in_block = true;
            continue;
        }
        if line == ZPROFILE_END {
            break;
        }
        if in_block {
            if let Some(rest) = line.strip_prefix("export ") {
                if let Some((k, v)) = rest.split_once('=') {
                    if k.trim() == name {
                        return v
                            .trim()
                            .trim_matches('"')
                            .replace("\\\"", "\"")
                            .replace("\\\\", "\\");
                    }
                }
            }
        }
    }
    String::new()
}

#[cfg(all(not(windows), not(target_os = "macos")))]
fn read_user_env(name: &str) -> String {
    // Ngoai Windows/macOS chua luu ben duoc: doc bien cua tien trinh.
    std::env::var(name).unwrap_or_default()
}

#[tauri::command]
fn nsdt_env_get(token: String) -> Result<NsdtEnvValues, String> {
    check_env_token(&token)?;
    Ok(NsdtEnvValues {
        host: read_user_env("NSDT_HOST"),
        user: read_user_env("NSDT_USER"),
        port: read_user_env("NSDT_PORT"),
        pass: read_user_env("NSDT_PASS"),
        db: read_user_env("NSDT_DB"),
    })
}

#[cfg(windows)]
fn write_user_env(values: &NsdtEnvValues) -> Result<(), String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::RegKey;
    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags("Environment", KEY_READ | KEY_WRITE)
        .map_err(|e| format!("Không mở được HKCU\\Environment: {}", e))?;
    for (name, value) in values.pairs() {
        if value.is_empty() {
            // Trường trống = xóa biến; biến chưa tồn tại thì bỏ qua.
            let _ = key.delete_value(name);
        } else {
            key.set_value(name, &value.to_string())
                .map_err(|e| format!("Không ghi được biến {}: {}", name, e))?;
        }
    }
    // Phát WM_SETTINGCHANGE để tiến trình mới nhận biến môi trường.
    #[link(name = "user32")]
    extern "system" {
        fn SendMessageTimeoutW(
            hwnd: isize,
            msg: u32,
            wparam: usize,
            lparam: *const u16,
            flags: u32,
            timeout: u32,
            result: *mut usize,
        ) -> isize;
    }
    let section: Vec<u16> = "Environment\0".encode_utf16().collect();
    let mut result: usize = 0;
    unsafe {
        SendMessageTimeoutW(
            0xffff, // HWND_BROADCAST
            0x001a, // WM_SETTINGCHANGE
            0,
            section.as_ptr(),
            0x0002, // SMTO_ABORTIFHUNG
            3000,
            &mut result,
        );
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn write_user_env(values: &NsdtEnvValues) -> Result<(), String> {
    let path = zprofile_path();
    let old_content = std::fs::read_to_string(&path).unwrap_or_default();
    // Bo khoi NSDT cu, giu nguyen phan con lai cua ~/.zprofile.
    let mut kept: Vec<&str> = Vec::new();
    let mut in_block = false;
    for line in old_content.lines() {
        if line.trim() == ZPROFILE_BEGIN {
            in_block = true;
            continue;
        }
        if line.trim() == ZPROFILE_END {
            in_block = false;
            continue;
        }
        if !in_block {
            kept.push(line);
        }
    }
    let mut out = kept.join("\n");
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str(ZPROFILE_BEGIN);
    out.push('\n');
    for (name, value) in values.pairs() {
        if !value.is_empty() {
            let escaped = value.replace('\\', "\\\\").replace('"', "\\\"");
            out.push_str(&format!("export {}=\"{}\"\n", name, escaped));
        }
        // launchctl: app GUI mo sau do nhan bien ngay, khong can
        // mo tu terminal. Truong trong = xoa bien.
        let _ = if value.is_empty() {
            std::process::Command::new("launchctl")
                .args(["unsetenv", name])
                .status()
        } else {
            std::process::Command::new("launchctl")
                .args(["setenv", name, value])
                .status()
        };
    }
    out.push_str(ZPROFILE_END);
    out.push('\n');
    std::fs::write(&path, out)
        .map_err(|e| format!("Không ghi được {}: {}", path.display(), e))
}

#[cfg(all(not(windows), not(target_os = "macos")))]
fn write_user_env(_values: &NsdtEnvValues) -> Result<(), String> {
    // Ngoai Windows/macOS chi ap dung cho tien trinh hien tai.
    Ok(())
}

#[derive(Serialize)]
struct NsdtEnvSaveResult {
    // Cảnh báo không xóa được file cache dữ liệu phụ cạnh exe
    // (biến môi trường vẫn đã lưu và áp dụng ngay).
    cache_warning: Option<String>,
}

#[tauri::command]
fn nsdt_env_save(
    token: String,
    values: NsdtEnvValues,
) -> Result<NsdtEnvSaveResult, String> {
    check_env_token(&token)?;
    let port = values.port.trim();
    if !port.is_empty() {
        match port.parse::<u32>() {
            Ok(n) if (1..=65535).contains(&n) => {}
            _ => return Err("NSDT_PORT phải là số cổng từ 1 đến 65535.".to_string()),
        }
    }
    write_user_env(&values)?;
    // Áp dụng ngay cho chính tiến trình app: trang Kiểm tra Nghỉ
    // Phép dùng giá trị mới không cần khởi động lại.
    for (name, value) in values.pairs() {
        if value.is_empty() {
            std::env::remove_var(name);
        } else {
            std::env::set_var(name, value);
        }
    }
    // Đổi kết nối thì danh sách đơn vị/loại phép trong file cache
    // cạnh exe có thể thuộc DB cũ: xóa file, lần nạp phụ tiếp
    // theo sẽ truy vấn DB mới và ghi file mới.
    let cache_warning = delete_aux_cache().err();
    Ok(NsdtEnvSaveResult { cache_warning })
}

#[derive(Serialize)]
struct SystemInfo {
    hostname: String,
    os: String,
    arch: String,
    app_version: String,
    home_dir: String,
    home_entries: usize,
}

#[tauri::command]
fn system_info() -> SystemInfo {
    let home = std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .unwrap_or_default();
    let home_entries = std::fs::read_dir(&home).map(|d| d.count()).unwrap_or(0);
    let hostname = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "không rõ".to_string());
    SystemInfo {
        hostname,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        home_dir: home,
        home_entries,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            system_info,
            nsdt_db_status,
            nsdt_aux_filters_load,
            nsdt_aux_filters_refresh,
            nsdt_employee_search,
            nsdt_leave_month,
            nsdt_cancel_leave_load,
            nsdt_env_unlock,
            nsdt_env_lock,
            nsdt_env_get,
            nsdt_env_save
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod aux_cache_tests {
    use super::*;

    fn sample_filters() -> LeaveFilters {
        LeaveFilters {
            units: vec![
                FilterItem { id: "1".to_string(), label: "Đơn vị A".to_string() },
                FilterItem { id: "2".to_string(), label: "Đơn vị B".to_string() },
            ],
            leave_types: vec![FilterItem {
                id: "4".to_string(),
                label: "PN".to_string(),
            }],
        }
    }

    #[test]
    fn write_then_read_aux_cache() {
        let dir = std::env::temp_dir().join(format!(
            "nsdt-aux-cache-test-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(AUX_CACHE_FILE);
        let saved_at = write_aux_cache(&path, &sample_filters()).unwrap();
        assert!(!saved_at.is_empty());
        // File tạm không còn sau khi đổi tên.
        assert!(!path.with_extension("json.tmp").exists());
        let cached = read_aux_cache(&path).expect("đọc lại được file cache");
        assert_eq!(cached.units.len(), 2);
        assert_eq!(cached.leave_types.len(), 1);
        assert_eq!(cached.leave_types[0].label, "PN");
        // Ghi đè lần hai vẫn đọc được.
        write_aux_cache(&path, &sample_filters()).unwrap();
        assert!(read_aux_cache(&path).is_some());
        // File hỏng coi như chưa có cache.
        std::fs::write(&path, "{ hỏng").unwrap();
        assert!(read_aux_cache(&path).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
