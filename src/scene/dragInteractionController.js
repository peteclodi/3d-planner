import * as THREE from 'three';
import { ContextTargetKind } from '../domain/enums.js';

const RIGHT_CLICK_DRAG_THRESHOLD_PX = 5;

/**
 * @typedef {Object} ContextTarget
 * @property {import('../domain/enums.js').ContextTargetKindValue} kind
 * @property {string} [itemId]
 * @property {import('../domain/enums.js').DoorIdValue} [doorId]
 * @property {import('../domain/enums.js').WallIdValue} [wallId]
 */

/**
 * Handles direct pointer raycasting and floor-plane dragging of 3D furniture meshes,
 * the pink selection bounding box highlight, and right-click context menu detection
 * without interfering with OrbitControls right-drag panning.
 */
export class DragInteractionController {
  /**
   * @param {Object} options
   * @param {THREE.Scene} options.scene
   * @param {THREE.PerspectiveCamera} options.camera
   * @param {HTMLCanvasElement} options.domElement
   * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} options.controls
   * @param {THREE.Group} options.furnitureGroup
   * @param {THREE.Group} [options.roomGroup]
   * @param {(itemId: string | null) => void} options.onSelect
   * @param {(itemId: string, rawX: number, rawZ: number) => void} options.onMove
   * @param {(target: ContextTarget, clientX: number, clientY: number) => void} [options.onContextMenu]
   */
  constructor({
    scene,
    camera,
    domElement,
    controls,
    furnitureGroup,
    roomGroup,
    onSelect,
    onMove,
    onContextMenu,
  }) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.controls = controls;
    this.furnitureGroup = furnitureGroup;
    this.roomGroup = roomGroup ?? null;
    this.onSelect = onSelect;
    this.onMove = onMove;
    this.onContextMenu = onContextMenu ?? null;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.dragOffset = new THREE.Vector3();

    /** @type {string | null} */
    this.draggingItemId = null;
    /** @type {THREE.Object3D | null} */
    this.draggingObject = null;

    /** @type {{ x: number, y: number } | null} */
    this.rightDownPos = null;

    this.selectionBox = new THREE.BoxHelper(
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)),
      0xf472b6
    );
    this.selectionBox.visible = false;
    this.scene.add(this.selectionBox);

    /** @private */
    this.handlePointerDown = (/** @type {PointerEvent} */ event) => {
      if (event.button === 2) {
        this.rightDownPos = { x: event.clientX, y: event.clientY };
        return;
      }
      if (event.button !== 0) {
        return;
      }
      this.updatePointer(event);
      this.raycaster.setFromCamera(this.pointer, this.camera);

      const hits = this.raycaster.intersectObjects(this.furnitureGroup.children, true);
      if (hits.length === 0) {
        this.onSelect(null);
        return;
      }

      let obj = hits[0].object;
      while (obj.parent && obj.parent !== this.furnitureGroup) {
        obj = obj.parent;
      }
      const itemId = typeof obj.userData.itemId === 'string' ? obj.userData.itemId : null;
      if (!itemId) {
        return;
      }

      this.onSelect(itemId);
      this.draggingItemId = itemId;
      this.draggingObject = obj;
      this.controls.enabled = false;

      const intersectPt = new THREE.Vector3();
      this.raycaster.ray.intersectPlane(this.dragPlane, intersectPt);
      this.dragOffset.copy(obj.position).sub(intersectPt);
    };

    /** @private */
    this.handlePointerMove = (/** @type {PointerEvent} */ event) => {
      if (!this.draggingItemId || !this.draggingObject) {
        return;
      }
      this.updatePointer(event);
      this.raycaster.setFromCamera(this.pointer, this.camera);

      const intersectPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.dragPlane, intersectPt)) {
        const rawX = intersectPt.x + this.dragOffset.x;
        const rawZ = intersectPt.z + this.dragOffset.z;
        this.onMove(this.draggingItemId, rawX, rawZ);
      }
    };

    /** @private */
    this.handlePointerUp = (/** @type {PointerEvent} */ event) => {
      if (event.button === 2 && this.rightDownPos) {
        const dist = Math.hypot(
          event.clientX - this.rightDownPos.x,
          event.clientY - this.rightDownPos.y
        );
        this.rightDownPos = null;
        if (dist <= RIGHT_CLICK_DRAG_THRESHOLD_PX && this.onContextMenu) {
          const target = this.pickContextTarget(event);
          this.onContextMenu(target, event.clientX, event.clientY);
        }
        return;
      }
      if (this.draggingItemId !== null) {
        this.draggingItemId = null;
        this.draggingObject = null;
        this.controls.enabled = true;
      }
    };

    /** @private */
    this.handleContextMenu = (/** @type {MouseEvent} */ event) => {
      event.preventDefault();
    };

    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('pointerup', this.handlePointerUp);
  }

  /**
   * @private
   * @param {PointerEvent} event
   * @returns {ContextTarget}
   */
  pickContextTarget(event) {
    this.updatePointer(event);
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const furnitureHits = this.raycaster.intersectObjects(this.furnitureGroup.children, true);
    if (furnitureHits.length > 0) {
      let obj = furnitureHits[0].object;
      while (obj.parent && obj.parent !== this.furnitureGroup) {
        obj = obj.parent;
      }
      if (typeof obj.userData.itemId === 'string') {
        return { kind: ContextTargetKind.FURNITURE, itemId: obj.userData.itemId };
      }
    }

    if (this.roomGroup) {
      const roomHits = this.raycaster.intersectObjects(this.roomGroup.children, true);
      for (const hit of roomHits) {
        if (!hit.object.visible) {
          continue;
        }
        /** @type {THREE.Object3D | null} */
        let cursor = hit.object;
        while (cursor && cursor !== this.roomGroup) {
          if (cursor.userData.contextTarget) {
            return /** @type {ContextTarget} */ (cursor.userData.contextTarget);
          }
          cursor = cursor.parent;
        }
      }
    }

    return { kind: ContextTargetKind.ROOM };
  }

  /**
   * @private
   * @param {PointerEvent} event
   */
  updatePointer(event) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  /**
   * Updates the selection highlight box to wrap the given object (or hides it).
   * @param {THREE.Object3D | null} targetObject
   */
  setSelectionObject(targetObject) {
    if (!targetObject) {
      this.selectionBox.visible = false;
      return;
    }
    this.selectionBox.setFromObject(targetObject);
    this.selectionBox.visible = true;
  }

  /**
   * Detaches event listeners and disposes the selection helper.
   */
  destroy() {
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.scene.remove(this.selectionBox);
    this.selectionBox.dispose();
  }
}
