import { Edges } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { DoubleSide } from 'three'
import { openingFits, type Opening, type OpeningEdit } from '../model/opening'
import type { Wall } from '../model/wall'
import { OpeningFinish } from './OpeningFinish'
import { wallPose } from './wall-pose'

const noRaycast = () => {}

export function OpeningMarker({ opening, wall, plan, selected, onSelect }: {
  opening: Opening; wall: Wall; plan: boolean; selected: boolean; onSelect?: (id: string) => void
}) {
  const { centerX, centerZ, yaw } = wallPose(wall)
  const x = opening.offset + (opening.width - wall.length) / 2
  const color = selected ? '#ffd180' : opening.kind === 'door' ? '#bce4b5' : '#84dcff'
  function select(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation()
    onSelect?.(opening.id)
  }
  const y = plan ? wall.height + 0.015 : opening.sillHeight + opening.height / 2
  if (wall.tiltDegrees || !openingFits(opening, wall)) return null
  return <group position={[centerX, 0, centerZ]} rotation={[0, yaw, 0]}>
    <group position={[x, y, 0]}>
      <mesh rotation={plan ? [-Math.PI / 2, 0, 0] : undefined}
        userData={{ openingId: opening.id, wallId: wall.id }} onClick={onSelect ? select : undefined}>
        <planeGeometry args={[opening.width, plan ? wall.thickness + 0.065 : opening.height]} />
        {/* The pick surface spans the cutout independently of the visible frame and finish. */}
        <meshBasicMaterial side={DoubleSide} color={color} colorWrite={plan} depthWrite={plan} />
      </mesh>
      {!plan && <OpeningFinish opening={opening} thickness={wall.thickness} />}
      {!plan && selected && [-1, 1].map((side) => <mesh key={side}
        position={[0, 0, side * (wall.thickness / 2 + 0.001)]} raycast={noRaycast}>
        <planeGeometry args={[opening.width, opening.height]} />
        <meshBasicMaterial colorWrite={false} depthWrite={false} />
        <Edges color={color} raycast={noRaycast} />
      </mesh>)}
    </group>
  </group>
}

export function OpeningPreview({ opening, wall, plan, invalid }: {
  opening: OpeningEdit; wall: Wall; plan: boolean; invalid: boolean
}) {
  const { centerX, centerZ, yaw } = wallPose(wall)
  const x = opening.offset + (opening.width - wall.length) / 2
  const y = plan ? wall.height + 0.038 : opening.sillHeight + opening.height / 2
  const color = invalid ? '#ff8787' : '#84dcff'
  return <group position={[centerX, 0, centerZ]} rotation={[0, yaw, 0]}>
    <mesh position={[x, y, 0]} raycast={noRaycast}>
      <boxGeometry args={[opening.width, plan ? 0.012 : opening.height, wall.thickness + 0.08]} />
      <meshBasicMaterial color={color} transparent opacity={0.45} depthWrite={false} />
      <Edges color={color} raycast={noRaycast} />
    </mesh>
  </group>
}
