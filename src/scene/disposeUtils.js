import * as THREE from 'three';

/**
 * Recursively disposes geometries, materials, and non-shared textures belonging
 * to an Object3D subtree. Tracks disposed resources in Sets so shared materials
 * and geometries are only disposed once.
 * @param {THREE.Object3D} root
 * @param {ReadonlySet<THREE.Texture>} [sharedTextures]
 */
export function disposeObject3D(root, sharedTextures = new Set()) {
  /** @type {Set<THREE.BufferGeometry>} */
  const disposedGeometries = new Set();
  /** @type {Set<THREE.Material>} */
  const disposedMaterials = new Set();
  /** @type {Set<THREE.Texture>} */
  const disposedTextures = new Set();

  root.traverse((child) => {
    if (
      child instanceof THREE.Mesh ||
      child instanceof THREE.Line ||
      child instanceof THREE.LineSegments ||
      child instanceof THREE.Points
    ) {
      if (!disposedGeometries.has(child.geometry)) {
        disposedGeometries.add(child.geometry);
        child.geometry.dispose();
      }
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (disposedMaterials.has(material)) {
          continue;
        }
        disposedMaterials.add(material);
        if (
          material instanceof THREE.MeshStandardMaterial &&
          material.map &&
          !sharedTextures.has(material.map) &&
          !disposedTextures.has(material.map)
        ) {
          disposedTextures.add(material.map);
          material.map.dispose();
        }
        material.dispose();
      }
    }
  });
}
