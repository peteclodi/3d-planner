import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { disposeObject3D } from '../src/scene/disposeUtils.js';

describe('disposeObject3D', () => {
  it('disposes shared geometries, materials, and non-shared textures only once', () => {
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    const ownMap = new THREE.Texture();
    const sharedMap = new THREE.Texture();
    const sharedMat = new THREE.MeshStandardMaterial({ map: ownMap });
    const protectedMat = new THREE.MeshStandardMaterial({ map: sharedMap });

    const group = new THREE.Group();
    const meshA = new THREE.Mesh(sharedGeo, sharedMat);
    const meshB = new THREE.Mesh(sharedGeo, [sharedMat, protectedMat]);
    const line = new THREE.Line(sharedGeo, sharedMat);
    group.add(meshA, meshB, line);

    const geoDispose = vi.spyOn(sharedGeo, 'dispose');
    const matDispose = vi.spyOn(sharedMat, 'dispose');
    const protectedMatDispose = vi.spyOn(protectedMat, 'dispose');
    const ownMapDispose = vi.spyOn(ownMap, 'dispose');
    const sharedMapDispose = vi.spyOn(sharedMap, 'dispose');

    disposeObject3D(group, new Set([sharedMap]));

    expect(geoDispose).toHaveBeenCalledTimes(1);
    expect(matDispose).toHaveBeenCalledTimes(1);
    expect(protectedMatDispose).toHaveBeenCalledTimes(1);
    expect(ownMapDispose).toHaveBeenCalledTimes(1);
    expect(sharedMapDispose).not.toHaveBeenCalled();
  });
});
