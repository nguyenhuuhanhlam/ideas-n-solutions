import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from '@xyflow/react'
import {
  CROSS_LINKS,
  MODEL_BY_ID,
  MODEL_CHILDREN,
  MODEL_NODES,
  MODEL_STATS,
} from './model.js'

const NODE_W = 258
const NODE_H = 72
const X_GAP = 310
const Y_UNIT = 86

const KIND_LABEL = {
  root: 'Hệ thống',
  paper: 'Hồ sơ giấy',
  electronic: 'Hồ sơ điện tử',
  component: 'Thành phần hồ sơ',
  folder: 'Thư mục',
  file: 'Tệp',
  sheet: 'Sheet đặc tả',
  column: 'Cột đặc tả',
  database: 'CSDL địa lý',
  dataset: 'Nhóm chuyên đề',
  layer: 'Lớp dữ liệu',
  standard: 'Chuẩn dùng chung',
  geometry: 'Kiểu hình học',
  field: 'Trường thuộc tính',
  example: 'Ví dụ minh họa',
  code: 'Mã định danh',
  rule: 'Quy tắc',
  source: 'Nguồn',
  warning: 'Chưa chốt',
  checklist: 'Kiểm tra',
}

const STATUS_CLASS = {
  'chuẩn': 'status-standard',
  'tham khảo': 'status-reference',
  'minh họa': 'status-illustration',
  'chưa chốt': 'status-open',
  'thực hành': 'status-practice',
}

function normalize(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}

function ancestorsOf(id) {
  const result = []
  let current = MODEL_BY_ID.get(id)
  while (current?.parent) {
    result.unshift(current.parent)
    current = MODEL_BY_ID.get(current.parent)
  }
  return result
}

function buildLayout(expanded) {
  const positions = new Map()
  const visible = new Set()
  let cursor = 0

  function visit(id, depth) {
    visible.add(id)
    const children = expanded.has(id) ? MODEL_CHILDREN.get(id) || [] : []
    let center
    if (!children.length) {
      center = cursor * Y_UNIT + NODE_H / 2
      cursor += 1
    } else {
      const centers = children.map((childId) => visit(childId, depth + 1))
      center = (centers[0] + centers[centers.length - 1]) / 2
    }
    positions.set(id, { x: depth * X_GAP, y: center - NODE_H / 2 })
    return center
  }

  visit('root', 0)
  return { positions, visible }
}

function ModelNode({ data }) {
  const node = data.node
  return (
    <div className={`model-node kind-${node.kind} ${data.selected ? 'selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="node-main">
        <div className="node-kicker">
          <span>{KIND_LABEL[node.kind] || node.kind}</span>
          <span className={`status-dot ${STATUS_CLASS[node.status] || ''}`} title={node.status} />
        </div>
        <strong title={node.title}>{node.title}</strong>
        <small title={node.subtitle}>{node.subtitle}</small>
      </div>
      {data.childCount > 0 && (
        <button
          className="node-toggle nodrag"
          type="button"
          aria-label={`${data.expanded ? 'Thu gọn' : 'Mở'} ${node.title}`}
          title={`${data.expanded ? 'Thu gọn' : 'Mở'} ${data.childCount} node con`}
          onClick={(event) => {
            event.stopPropagation()
            data.onToggle(node.id)
          }}
        >
          {data.expanded ? '−' : `+${data.childCount}`}
        </button>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

const nodeTypes = { model: ModelNode }

const PRESETS = [
  ['overview', 'Tổng quan'],
  ['dossier', 'Hồ sơ điện tử'],
  ['gis', '4 CSDL GIS'],
  ['layers', '149 lớp'],
  ['standards', 'Thuộc tính & mã'],
]

function presetExpanded(name) {
  if (name === 'dossier') {
    return new Set([
      'root', 'electronic', 'basic', 'scan', 'scan-xlsx',
      'sheet-hoso', 'sheet-banve', 'sheet-vanban',
    ])
  }
  if (name === 'gis') {
    return new Set([
      'root', 'electronic', 'gis',
      'db-NenDiaHinh', 'db-HienTrang', 'db-QuyHoach', 'db-MocGioi',
    ])
  }
  if (name === 'layers') {
    const ids = new Set([
      'root', 'electronic', 'gis',
      'db-NenDiaHinh', 'db-HienTrang', 'db-QuyHoach', 'db-MocGioi',
    ])
    for (const node of MODEL_NODES) {
      if (node.kind === 'dataset') ids.add(node.id)
    }
    return ids
  }
  if (name === 'standards') {
    return new Set([
      'root', 'standards', 'naming', 'fields', 'extra-fields', 'code-hoso',
    ])
  }
  return new Set(['root', 'electronic', 'gis'])
}

function initialTheme() {
  if (typeof document !== 'undefined' && document.documentElement.dataset.theme) {
    return document.documentElement.dataset.theme
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function GisModel() {
  const [theme, setTheme] = useState(initialTheme)
  const [expanded, setExpanded] = useState(() => presetExpanded('overview'))
  const [selectedId, setSelectedId] = useState('root')
  const [activePreset, setActivePreset] = useState('overview')
  const [query, setQuery] = useState('')
  const [pendingCenter, setPendingCenter] = useState({ id: 'electronic', zoom: 0.78 })
  const flow = useReactFlow()
  const searchRef = useRef(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    try { localStorage.setItem('gis-tt16-theme', theme) } catch {}
  }, [theme])

  const layout = useMemo(() => buildLayout(expanded), [expanded])
  const selected = MODEL_BY_ID.get(selectedId) || MODEL_BY_ID.get('root')
  const selectedChildren = MODEL_CHILDREN.get(selected.id) || []
  const selectedPath = [...ancestorsOf(selected.id), selected.id]

  const toggle = (id) => {
    setActivePreset('')
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectNode = (id, center = false) => {
    setSelectedId(id)
    setExpanded((previous) => {
      const next = new Set(previous)
      for (const ancestor of ancestorsOf(id)) next.add(ancestor)
      return next
    })
    if (center) setPendingCenter({ id, zoom: 0.82 })
  }

  const applyPreset = (name) => {
    setActivePreset(name)
    setExpanded(presetExpanded(name))
    setSelectedId(name === 'standards' ? 'standards' : name === 'dossier' ? 'electronic' : name === 'overview' ? 'root' : 'gis')
    const focus = {
      overview: ['electronic', 0.78],
      dossier: ['scan-xlsx', 0.68],
      gis: ['gis', 0.78],
      layers: ['dataset-HienTrang-ViTriRanhGioi', 0.68],
      standards: ['standards', 0.78],
    }[name]
    setPendingCenter({ id: focus[0], zoom: focus[1] })
  }

  const flowNodes = useMemo(
    () =>
      [...layout.visible].map((id) => {
        const node = MODEL_BY_ID.get(id)
        return {
          id,
          type: 'model',
          position: layout.positions.get(id),
          data: {
            node,
            selected: id === selectedId,
            expanded: expanded.has(id),
            childCount: (MODEL_CHILDREN.get(id) || []).length,
            onToggle: toggle,
          },
          draggable: false,
          selectable: true,
        }
      }),
    [layout, selectedId, expanded],
  )

  const flowEdges = useMemo(() => {
    const edges = []
    for (const id of layout.visible) {
      const node = MODEL_BY_ID.get(id)
      if (node.parent && layout.visible.has(node.parent)) {
        edges.push({
          id: `tree-${node.parent}-${id}`,
          source: node.parent,
          target: id,
          type: 'smoothstep',
          className: 'tree-edge',
        })
      }
    }
    for (const [source, target, label] of CROSS_LINKS) {
      if (!layout.visible.has(source) || !layout.visible.has(target)) continue
      const active = source === selectedId || target === selectedId
      edges.push({
        id: `cross-${source}-${target}`,
        source,
        target,
        type: 'smoothstep',
        label: active ? label : undefined,
        className: active ? 'cross-edge active' : 'cross-edge',
      })
    }
    return edges
  }, [layout, selectedId])

  const searchResults = useMemo(() => {
    const q = normalize(query.trim())
    if (!q) return []
    return MODEL_NODES
      .map((node) => {
        const haystack = normalize(`${node.title} ${node.subtitle} ${node.description}`)
        const title = normalize(node.title)
        const subtitle = normalize(node.subtitle)
        let score = -1
        if (title === q) score = 110
        else if (subtitle.startsWith(q)) score = 100
        else if (title.startsWith(q)) score = 85
        else if (subtitle.includes(q)) score = 75
        else if (title.includes(q)) score = 60
        else if (haystack.includes(q)) score = 20
        return { node, score }
      })
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score || a.node.title.localeCompare(b.node.title, 'vi'))
      .slice(0, 12)
      .map((item) => item.node)
  }, [query])

  useEffect(() => {
    if (!pendingCenter) return
    const position = layout.positions.get(pendingCenter.id)
    if (!position) return
    const timer = window.setTimeout(() => {
      flow.setCenter(position.x + NODE_W / 2, position.y + NODE_H / 2, {
        zoom: pendingCenter.zoom,
        duration: 420,
      })
      setPendingCenter(null)
    }, 60)
    return () => window.clearTimeout(timer)
  }, [pendingCenter, layout, flow])

  const relations = CROSS_LINKS.filter(
    ([source, target]) => source === selected.id || target === selected.id,
  )

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="title-block">
          <p className="eyebrow">Thông tư 16/2025/TT-BXD · Phụ lục II</p>
          <h1>Mô hình node cấu trúc hệ thống GIS quy hoạch</h1>
          <p>
            {MODEL_STATS.totalNodes} node · 4 CSDL địa lý · {MODEL_STATS.datasets} nhóm chuyên đề ·{' '}
            {MODEL_STATS.layers} lớp thực tế · {MODEL_STATS.fields} trường tối thiểu
          </p>
        </div>
        <div className="stats" aria-label="Thống kê mô hình">
          <div><strong>67</strong><span>Hiện trạng</span></div>
          <div><strong>79</strong><span>Quy hoạch</span></div>
          <div><strong>3</strong><span>Mốc giới</span></div>
          <div><strong>154 → 149</strong><span>công bố / thực tế</span></div>
        </div>
      </header>

      <section className="toolbar" aria-label="Điều khiển mô hình">
        <div className="preset-group">
          {PRESETS.map(([name, label]) => (
            <button
              key={name}
              type="button"
              className={activePreset === name ? 'active' : ''}
              onClick={() => applyPreset(name)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="toolbar-actions">
          <div className="theme-toggle" role="group" aria-label="Giao diện sáng hoặc tối">
            <button
              type="button"
              className={theme === 'light' ? 'active' : ''}
              aria-pressed={theme === 'light'}
              onClick={() => setTheme('light')}
            >
              Sáng
            </button>
            <button
              type="button"
              className={theme === 'dark' ? 'active' : ''}
              aria-pressed={theme === 'dark'}
              onClick={() => setTheme('dark')}
            >
              Tối
            </button>
          </div>
          <div className="search-box">
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && searchResults[0]) {
                selectNode(searchResults[0].id, true)
                setQuery('')
              }
              if (event.key === 'Escape') setQuery('')
            }}
            placeholder="Tìm lớp, dataset, trường, mã…"
            aria-label="Tìm trong mô hình"
          />
          {query && (
            <div className="search-results">
              {searchResults.length ? searchResults.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => {
                    selectNode(node.id, true)
                    setQuery('')
                    searchRef.current?.blur()
                  }}
                >
                  <strong>{node.title}</strong>
                  <span>
                    {node.subtitle} · {KIND_LABEL[node.kind]}
                    {ancestorsOf(node.id).length > 1
                      ? ` · ${ancestorsOf(node.id).slice(-2).map((id) => MODEL_BY_ID.get(id).title).join(' / ')}`
                      : ''}
                  </span>
                </button>
              )) : <p>Không tìm thấy node phù hợp.</p>}
            </div>
          )}
          </div>
        </div>
      </section>

      <main className="workspace">
        <section className="canvas-card" aria-label="Sơ đồ node">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onNodeClick={(_, node) => setSelectedId(node.id)}
            onNodeDoubleClick={(_, node) => toggle(node.id)}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable
            minZoom={0.08}
            maxZoom={1.8}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={24} size={1} color={theme === 'dark' ? '#33413b' : '#d8d2c4'} />
            <Controls showInteractive={false} />
          </ReactFlow>
          <div className="canvas-hint">Bấm node để xem chi tiết · nút +N để mở nhánh · kéo nền để di chuyển · cuộn để phóng to</div>
          <div className="legend" aria-label="Chú giải trạng thái">
            <span><i className="status-standard" />Chuẩn</span>
            <span><i className="status-reference" />Tham khảo</span>
            <span><i className="status-illustration" />Minh họa</span>
            <span><i className="status-open" />Chưa chốt</span>
            <span><i className="status-practice" />Thực hành</span>
          </div>
        </section>

        <aside className="detail-panel" aria-label="Chi tiết node đang chọn">
          <nav className="breadcrumb" aria-label="Đường dẫn node">
            {selectedPath.map((id, index) => (
              <span key={id}>
                {index > 0 && <b>/</b>}
                <button type="button" onClick={() => selectNode(id, true)}>
                  {MODEL_BY_ID.get(id).title}
                </button>
              </span>
            ))}
          </nav>

          <div className="detail-heading">
            <span className="kind-chip">{KIND_LABEL[selected.kind] || selected.kind}</span>
            <span className={`status-chip ${STATUS_CLASS[selected.status] || ''}`}>{selected.status}</span>
          </div>
          <h2>{selected.title}</h2>
          <p className="detail-subtitle">{selected.subtitle}</p>
          <p className="detail-description">{selected.description}</p>

          {selected.facts.length > 0 && (
            <dl className="facts">
              {selected.facts.map(([label, value]) => (
                <div key={`${label}-${value}`}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}

          <div className="source-line">
            <span>Nguồn</span>
            <strong>{selected.source}</strong>
          </div>

          {selectedChildren.length > 0 && (
            <section className="detail-section">
              <div className="section-heading">
                <h3>Node con ({selectedChildren.length})</h3>
                <button type="button" onClick={() => toggle(selected.id)}>
                  {expanded.has(selected.id) ? 'Thu gọn nhánh' : 'Mở nhánh'}
                </button>
              </div>
              <div className="child-list">
                {selectedChildren.map((id) => {
                  const child = MODEL_BY_ID.get(id)
                  return (
                    <button key={id} type="button" onClick={() => selectNode(id, true)}>
                      <strong>{child.title}</strong>
                      <span>{child.subtitle}</span>
                    </button>
                  )
                })}
              </div>
            </section>
          )}

          {relations.length > 0 && (
            <section className="detail-section">
              <h3>Quan hệ liên kết</h3>
              <div className="relation-list">
                {relations.map(([source, target, label]) => {
                  const otherId = source === selected.id ? target : source
                  const other = MODEL_BY_ID.get(otherId)
                  return (
                    <button key={`${source}-${target}`} type="button" onClick={() => selectNode(otherId, true)}>
                      <span>{label}</span>
                      <strong>{other.title}</strong>
                    </button>
                  )
                })}
              </div>
            </section>
          )}
        </aside>
      </main>

      <footer>
        Phần 3 của Phụ lục II là nội dung tham khảo cho địa phương. Mô hình giữ riêng các điểm
        mâu thuẫn 154/149 lớp và mã 0/1 để tránh biến suy luận thành quy định.
      </footer>
    </div>
  )
}

export default function App() {
  return (
    <ReactFlowProvider>
      <GisModel />
    </ReactFlowProvider>
  )
}
