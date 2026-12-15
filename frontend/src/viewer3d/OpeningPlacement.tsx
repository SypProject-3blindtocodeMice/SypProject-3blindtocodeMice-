import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import type { Group } from 'three'
import { openingAt, openingProblem, type Opening, type OpeningEdit, type OpeningKind, type OpeningSize } from '../model/opening'
import type { Wall } from '../model/wall'
import { OpeningPreview } from './OpeningMarker'
import { usePlanPointer } from './plan-pointer'
import { viewCubePointerDowns } from './viewcube'

export type OpeningTool = { kind: OpeningKind; size: OpeningSize | null; move?: Opening }
export type OpeningPlacementControls = {
  tool: OpeningTool
  disabled: boolean
  adjusting: boolean
  onPick: (edit: OpeningEdit) => void
  onInvalid: (message: string) => void
}

type Preview = { edit: OpeningEdit; wall: Wall; error: string | null }
type OpeningTarget = { wall: Wall; along: number; height: number | null }

function previewAt(target: OpeningTarget, tool: OpeningTool, openings: readonly Opening[]): Preview | string {
  const { wall, along, height } = target
  if (!tool.size) return 'Enter valid opening dimensions before placing it.'
  const edit = openingAt(wall, tool.kind, along, height, tool.size)
  return { edit, wall, error: openingProblem(edit, wall, openings, tool.move?.id) }
}

export function OpeningPlacement({ meshes, plan, walls, openings, controls }: {
  meshes: RefObject<Group | null>; plan: boolean; walls: readonly Wall[]; openings: readonly Opening[];
  controls: OpeningPlacementControls
}) {
  const { canvas, rayAt } = usePlanPointer()
  const [target, setTarget] = useState<OpeningTarget | null>(null)
  // Keep the aim point separate from the size so a keypress resizes the preview
  // in place, even when there is no new pointer event.
  const preview = target && previewAt(target, controls.tool, openings)

  function pick(event: PointerEvent): OpeningTarget | string | null {
    const ray = rayAt(event)
    if (!ray || !meshes.current || document.elementFromPoint(event.clientX, event.clientY) !== canvas) return null
    meshes.current.updateWorldMatrix(true, true)
    const hit = ray.intersectObject(meshes.current, true).find((item) => typeof item.object.userData.wallId === 'string')
    if (!hit) return null
    const wall = walls.find(({ id }) => id === hit.object.userData.wallId)
    if (!wall || wall.tiltDegrees) return 'Doors and windows need an upright straight wall.'
    if (controls.tool.move && controls.tool.move.hostWallId !== wall.id) return 'Choose a new position on the same wall.'
    const along = ((hit.point.x - wall.start.x) * (wall.end.x - wall.start.x) +
      (hit.point.z - wall.start.z) * (wall.end.z - wall.start.z)) / wall.length
    return { wall, along, height: plan ? null : hit.point.y }
  }

  const hover = useEffectEvent((event: PointerEvent) => {
    if (controls.adjusting && target) return
    const hit = !controls.disabled && !event.buttons ? pick(event) : null
    setTarget(typeof hit === 'string' ? null : hit)
  })

  const canPlace = useEffectEvent(() => !controls.disabled && !controls.adjusting)
  const place = useEffectEvent((event: PointerEvent) => {
    if (controls.disabled || controls.adjusting) return
    const hit = pick(event)
    const candidate = hit && typeof hit !== 'string' ? previewAt(hit, controls.tool, openings) : hit
    if (typeof candidate === 'string') controls.onInvalid(candidate)
    else if (candidate?.error) controls.onInvalid(candidate.error)
    else if (candidate) controls.onPick(candidate.edit)
  })

  useEffect(() => {
    const active = new Set<number>()
    let press: PointerEvent | null = null
    function down(event: PointerEvent) {
      active.add(event.pointerId)
      press = canPlace() && active.size === 1 && event.isPrimary && event.button === 0 &&
        !event.ctrlKey && !event.metaKey && !event.altKey ? event : null
    }
    function track(event: PointerEvent) {
      if (press?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > 4) press = null
    }
    function up(event: PointerEvent) {
      active.delete(event.pointerId)
      if (press?.pointerId !== event.pointerId) return
      const start = press
      press = null
      if (!viewCubePointerDowns.has(start) && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) <= 4)
        place(event)
    }
    function clear() { setTarget(null); press = null }
    function cancel(event: PointerEvent) { active.delete(event.pointerId); clear() }
    function blur() { active.clear(); clear() }
    const move = (event: PointerEvent) => hover(event)
    canvas.addEventListener('pointerdown', down)
    canvas.addEventListener('pointermove', move)
    canvas.addEventListener('pointerleave', clear)
    canvas.addEventListener('wheel', clear, { passive: true })
    window.addEventListener('pointermove', track)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', blur)
    return () => {
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', clear)
      canvas.removeEventListener('wheel', clear)
      window.removeEventListener('pointermove', track)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', blur)
    }
  }, [canvas])

  return !controls.disabled && preview && typeof preview !== 'string' && <OpeningPreview opening={preview.edit} wall={preview.wall}
    plan={plan} invalid={!!preview.error} />
}
