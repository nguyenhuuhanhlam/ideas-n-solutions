import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  Controls,
  Handle,
  MarkerType,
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
const PARENT_PLACEHOLDER_ID = '__parent_placeholder__'
const PARENT_PLACEHOLDER_NODE = {
  id: PARENT_PLACEHOLDER_ID,
  kind: 'parent-placeholder',
  title: 'Node cha',
  subtitle: 'Bấm để chuyển lên',
  status: 'tham khảo',
}
const CHILDREN_PLACEHOLDER_ID = '__children_placeholder__'
const FOCUS_CHILDREN_LIMIT = 5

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
  'parent-placeholder': 'Cấp trên',
  'children-placeholder': 'Node con',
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

function buildFocusLayout(selectedId, childrenOpen = false) {
  const positions = new Map()
  const visible = new Set()
  const place = (id, x, y) => {
    if (visible.has(id)) return
    visible.add(id)
    positions.set(id, { x, y })
  }

  const hasParent = Boolean(MODEL_BY_ID.get(selectedId)?.parent)
  if (hasParent) place(PARENT_PLACEHOLDER_ID, -340, 0)
  place(selectedId, 0, 0)

  const children = MODEL_CHILDREN.get(selectedId) || []
  const childrenCollapsed = children.length > FOCUS_CHILDREN_LIMIT && !childrenOpen
  const displayedChildren = childrenCollapsed ? [] : children
  if (childrenCollapsed) {
    place(CHILDREN_PLACEHOLDER_ID, 380, 0)
  } else {
    displayedChildren.forEach((id, index) => {
      place(id, 380, (index - (displayedChildren.length - 1) / 2) * 92)
    })
  }

  const incoming = []
  const outgoing = []
  for (const [source, target] of CROSS_LINKS) {
    if (target === selectedId && !visible.has(source) && !incoming.includes(source)) {
      incoming.push(source)
    }
    if (source === selectedId && !visible.has(target) && !outgoing.includes(target)) {
      outgoing.push(target)
    }
  }

  const childrenBottom = displayedChildren.length
    ? ((displayedChildren.length - 1) / 2) * 92 + NODE_H
    : NODE_H
  const incomingY = Math.max(250, childrenBottom + 130)
  incoming.forEach((id, index) => {
    place(id, (index - (incoming.length - 1) / 2) * 340, incomingY)
  })
  outgoing.forEach((id, index) => {
    place(
      id,
      children.length ? 760 : 380, // placeholder cũng chiếm cột node con
      (index - (outgoing.length - 1) / 2) * 92,
    )
  })

  return { positions, visible }
}

function ModelNode({ data }) {
  const node = data.node
  return (
    <div className={`model-node kind-${node.kind} ${data.selected ? 'selected' : ''} ${data.focusCenter ? 'focus-center' : ''} ${data.placeholder ? 'placeholder' : ''}`}>
      <Handle id="target-left" type="target" position={Position.Left} />
      <Handle id="target-bottom" type="target" position={Position.Bottom} className="handle-vertical" />
      <Handle id="source-top" type="source" position={Position.Top} className="handle-vertical" />
      <div className="node-main">
        <div className="node-kicker">
          <span>{KIND_LABEL[node.kind] || node.kind}</span>
          {!data.placeholder && (
            <span className={`status-dot ${STATUS_CLASS[node.status] || ''}`} title={node.status} />
          )}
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
      <Handle id="source-right" type="source" position={Position.Right} />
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
  const [focusMode, setFocusMode] = useState(false)
  const [focusChildrenOpen, setFocusChildrenOpen] = useState(false)
  const [canvasFullscreen, setCanvasFullscreen] = useState(false)
  const [canvasExpanded, setCanvasExpanded] = useState(false)
  const [query, setQuery] = useState('')
  const [pendingCenter, setPendingCenter] = useState({ id: 'electronic', zoom: 0.78 })
  const flow = useReactFlow()
  const searchRef = useRef(null)
  const canvasRef = useRef(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
    try { localStorage.setItem('gis-tt16-theme', theme) } catch {}
  }, [theme])

  useEffect(() => {
    setFocusChildrenOpen(false)
  }, [focusMode, selectedId])

  useEffect(() => {
    const syncFullscreen = () => {
      setCanvasFullscreen(document.fullscreenElement === canvasRef.current)
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => document.removeEventListener('fullscreenchange', syncFullscreen)
  }, [])

  useEffect(() => {
    if (!canvasExpanded) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setCanvasExpanded(false)
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [canvasExpanded])

  const layout = useMemo(
    () => (focusMode
      ? buildFocusLayout(selectedId, focusChildrenOpen)
      : buildLayout(expanded)),
    [expanded, focusMode, selectedId, focusChildrenOpen],
  )
  const selected = MODEL_BY_ID.get(selectedId) || MODEL_BY_ID.get('root')
  const selectedChildren = MODEL_CHILDREN.get(selected.id) || []
  const selectedPath = [...ancestorsOf(selected.id), selected.id]

  const toggle = (id) => {
    if (focusMode) {
      if (id === selectedId && selectedChildren.length > FOCUS_CHILDREN_LIMIT) {
        setFocusChildrenOpen((previous) => !previous)
      }
      return
    }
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
    if (center && !focusMode) setPendingCenter({ id, zoom: 0.82 })
  }

  const toggleFocusMode = () => {
    if (focusMode) {
      setFocusMode(false)
      setPendingCenter({ id: selectedId, zoom: 0.82 })
    } else {
      setFocusMode(true)
      setPendingCenter(null)
    }
  }

  const toggleCanvasFullscreen = async () => {
    if (canvasExpanded) {
      setCanvasExpanded(false)
      return
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {})
      return
    }
    const canvas = canvasRef.current
    if (!canvas?.requestFullscreen) {
      setCanvasExpanded(true)
      return
    }
    try {
      await canvas.requestFullscreen({ navigationUI: 'hide' })
    } catch {
      try {
        await canvas.requestFullscreen()
      } catch {
        setCanvasExpanded(true)
      }
    }
  }

  const applyPreset = (name) => {
    setFocusMode(false)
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
        const placeholder = id === PARENT_PLACEHOLDER_ID
          || id === CHILDREN_PLACEHOLDER_ID
        const node = id === PARENT_PLACEHOLDER_ID
          ? PARENT_PLACEHOLDER_NODE
          : id === CHILDREN_PLACEHOLDER_ID
            ? {
                id,
                kind: 'children-placeholder',
                title: `${selectedChildren.length} node con`,
                subtitle: 'Đang đóng · bấm để mở',
                status: 'tham khảo',
              }
            : MODEL_BY_ID.get(id)
        const focusToggle = focusMode
          && id === selectedId
          && selectedChildren.length > FOCUS_CHILDREN_LIMIT
        return {
          id,
          type: 'model',
          position: layout.positions.get(id),
          data: {
            node,
            placeholder,
            selected: id === selectedId,
            focusCenter: focusMode && id === selectedId,
            expanded: focusToggle ? focusChildrenOpen : expanded.has(id),
            childCount: focusMode
              ? (focusToggle ? selectedChildren.length : 0)
              : (MODEL_CHILDREN.get(id) || []).length,
            onToggle: toggle,
          },
          draggable: false,
          selectable: true,
        }
      }),
    [layout, selectedId, expanded, focusMode, focusChildrenOpen, selectedChildren.length],
  )

  const flowEdges = useMemo(() => {
    const edges = []
    const treeColor = theme === 'dark' ? '#7f9187' : '#8a978f'
    const incidentColor = theme === 'dark' ? '#45c4ad' : '#167a6b'
    const crossColor = theme === 'dark' ? '#e0a83e' : '#b7791f'
    const arrow = (color) => ({
      type: MarkerType.ArrowClosed,
      width: 18,
      height: 18,
      color,
    })

    if (focusMode && layout.visible.has(PARENT_PLACEHOLDER_ID)) {
      edges.push({
        id: `parent-placeholder-${selectedId}`,
        source: PARENT_PLACEHOLDER_ID,
        target: selectedId,
        sourceHandle: 'source-right',
        targetHandle: 'target-left',
        type: 'smoothstep',
        className: 'tree-edge incident placeholder-edge',
        markerEnd: arrow(incidentColor),
      })
    }
    if (focusMode && layout.visible.has(CHILDREN_PLACEHOLDER_ID)) {
      edges.push({
        id: `children-placeholder-${selectedId}`,
        source: selectedId,
        target: CHILDREN_PLACEHOLDER_ID,
        sourceHandle: 'source-right',
        targetHandle: 'target-left',
        type: 'smoothstep',
        className: 'tree-edge incident placeholder-edge',
        markerEnd: arrow(incidentColor),
      })
    }
    for (const id of layout.visible) {
      if (id === PARENT_PLACEHOLDER_ID || id === CHILDREN_PLACEHOLDER_ID) continue
      const node = MODEL_BY_ID.get(id)
      if (node.parent && layout.visible.has(node.parent)) {
        const incident = node.parent === selectedId || id === selectedId
        edges.push({
          id: `tree-${node.parent}-${id}`,
          source: node.parent,
          target: id,
          sourceHandle: 'source-right',
          targetHandle: 'target-left',
          type: 'smoothstep',
          className: incident ? 'tree-edge incident' : 'tree-edge',
          markerEnd: arrow(incident ? incidentColor : treeColor),
        })
      }
    }
    const selectedChildIds = new Set(MODEL_CHILDREN.get(selectedId) || [])
    for (const [source, target, label] of CROSS_LINKS) {
      if (!layout.visible.has(source) || !layout.visible.has(target)) continue
      const active = source === selectedId || target === selectedId
      const incomingToSelected = focusMode
        && target === selectedId
        && !selectedChildIds.has(source)
      edges.push({
        id: `cross-${source}-${target}`,
        source,
        target,
        sourceHandle: incomingToSelected ? 'source-top' : 'source-right',
        targetHandle: incomingToSelected ? 'target-bottom' : 'target-left',
        type: 'smoothstep',
        label: active ? label : undefined,
        className: active ? 'cross-edge active' : 'cross-edge',
        markerEnd: arrow(crossColor),
      })
    }
    return edges
  }, [layout, selectedId, theme, focusMode])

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

  useEffect(() => {
    if (!focusMode) return
    let timer = window.setTimeout(() => {
      flow.fitView({ padding: 0.16, duration: 420, maxZoom: 1 })
    }, 80)
    const refit = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        flow.fitView({ padding: 0.16, duration: 300, maxZoom: 1 })
      }, 120)
    }
    window.addEventListener('resize', refit)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', refit)
    }
  }, [focusMode, selectedId, layout, flow])

  const relations = CROSS_LINKS.filter(
    ([source, target]) => source === selected.id || target === selected.id,
  )
  const focusNodeCount = layout.visible.size
    - (layout.visible.has(PARENT_PLACEHOLDER_ID) ? 1 : 0)
    - (layout.visible.has(CHILDREN_PLACEHOLDER_ID) ? 1 : 0)
  const focusChildrenCollapsed = focusMode
    && selectedChildren.length > FOCUS_CHILDREN_LIMIT
    && !focusChildrenOpen

  const enterFocusNode = (id) => {
    selectNode(id)
    setFocusChildrenOpen(false)
    setPendingCenter(null)
    setFocusMode(true)
  }

  const handleNodeClick = (event, node) => {
    const focusShortcut = event.ctrlKey || event.metaKey
    if (node.id === PARENT_PLACEHOLDER_ID) {
      if (selected.parent) {
        if (focusShortcut) enterFocusNode(selected.parent)
        else selectNode(selected.parent)
      }
      return
    }
    if (node.id === CHILDREN_PLACEHOLDER_ID) {
      setFocusChildrenOpen(true)
      return
    }
    if (focusShortcut) {
      event.preventDefault()
      enterFocusNode(node.id)
      return
    }
    setSelectedId(node.id)
  }

  const handleNodeDoubleClick = (_, node) => {
    if (node.id === CHILDREN_PLACEHOLDER_ID) {
      setFocusChildrenOpen(true)
      return
    }
    if (node.id !== PARENT_PLACEHOLDER_ID) toggle(node.id)
  }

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
        <section
          ref={canvasRef}
          className={`canvas-card ${canvasExpanded ? 'canvas-expanded' : ''}`}
          aria-label="Sơ đồ node"
        >
          <button
            type="button"
            className="canvas-fullscreen-button"
            onClick={toggleCanvasFullscreen}
            aria-pressed={canvasFullscreen || canvasExpanded}
            title={canvasFullscreen || canvasExpanded
              ? 'Thu nhỏ canvas (Esc)'
              : 'Mở canvas toàn màn hình'}
          >
            <span aria-hidden="true">{canvasFullscreen || canvasExpanded ? '⤢' : '⛶'}</span>
            {canvasFullscreen || canvasExpanded ? 'Thu nhỏ' : 'Toàn màn hình'}
          </button>
          {focusMode && (
            <div className="focus-banner">
              <div>
                <strong>Đang tách riêng: {selected.title}</strong>
                <span>
                  {focusNodeCount} node thật · node cha rút gọn thành node rỗng
                  {focusChildrenCollapsed
                    ? ` · ${selectedChildren.length} node con đang đóng`
                    : ''}
                </span>
              </div>
              <button type="button" onClick={toggleFocusMode}>Thoát xem riêng</button>
            </div>
          )}
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            nodeTypes={nodeTypes}
            onNodeClick={handleNodeClick}
            onNodeDoubleClick={handleNodeDoubleClick}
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
          <div className="canvas-hint">
            {focusMode
              ? 'Bấm node liên quan để tách riêng node đó · mũi tên chỉ hướng phụ thuộc/liên kết'
              : 'Ctrl+bấm node để xem riêng · bấm node để xem chi tiết · nút +N để mở nhánh'}
          </div>
          <div className="legend" aria-label="Chú giải trạng thái và đường nối">
            <span><i className="legend-arrow" />Phụ thuộc</span>
            <span><i className="legend-arrow cross" />Liên kết chéo</span>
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
          <button
            type="button"
            className={`focus-action ${focusMode ? 'active' : ''}`}
            aria-pressed={focusMode}
            onClick={toggleFocusMode}
          >
            {focusMode ? 'Thoát xem riêng' : 'Tách riêng node này'}
          </button>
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
                {!focusMode && (
                  <button type="button" onClick={() => toggle(selected.id)}>
                    {expanded.has(selected.id) ? 'Thu gọn nhánh' : 'Mở nhánh'}
                  </button>
                )}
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
