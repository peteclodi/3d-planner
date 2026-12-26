import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraPreset } from '../src/domain/enums.js';
import { DEFAULT_ROOM_CONFIG } from '../src/domain/roomConfig.js';
import { CameraController, computeResponsiveCameraScale } from '../src/scene/cameraController.js';

describe('cameraController', () => {
  it('computes responsive scale as 1 for landscape/square and increases for portrait', () => {
    expect(computeResponsiveCameraScale(16 / 9)).toBe(1);
    expect(computeResponsiveCameraScale(1)).toBe(1);
    expect(computeResponsiveCameraScale(Number.NaN)).toBe(1);
    expect(computeResponsiveCameraScale(768 / 1024)).toBeCloseTo(1024 / 768);
    expect(computeResponsiveCameraScale(411 / 770)).toBeCloseTo(1.85);
    expect(computeResponsiveCameraScale(0.3)).toBe(1.85);
  });

  it('scales preset camera distance outward on portrait aspect ratios', () => {
    const landscapeCam = new THREE.PerspectiveCamera(48, 16 / 9, 1, 1500);
    const landscapeControls =
      /** @type {import('three/addons/controls/OrbitControls.js').OrbitControls} */ ({
        target: new THREE.Vector3(),
        update() {},
      });
    const landscapeCtrl = new CameraController(landscapeCam, landscapeControls);
    landscapeCtrl.applyPreset(CameraPreset.PERSPECTIVE, DEFAULT_ROOM_CONFIG);
    const landscapeDist = landscapeCam.position.distanceTo(landscapeControls.target);

    const portraitCam = new THREE.PerspectiveCamera(48, 411 / 770, 1, 1500);
    const portraitControls =
      /** @type {import('three/addons/controls/OrbitControls.js').OrbitControls} */ ({
        target: new THREE.Vector3(),
        update() {},
      });
    const portraitCtrl = new CameraController(portraitCam, portraitControls);
    portraitCtrl.applyPreset(CameraPreset.PERSPECTIVE, DEFAULT_ROOM_CONFIG);
    const portraitDist = portraitCam.position.distanceTo(portraitControls.target);

    expect(portraitDist).toBeCloseTo(landscapeDist * 1.85, 2);
  });
});
