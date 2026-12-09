import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { ApiError, createWorkspace, getProjects, openProject, saveNewProject, saveProject, type ProjectSummary } from '../api/projects'
import { clearWalls, connectWalls, createWall, createWallDraft, deleteWall, getWalls, updateWall } from '../api/walls'
import { connectedEndpoints, defaultWallDimensions, isPolygonWall, moveWall, parseWallDimension, parseWallDimensions, snapCandidates, tipWall, turnWall, wallEndpoints, type Point2, type Wall } from '../model/wall'
import { dimensionArrows, emptyDraft, placePoint, stepDraftDimension, type DimensionArrow, type WallDraft } from '../model/wall-draft'
import { Scene } from '../viewer3d/Scene'
import { camera, type ViewMode } from '../viewer3d/sceneConfig'
import ControlsHelp from '../components/builder/controls-help'
import { ViewToggler } from '../components/view_toggler/view-toggler'
import './builder-style.css'

const fieldLabels = { startX: 'Start X', startZ: 'Start Z', endX: 'End X', endZ: 'End Z', height: 'Height', thickness: 'Thickness' } as const
const dimensionKeys = ['height', 'thickness'] as const
const fieldKeys = ['startX', 'startZ', 'endX', 'endZ', ...dimensionKeys] as const

const moveStep = 0.25
const rotationStep = 1
const defaultDimensionFields = { height: String(defaultWallDimensions.height), thickness: String(defaultWallDimensions.thickness) }
const emptyForm = { name: '', startX: '0', startZ: '0', endX: '4', endZ: '0', ...defaultDimensionFields }
const dimensionError = 'Height and thickness must be greater than zero.'
const emptyConnection = { endpoint: 'end' as const, targetWallId: '', targetEndpoint: 'start' as const }

function wallFields(wall: Wall) {
  if (isPolygonWall(wall)) return { startX: '0', startZ: '0', endX: '0', endZ: '0', height: String(wall.height), thickness: '0' }
  return {
    startX: String(wall.start!.x), startZ: String(wall.start!.z),
    endX: String(wall.end!.x), endZ: String(wall.end!.z), height: String(wall.height), thickness: String(wall.thickness),
  }
}

export default function BuilderPage() {
  const [walls, setWalls] = useState<Wall[]>([])
  const [view, setView] = useState<ViewMode>('2D')
  const wallsRef = useRef(walls)
  wallsRef.current = walls
  const pendingRef = useRef<{ wall: Wall; previous: Wall[] } | null>(null)
  const [keyboardEdit, setKeyboardEdit] = useState(false)
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [wallBusy, setWallBusy] = useState(false)
  const wallBusyRef = useRef(false)
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const initialWorkspace = useRef<ReturnType<typeof createWorkspace> | null>(null)
  const [project, setProject] = useState<ProjectSummary | null>(null)
  const [projectName, setProjectName] = useState('')
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null)
  const [openId, setOpenId] = useState('')
  const [dirty, setDirty] = useState(false)
  const [projectBusy, setProjectBusy] = useState('Starting workspace…')
  const projectBusyRef = useRef(true)
  const [draft, setDraft] = useState<WallDraft | null>(null)
  const [draftDimensionFields, setDraftDimensionFields] = useState(defaultDimensionFields)
  const [dimensionKeyHeld, setDimensionKeyHeld] = useState(false)
  const dimensionKeyRef = useRef(false)
  const arrowStarts = useRef(new Map<string, number>())
  const [shiftHeld, setShiftHeld] = useState(false)
  const [parallel, setParallel] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  const [polygonDraft, setPolygonDraft] = useState<Point2[] | null>(null)
  const [polygonHeight, setPolygonHeight] = useState(String(defaultWallDimensions.height))
  const viewportRef = useRef<HTMLElement>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [edit, setEdit] = useState({ startX: '', startZ: '', endX: '', endZ: '', height: '', thickness: '' })
  const [connection, setConnection] = useState<{ endpoint: 'start' | 'end'; targetWallId: string; targetEndpoint: 'start' | 'end' }>(emptyConnection)
  // UI-only state for the new layout (does not affect wall logic)
  const [panelOpen, setPanelOpen] = useState(true)
  const selectedWall = walls.find((wall) => wall.id === selectedWallId) ?? null
  const drawing = draft !== null
  const drawingPolygon = polygonDraft !== null
  const draftDimensions = parseWallDimensions(draftDimensionFields)
  const adjusting = drawing && !savingDraft && dimensionKeyHeld
  const snapTargets = useMemo(() => snapCandidates(walls), [walls])
  const editorBlocked = !workspaceId || Boolean(projectBusy)
  const anyDrawing = drawing || drawingPolygon
  const projectBlocked = Boolean(projectBusy) || wallBusy || keyboardEdit
  const canClear = !editorBlocked && !wallBusy && !keyboardEdit && (walls.length > 0 || anyDrawing)

  useEffect(() => {
    const wall = walls.find((item) => item.id === selectedWallId)
    if (!wall) return
    setEdit(wallFields(wall))
  }, [selectedWallId, selectedWall && !isPolygonWall(selectedWall) ? selectedWall.start?.x : null, selectedWall && !isPolygonWall(selectedWall) ? selectedWall.start?.z : null, selectedWall && !isPolygonWall(selectedWall) ? selectedWall.end?.x : null, selectedWall && !isPolygonWall(selectedWall) ? selectedWall.end?.z : null, selectedWall?.height, selectedWall?.thickness])

  const reportError = useCallback((label: string, cause: unknown) => {
    if (cause instanceof ApiError && cause.code === 'workspace_unavailable') setWorkspaceId(null)
    setError(`${label}: ${cause instanceof Error ? cause.message : String(cause)}`)
  }, [])

  useEffect(() => {
    // Reuse the pending creation if React runs the mount effect twice in development.
    let active = true
    initialWorkspace.current ??= createWorkspace()
    initialWorkspace.current.then(({ workspaceId }) => {
      if (active) setWorkspaceId(workspaceId)
    }, (cause: unknown) => {
      if (active) reportError('Could not start workspace', cause)
    }).finally(() => {
      if (!active) return
      projectBusyRef.current = false
      setProjectBusy('')
    })
    return () => { active = false }
  }, [reportError])

  // Start synchronously so Save/Open cannot race an edit whose response has not arrived.
  const runWallEdit = useCallback(async (label: string, action: (id: string) => Promise<void>) => {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || pendingRef.current) return
    wallBusyRef.current = true
    setWallBusy(true)
    setError('')
    try { await action(workspaceId) }
    catch (cause) { reportError(label, cause) }
    finally { wallBusyRef.current = false; setWallBusy(false) }
  }, [reportError, workspaceId])

  const commit = useCallback((id: string, next: Wall, previous?: Wall[]) => runWallEdit('Could not update wall', async (workspace) => {
    let accepted = false
    try {
      const req = isPolygonWall(next)
        ? { name: next.name, kind: 'polygon' as const, height: next.height, thickness: 0, tiltDegrees: 0, points: next.points }
        : { name: next.name, start: next.start!, end: next.end!, height: next.height, thickness: next.thickness, tiltDegrees: next.tiltDegrees }
      const updated = await updateWall(workspace, id, req)
      accepted = true
      setDirty(true)
      setWalls((current) => current.map((wall) => wall.id === id ? updated : wall))
      setWalls(await getWalls(workspace))
    } catch (e) {
      if (!accepted && previous) setWalls(previous)
      try { setWalls(await getWalls(workspace)) } catch { /* Keep the original update error visible. */ }
      throw e
    }
  }), [runWallEdit])

  useEffect(() => {
    if (!selectedWallId || editorBlocked || drawing) return
    const activeWallId = selectedWallId
    function handleKeyDown(event: KeyboardEvent) {
      if (projectBusyRef.current || wallBusyRef.current || event.altKey || event.ctrlKey || event.metaKey) return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement)) return
      const current = pendingRef.current?.wall ?? wallsRef.current.find((wall) => wall.id === activeWallId)
      if (!current || !event.key.startsWith('Arrow')) return
      event.preventDefault()
      let next: Wall
      if (event.shiftKey) {
        next = event.key === 'ArrowLeft' ? turnWall(current, -rotationStep) : event.key === 'ArrowRight' ? turnWall(current, rotationStep) : event.key === 'ArrowUp' ? tipWall(current, -rotationStep) : tipWall(current, rotationStep)
      } else {
        next = moveWall(current, event.key === 'ArrowLeft' ? -moveStep : event.key === 'ArrowRight' ? moveStep : 0, event.key === 'ArrowUp' ? -moveStep : event.key === 'ArrowDown' ? moveStep : 0)
      }
      if (!pendingRef.current) setKeyboardEdit(true)
      pendingRef.current = { wall: next, previous: pendingRef.current?.previous ?? wallsRef.current }
      setWalls((items) => items.map((wall) => {
        if (wall.id === current.id) return next
        if (isPolygonWall(wall) || isPolygonWall(next)) return wall
        const start = wall.startAnchorId === (next as any).startAnchorId ? (next as any).start : wall.startAnchorId === (next as any).endAnchorId ? (next as any).end : wall.start
        const end = wall.endAnchorId === (next as any).startAnchorId ? (next as any).start : wall.endAnchorId === (next as any).endAnchorId ? (next as any).end : wall.end
        return start === wall.start && end === wall.end ? wall : { ...wall, start, end, length: Math.hypot(end.x - start.x, end.z - start.z) } as Wall
      }))
    }
    function finishKeyboardEdit() {
      const final = pendingRef.current
      if (!final) return
      pendingRef.current = null
      setKeyboardEdit(false)
      void commit(activeWallId, final.wall, final.previous)
    }
    function handleKeyUp(event: KeyboardEvent) {
      if (event.key.startsWith('Arrow')) finishKeyboardEdit()
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', finishKeyboardEdit)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', finishKeyboardEdit)
    }
  }, [selectedWallId, commit, editorBlocked, drawing])

  function startDrawing() {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || pendingRef.current) return
    setSelectedWallId(null)
    setShowAdd(false)
    setError('')
    setPolygonDraft(null)
    setDraft(emptyDraft)
  }

  function startPolygonDrawing() {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || pendingRef.current) return
    setSelectedWallId(null)
    setShowAdd(false)
    setError('')
    resetDrawing()
    setPolygonDraft([])
  }

  function cancelDrawing() {
    if (projectBusyRef.current || wallBusyRef.current) return
    resetDrawing()
    setPolygonDraft(null)
    setError('')
  }

  function resetDrawing() {
    setDraft(null)
    stopDimensionAdjustment()
    setShiftHeld(false)
    setParallel(false)
  }

  function addDraftPoint(point: Point2, shift: boolean, source?: Wall) {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || !draft || dimensionKeyRef.current || !draftDimensions) return
    viewportRef.current?.focus({ preventScroll: true })
    const dimensions = source && !isPolygonWall(source) ? { height: source.height, thickness: source.thickness } : draftDimensions
    const next = placePoint(draft, point, shift || parallel, snapTargets, dimensions)
    if (next === draft) return
    if (source && !isPolygonWall(source)) setDraftDimensionFields({ height: String(dimensions.height), thickness: String(dimensions.thickness) })
    setDraft(next)
  }

  function addPolygonPoint(point: Point2, close: boolean) {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || !polygonDraft) return
    viewportRef.current?.focus({ preventScroll: true })
    if (close) { void finishPolygonDrawing([...polygonDraft]) ; return }
    setPolygonDraft((pts) => pts ? [...pts, point] : pts)
  }

  function handlePolygonCornerDrag(wallId: string, index: number, point: Point2) {
    setWalls((current) => current.map((w) => {
      if (w.id !== wallId || !isPolygonWall(w)) return w
      const points = w.points.map((p, i) => i === index ? point : p)
      return { ...w, points }
    }))
  }
  function handlePolygonCornerDragEnd(wallId: string, index: number, point: Point2) {
    const previous = wallsRef.current
    const wall = previous.find(w => w.id === wallId)
    if (!wall || !isPolygonWall(wall)) return
    const next: Wall = { ...wall, points: wall.points.map((p, i) => i === index ? point : p) }
    void commit(wallId, next, previous)
  }

  function finishPolygonDrawing(points = polygonDraft) {
    if (!points || points.length < 3) return
    const height = parseWallDimension(polygonHeight)
    if (height === null) { setError(dimensionError); return }
    return runWallEdit('Could not create polygon wall', async (workspace) => {
      const created = await createWall(workspace, { name: `Wall ${walls.length + 1}`, kind: 'polygon', height, thickness: 0, tiltDegrees: 0, points })
      setWalls((current) => [...current, created])
      setDirty(true)
      setPolygonDraft(null)
      setSelectedWallId(created.id)
    })
  }

  function finishDrawing() {
    if (!draft?.segments.length) return
    return runWallEdit('Could not finish drawing', async (workspace) => {
      stopDimensionAdjustment()
      setSavingDraft(true)
      try {
        const placed = await createWallDraft(workspace, draft.segments.map((segment, index) => ({
          ...segment, name: `Wall ${walls.length + index + 1}`,
        })))
        setWalls((current) => [...current, ...placed])
        setDirty(true)
        resetDrawing()
      } finally {
        setSavingDraft(false)
      }
    })
  }

  function stopDimensionAdjustment() {
    dimensionKeyRef.current = false
    arrowStarts.current.clear()
    setDimensionKeyHeld(false)
  }

  const finishFromKeyboard = useEffectEvent(() => { if (!dimensionKeyRef.current) void finishDrawing() })
  const cancelFromKeyboard = useEffectEvent(cancelDrawing)
  const holdDimensionKey = useEffectEvent(() => {
    if (projectBusyRef.current || wallBusyRef.current) return
    dimensionKeyRef.current = true
    setDimensionKeyHeld(true)
  })
  useEffect(() => {
    if (!drawing || editorBlocked) return
    function keyDown(event: KeyboardEvent) {
      if (projectBusyRef.current || wallBusyRef.current) return
      if (event.key === 'Shift') setShiftHeld(true)
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')
      if (event.code === 'KeyD' && !typing) {
        event.preventDefault()
        if (!event.repeat) holdDimensionKey()
        return
      }
      if (dimensionKeyRef.current && !typing && Object.hasOwn(dimensionArrows, event.key)) {
        event.preventDefault()
        const arrow = event.key as DimensionArrow
        const [field] = dimensionArrows[arrow]
        const start = (event.repeat ? arrowStarts.current.get(arrow) : undefined) ?? event.timeStamp
        arrowStarts.current.set(arrow, start)
        const heldMs = event.timeStamp - start
        setDraftDimensionFields((fields) => ({
          ...fields, [field]: String(stepDraftDimension(parseWallDimension(fields[field]) ?? defaultWallDimensions[field], arrow, heldMs)),
        }))
        return
      }
      if (event.repeat) return
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault()
        cancelFromKeyboard()
      }
      if (event.key === 'Enter' && !(event.target instanceof HTMLElement && event.target.closest('button, a, input, textarea, select, [contenteditable]'))) {
        event.preventDefault()
        void finishFromKeyboard()
      }
    }
    function keyUp(event: KeyboardEvent) {
      if (event.key === 'Shift') setShiftHeld(false)
      if (event.code === 'KeyD') stopDimensionAdjustment()
      arrowStarts.current.delete(event.key)
    }
    function blur() { setShiftHeld(false); stopDimensionAdjustment() }
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
      window.removeEventListener('blur', blur)
    }
  }, [drawing, editorBlocked])

  async function addWall(event: React.FormEvent) {
    event.preventDefault()
    const dimensions = parseWallDimensions(form)
    if (!dimensions) { setError(dimensionError); return }
    await runWallEdit('Could not add wall', async (workspace) => {
      const wall = await createWall(workspace, { name: form.name, start: { x: Number(form.startX), z: Number(form.startZ) }, end: { x: Number(form.endX), z: Number(form.endZ) }, ...dimensions })
      setWalls((current) => [...current, wall])
      setDirty(true)
      setSelectedWallId(wall.id)
      setForm(emptyForm)
      setShowAdd(false)
    })
  }

  async function connect(event: React.FormEvent) {
    event.preventDefault()
    if (!selectedWallId || !connection.targetWallId) return
    await runWallEdit('Could not connect walls', async (workspace) => {
      setWalls(await connectWalls(workspace, selectedWallId, connection))
      setDirty(true)
    })
  }

  async function saveWall(event: React.FormEvent) {
    event.preventDefault()
    if (!selectedWall || isPolygonWall(selectedWall)) return
    const dimensions = parseWallDimensions(edit)
    if (!dimensions) { setError(dimensionError); return }
    const next: Wall = { ...selectedWall, start: { x: Number(edit.startX), z: Number(edit.startZ) }, end: { x: Number(edit.endX), z: Number(edit.endZ) }, ...dimensions }
    await commit(selectedWall.id, next)
  }

  async function removeSelectedWall() {
    if (!selectedWall || editorBlocked || wallBusyRef.current || pendingRef.current) return
    const { id, name } = selectedWall
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return
    await runWallEdit('Could not delete wall', async (workspace) => {
      setDeleting(true)
      try {
        await deleteWall(workspace, id)
        setWalls((current) => current.filter((wall) => wall.id !== id))
        setSelectedWallId((current) => current === id ? null : current)
        setConnection((current) => current.targetWallId === id ? { ...current, targetWallId: '' } : current)
        setDirty(true)
      } finally { setDeleting(false) }
    })
  }

  async function clearAll() {
    if (!canClear || wallBusyRef.current || projectBusyRef.current || pendingRef.current) return
    if (!window.confirm('Clear all placed objects and discard any unfinished drawing? This cannot be undone.')) return
    await runWallEdit('Could not clear all objects', async (workspace) => {
      setClearing(true)
      try {
        await clearWalls(workspace)
        if (walls.length > 0) setDirty(true)
        setWalls([])
        setSelectedWallId(null)
        setConnection(emptyConnection)
        resetDrawing()
      } finally { setClearing(false) }
    })
  }

  function selectWall(id: string | null) {
    if (projectBusyRef.current || wallBusyRef.current || pendingRef.current) return
    setSelectedWallId(id)
  }

  async function runProjectAction(progress: string, label: string, action: () => Promise<void>) {
    if (projectBusyRef.current || wallBusyRef.current || pendingRef.current) return
    projectBusyRef.current = true
    setProjectBusy(progress)
    setError('')
    try { await action() }
    catch (cause) { reportError(label, cause) }
    finally { projectBusyRef.current = false; setProjectBusy('') }
  }

  function applyProject(id: string, nextProject: ProjectSummary | null, nextWalls: Wall[]) {
    setWorkspaceId(id)
    setProject(nextProject)
    setProjectName(nextProject?.name ?? '')
    setWalls(nextWalls)
    setDirty(false)
    setSelectedWallId(null)
    setConnection(emptyConnection)
    setShowAdd(false)
    setForm(emptyForm)
    resetDrawing()
  }

  function saveCurrentProject(asNew: boolean) {
    const name = projectName.trim()
    if (!workspaceId || !name || anyDrawing || (!asNew && !project)) return
    void runProjectAction('Saving project…', 'Could not save project', async () => {
      const saved = asNew || !project
        ? await saveNewProject(workspaceId, name)
        : await saveProject(workspaceId, project.id, name, project.revision)
      setProject(saved)
      setProjectName(saved.name)
      setDirty(false)
      setProjects((current) => current && [...current.filter((item) => item.id !== saved.id), saved]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)))
      setOpenId(saved.id)
    })
  }

  function listSavedProjects() {
    void runProjectAction('Loading project list…', 'Could not list saved projects', async () => {
      const listed = await getProjects()
      setProjects(listed)
      setOpenId((current) => listed.some((item) => item.id === current) ? current : listed[0]?.id ?? '')
    })
  }

  const committedFields = selectedWall && !isPolygonWall(selectedWall) && wallFields(selectedWall)
  const pendingWallForm = committedFields && fieldKeys.some((key) => edit[key] !== committedFields[key])
  const unsaved = dirty || anyDrawing || pendingWallForm || showAdd
    || projectName.trim() !== (project?.name ?? '')

  function openSavedProject() {
    if (!openId) return
    void runProjectAction('Opening project…', 'Could not open project', async () => {
      if (unsaved && !window.confirm('Replace this workspace and discard unsaved changes?')) return
      if (workspaceId) {
        try {
          const opened = await openProject(workspaceId, openId)
          applyProject(workspaceId, opened.project, opened.walls)
          return
        } catch (cause) {
          if (!(cause instanceof ApiError && cause.code === 'workspace_unavailable')) throw cause
          setWorkspaceId(null)
        }
      }
      const { workspaceId: id } = await createWorkspace()
      const opened = await openProject(id, openId)
      applyProject(id, opened.project, opened.walls)
    })
  }

  function startEmptyWorkspace() {
    void runProjectAction('Starting workspace…', 'Could not start workspace', async () => {
      if (unsaved && !window.confirm('Discard the unsaved changes shown here and start empty?')) return
      const { workspaceId: id } = await createWorkspace()
      applyProject(id, null, [])
    })
  }

  return <div className={`builder ${panelOpen ? 'panel-open' : 'panel-closed'}`}>
    <section ref={viewportRef} tabIndex={-1} className={`viewport${drawing ? ' viewport-drawing' : ''}`} aria-label={`${view} building viewport`}>
      <Canvas camera={camera} onPointerMissed={() => !anyDrawing && selectWall(null)}>
        <Scene view={view} walls={walls} selectedWallId={selectedWallId} onSelectWall={selectWall} onDeselectWall={() => !anyDrawing && selectWall(null)}
          drawing={draft ? { draft, dimensions: draftDimensions, adjusting, parallel: parallel || shiftHeld, saving: editorBlocked || wallBusy, targets: snapTargets, onPlace: addDraftPoint } : undefined}
          polygonDrawing={polygonDraft ? { points: polygonDraft, height: parseWallDimension(polygonHeight) ?? defaultWallDimensions.height, onAddPoint: addPolygonPoint } : undefined}
          onCornerDrag={handlePolygonCornerDrag} onCornerDragEnd={handlePolygonCornerDragEnd} />
      </Canvas>
      {adjusting && <div className="dimension-adjust-overlay">
        <div className="dimension-adjust-readout">
          <strong>Height {draftDimensions ? `${draftDimensions.height} m` : '—'} · Thickness {draftDimensions ? `${draftDimensions.thickness} m` : '—'}</strong>
          <span>↑↓ for height · ←→ for thickness</span>
        </div>
      </div>}
    </section>

    <div className="viewport-view-toggle">
      <ViewToggler view={view} onViewChange={setView} />
    </div>

    <aside className="sidebar" aria-label="Wall editor">
      <div className="sidebar-head">
        <div>
          <h1>Building walls</h1>
          <p>{walls.length === 0 ? 'Start by adding a wall' : `${walls.length} wall${walls.length === 1 ? '' : 's'} in this room`}</p>
        </div>
        <div className="sidebar-head-actions">
          <ControlsHelp view={view} />
          <button type="button" className="icon-btn panel-toggle" aria-expanded={panelOpen} aria-label={panelOpen ? 'Collapse panel' : 'Expand panel'} onClick={() => setPanelOpen((value) => !value)}>{panelOpen ? '▾' : '▴'}</button>
        </div>
      </div>

      <div className="sidebar-body">
        {error && <p className="error" role="alert">{error}</p>}

        <section className="panel-section" aria-labelledby="builder-project">
          <h2 id="builder-project">Project</h2>
          <p className="project-status" role="status">{projectBusy || (!workspaceId
            ? 'No active workspace. Open a saved project or start empty.'
            : `${project ? `${project.name} · Revision ${project.revision}` : 'New workspace'} · ${unsaved ? 'Unsaved changes' : project ? 'Saved' : 'Not saved'}`)}</p>
          {workspaceId ? <>
            <label className="field">Project name<input className="input" value={projectName} disabled={projectBlocked}
              onChange={(e) => setProjectName(e.target.value)} placeholder="e.g. Ground floor sketch" /></label>
            <div className="form-grid">
              <button type="button" className="btn btn-primary" disabled={projectBlocked || !project || !projectName.trim() || drawing} onClick={() => saveCurrentProject(false)}>Save</button>
              <button type="button" className="btn" disabled={projectBlocked || !projectName.trim() || drawing} onClick={() => saveCurrentProject(true)}>Save New</button>
            </div>
            <p className="wall-hint">{anyDrawing ? 'Finish or cancel the drawing before saving the project.'
              : pendingWallForm ? 'Apply the wall edit before saving it to the project.'
                : 'Wall edits stay in this tab until you save the project.'}</p>
          </> : !projectBusy && <button type="button" className="btn btn-block" onClick={startEmptyWorkspace}>Start empty</button>}
          <button type="button" className="btn btn-block" disabled={projectBlocked} onClick={listSavedProjects}>{projects === null ? 'Browse saved projects' : 'Refresh saved projects'}</button>
          {projects?.length === 0 && <p className="wall-hint">No saved projects yet.</p>}
          {projects && projects.length > 0 && <>
            <label className="field">Saved project<select className="select" value={openId} disabled={projectBlocked} onChange={(e) => setOpenId(e.target.value)}>
              {projects.map((item) => <option key={item.id} value={item.id}>{item.name} · Rev {item.revision} · {item.id.slice(0, 8)}</option>)}
            </select></label>
            <button type="button" className="btn btn-block" disabled={projectBlocked || !openId} onClick={openSavedProject}>Open</button>
          </>}
        </section>

        <fieldset className="builder-wall-tools" aria-label="Wall tools" disabled={editorBlocked || wallBusy}>
        <section className="panel-section">
          <div className="form-grid">
            <button type="button" className="btn btn-primary btn-block" aria-pressed={drawing} disabled={savingDraft || clearing || drawingPolygon} onClick={drawing ? cancelDrawing : startDrawing}>Draw wall</button>
            <button type="button" className="btn btn-block" aria-pressed={drawingPolygon} disabled={savingDraft || clearing || drawing} onClick={drawingPolygon ? cancelDrawing : startPolygonDrawing}>Polygon wall</button>
          </div>
          {draft ? <div className="wall-form">
            <p className="wall-hint" role="status">{draft.tip ? `${draft.segments.length} draft segments. Click or tap to place the next point.` : 'Click or tap the grid to place the first point.'} Drag to navigate; scroll or pinch to zoom.</p>
             <div className="form-grid">{dimensionKeys.map((key) => <label key={key} className="field">{fieldLabels[key]} (m)<input className="input" type="number" step="any" required disabled={savingDraft || clearing} value={draftDimensionFields[key]} aria-invalid={parseWallDimension(draftDimensionFields[key]) === null} aria-describedby="pencil-dimensions-hint" onChange={(e) => setDraftDimensionFields({ ...draftDimensionFields, [key]: e.target.value })} /></label>)}</div>
            <p className="wall-hint" id="pencil-dimensions-hint">{draftDimensions ? 'Applies to the next wall. Placed walls keep their dimensions.' : `${dimensionError} Fix the values to keep drawing.`}</p>
            <p className="wall-hint">Hold <kbd>D</kbd> and use <kbd>↑</kbd>/<kbd>↓</kbd> for height or <kbd>←</kbd>/<kbd>→</kbd> for thickness. Holding an arrow increases the step size.</p>
             <button type="button" className="btn btn-block" aria-pressed={parallel || shiftHeld} disabled={!draft.base || savingDraft || clearing} onClick={() => setParallel((value) => !value)}>Parallel sides</button>
            <p className="wall-hint">Hold <kbd>Shift</kbd> or toggle Parallel sides to draw from both ends of the last wall.</p>
             <p className="wall-hint">Green means snapped. Snapping to an existing wall copies its height and thickness.</p>
            <div className="form-grid">
                <button type="button" className="btn btn-primary" disabled={!draft.segments.length || savingDraft || clearing} onClick={finishDrawing}>{savingDraft ? 'Finishing…' : 'Finish (Enter)'}</button>
               <button type="button" className="btn" disabled={savingDraft || clearing} onClick={cancelDrawing}>Cancel (Esc)</button>
            </div>
          </div> : drawingPolygon ? <div className="wall-form">
            <p className="wall-hint" role="status">{polygonDraft.length === 0 ? 'Click the grid to place the first corner.' : `${polygonDraft.length} corners placed. Click the first corner to close the outline.`}</p>
            <label className="field">Height (m)<input className="input" type="number" step="any" value={polygonHeight} onChange={(e) => setPolygonHeight(e.target.value)} /></label>
            <div className="form-grid">
              <button type="button" className="btn btn-primary" disabled={polygonDraft.length < 3 || wallBusy} onClick={() => finishPolygonDrawing()}>Close / Finish</button>
              <button type="button" className="btn" onClick={cancelDrawing}>Cancel (Esc)</button>
            </div>
          </div> : <button type="button" className="btn btn-block" onClick={() => setShowAdd((value) => !value)}>{showAdd ? 'Cancel' : '+ Add wall by coordinates'}</button>}
          {showAdd && <form onSubmit={addWall} className="wall-form">
            <h2>New wall <span>(metres)</span></h2>
            <label className="field">Name<input className="input" required placeholder="Living room north" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <div className="form-grid">{fieldKeys.map((key) => <label key={key} className="field">{fieldLabels[key]}<input className="input" type="number" step="any" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}</div>
             <button type="submit" className="btn btn-primary btn-block" disabled={clearing}>Add wall</button>
          </form>}
        </section>

        <section className="panel-section">
          <h2>Walls <span className="count">{walls.length}</span></h2>
          {walls.length === 0
            ? <p className="empty">No walls yet. Add your first wall to see it on the grid.</p>
            : <ul className="wall-list">{walls.map((wall) => <li key={wall.id}><button type="button" disabled={anyDrawing} className={selectedWallId === wall.id ? 'selected' : ''} onClick={() => selectWall(wall.id)}><span>{wall.name}</span><small>{isPolygonWall(wall) ? `${wall.points.length} pts` : `${wall.length.toFixed(2)} m`}</small></button></li>)}</ul>}
          <button type="button" className="btn btn-danger btn-block" disabled={!canClear} onClick={clearAll}>{clearing ? 'Clearing…' : 'Clear all'}</button>
        </section>

        {selectedWall && <section className="panel-section wall-details">
          <h2>{selectedWall.name}</h2>
          <dl className="stats">
            {!isPolygonWall(selectedWall) && <div><dt>Length</dt><dd>{selectedWall.length.toFixed(2)} m</dd></div>}
            <div><dt>Height</dt><dd>{selectedWall.height} m</dd></div>
            {!isPolygonWall(selectedWall) && <div><dt>Thickness</dt><dd>{selectedWall.thickness} m</dd></div>}
            {!isPolygonWall(selectedWall) && <div><dt>Tilt</dt><dd>{selectedWall.tiltDegrees}°</dd></div>}
            {isPolygonWall(selectedWall) && <div><dt>Corners</dt><dd>{selectedWall.points.length}</dd></div>}
          </dl>
          {!isPolygonWall(selectedWall) && <p className="wall-hint">Use the arrow keys to move this wall, or hold <kbd>Shift</kbd> to turn and tilt it. Tap or hover <strong>?</strong> for all controls.</p>}
          {isPolygonWall(selectedWall) && <p className="wall-hint">Drag a corner handle in 3D to reshape this polygon wall. Height can be edited below.</p>}
          {!isPolygonWall(selectedWall) ? <form onSubmit={saveWall} className="wall-form">
            <h3>Edit geometry <span>(metres)</span></h3>
            <div className="form-grid">{fieldKeys.map((key) => <label key={key} className="field">{fieldLabels[key]}<input className="input" type="number" step="any" required value={edit[key]} onChange={(e) => setEdit({ ...edit, [key]: e.target.value })} /></label>)}</div>
              <button type="submit" className="btn btn-primary btn-block" disabled={deleting || clearing}>Apply wall edit</button>
             <button type="button" className="btn btn-danger btn-block" disabled={deleting || clearing} onClick={removeSelectedWall}>{deleting ? 'Deleting…' : 'Delete wall'}</button>
          </form> : <div className="wall-form">
            <h3>Edit polygon</h3>
            <label className="field">Height (m)<input className="input" type="number" step="any" value={String(selectedWall.height)} onChange={(e)=>{ const h=parseWallDimension(e.target.value); if(h!==null) setWalls(cur=>cur.map(w=>w.id===selectedWall.id?{...w,height:h}:w)) }} onBlur={()=>{ const w=wallsRef.current.find(x=>x.id===selectedWall.id); if(w) void commit(w.id, w, wallsRef.current) }} /></label>
            <button type="button" className="btn btn-danger btn-block" disabled={deleting || clearing} onClick={removeSelectedWall}>{deleting ? 'Deleting…' : 'Delete wall'}</button>
          </div>}

           <section className="wall-form connect-form">
             <h3>Current connections</h3>
             <dl className="wall-connections">
               {wallEndpoints.map((side) => {
                 const links = connectedEndpoints(selectedWall, side, walls)
                 return <div key={side}>
                   <dt>{side === 'start' ? 'Start point' : 'End point'}</dt>
                   <dd>{links.length ? links.map(({ wall, endpoint }) => `${wall.name} (${endpoint})`).join(', ') : 'Not connected'}</dd>
                 </div>
               })}
             </dl>
           </section>

           {walls.length > 1 && <form onSubmit={connect} className="wall-form connect-form">
             <h3>Connect manually</h3>
            <label className="field">From this wall<select className="select" value={connection.endpoint} onChange={(e) => setConnection({ ...connection, endpoint: e.target.value as 'start' | 'end' })}><option value="start">Start point</option><option value="end">End point</option></select></label>
            <label className="field">To wall<select className="select" required value={connection.targetWallId} onChange={(e) => setConnection({ ...connection, targetWallId: e.target.value })}><option value="">Choose wall…</option>{walls.filter((w) => w.id !== selectedWall.id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
            <label className="field">At its<select className="select" value={connection.targetEndpoint} onChange={(e) => setConnection({ ...connection, targetEndpoint: e.target.value as 'start' | 'end' })}><option value="start">Start point</option><option value="end">End point</option></select></label>
             <button type="submit" className="btn btn-block" disabled={clearing}>Connect</button>
          </form>}
        </section>}
        </fieldset>
      </div>
    </aside>
  </div>
}
