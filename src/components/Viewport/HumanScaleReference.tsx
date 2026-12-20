import React from 'react'

/**
 * Semi-transparent 1.80m human silhouette at x = -1.5, z = 0 for immediate game-scale reference.
 */
export const HumanScaleReference: React.FC = () => {
  const matProps = {
    color: '#38bdf8',
    transparent: true,
    opacity: 0.24,
    roughness: 0.6,
    metalness: 0.1,
    depthWrite: false
  }

  return (
    <group position={[-1.5, 0, 0]} name="__HumanScaleReference_180cm">
      {/* Left & Right Legs (0.00m - 0.85m) */}
      <mesh position={[-0.1, 0.425, 0]} raycast={() => null}>
        <capsuleGeometry args={[0.075, 0.7, 4, 8]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
      <mesh position={[0.1, 0.425, 0]} raycast={() => null}>
        <capsuleGeometry args={[0.075, 0.7, 4, 8]} />
        <meshStandardMaterial {...matProps} />
      </mesh>

      {/* Torso (0.85m - 1.48m) */}
      <mesh position={[0, 1.16, 0]} raycast={() => null}>
        <capsuleGeometry args={[0.16, 0.36, 4, 10]} />
        <meshStandardMaterial {...matProps} />
      </mesh>

      {/* Arms */}
      <mesh position={[-0.25, 1.14, 0]} rotation={[0, 0, 0.08]} raycast={() => null}>
        <capsuleGeometry args={[0.055, 0.46, 4, 8]} />
        <meshStandardMaterial {...matProps} />
      </mesh>
      <mesh position={[0.25, 1.14, 0]} rotation={[0, 0, -0.08]} raycast={() => null}>
        <capsuleGeometry args={[0.055, 0.46, 4, 8]} />
        <meshStandardMaterial {...matProps} />
      </mesh>

      {/* Neck & Head (top at ~1.80m) */}
      <mesh position={[0, 1.66, 0]} raycast={() => null}>
        <sphereGeometry args={[0.115, 12, 12]} />
        <meshStandardMaterial {...matProps} />
      </mesh>

      {/* Ground ring */}
      <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[0.28, 0.32, 24]} />
        <meshBasicMaterial color="#38bdf8" transparent opacity={0.35} />
      </mesh>
    </group>
  )
}
