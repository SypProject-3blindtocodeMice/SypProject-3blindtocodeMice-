import { useTexture } from '@react-three/drei'
import { Suspense } from 'react'
import { DoubleSide, SRGBColorSpace } from 'three'
import doorWood from '../assets/door-wood.svg'
import windowGlass from '../assets/window-glass.svg'
import type { Opening } from '../model/opening'

const noRaycast = () => {}

function WoodMaterial() {
  const map = useTexture(doorWood)
  map.colorSpace = SRGBColorSpace
  return <meshStandardMaterial map={map} roughness={0.82} />
}

function GlassMaterial() {
  const map = useTexture(windowGlass)
  map.colorSpace = SRGBColorSpace
  return <meshBasicMaterial side={DoubleSide} map={map} transparent opacity={0.4} depthWrite={false} />
}

function Trim({ position, size, color }: {
  position: [number, number, number]; size: [number, number, number]; color: string
}) {
  return <mesh position={position} raycast={noRaycast}>
    <boxGeometry args={size} />
    <meshStandardMaterial color={color} roughness={0.65} />
  </mesh>
}

export function OpeningFinish({ opening, thickness }: { opening: Opening; thickness: number }) {
  const { width, height, kind } = opening
  const door = kind === 'door'
  const trim = Math.min(door ? 0.045 : 0.055, width / 5, height / 5)
  const depth = Math.min(0.13, thickness * 0.92)
  const innerWidth = width - 2 * trim
  const innerHeight = height - (door ? trim : 2 * trim)
  const frameColor = door ? '#704929' : '#e1e7eb'
  const leafDepth = Math.min(0.042, depth * 0.6)
  const handleX = innerWidth * 0.34
  const handleY = -height * 0.04

  return <>
    {[-1, 1].map((side) => <Trim key={side} position={[side * (width - trim) / 2, 0, 0]}
      size={[trim, height, depth]} color={frameColor} />)}
    <Trim position={[0, (height - trim) / 2, 0]} size={[innerWidth, trim, depth]} color={frameColor} />
    {door ? <>
      <mesh position={[0, -trim / 2, 0]} raycast={noRaycast}>
        <boxGeometry args={[innerWidth, innerHeight, leafDepth]} />
        <Suspense fallback={<meshStandardMaterial color="#b47b50" roughness={0.82} />}>
          <WoodMaterial />
        </Suspense>
      </mesh>
      {[-1, 1].map((side) => <Trim key={side} position={[handleX, handleY, side * (leafDepth / 2 + depth * 0.11)]}
        size={[Math.min(0.11, innerWidth * 0.2), Math.min(0.022, innerHeight * 0.12), depth * 0.23]} color="#bdc0c4" />)}
    </> : <>
      <Trim position={[0, -(height - trim) / 2, 0]} size={[innerWidth, trim, depth]} color={frameColor} />
      {width >= 0.6 && <Trim position={[0, 0, 0]} size={[trim * 0.75, innerHeight, depth]} color={frameColor} />}
      <mesh raycast={noRaycast}>
        <planeGeometry args={[innerWidth, innerHeight]} />
        <Suspense fallback={<meshBasicMaterial side={DoubleSide} color="#9dcbdf" transparent opacity={0.4} depthWrite={false} />}>
          <GlassMaterial />
        </Suspense>
      </mesh>
    </>}
  </>
}
