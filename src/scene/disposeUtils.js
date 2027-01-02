import * as THREE from 'three';

/**
 * Disposes a texture if it is not in `sharedTextures` and has not already been disposed.
 * @param {unknown} tex
 * @param {ReadonlySet<THREE.Texture>} sharedTextures
 * @param {Set<THREE.Texture>} disposedTextures
 */
function disposeNonSharedTexture(tex, sharedTextures, disposedTextures) {
  if (tex instanceof THREE.Texture && !sharedTextures.has(tex) && !disposedTextures.has(tex)) {
    disposedTextures.add(tex);
    tex.dispose();
  }
}

/**
 * Recursively disposes non-pooled geometries, materials, and non-shared textures
 * (`map` and `bumpMap`) belonging to an Object3D subtree. Geometries tagged with
 * `geometry.userData.sharedPoolGeometry === true` are preserved across rebuilds.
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
    if (!(
      child instanceof THREE.Mesh ||
      child instanceof THREE.Line ||
      child instanceof THREE.LineSegments ||
      child instanceof THREE.Points
    )) {
      return;
    }
    if (
      child.geometry &&
      child.geometry.userData?.sharedPoolGeometry !== true &&
      !disposedGeometries.has(child.geometry)
    ) {
      disposedGeometries.add(child.geometry);
      child.geometry.dispose();
    }
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      if (!material || disposedMaterials.has(material)) {
        continue;
      }
      disposedMaterials.add(material);
      if ('map' in material) {
        disposeNonSharedTexture(material.map, sharedTextures, disposedTextures);
      }
      if ('bumpMap' in material) {
        disposeNonSharedTexture(material.bumpMap, sharedTextures, disposedTextures);
      }
      material.dispose();
    }
  });
}
