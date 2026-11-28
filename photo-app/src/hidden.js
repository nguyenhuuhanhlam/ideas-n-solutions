// Danh sách ảnh ẩn lưu ở Firestore (project dev-lab-vm dùng chung với
// TuTi) qua REST API thuần — không cần Firebase SDK nên bundle không nặng
// thêm, và kiểm chứng bằng mock HTTP được. Một tài liệu duy nhất
// `photo_app_hidden/hidden`: { hidden: [public_id...], updatedAt }.
//
// Rule Firestore mở đọc/ghi riêng collection photo_app_hidden (app không
// có Firebase Auth); nội dung chỉ là public_id của ảnh vốn đã public qua
// list JSON của Cloudinary. Đọc ghi kiểu đọc–sửa–ghi cả mảng từ state
// hiện tại — nhóm nhỏ dùng chung nên chấp nhận ghi cuối thắng.
import { FIREBASE_PROJECT_ID } from './config'

const DOC_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/photo_app_hidden/hidden`
const CACHE_KEY = 'photo-app-hidden-cache-v1'

/** Đọc danh sách ẩn từ Firestore. Doc chưa có (404) = chưa ẩn ảnh nào. */
export async function fetchHiddenIds() {
  const res = await fetch(DOC_URL, { cache: 'no-store' })
  if (res.status === 404) return new Set()
  if (!res.ok) {
    throw new Error(`Không tải được danh sách ảnh ẩn (${res.status})`)
  }
  const data = await res.json()
  const values = data?.fields?.hidden?.arrayValue?.values || []
  return new Set(values.map((v) => v.stringValue).filter(Boolean))
}

async function writeHiddenIds(ids) {
  const body = {
    fields: {
      hidden: {
        arrayValue: { values: [...ids].map((id) => ({ stringValue: id })) },
      },
      updatedAt: { timestampValue: new Date().toISOString() },
    },
  }
  const res = await fetch(
    `${DOC_URL}?updateMask.fieldPaths=hidden&updateMask.fieldPaths=updatedAt`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new Error(
      data?.error?.message || `Không lưu được danh sách ẩn (${res.status})`,
    )
  }
}

/** Thêm 1 ảnh vào danh sách ẩn (ghi cả mảng mới lên Firestore). */
export function addHiddenId(currentIds, id) {
  return writeHiddenIds(new Set([...currentIds, id]))
}

/** Bỏ 1 ảnh khỏi danh sách ẩn (hiện lại ảnh). */
export function removeHiddenId(currentIds, id) {
  const next = new Set(currentIds)
  next.delete(id)
  return writeHiddenIds(next)
}

// Cache localStorage: lần tải gần nhất, dùng khi Firestore không tới được
// (mất mạng) để ảnh đã ẩn không hiện lại một cách khó hiểu.
export function cachedHiddenIds() {
  try {
    return new Set(JSON.parse(localStorage.getItem(CACHE_KEY) || '[]'))
  } catch {
    return new Set()
  }
}

export function cacheHiddenIds(ids) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify([...ids]))
  } catch {
    // localStorage đầy/không dùng được — bỏ qua, Firestore vẫn là nguồn chính.
  }
}
