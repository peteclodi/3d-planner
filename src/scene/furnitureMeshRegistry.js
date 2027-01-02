import { FurnitureType } from '../domain/enums.js';
import { buildParametricFurnitureMesh } from './parametricFurnitureBuilders.js';

/**
 * @typedef {(item: import('../domain/furnitureCatalog.js').FurnitureItem) => import('three').Group} FurnitureMeshBuilder
 */

/**
 * Registry mapping `FurnitureType` enum values (all 28 whole-house parametric catalog types
 * plus `SCANNED_FURNITURE_BOX`) to pooled-geometry Three.js mesh builder functions.
 * New furniture types can be registered via `register()` without modifying this class (OCP).
 */
export class FurnitureMeshRegistry {
  /**
   * @param {{ materialProvider?: import('./materialProvider.js').MaterialProvider | null }} [options]
   */
  constructor({ materialProvider = null } = {}) {
    this.materialProvider = materialProvider;
    /** @type {Map<string, FurnitureMeshBuilder>} */
    this.builders = new Map();
    this.registerDefaults();
  }

  /**
   * @private
   */
  registerDefaults() {
    /** @type {FurnitureMeshBuilder} */
    const defaultBuilder = (item) => buildParametricFurnitureMesh(item, this.materialProvider);
    for (const type of Object.values(FurnitureType)) {
      this.register(type, defaultBuilder);
    }
  }

  /**
   * Registers a builder function for a furniture type.
   * @param {string} type
   * @param {FurnitureMeshBuilder} builder
   */
  register(type, builder) {
    this.builders.set(type, builder);
  }

  /**
   * Creates a positioned, rotated Three.js Group for the given furniture item.
   * @param {import('../domain/furnitureCatalog.js').FurnitureItem} item
   * @returns {import('three').Group}
   */
  createMesh(item) {
    const builder =
      this.builders.get(item.type) ??
      ((entry) => buildParametricFurnitureMesh(entry, this.materialProvider));
    const group = builder(item);
    group.position.set(item.x, 0, item.z);
    group.rotation.y = (item.angle * Math.PI) / 180;
    group.userData.itemId = item.id;
    group.userData.itemName = item.name;
    return group;
  }
}
