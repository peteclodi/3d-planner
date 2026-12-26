import * as THREE from 'three';

/**
 * Handles direct pointer raycasting and floor-plane dragging of 3D furniture meshes,
 * plus the pink selection bounding box highlight.
 */
export class DragInteractionController {
  /**
   * @param {Object} options
   * @param {THREE.Scene} options.scene
   * @param {THREE.PerspectiveCamera} options.camera
   * @param {HTMLCanvasElement} options.domElement
   * @param {import('three/addons/controls/OrbitControls.js').OrbitControls} options.controls
   * @param {THREE.Group} options.furnitureGroup
   * @param {(itemId: string | null) => void} options.onSelect
   * @param {(itemId: string, rawX: number, rawZ: number) => void} options.onMove
   */
  constructor({ scene, camera, domElement, controls, furnitureGroup, onSelect, onMove }) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.controls = controls;
    this.furnitureGroup = furnitureGroup;
    this.onSelect = onSelect;
    this.onMove = onMove;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.dragOffset = new THREE.Vector3();

    /** @type {string | null} */
    this.draggingItemId = null;
    /** @type {THREE.Object3D | null} */
    this.draggingObject = null;

    this.selectionBox = new THREE.BoxHelper(
      new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)),
      0xf472b6
    );
    this.selectionBox.visible = false;
    this.scene.add(this.selectionBox);

    /** @private */
    this.handlePointerDown = (/** @type {PointerEvent} */ event) => {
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
    this.handlePointerUp = () => {
      if (this.draggingItemId !== null) {
        this.draggingItemId = null;
        this.draggingObject = null;
        this.controls.enabled = true;
      }
    };

    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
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
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.scene.remove(this.selectionBox);
    this.selectionBox.dispose();
  }
}
