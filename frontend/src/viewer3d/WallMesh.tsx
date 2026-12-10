import type { ThreeEvent } from '@react-three/fiber'
import { useMemo } from 'react'
import { solidWallPanels, type Opening } from '../model/opening'
import { wallPose, type WallShape } from './wall-pose'

type WallMeshProps = {
  wall: WallShape & { id?: string }
  selected?: boolean
  onSelect?: (id: string) => void
  draft?: 'pinned' | 'preview'
  openings?: readonly Opening[]
}

const noOpenings: readonly Opening[] = []

export function WallMesh({ wall, selected, onSelect, draft, openings = noOpenings }: WallMeshProps) {
  const { centerX, centerZ, baseHeight, yaw, tilt } = wallPose(wall)
  const panels = useMemo(() => solidWallPanels(wall.length, wall.height, tilt ? noOpenings : openings),
    [wall.length, wall.height, tilt, openings])

  function handleClick(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    if (wall.id) onSelect?.(wall.id)
  }

  return (
    <group position={[centerX, baseHeight, centerZ]} rotation={[0, yaw, 0]}>
      <group rotation={[tilt, 0, 0]}>
        {panels.map(({ left, right, bottom, top }) =>
          <mesh key={`${left}:${right}:${bottom}:${top}`} position={[(left + right - wall.length) / 2, (bottom + top) / 2, 0]}
            userData={wall.id ? { wallId: wall.id } : undefined} onClick={onSelect ? handleClick : undefined}>
            <boxGeometry args={[right - left, top - bottom, wall.thickness]} />
            <meshStandardMaterial color={draft ? '#84dcff' : selected ? '#ffd180' : '#8296a9'} transparent={!!draft} opacity={draft === 'preview' ? 0.35 : draft ? 0.65 : 1} depthWrite={!draft} />
          </mesh>)}
      </group>
    </group>
  )
}
