import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { ApiError, createWorkspace, getProjects, openProject, saveNewProject, saveProject, type ProjectSummary } from '../api/projects'
import { clearWalls, connectWalls, createWall, createWallDraft, deleteWall, getWalls, updateWall } from '../api/walls'
import { createPolygonWall, deletePolygonWall, updatePolygonWall } from '../api/polygon-walls'
import { connectedEndpoints, defaultWallDimensions, moveWall, parseWallDimension, parseWallDimensions, previewWallEdit, snapCandidates, tipWall, turnWall, wallEndpoints, type Point2, type Wall } from '../model/wall'
import { movePolygonCorner, polygonCornerLimit, translatePolygonOutline, type PolygonWall } from '../model/polygon-wall'
import { dimensionArrows, emptyDraft, placePoint, stepDraftDimension, type DimensionArrow, type WallDraft } from '../model/wall-draft'
import { Scene } from '../viewer3d/Scene'
import type { WallDragChange } from '../viewer3d/PlacedWalls'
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
    name: wall.name, tiltDegrees: String(wall.tiltDegrees),
    startX: String(wall.start.x), startZ: String(wall.start.z),
    endX: String(wall.end.x), endZ: String(wall.end.z), height: String(wall.height), thickness: String(wall.thickness),
  }
}

type WallFields = ReturnType<typeof wallFields>
type PropertyDraft = { id: string; fields: Partial<WallFields> }

export default function BuilderPage() {
  const [walls, setWalls] = useState<Wall[]>([])
  const [polygons, setPolygons] = useState<PolygonWall[]>([])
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
  const [polygonDraft, setPolygonDraft] = useState<Point2[] | null>(null)
  const [polygonHeight, setPolygonHeight] = useState(defaultDimensionFields.height)
  const [wallDragging, setWallDragging] = useState(false)
  const wallDraggingRef = useRef(false)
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
  const [propertyDraft, setPropertyDraft] = useState<PropertyDraft | null>(null)
  const [connection, setConnection] = useState<{ endpoint: 'start' | 'end'; targetWallId: string; targetEndpoint: 'start' | 'end' }>(emptyConnection)
  // UI-only state for the new layout (does not affect wall logic)
  const [panelOpen, setPanelOpen] = useState(true)
  const selectedWall = walls.find((wall) => wall.id === selectedWallId) ?? null
  const selectedPolygon = polygons.find((wall) => wall.id === selectedWallId) ?? null
  const drawing = draft !== null
  const drawingPolygon = polygonDraft !== null
  const anyDrawing = drawing || drawingPolygon
  const wallCount = walls.length + polygons.length
  const draftDimensions = parseWallDimensions(draftDimensionFields)
  const adjusting = drawing && !savingDraft && dimensionKeyHeld
  const snapTargets = useMemo(() => snapCandidates(walls), [walls])
  const editorBlocked = !workspaceId || Boolean(projectBusy)
  const projectBlocked = Boolean(projectBusy) || wallBusy || keyboardEdit || wallDragging
  const canClear = !editorBlocked && !projectBlocked && (wallCount > 0 || anyDrawing)
  const committedWallFields = selectedWall && wallFields(selectedWall)
  const committedPolygonFields = selectedPolygon && { name: selectedPolygon.name, height: String(selectedPolygon.height) }
  const committedFields: Partial<WallFields> = committedWallFields ?? committedPolygonFields ?? {}
  const draftFields = propertyDraft?.id === selectedWallId ? propertyDraft?.fields : undefined
  const wallEdit = committedWallFields && { ...committedWallFields, ...draftFields }
  const polygonEdit = committedPolygonFields && { ...committedPolygonFields, ...draftFields }
  const pendingWallForm = Boolean(draftFields && (Object.keys(draftFields) as (keyof WallFields)[])
    .some((key) => draftFields[key] !== committedFields[key]))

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
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || pendingRef.current || wallDraggingRef.current) return
    wallBusyRef.current = true
    setWallBusy(true)
    setError('')
    try { await action(workspaceId) }
    catch (cause) { reportError(label, cause) }
    finally { wallBusyRef.current = false; setWallBusy(false) }
  }, [reportError, workspaceId])

  const commit = useCallback((id: string, next: Wall, previous?: Wall[], onAccepted?: () => void) => runWallEdit('Could not update wall', async (workspace) => {
    let accepted = false
    try {
      const updated = await updateWall(workspace, id, next)
      accepted = true
      setDirty(true)
      setWalls((current) => current.map((wall) => wall.id === id ? updated : wall))
      onAccepted?.()
      setWalls(await getWalls(workspace))
    } catch (e) {
      if (!accepted && previous) setWalls(previous)
      try { setWalls(await getWalls(workspace)) } catch { /* Keep the original update error visible. */ }
      throw e
    }
  }), [runWallEdit])

  useEffect(() => {
    if (!selectedWallId || editorBlocked || anyDrawing) return
    const activeWallId = selectedWallId
    function handleKeyDown(event: KeyboardEvent) {
      if (projectBusyRef.current || wallBusyRef.current || wallDraggingRef.current || event.altKey || event.ctrlKey || event.metaKey) return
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
      setWalls((items) => previewWallEdit(items, next))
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
  }, [selectedWallId, commit, editorBlocked, anyDrawing])

  function startDrawing() {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || pendingRef.current || drawingPolygon || wallDraggingRef.current) return
    changeSelection(null)
    setShowAdd(false)
    setError('')
    setDraft(emptyDraft)
  }

  function startPolygon() {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || pendingRef.current || drawing || wallDraggingRef.current) return
    changeSelection(null)
    setShowAdd(false)
    setError('')
    setView('2D')
    setPolygonHeight(defaultDimensionFields.height)
    setPolygonDraft([])
  }

  function addPolygonPoint(point: Point2) {
    if (projectBusyRef.current || wallBusyRef.current) return
    viewportRef.current?.focus({ preventScroll: true })
    if (polygonDraft && polygonDraft.length >= polygonCornerLimit) {
      setError(`An outline can have at most ${polygonCornerLimit} corners.`)
      return
    }
    setPolygonDraft((outline) => outline && [...outline, point])
  }

  function finishPolygon() {
    if (!polygonDraft || polygonDraft.length < 3) return
    const height = parseWallDimension(polygonHeight)
    if (height === null) { setError('Polygon wall height must be greater than zero.'); return }
    return runWallEdit('Could not create polygon wall', async (workspace) => {
      const polygon = await createPolygonWall(workspace, { name: `Polygon wall ${polygons.length + 1}`, height, outline: polygonDraft })
      setPolygons((current) => [...current, polygon])
      changeSelection(polygon.id)
      setDirty(true)
      resetDrawing()
    })
  }

  function beginWallDrag(id: string) {
    if (!workspaceId || projectBusyRef.current || wallBusyRef.current || pendingRef.current || anyDrawing || wallDraggingRef.current) return false
    changeSelection(id)
    viewportRef.current?.focus({ preventScroll: true })
    wallDraggingRef.current = true
    setWallDragging(true)
    setError('')
    return true
  }

  function commitPolygon(next: PolygonWall, label: string, onAccepted?: () => void, previous?: PolygonWall) {
    const { id, name, height, outline } = next
    return runWallEdit(label, async (workspace) => {
      const replacePolygon = (polygon: PolygonWall) => setPolygons((current) => current.map((wall) => wall.id === id ? polygon : wall))
      if (previous) replacePolygon(next)
      try {
        replacePolygon(await updatePolygonWall(workspace, id, { name, height, outline }))
      } catch (e) {
        if (previous) replacePolygon(previous)
        throw e
      }
      setDirty(true)
      onAccepted?.()
    })
  }

  function finishWallDrag(change: WallDragChange | null) {
    wallDraggingRef.current = false
    setWallDragging(false)
    if (!change) return
    if (change.kind === 'straight') {
      const wall = walls.find((item) => item.id === change.id)
      if (wall) {
        const next = moveWall(wall, change.dx, change.dz)
        setWalls(previewWallEdit(walls, next))
        void commit(wall.id, next, walls)
      }
      return
    }
    const polygon = polygons.find((item) => item.id === change.id)
    if (!polygon) return
    const outline = change.kind === 'corner' ? movePolygonCorner(polygon.outline, change.index, change.point)
      : translatePolygonOutline(polygon.outline, change.dx, change.dz)
    if (change.kind === 'corner') void commitPolygon({ ...polygon, outline }, 'Could not move polygon corner')
    else void commitPolygon({ ...polygon, outline }, 'Could not move polygon wall', undefined, polygon)
  }

  function cancelDrawing() {
    if (projectBusyRef.current || wallBusyRef.current) return
    resetDrawing()
    setError('')
  }

  function resetDrawing() {
    setDraft(null)
    setPolygonDraft(null)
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

  const finishFromKeyboard = useEffectEvent(() => {
    if (drawingPolygon) void finishPolygon()
    else if (!dimensionKeyRef.current) void finishDrawing()
  })
  const cancelFromKeyboard = useEffectEvent(cancelDrawing)
  const holdDimensionKey = useEffectEvent(() => {
    if (projectBusyRef.current || wallBusyRef.current) return
    dimensionKeyRef.current = true
    setDimensionKeyHeld(true)
  })
  useEffect(() => {
    if (!anyDrawing || editorBlocked) return
    function keyDown(event: KeyboardEvent) {
      if (projectBusyRef.current || wallBusyRef.current) return
      if (drawing && event.key === 'Shift') setShiftHeld(true)
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')
      if (drawing && event.code === 'KeyD' && !typing) {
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
  }, [anyDrawing, drawing, editorBlocked])

  async function addWall(event: React.FormEvent) {
    event.preventDefault()
    const dimensions = parseWallDimensions(form)
    if (!dimensions) { setError(dimensionError); return }
    await runWallEdit('Could not add wall', async (workspace) => {
      const wall = await createWall(workspace, { name: form.name, start: { x: Number(form.startX), z: Number(form.startZ) }, end: { x: Number(form.endX), z: Number(form.endZ) }, ...dimensions })
      setWalls((current) => [...current, wall])
      setDirty(true)
      changeSelection(wall.id)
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
    if (!selectedWall || !wallEdit || !pendingWallForm) return
    const name = wallEdit.name.trim()
    if (!name) { setError('Enter a wall name.'); return }
    const dimensions = parseWallDimensions(wallEdit)
    if (!dimensions) { setError(dimensionError); return }
    const coordinates = [wallEdit.startX, wallEdit.startZ, wallEdit.endX, wallEdit.endZ]
    if (coordinates.some((value) => !value.trim() || !Number.isFinite(Number(value)))) { setError('Enter valid wall coordinates.'); return }
    const [startX, startZ, endX, endZ] = coordinates.map(Number)
    const tiltDegrees = Number(wallEdit.tiltDegrees)
    if (!wallEdit.tiltDegrees.trim() || !Number.isFinite(tiltDegrees) || Math.abs(tiltDegrees) > 90) {
      setError('Tilt must be between −90° and 90°.'); return
    }
    const next = { ...selectedWall, name, start: { x: startX, z: startZ }, end: { x: endX, z: endZ }, tiltDegrees, ...dimensions }
    await commit(selectedWall.id, next, undefined, () => setPropertyDraft(null))
  }

  async function savePolygon(event: React.FormEvent) {
    event.preventDefault()
    if (!selectedPolygon || !polygonEdit || !pendingWallForm) return
    const name = polygonEdit.name.trim()
    const height = parseWallDimension(polygonEdit.height)
    if (!name) { setError('Enter a wall name.'); return }
    if (height === null) { setError('Polygon wall height must be greater than zero.'); return }
    await commitPolygon({ ...selectedPolygon, name, height }, 'Could not update polygon wall', () => setPropertyDraft(null))
  }

  function changeProperty(key: keyof WallFields, value: string) {
    if (!selectedWallId) return
    setPropertyDraft((current) => {
      const fields = { ...(current?.id === selectedWallId ? current.fields : {}) }
      if (value === committedFields[key]) delete fields[key]
      else fields[key] = value
      return { id: selectedWallId, fields }
    })
  }

  function discardPropertyDraft() {
    setPropertyDraft(null)
    setError('')
  }

  async function removeSelectedWall() {
    const selected = selectedWall ?? selectedPolygon
    if (!selected || editorBlocked || wallBusyRef.current || pendingRef.current || wallDraggingRef.current) return
    const { id, name } = selected
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return
    await runWallEdit('Could not delete wall', async (workspace) => {
      setDeleting(true)
      try {
        if (selectedPolygon) {
          await deletePolygonWall(workspace, id)
          setPolygons((current) => current.filter((wall) => wall.id !== id))
        } else {
          await deleteWall(workspace, id)
          setWalls((current) => current.filter((wall) => wall.id !== id))
          setConnection((current) => current.targetWallId === id ? { ...current, targetWallId: '' } : current)
        }
        changeSelection(null)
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
        if (wallCount > 0) setDirty(true)
        setWalls([])
        setPolygons([])
        changeSelection(null)
        setConnection(emptyConnection)
        resetDrawing()
      } finally { setClearing(false) }
    })
  }

  function changeSelection(id: string | null) {
    setSelectedWallId(id)
    setPropertyDraft((current) => current?.id === id ? current : null)
  }

  function selectWall(id: string | null) {
    if (projectBusyRef.current || wallBusyRef.current || pendingRef.current || wallDraggingRef.current) return
    changeSelection(id)
  }

  async function runProjectAction(progress: string, label: string, action: () => Promise<void>) {
    if (projectBusyRef.current || wallBusyRef.current || pendingRef.current || wallDraggingRef.current) return
    projectBusyRef.current = true
    setProjectBusy(progress)
    setError('')
    try { await action() }
    catch (cause) { reportError(label, cause) }
    finally { projectBusyRef.current = false; setProjectBusy('') }
  }

  function applyProject(id: string, nextProject: ProjectSummary | null, nextWalls: Wall[], nextPolygons: PolygonWall[] = []) {
    setWorkspaceId(id)
    setProject(nextProject)
    setProjectName(nextProject?.name ?? '')
    setWalls(nextWalls)
    setPolygons(nextPolygons)
    setDirty(false)
    changeSelection(null)
    setConnection(emptyConnection)
    setShowAdd(false)
    setForm(emptyForm)
    resetDrawing()
  }

  function saveCurrentProject(asNew: boolean) {
    const name = projectName.trim()
    if (!workspaceId || !name || anyDrawing || pendingWallForm || (!asNew && !project)) return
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

  const unsaved = dirty || anyDrawing || pendingWallForm || showAdd
    || projectName.trim() !== (project?.name ?? '')

  function openSavedProject() {
    if (!openId) return
    void runProjectAction('Opening project…', 'Could not open project', async () => {
      if (unsaved && !window.confirm('Replace this workspace and discard unsaved changes?')) return
      if (workspaceId) {
        try {
          const opened = await openProject(workspaceId, openId)
          applyProject(workspaceId, opened.project, opened.walls, opened.polygonWalls)
          return
        } catch (cause) {
          if (!(cause instanceof ApiError && cause.code === 'workspace_unavailable')) throw cause
          setWorkspaceId(null)
        }
      }
      const { workspaceId: id } = await createWorkspace()
      const opened = await openProject(id, openId)
      applyProject(id, opened.project, opened.walls, opened.polygonWalls)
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
    <section ref={viewportRef} tabIndex={-1} className={`viewport${anyDrawing ? ' viewport-drawing' : ''}${wallDragging ? ' viewport-moving' : ''}`} aria-label={`${view} building viewport`}>
      <Canvas camera={camera} onPointerMissed={() => !anyDrawing && selectWall(null)}>
        <Scene view={view} walls={walls} polygons={polygons} selectedWallId={selectedWallId} onSelectWall={selectWall}
          onDeselectWall={() => !anyDrawing && selectWall(null)}
          drawing={draft ? { draft, dimensions: draftDimensions, adjusting, parallel: parallel || shiftHeld, saving: editorBlocked || wallBusy, targets: snapTargets, onPlace: addDraftPoint } : undefined}
          polygonDrawing={polygonDraft ? { outline: polygonDraft, disabled: editorBlocked || wallBusy, onPoint: addPolygonPoint, onClose: finishPolygon } : undefined}
          wallEditor={{ disabled: editorBlocked || wallBusy || keyboardEdit, onBegin: beginWallDrag, onEnd: finishWallDrag }}
          wallDragging={wallDragging} />
      </Canvas>
      {adjusting && <div className="dimension-adjust-overlay">
        <div className="dimension-adjust-readout">
          <strong>Height {draftDimensions ? `${draftDimensions.height} m` : '—'} · Thickness {draftDimensions ? `${draftDimensions.thickness} m` : '—'}</strong>
          <span>↑↓ for height · ←→ for thickness</span>
        </div>
      </div>}
    </section>

    <div className="viewport-view-toggle">
      <ViewToggler view={view} onViewChange={(next) => { if (!wallDraggingRef.current) setView(next) }} />
    </div>

    <aside className="sidebar" aria-label="Wall editor">
      <div className="sidebar-head">
        <div>
          <h1>Building walls</h1>
          <p>{wallCount === 0 ? 'Start by adding a wall' : `${wallCount} wall${wallCount === 1 ? '' : 's'} in this workspace`}</p>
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
              <button type="button" className="btn btn-primary" disabled={projectBlocked || !project || !projectName.trim() || anyDrawing || pendingWallForm} onClick={() => saveCurrentProject(false)}>Save</button>
              <button type="button" className="btn" disabled={projectBlocked || !projectName.trim() || anyDrawing || pendingWallForm} onClick={() => saveCurrentProject(true)}>Save New</button>
            </div>
            <p className="wall-hint">{anyDrawing ? 'Finish or cancel the drawing before saving the project.'
               : pendingWallForm ? 'Apply or discard the wall property changes before saving the project.'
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

        <fieldset className="builder-wall-tools" aria-label="Wall tools" disabled={editorBlocked || wallBusy || keyboardEdit || wallDragging}>
        <section className="panel-section">
          <div className="form-grid wall-tool-choice">
            <button type="button" className="btn btn-primary" aria-pressed={drawing} disabled={savingDraft || clearing || drawingPolygon} onClick={drawing ? cancelDrawing : startDrawing}>Draw wall</button>
            <button type="button" className="btn" aria-pressed={drawingPolygon} disabled={drawing || clearing} onClick={drawingPolygon ? cancelDrawing : startPolygon}>Polygon wall</button>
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
          </div> : polygonDraft ? <div className="wall-form">
            <p className="wall-hint" role="status">{view === '3D' ? 'Switch to 2D to place corners.'
              : polygonDraft.length === 0 ? 'Click the plan to place the first corner.'
                : `${polygonDraft.length} corner${polygonDraft.length === 1 ? '' : 's'} placed. ${polygonDraft.length >= 3 ? 'Click the first corner or finish to close the outline.' : 'Place at least three corners.'}`}</p>
            <label className="field">Height (m)<input className="input" type="number" step="any" value={polygonHeight}
              onChange={(event) => setPolygonHeight(event.target.value)} aria-invalid={parseWallDimension(polygonHeight) === null} /></label>
            <div className="form-grid">
              <button type="button" className="btn btn-primary" disabled={polygonDraft.length < 3 || parseWallDimension(polygonHeight) === null} onClick={finishPolygon}>Finish outline</button>
              <button type="button" className="btn" disabled={!polygonDraft.length} onClick={() => { setPolygonDraft(polygonDraft.slice(0, -1)); setError('') }}>Undo last corner</button>
            </div>
            <button type="button" className="btn btn-block" onClick={cancelDrawing}>Cancel (Esc)</button>
          </div> : <button type="button" className="btn btn-block" onClick={() => setShowAdd((value) => !value)}>{showAdd ? 'Cancel' : '+ Add wall by coordinates'}</button>}
          {showAdd && <form onSubmit={addWall} className="wall-form">
            <h2>New wall <span>(metres)</span></h2>
            <label className="field">Name<input className="input" required placeholder="Living room north" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <div className="form-grid">{fieldKeys.map((key) => <label key={key} className="field">{fieldLabels[key]}<input className="input" type="number" step="any" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}</div>
             <button type="submit" className="btn btn-primary btn-block" disabled={clearing}>Add wall</button>
          </form>}
        </section>

        {selectedWall && wallEdit && <section className="panel-section wall-details" aria-labelledby="wall-properties">
          <h2 id="wall-properties">Wall properties <span className="count">Straight</span></h2>
          <p className="wall-hint">Length: {selectedWall.length.toFixed(2)} m. {view === '2D'
            ? 'Drag the wall in the plan to move it.'
            : 'Hold Ctrl and left-drag in the viewport to move this wall.'} Connected endpoints move with it.</p>
          <form onSubmit={saveWall} className="wall-form">
            <label className="field">Name<input className="input" required value={wallEdit.name} onChange={(e) => changeProperty('name', e.target.value)} /></label>
            <div className="form-grid">{fieldKeys.map((key) => <label key={key} className="field">{fieldLabels[key]} (m)<input className="input" type="number" step="any" required value={wallEdit[key]} onChange={(e) => changeProperty(key, e.target.value)} /></label>)}</div>
            <label className="field">Tilt (°)<input className="input" type="number" min={-90} max={90} step="any" required value={wallEdit.tiltDegrees} onChange={(e) => changeProperty('tiltDegrees', e.target.value)} /></label>
            <button type="submit" className="btn btn-primary btn-block" disabled={!pendingWallForm}>Apply wall edit</button>
            {pendingWallForm && <button type="button" className="btn btn-block" onClick={discardPropertyDraft}>Discard wall edit</button>}
          </form>
          <button type="button" className="btn btn-danger btn-block" onClick={removeSelectedWall}>{deleting ? 'Deleting…' : 'Delete wall'}</button>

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
        {selectedPolygon && polygonEdit && <section className="panel-section wall-details" aria-labelledby="wall-properties">
          <h2 id="wall-properties">Wall properties <span className="count">Polygon</span></h2>
          <p className="wall-hint">{selectedPolygon.outline.length} corners. {view === '2D'
            ? 'Drag the outline’s interior to move the wall, or a blue corner to reshape it.'
            : 'Hold Ctrl and left-drag in the viewport to move this wall. Switch to 2D to reshape it.'}</p>
          <form onSubmit={savePolygon} className="wall-form">
            <label className="field">Name<input className="input" required value={polygonEdit.name} onChange={(e) => changeProperty('name', e.target.value)} /></label>
            <label className="field">Height (m)<input className="input" type="number" step="any" required value={polygonEdit.height} onChange={(e) => changeProperty('height', e.target.value)} /></label>
            <button type="submit" className="btn btn-primary btn-block" disabled={!pendingWallForm}>Apply wall edit</button>
            {pendingWallForm && <button type="button" className="btn btn-block" onClick={discardPropertyDraft}>Discard wall edit</button>}
          </form>
          <button type="button" className="btn btn-danger btn-block" onClick={removeSelectedWall}>{deleting ? 'Deleting…' : 'Delete wall'}</button>
        </section>}

        <section className="panel-section">
          <h2>Walls <span className="count">{wallCount}</span></h2>
          {wallCount === 0
            ? <p className="empty">No walls yet. Add your first wall to see it on the grid.</p>
            : <>
              {!selectedWallId && !anyDrawing && <p className="wall-hint">Select a wall to edit its properties. {view === '2D'
                ? 'Drag a wall to move it.' : 'Then hold Ctrl and left-drag in the viewport to move it.'}</p>}
              <ul className="wall-list">
                {walls.map((wall) => <li key={wall.id}><button type="button" disabled={anyDrawing} className={selectedWallId === wall.id ? 'selected' : ''} onClick={() => selectWall(wall.id)}><span>{wall.name}</span><small>{wall.length.toFixed(2)} m</small></button></li>)}
                {polygons.map((wall) => <li key={wall.id}><button type="button" disabled={anyDrawing} className={selectedWallId === wall.id ? 'selected' : ''} onClick={() => selectWall(wall.id)}><span>{wall.name}</span><small>{wall.outline.length} corners</small></button></li>)}
              </ul>
            </>}
          <button type="button" className="btn btn-danger btn-block" disabled={!canClear} onClick={clearAll}>{clearing ? 'Clearing…' : 'Clear all'}</button>
        </section>
        </fieldset>
      </div>
    </aside>
  </div>
}
