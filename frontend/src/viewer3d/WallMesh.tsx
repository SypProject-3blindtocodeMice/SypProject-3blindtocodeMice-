import type { ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { useMemo, useRef } from 'react'
import { isPolygonWall, type Point2, type Wall } from '../model/wall'
import { wallPose, type WallShape } from './wall-pose'

type WallMeshProps = {
  wall: (WallShape & { id?: string }) | Wall
  selected?: boolean
  onSelect?: (id: string) => void
  draft?: 'pinned' | 'preview'
  onCornerDrag?: (wallId: string, index: number, point: Point2) => void
  onCornerDragEnd?: (wallId: string, index: number, point: Point2) => void
}

const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0))
const hit = new THREE.Vector3()

function PolygonMesh({ wall, selected, onSelect, draft, onCornerDrag, onCornerDragEnd }: { wall: Wall & { kind: 'polygon'; points: Point2[]; id: string }; selected?: boolean; onSelect?: (id: string) => void; draft?: 'pinned' | 'preview'; onCornerDrag?: WallMeshProps['onCornerDrag']; onCornerDragEnd?: WallMeshProps['onCornerDragEnd'] }) {
  const dragIndex = useRef<number | null>(null)
  const shape = useMemo(() => {
    const s = new THREE.Shape()
    wall.points.forEach((p, i) => i === 0 ? s.moveTo(p.x, -p.z) : s.lineTo(p.x, -p.z))
    s.closePath()
    return s
  }, [wall.points])
  const geom = useMemo(() => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: wall.height, bevelEnabled: false })
    g.rotateX(-Math.PI / 2)
    return g
  }, [shape, wall.height])

  function pointFromEvent(e: ThreeEvent<PointerEvent>): Point2 | null {
    if (!e.ray.intersectPlane(floor, hit)) return null
    return { x: Math.round(hit.x * 1000) / 1000, z: Math.round(hit.z * 1000) / 1000 }
  }

  return <group>
    <mesh geometry={geom} onClick={(e) => { e.stopPropagation(); onSelect?.(wall.id) }}>
      <meshStandardMaterial color={draft ? '#84dcff' : selected ? '#ffd180' : '#8296a9'} transparent={!!draft} opacity={draft === 'preview' ? 0.35 : draft ? 0.65 : 1} depthWrite={!draft} side={THREE.DoubleSide} />
    </mesh>
    {selected && !draft && wall.points.map((p, i) => (
      <mesh key={i} position={[p.x, wall.height + 0.05, p.z]}
        onPointerDown={(e) => { e.stopPropagation(); dragIndex.current = i; (e.target as any).setPointerCapture?.(e.pointerId) }}
        onPointerMove={(e) => { if (dragIndex.current !== i) return; e.stopPropagation(); const pt = pointFromEvent(e); if (pt) onCornerDrag?.(wall.id, i, pt) }}
        onPointerUp={(e) => { if (dragIndex.current !== i) return; e.stopPropagation(); const pt = pointFromEvent(e); dragIndex.current = null; if (pt) onCornerDragEnd?.(wall.id, i, pt) }}>
        <sphereGeometry args={[0.14, 14, 14]} />
        <meshBasicMaterial color="#ffcc66" />
      </mesh>
    ))}
  </group>
}

export function WallMesh({ wall, selected, onSelect, draft, onCornerDrag, onCornerDragEnd }: WallMeshProps) {
  if ('kind' in wall && isPolygonWall(wall as Wall)) {
    return <PolygonMesh wall={wall as any} selected={selected} onSelect={onSelect} draft={draft} onCornerDrag={onCornerDrag} onCornerDragEnd={onCornerDragEnd} />
  }

  const seg = wall as WallShape & { id?: string }
  const { centerX, centerZ, baseHeight, yaw, tilt } = wallPose(seg)

  function handleClick(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    if (seg.id) onSelect?.(seg.id)
  }

  return (
    <group position={[centerX, baseHeight, centerZ]} rotation={[0, yaw, 0]}>
      <group rotation={[tilt, 0, 0]}>
        <mesh position={[0, seg.height / 2, 0]} onClick={onSelect ? handleClick : undefined}>
          <boxGeometry args={[seg.length, seg.height, seg.thickness]} />
          <meshStandardMaterial color={draft ? '#84dcff' : selected ? '#ffd180' : '#8296a9'} transparent={!!draft} opacity={draft === 'preview' ? 0.35 : draft ? 0.65 : 1} depthWrite={!draft} />
        </mesh>
      </group>
    </group>
  )
}
