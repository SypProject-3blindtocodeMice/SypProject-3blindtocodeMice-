import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { ApiError, createWorkspace, getProjects, openProject, saveNewProject, saveProject, type ProjectSummary } from '../api/projects'
import { clearWalls, connectWalls, createWall, createWallDraft, deleteWall, getWalls, updateWall } from '../api/walls'
import { connectedEndpoints, defaultWallDimensions, moveWall, parseWallDimension, parseWallDimensions, snapCandidates, tipWall, turnWall, wallEndpoints, type Point2, type Wall } from '../model/wall'
import { dimensionArrows, emptyDraft, placePoint, stepDraftDimension, type DimensionArrow, type WallDraft } from '../model/wall-draft'
import { canRedo, canUndo, emptyHistory, record, redo, undo, type History } from '../model/history'
import { remapSelectedId, restoreWalls, sameWalls, updateAliases, RestoreError,type WallIdAliases, type WallSnapshot } from '../model/wall-history'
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
  return {
    startX: String(wall.start.x), startZ: String(wall.start.z),
    endX: String(wall.end.x), endZ: String(wall.end.z), height: String(wall.height), thickness: String(wall.thickness),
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
  const viewportRef = useRef<HTMLElement>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [edit, setEdit] = useState({ startX: '', startZ: '', endX: '', endZ: '', height: '', thickness: '' })
  const [connection, setConnection] = useState<{ endpoint: 'start' | 'end'; targetWallId: string; targetEndpoint: 'start' | 'end' }>(emptyConnection)
  // UI-only state for the new layout (does not affect wall logic)
  const [panelOpen, setPanelOpen] = useState(true)
  const [history, setHistory] = useState<History<WallSnapshot>>(emptyHistory)
  const aliasesRef = useRef<WallIdAliases>(new Map())
  const selectedWall = walls.find((wall) => wall.id === selectedWallId) ?? null
  const drawing = draft !== null
  const draftDimensions = parseWallDimensions(draftDimensionFields)
  const adjusting = drawing && !savingDraft && dimensionKeyHeld
  const snapTargets = useMemo(() => snapCandidates(walls), [walls])
  const editorBlocked = !workspaceId || Boolean(projectBusy)
  const projectBlocked = Boolean(projectBusy) || wallBusy || keyboardEdit
  const canClear = !editorBlocked && !wallBusy && !keyboardEdit && (walls.length > 0 || drawing)
  const historyBlocked = editorBlocked || wallBusy || keyboardEdit || drawing
  const modKey = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘' : 'Ctrl'
  const nextUndo = history.past.at(-1)?.label
  const nextRedo = history.future.at(-1)?.label
  const undoTitle = nextUndo ? `Undo ${nextUndo} (${modKey}+Z)` : 'Nothing to undo'
  const redoTitle = nextRedo ? `Redo ${nextRedo} (${modKey}+Y)` : 'Nothing to redo'

  useEffect(() => {
    const wall = walls.find((item) => item.id === selectedWallId)
    if (!wall) return
    setEdit(wallFields(wall))
  }, [selectedWallId, selectedWall?.start.x, selectedWall?.start.z, selectedWall?.end.x, selectedWall?.end.z, selectedWall?.height, selectedWall?.thickness])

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

  const remember = useCallback((label: string, before: WallSnapshot, after: WallSnapshot, group?: string) => {
    if (sameWalls(before, after)) return
    setHistory((current) => record(current, { label, before, after, group, time: Date.now() }, { isSame: sameWalls }))
  }, [])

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

  const commit = useCallback((id: string, next: Wall, previous: Wall[] | undefined, label: string, group?: string) => {
    const before = previous ?? wallsRef.current
    return runWallEdit('Could not update wall', async (workspace) => {
      let accepted = false
      try {
        const updated = await updateWall(workspace, id, next)
        accepted = true
        setDirty(true)
        setWalls((current) => current.map((wall) => wall.id === id ? updated : wall))
        const after = await getWalls(workspace)
        setWalls(after)
        remember(label, before, after, group)
      } catch (e) {
        if (!accepted && previous) setWalls(previous)
        try { setWalls(await getWalls(workspace)) } catch { /* Keep the original update error visible. */ }
        throw e
      }
    })
  }, [remember, runWallEdit])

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
        const start = wall.startAnchorId === current.startAnchorId ? next.start : wall.startAnchorId === current.endAnchorId ? next.end : wall.start
        const end = wall.endAnchorId === current.startAnchorId ? next.start : wall.endAnchorId === current.endAnchorId ? next.end : wall.end
        return start === wall.start && end === wall.end ? wall : { ...wall, start, end, length: Math.hypot(end.x - start.x, end.z - start.z) }
      }))
    }
    function finishKeyboardEdit() {
      const final = pendingRef.current
      if (!final) return
      pendingRef.current = null
      setKeyboardEdit(false)
      void commit(activeWallId, final.wall, final.previous, `Move ${final.wall.name}`, `move:${activeWallId}`)    }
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
    setDraft(emptyDraft)
  }

  function cancelDrawing() {
    if (projectBusyRef.current || wallBusyRef.current) return
    resetDrawing()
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
    const dimensions = source ? { height: source.height, thickness: source.thickness } : draftDimensions
    const next = placePoint(draft, point, shift || parallel, snapTargets, dimensions)
    if (next === draft) return
    if (source) setDraftDimensionFields({ height: String(dimensions.height), thickness: String(dimensions.thickness) })
    setDraft(next)
  }

  function finishDrawing() {
    if (!draft?.segments.length) return
    const before = wallsRef.current
    return runWallEdit('Could not finish drawing', async (workspace) => {
      stopDimensionAdjustment()
      setSavingDraft(true)
      try {
        const placed = await createWallDraft(workspace, draft.segments.map((segment, index) => ({
          ...segment, name: `Wall ${walls.length + index + 1}`,
        })))
        remember(placed.length === 1 ? `Draw ${placed[0].name}` : `Draw ${placed.length} walls`, before, [...before, ...placed])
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
    const before = wallsRef.current
    await runWallEdit('Could not add wall', async (workspace) => {
      const wall = await createWall(workspace, { name: form.name, start: { x: Number(form.startX), z: Number(form.startZ) }, end: { x: Number(form.endX), z: Number(form.endZ) }, ...dimensions })
      setWalls((current) => [...current, wall])
      remember(`Add ${wall.name}`, before, [...before, wall])
      setDirty(true)
      setSelectedWallId(wall.id)
      setForm(emptyForm)
      setShowAdd(false)
    })
  }

  async function connect(event: React.FormEvent) {
    event.preventDefault()
    if (!selectedWallId || !connection.targetWallId) return
    const before = wallsRef.current
    const name = before.find((wall) => wall.id === selectedWallId)?.name ?? 'wall'
    await runWallEdit('Could not connect walls', async (workspace) => {
      const after = await connectWalls(workspace, selectedWallId, connection)
      setWalls(after)
      remember(`Connect ${name}`, before, after)
      setDirty(true)
    })
  }

  async function saveWall(event: React.FormEvent) {
    event.preventDefault()
    if (!selectedWall) return
    const dimensions = parseWallDimensions(edit)
    if (!dimensions) { setError(dimensionError); return }
    const next = { ...selectedWall, start: { x: Number(edit.startX), z: Number(edit.startZ) }, end: { x: Number(edit.endX), z: Number(edit.endZ) }, ...dimensions }
    await commit(selectedWall.id, next, undefined, `Edit ${selectedWall.name}`)
  }

  async function removeSelectedWall() {
    if (!selectedWall || editorBlocked || wallBusyRef.current || pendingRef.current) return
    const { id, name } = selectedWall
    const before = wallsRef.current
    await runWallEdit('Could not delete wall', async (workspace) => {
      setDeleting(true)
      try {
        await deleteWall(workspace, id)
        setWalls((current) => current.filter((wall) => wall.id !== id))
        remember(`Delete ${name}`, before, before.filter((wall) => wall.id !== id))
        setSelectedWallId((current) => current === id ? null : current)
        setConnection((current) => current.targetWallId === id ? { ...current, targetWallId: '' } : current)
        setDirty(true)
      } finally { setDeleting(false) }
    })
  }

  async function clearAll() {
    if (!canClear || wallBusyRef.current || projectBusyRef.current || pendingRef.current) return
    if (!window.confirm('Clear all placed objects and discard any unfinished drawing? You can bring the walls back with Undo.')) return
    const before = wallsRef.current
    await runWallEdit('Could not clear all objects', async (workspace) => {
      setClearing(true)
      try {
        await clearWalls(workspace)
        if (walls.length > 0) setDirty(true)
        setWalls([])
        remember('Clear all', before, [])
        setSelectedWallId(null)
        setConnection(emptyConnection)
        resetDrawing()
      } finally { setClearing(false) }
    })
  }

  // Shows walls that were re-created from `snapshot` and keeps the selection and ID map in sync.
  function applyRestored(snapshot: WallSnapshot, restored: Wall[]) {
    const aliases = aliasesRef.current
    setSelectedWallId((current) => remapSelectedId(current, snapshot, restored, aliases))
    aliasesRef.current = updateAliases(aliases, snapshot, restored)
    setWalls(restored)
    setConnection(emptyConnection)
  }

  function travel(direction: 'undo' | 'redo') {
    if (historyBlocked || pendingRef.current) return
    const result = direction === 'undo' ? undo(history) : redo(history)
    if (!result) return
    const target = direction === 'undo' ? result.entry.before : result.entry.after
    const current = wallsRef.current
    const button = direction === 'undo' ? 'Undo' : 'Redo'
    return runWallEdit(`Could not ${direction} "${result.entry.label}"`, async (workspace) => {
      try {
        const restored = await restoreWalls(target, {
          clearWalls: () => clearWalls(workspace),
          createWallDraft: (requests) => createWallDraft(workspace, requests),
        }, {
          current,
          shouldRetry: (e) => !(e instanceof ApiError && e.code === 'workspace_unavailable'),
        })
        applyRestored(target, restored)
        setHistory(result.history)
        setDirty(true)
      } catch (e) {
        if (e instanceof RestoreError && e.rolledBack) {
          applyRestored(current, e.rolledBack)
          throw new Error(`${e.message}. Your walls were left as they were. Press ${button} to try again.`)
        }
        try { setWalls(await getWalls(workspace)) } catch { /* Keep the original error visible. */ }
        const cause = e instanceof RestoreError ? e.cause : e
        if (!(e instanceof RestoreError) || (cause instanceof ApiError && cause.code === 'workspace_unavailable')) throw cause
        throw new Error(`${e.message}. Some walls may be missing. Press ${button} again to retry.`)
      }
    })
  }

  // Ctrl+Z = undo, Ctrl+Y or Ctrl+Shift+Z = redo
  const travelFromKeyboard = useEffectEvent(travel)
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return
      const key = event.key.toLowerCase()
      const direction = key === 'z' ? (event.shiftKey ? 'redo' : 'undo') : key === 'y' && !event.shiftKey ? 'redo' : null
      if (!direction) return
      event.preventDefault()
      void travelFromKeyboard(direction)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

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
    setHistory(emptyHistory())
    aliasesRef.current = new Map()
  }

  function saveCurrentProject(asNew: boolean) {
    const name = projectName.trim()
    if (!workspaceId || !name || drawing || (!asNew && !project)) return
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

  const committedFields = selectedWall && wallFields(selectedWall)
  const pendingWallForm = committedFields && fieldKeys.some((key) => edit[key] !== committedFields[key])
  const unsaved = dirty || drawing || pendingWallForm || showAdd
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
      <Canvas camera={camera} onPointerMissed={() => !drawing && selectWall(null)}>
        <Scene view={view} walls={walls} selectedWallId={selectedWallId} onSelectWall={selectWall} onDeselectWall={() => !drawing && selectWall(null)}
          drawing={draft ? { draft, dimensions: draftDimensions, adjusting, parallel: parallel || shiftHeld, saving: editorBlocked || wallBusy, targets: snapTargets, onPlace: addDraftPoint } : undefined} />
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
          <button type="button" className="icon-btn" disabled={historyBlocked || !canUndo(history)} onClick={() => void travel('undo')}
                  aria-label={undoTitle} title={undoTitle}>↶</button>
          <button type="button" className="icon-btn" disabled={historyBlocked || !canRedo(history)} onClick={() => void travel('redo')}
                  aria-label={redoTitle} title={redoTitle}>↷</button>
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
            <p className="wall-hint">{drawing ? 'Finish or cancel the drawing before saving the project.'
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
          <button type="button" className="btn btn-primary btn-block" aria-pressed={drawing} disabled={savingDraft || clearing} onClick={drawing ? cancelDrawing : startDrawing}>Draw wall</button>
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
            : <ul className="wall-list">{walls.map((wall) => <li key={wall.id}><button type="button" disabled={drawing} className={selectedWallId === wall.id ? 'selected' : ''} onClick={() => selectWall(wall.id)}><span>{wall.name}</span><small>{wall.length.toFixed(2)} m</small></button></li>)}</ul>}
          <button type="button" className="btn btn-danger btn-block" disabled={!canClear} onClick={clearAll}>{clearing ? 'Clearing…' : 'Clear all'}</button>
        </section>

        {selectedWall && <section className="panel-section wall-details">
          <h2>{selectedWall.name}</h2>
          <dl className="stats">
            <div><dt>Length</dt><dd>{selectedWall.length.toFixed(2)} m</dd></div>
            <div><dt>Height</dt><dd>{selectedWall.height} m</dd></div>
            <div><dt>Thickness</dt><dd>{selectedWall.thickness} m</dd></div>
            <div><dt>Tilt</dt><dd>{selectedWall.tiltDegrees}°</dd></div>
          </dl>
          <p className="wall-hint">Use the arrow keys to move this wall, or hold <kbd>Shift</kbd> to turn and tilt it. Tap or hover <strong>?</strong> for all controls.</p>
          <form onSubmit={saveWall} className="wall-form">
            <h3>Edit geometry <span>(metres)</span></h3>
            <div className="form-grid">{fieldKeys.map((key) => <label key={key} className="field">{fieldLabels[key]}<input className="input" type="number" step="any" required value={edit[key]} onChange={(e) => setEdit({ ...edit, [key]: e.target.value })} /></label>)}</div>
              <button type="submit" className="btn btn-primary btn-block" disabled={deleting || clearing}>Apply wall edit</button>
             <button type="button" className="btn btn-danger btn-block" disabled={deleting || clearing} onClick={removeSelectedWall}>{deleting ? 'Deleting…' : 'Delete wall'}</button>
          </form>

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
