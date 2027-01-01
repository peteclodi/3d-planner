import * as THREE from 'three';
import { ContextTargetKind } from '../domain/enums.js';

const RIGHT_CLICK_DRAG_THRESHOLD_PX = 5;
const LEFT_CLICK_DRAG_THRESHOLD_PX = 5;
export const TOUCH_DRAG_THRESHOLD_PX = 7;
const LONG_PRESS_DURATION_MS = 500;
const LONG_PRESS_MOVE_THRESHOLD_PX = 8;

/**
 * @typedef {Object} ContextTarget
 * @property {import('../domain/enums.js').ContextTargetKindValue} kind
 * @property {string} [itemId]
 * @property {import('../domain/enums.js').DoorIdValue} [doorId]
 * @property {import('../domain/enums.js').WallIdValue} [wallId]
 * @property {string} [featureId]
 * @property {string} [label]
 */

/**
 * @typedef {Object} FeatureTarget
 * @property {import('../domain/enums.js').ContextTargetKindValue} kind
 * @property {string} featureId
 * @property {string} label
 */

/**
 * @typedef {Object} HoverInfo
 * @property {string} label
 * @property {string} hint
 */

/**
 * Handles direct pointer raycasting and floor-plane dragging of 3D furniture meshes,
 * the pink selection bounding box highlight, multi-touch drag cancellation,
 * and right-click / touch long-press context menu detection.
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
   * @param {(hover: HoverInfo | null, clientX: number, clientY: number) => void} [options.onHover]
   * @param {(feature: FeatureTarget | null, clientX: number, clientY: number) => void} [options.onSelectFeature]
   * @param {() => boolean} [options.canDragFurniture]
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
    onHover,
    onSelectFeature,
    canDragFurniture,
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
    this.onHover = onHover ?? null;
    this.onSelectFeature = onSelectFeature ?? null;
    this.canDragFurniture = canDragFurniture ?? (() => true);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.dragOffset = new THREE.Vector3();

    /** @type {string | null} */
    this.draggingItemId = null;
    /** @type {THREE.Object3D | null} */
    this.draggingObject = null;
    /**
     * Pending single-finger touch on a furniture item waiting for `TOUCH_DRAG_THRESHOLD_PX`
     * movement before locking into floor-plane drag and disabling `OrbitControls`.
     * @type {{ pointerId: number, itemId: string, object: THREE.Object3D, startX: number, startY: number } | null}
     */
    this.pendingTouchDrag = null;

    /** @type {Set<number>} */
    this.activePointers = new Set();
    /** @type {{ x: number, y: number } | null} */
    this.rightDownPos = null;
    /** @type {{ x: number, y: number } | null} */
    this.leftDownPos = null;
    /** @type {number | null} */
    this.longPressTimer = null;
    /** @type {{ x: number, y: number } | null} */
    this.longPressOrigin = null;

    this.selectionBoxTarget = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial()
    );
    this.selectionBox = new THREE.BoxHelper(this.selectionBoxTarget, 0xf472b6);
    this.selectionBox.visible = false;
    this.scene.add(this.selectionBox);

    /** @private */
    this.handlePointerDown = (/** @type {PointerEvent} */ event) => {
      this.activePointers.add(event.pointerId);

      // Multi-touch gesture (pinch-zoom / two-finger pan): yield to OrbitControls
      if (this.activePointers.size > 1) {
        this.cancelLongPress();
        this.cancelFurnitureDrag();
        return;
      }

      if (event.button === 2) {
        this.rightDownPos = { x: event.clientX, y: event.clientY };
        return;
      }
      if (event.button !== 0) {
        return;
      }

      if (event.pointerType === 'touch' && this.onContextMenu) {
        this.startLongPress(event);
      }

      this.updatePointer(event);
      this.raycaster.setFromCamera(this.pointer, this.camera);

      const hits = this.raycaster.intersectObjects(this.furnitureGroup.children, true);
      if (hits.length === 0) {
        this.onSelect(null);
        this.leftDownPos = { x: event.clientX, y: event.clientY };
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

      this.leftDownPos = null;
      this.onSelectFeature?.(null, event.clientX, event.clientY);
      this.onHover?.(null, event.clientX, event.clientY);
      this.onSelect(itemId);

      if (!this.canDragFurniture()) {
        return;
      }

      if (event.pointerType === 'touch') {
        this.pendingTouchDrag = {
          pointerId: event.pointerId,
          itemId,
          object: obj,
          startX: event.clientX,
          startY: event.clientY,
        };
        return;
      }

      this.draggingItemId = itemId;
      this.draggingObject = obj;
      this.controls.enabled = false;

      const intersectPt = new THREE.Vector3();
      this.raycaster.ray.intersectPlane(this.dragPlane, intersectPt);
      this.dragOffset.copy(obj.position).sub(intersectPt);
    };

    /** @private */
    this.handlePointerMove = (/** @type {PointerEvent} */ event) => {
      if (this.longPressOrigin) {
        const moved = Math.hypot(
          event.clientX - this.longPressOrigin.x,
          event.clientY - this.longPressOrigin.y
        );
        if (moved > LONG_PRESS_MOVE_THRESHOLD_PX) {
          this.cancelLongPress();
        }
      }

      if (this.pendingTouchDrag && event.pointerId === this.pendingTouchDrag.pointerId) {
        const touchDist = Math.hypot(
          event.clientX - this.pendingTouchDrag.startX,
          event.clientY - this.pendingTouchDrag.startY
        );
        if (touchDist < TOUCH_DRAG_THRESHOLD_PX) {
          return;
        }
        const pending = this.pendingTouchDrag;
        this.pendingTouchDrag = null;
        this.cancelLongPress();
        this.draggingItemId = pending.itemId;
        this.draggingObject = pending.object;
        this.controls.enabled = false;

        this.updatePointerAt(pending.startX, pending.startY);
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const startIntersect = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.dragPlane, startIntersect)) {
          this.dragOffset.copy(pending.object.position).sub(startIntersect);
        } else {
          this.dragOffset.set(0, 0, 0);
        }
      }

      if (!this.draggingItemId || !this.draggingObject) {
        if (this.onHover && event.buttons === 0) {
          const hoverInfo = this.pickHoverInfoAt(event.clientX, event.clientY);
          this.onHover(hoverInfo, event.clientX, event.clientY);
          if (this.domElement.style) {
            this.domElement.style.cursor = hoverInfo ? 'pointer' : '';
          }
        }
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
      this.activePointers.delete(event.pointerId);
      this.cancelLongPress();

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
      if (event.button === 0 && this.leftDownPos) {
        const dist = Math.hypot(
          event.clientX - this.leftDownPos.x,
          event.clientY - this.leftDownPos.y
        );
        this.leftDownPos = null;
        if (dist <= LEFT_CLICK_DRAG_THRESHOLD_PX && this.onSelectFeature) {
          const feature = this.pickFeatureTargetAt(event.clientX, event.clientY);
          this.onSelectFeature(feature, event.clientX, event.clientY);
        }
      }
      this.cancelFurnitureDrag();
    };

    /** @private */
    this.handlePointerCancel = (/** @type {PointerEvent} */ event) => {
      this.activePointers.delete(event.pointerId);
      this.cancelLongPress();
      this.rightDownPos = null;
      this.leftDownPos = null;
      this.onHover?.(null, 0, 0);
      this.cancelFurnitureDrag();
    };

    /** @private */
    this.handlePointerLeave = () => {
      this.onHover?.(null, 0, 0);
      if (this.domElement.style) {
        this.domElement.style.cursor = '';
      }
    };

    /** @private */
    this.handleContextMenu = (/** @type {MouseEvent} */ event) => {
      event.preventDefault();
    };

    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.domElement.addEventListener('pointerleave', this.handlePointerLeave);
    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
  }

  /**
   * @private
   * @param {PointerEvent} event
   */
  startLongPress(event) {
    this.cancelLongPress();
    const { clientX, clientY } = event;
    this.longPressOrigin = { x: clientX, y: clientY };
    this.longPressTimer = window.setTimeout(() => {
      this.longPressTimer = null;
      this.longPressOrigin = null;
      this.cancelFurnitureDrag();
      if (this.onContextMenu) {
        const target = this.pickContextTargetAt(clientX, clientY);
        this.onContextMenu(target, clientX, clientY);
      }
    }, LONG_PRESS_DURATION_MS);
  }

  /**
   * @private
   */
  cancelLongPress() {
    if (this.longPressTimer !== null) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    this.longPressOrigin = null;
  }

  /**
   * @private
   */
  cancelFurnitureDrag() {
    this.pendingTouchDrag = null;
    if (this.draggingItemId !== null) {
      this.draggingItemId = null;
      this.draggingObject = null;
      this.controls.enabled = true;
    }
  }

  /**
   * @private
   * @param {PointerEvent} event
   * @returns {ContextTarget}
   */
  pickContextTarget(event) {
    return this.pickContextTargetAt(event.clientX, event.clientY);
  }

  /**
   * @private
   * @param {number} clientX
   * @param {number} clientY
   * @returns {ContextTarget}
   */
  pickContextTargetAt(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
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
        const matched = this.findRoomContextTarget(hit.object);
        if (matched) {
          return matched;
        }
      }
    }

    return { kind: ContextTargetKind.ROOM };
  }

  /**
   * Walks up from a hit room mesh to find its nearest non-wall feature or context target.
   * @private
   * @param {THREE.Object3D} startObj
   * @returns {ContextTarget | null}
   */
  findRoomContextTarget(startObj) {
    /** @type {THREE.Object3D | null} */
    let cursor = startObj;
    /** @type {ContextTarget | null} */
    let foundFeature = null;
    while (cursor && cursor !== this.roomGroup) {
      const ft = /** @type {FeatureTarget | undefined} */ (cursor.userData.featureTarget);
      if (ft && !ft.featureId.startsWith('wall_') && !ft.featureId.endsWith('_door')) {
        return /** @type {ContextTarget} */ (ft);
      }
      if (ft && !foundFeature) {
        foundFeature = /** @type {ContextTarget} */ (ft);
      }
      if (cursor.userData.contextTarget) {
        return /** @type {ContextTarget} */ (cursor.userData.contextTarget);
      }
      cursor = cursor.parent;
    }
    return foundFeature;
  }

  /**
   * Raycasts visible room geometry to find the closest selectable feature target.
   * @private
   * @param {number} clientX
   * @param {number} clientY
   * @returns {FeatureTarget | null}
   */
  pickFeatureTargetAt(clientX, clientY) {
    if (!this.roomGroup) {
      return null;
    }
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const roomHits = this.raycaster.intersectObjects(this.roomGroup.children, true);
    for (const hit of roomHits) {
      if (!hit.object.visible) {
        continue;
      }
      /** @type {THREE.Object3D | null} */
      let cursor = hit.object;
      while (cursor && cursor !== this.roomGroup) {
        if (cursor.userData.featureTarget) {
          return /** @type {FeatureTarget} */ (cursor.userData.featureTarget);
        }
        cursor = cursor.parent;
      }
    }
    return null;
  }

  /**
   * Raycasts furniture and visible room features for hover tooltip feedback.
   * @private
   * @param {number} clientX
   * @param {number} clientY
   * @returns {HoverInfo | null}
   */
  pickHoverInfoAt(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const furnitureHits = this.raycaster.intersectObjects(this.furnitureGroup.children, true);
    if (furnitureHits.length > 0) {
      let obj = furnitureHits[0].object;
      while (obj.parent && obj.parent !== this.furnitureGroup) {
        obj = obj.parent;
      }
      if (typeof obj.userData.itemName === 'string') {
        const hint = this.canDragFurniture() ? 'Drag to move' : 'Click to inspect';
        return { label: obj.userData.itemName, hint };
      }
    }

    const feature = this.pickFeatureTargetAt(clientX, clientY);
    if (feature) {
      return { label: feature.label, hint: 'Click to configure' };
    }
    return null;
  }

  /**
   * @private
   * @param {number} clientX
   * @param {number} clientY
   */
  updatePointerAt(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  /**
   * @private
   * @param {PointerEvent} event
   */
  updatePointer(event) {
    this.updatePointerAt(event.clientX, event.clientY);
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
   * Detaches event listeners, cancels pending timers, and disposes the selection helper.
   */
  destroy() {
    this.cancelLongPress();
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.domElement.removeEventListener('pointerleave', this.handlePointerLeave);
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    this.scene.remove(this.selectionBox);
    this.selectionBox.dispose();
    this.selectionBoxTarget.geometry.dispose();
    const targetMaterials = Array.isArray(this.selectionBoxTarget.material)
      ? this.selectionBoxTarget.material
      : [this.selectionBoxTarget.material];
    for (const material of targetMaterials) {
      material.dispose();
    }
  }
}
