/**
 * @typedef {Object} WallMeshes
 * @property {import('three').Object3D | null} north
 * @property {import('three').Object3D | null} south
 * @property {import('three').Object3D | null} east
 * @property {import('three').Object3D | null} west
 * @property {import('three').Object3D | null} ceiling
 * @property {import('three').Object3D | null} slope
 */

/**
 * Toggles exterior/interior wall visibility automatically based on camera side
 * so the viewer always has an unobstructed look inside the room.
 */
export class WallCutawayController {
  /**
   * @param {import('three').Camera} camera
   * @param {WallMeshes} wallMeshes
   * @param {import('../domain/roomConfig.js').RoomConfig} roomConfig
   * @param {boolean} autoCutaway
   */
  update(camera, wallMeshes, roomConfig, autoCutaway) {
    if (!wallMeshes.north || !wallMeshes.south || !wallMeshes.east || !wallMeshes.west) {
      return;
    }
    if (!autoCutaway) {
      wallMeshes.north.visible = true;
      wallMeshes.south.visible = true;
      wallMeshes.east.visible = true;
      wallMeshes.west.visible = true;
      return;
    }
    // West wall at Z=0, East wall at Z=length, North wall at X=width, South knee wall at X=0
    wallMeshes.east.visible = camera.position.z < roomConfig.length + 10;
    wallMeshes.west.visible = camera.position.z > -10;
    wallMeshes.north.visible = camera.position.x < roomConfig.width + 10;
    wallMeshes.south.visible = camera.position.x > -10;
  }
}
