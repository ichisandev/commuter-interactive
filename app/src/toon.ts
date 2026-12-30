import * as THREE from 'three';

/**
 * Architectural PBR material factory replacing the 3-step toon shader.
 * Uses matte mineral defaults so painted rail stock, concrete massing,
 * and terrain read with natural light and shadow.
 */
export function architecturalMaterial(
  params: THREE.MeshStandardMaterialParameters = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    roughness: 0.88,
    metalness: 0.04,
    ...params,
  });
}

export const toonMaterial = architecturalMaterial;
