import * as THREE from 'three';

/**
 * Recursively disposes geometries and materials belonging to an Object3D subtree.
 * Skips textures that are explicitly marked as shared (owned by TextureProvider).
 * @param {THREE.Object3D} root
 * @param {ReadonlySet<THREE.Texture>} [sharedTextures]
 */
export function disposeObject3D(root, sharedTextures = new Set()) {
  root.traverse((child) => {
    if (
      child instanceof THREE.Mesh ||
      child instanceof THREE.Line ||
      child instanceof THREE.LineSegments
    ) {
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (
          material instanceof THREE.MeshStandardMaterial &&
          material.map &&
          !sharedTextures.has(material.map)
        ) {
          material.map.dispose();
        }
        material.dispose();
      }
    }
  });
}
