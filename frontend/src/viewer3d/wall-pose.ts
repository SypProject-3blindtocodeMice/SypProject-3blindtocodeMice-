import type { Wall } from '../model/wall.ts'

export type WallShape = Pick<Wall, 'start' | 'end' | 'length' | 'height' | 'thickness' | 'tiltDegrees'>

export function wallPose(wall: WallShape) {
  const start = wall.start ?? { x: 0, z: 0 }
  const end = wall.end ?? { x: 0, z: 0 }
  const tilt = wall.tiltDegrees * Math.PI / 180
  return {
    centerX: (start.x + end.x) / 2,
    centerZ: (start.z + end.z) / 2,
    baseHeight: Math.abs(Math.sin(tilt)) * wall.thickness / 2,
    // Three.js rotates local +X toward -Z for positive Y angles.
    yaw: -Math.atan2(end.z - start.z, end.x - start.x),
    tilt,
  }
}
