import { describe, expect, it } from 'vitest';
import { ClearanceEvaluator } from '../src/domain/clearanceRules.js';
import {
  CommentStatus,
  CommentTargetKind,
  HouseRole,
  HouseViewMode,
  RoomType,
  WallId,
} from '../src/domain/enums.js';
import { computeRoomFloorSpaceAabb } from '../src/domain/houseModel.js';
import { serializeLayout } from '../src/domain/layoutSerializer.js';
import {
  CloudSyncController,
  createInMemoryCloudHouseRepository,
} from '../src/integrations/cloudHouseRepository.js';
import { HouseStore } from '../src/state/houseStore.js';
import { PlannerStore } from '../src/state/plannerStore.js';

describe('HouseStore whole-house floors, rooms, doorway snapping, v1/v2 JSON & 3D comments', () => {
  it('manages multi-floor & non-overlapping multi-room state synced with PlannerStore and snaps doorways in 2D SE(2)', () => {
    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    plannerStore.resetToPhotoLayout();
    const houseStore = new HouseStore(plannerStore);

    expect(houseStore.getFloors()).toHaveLength(1);
    expect(houseStore.getRooms()).toHaveLength(1);
    const mainRoom = houseStore.getActiveRoom();

    // Add a Kitchen on the same floor -> auto-placed without overlapping mainRoom
    const kitchen = houseStore.addRoom({
      roomType: RoomType.KITCHEN,
      name: 'Family Kitchen',
      includeStarterFurniture: true,
    });
    expect(kitchen).not.toBeNull();
    if (!kitchen) {
      throw new Error('Expected kitchen to be created');
    }
    expect(houseStore.getActiveRoomId()).toBe(kitchen.id);
    expect(plannerStore.getRoomConfig().width).toBe(144);

    const boxMainBefore = computeRoomFloorSpaceAabb(mainRoom);
    const boxKitchenBefore = computeRoomFloorSpaceAabb(kitchen);
    const overlapsBefore =
      boxMainBefore.maxX > boxKitchenBefore.minX &&
      boxKitchenBefore.maxX > boxMainBefore.minX &&
      boxMainBefore.maxZ > boxKitchenBefore.minZ &&
      boxKitchenBefore.maxZ > boxMainBefore.minZ;
    expect(overlapsBefore).toBe(false);

    // Snap Kitchen South wall doorway to Main Room North wall Entry Door
    const snapResult = houseStore.connectRoomsByDoorway({
      roomAId: mainRoom.id,
      wallAId: WallId.NORTH,
      roomBId: kitchen.id,
      wallBId: WallId.SOUTH,
      sharedWallThicknessIn: 4.5,
    });
    expect(snapResult).not.toBeNull();
    expect(houseStore.getActiveFloor().openings).toHaveLength(1);
    const snappedKitchen = houseStore.getRoomById(kitchen.id);
    // Main Room North wall is at x = 108 (+X outward); Kitchen South wall is at x = 0 (-X outward),
    // so Kitchen sits at originXIn = 108 + 4.5 = 112.5 with rotationDeg = 0!
    expect(snappedKitchen?.floorTransform.originXIn).toBeCloseTo(112.5, 4);
    expect(snappedKitchen?.floorTransform.rotationDeg).toBeCloseTo(0, 4);

    // Editing active room in PlannerStore syncs back into HouseStore
    plannerStore.updateRoomConfig('width', 156);
    expect(houseStore.getActiveRoom().legacyRoomConfig.width).toBe(156);

    // Add a second floor -> selects new floor & starter room, then switch view modes
    const upper = houseStore.addFloor({ name: 'Upper Floor', levelIndex: 2 });
    expect(upper).not.toBeNull();
    expect(houseStore.getFloors()).toHaveLength(2);
    expect(houseStore.getRooms()).toHaveLength(3);

    houseStore.setViewMode(HouseViewMode.FLOOR_DOLLHOUSE);
    expect(houseStore.getViewMode()).toBe(HouseViewMode.FLOOR_DOLLHOUSE);
    houseStore.setViewMode(HouseViewMode.HOUSE_STACK);
    expect(houseStore.getViewMode()).toBe(HouseViewMode.HOUSE_STACK);

    // Switch back to Main Room -> loads Main Room dimensions into PlannerStore
    houseStore.selectRoom(mainRoom.id, { switchToFocused: true });
    expect(houseStore.getViewMode()).toBe(HouseViewMode.FOCUSED_ROOM);
    expect(plannerStore.getRoomConfig().width).toBe(108);

    // Export v2 JSON envelope & re-import cleanly; also verify v1 single-room JSON migration
    const exportedV2 = houseStore.exportHouseJson();
    const freshPlanner = new PlannerStore(new ClearanceEvaluator());
    const freshHouse = new HouseStore(freshPlanner);
    const parsedV2 = freshHouse.importHouseJson(exportedV2);
    expect(parsedV2.ok).toBe(true);
    expect(freshHouse.getFloors()).toHaveLength(2);
    expect(freshHouse.getRooms()).toHaveLength(3);

    const legacyV1Json = serializeLayout(
      plannerStore.getRoomConfig(),
      plannerStore.getFurnitureItems()
    );
    const parsedV1 = freshHouse.importHouseJson(legacyV1Json);
    expect(parsedV1.ok).toBe(true);
    if (parsedV1.ok) {
      expect(parsedV1.sourceVersion).toBe(1);
    }
    expect(freshHouse.getFloors()).toHaveLength(1);
    expect(freshHouse.getRooms()).toHaveLength(1);

    houseStore.destroy();
    freshHouse.destroy();
  });

  it('supports Guest-to-Cloud whole-house promotion, inbound ?floorId=&roomId= deep links, and Viewer 3D commenting while locking Viewer design edits', async () => {
    const plannerStore = new PlannerStore(new ClearanceEvaluator());
    const houseStore = new HouseStore(plannerStore);

    // Guest creates a second room before signing in
    const office = houseStore.addRoom({ roomType: RoomType.OFFICE, name: 'Study' });
    expect(office).not.toBeNull();

    const repo = createInMemoryCloudHouseRepository({
      testUser: {
        uid: 'uid-viewer-user',
        email: 'viewer.family@gmail.com',
        displayName: 'Wife',
        emailVerified: true,
      },
      houses: [
        {
          houseId: 'house-family-shared',
          name: 'Shared Family Home',
          ownerUid: 'uid-owner',
          members: {
            'uid-owner': { role: HouseRole.OWNER, displayName: 'Pete' },
            'uid-viewer-user': { role: HouseRole.VIEWER, displayName: 'Wife' },
          },
          floors: [
            { id: 'floor-main', name: 'Main Floor', levelIndex: 1, elevationIn: 0 },
            { id: 'floor-upstairs', name: 'Upstairs', levelIndex: 2, elevationIn: 106 },
          ],
          rooms: [
            {
              id: 'room-living',
              floorId: 'floor-main',
              name: 'Living Room',
              roomType: RoomType.LIVING_ROOM,
              legacyRoomConfig: { width: 156, length: 204, ceilingH: 96, kneeWallH: 96 },
              furniture: [],
            },
            {
              id: 'room-nursery',
              floorId: 'floor-upstairs',
              name: 'Nursery',
              roomType: RoomType.BEDROOM,
              legacyRoomConfig: { width: 120, length: 144, ceilingH: 96, kneeWallH: 72 },
              furniture: [],
            },
          ],
          comments: [
            {
              id: 'comment-owner-1',
              floorId: 'floor-upstairs',
              roomId: 'room-nursery',
              targetKind: CommentTargetKind.POINT_3D,
              targetId: null,
              anchorPosIn: { x: 40, y: 20, z: 50 },
              cameraBookmark: { pos: [140, 110, 160], target: [40, 20, 50] },
              parentCommentId: null,
              authorUid: 'uid-owner',
              authorName: 'Pete',
              text: 'Should the crib go along the east wall?',
              status: CommentStatus.OPEN,
              createdAt: 1000,
              updatedAt: 1000,
            },
          ],
        },
      ],
    });

    const cloudSync = new CloudSyncController({
      store: plannerStore,
      houseStore,
      cloudRepository: repo,
      getLocationSearch: () =>
        '?houseId=house-family-shared&floorId=floor-upstairs&roomId=room-nursery',
    });
    cloudSync.start();
    await cloudSync.signInWithGoogle();
    await new Promise((resolve) => setTimeout(resolve, 25));

    // Inbound ?houseId=&floorId=&roomId= selected Upstairs -> Nursery in Viewer Read-Only mode
    expect(plannerStore.isReadOnly()).toBe(true);
    expect(houseStore.getActiveFloorId()).toBe('floor-upstairs');
    expect(houseStore.getActiveRoomId()).toBe('room-nursery');
    expect(plannerStore.getRoomConfig().width).toBe(120);

    // Viewer CANNOT mutate floors, rooms, doorways, or room sliders
    expect(houseStore.addFloor({ name: 'Attic' })).toBeNull();
    expect(houseStore.addRoom({ roomType: RoomType.BATHROOM })).toBeNull();
    plannerStore.updateRoomConfig('width', 150);
    expect(plannerStore.getRoomConfig().width).toBe(120);

    // Viewer CAN switch rooms and 3D Dollhouse / House Stack view modes
    houseStore.selectRoom('room-living');
    expect(houseStore.getActiveRoomId()).toBe('room-living');
    expect(plannerStore.getRoomConfig().width).toBe(156);
    houseStore.setViewMode(HouseViewMode.HOUSE_STACK);
    expect(houseStore.getViewMode()).toBe(HouseViewMode.HOUSE_STACK);

    // Viewer CAN post a 3D spatial comment pin, post a threaded reply, edit own text, and resolve own thread
    const viewerPin = await houseStore.addComment({
      floorId: 'floor-upstairs',
      roomId: 'room-nursery',
      targetKind: CommentTargetKind.FURNITURE,
      targetId: 'crib-1',
      anchorPosIn: { x: 60, y: 28, z: 72 },
      cameraBookmark: { pos: [150, 120, 170], target: [60, 28, 72] },
      text: 'Love this spot near the window!',
    });
    expect(viewerPin.authorUid).toBe('uid-viewer-user');
    expect(viewerPin.status).toBe(CommentStatus.OPEN);

    const viewerReply = await houseStore.addComment({
      floorId: 'floor-upstairs',
      roomId: 'room-nursery',
      parentCommentId: 'comment-owner-1',
      text: 'Yes, east wall leaves plenty of door clearance!',
    });
    expect(viewerReply.parentCommentId).toBe('comment-owner-1');
    await new Promise((resolve) => setTimeout(resolve, 15));

    await houseStore.editCommentText(viewerPin.id, 'Love this sunny spot near the window!');
    await houseStore.toggleCommentStatus(viewerPin.id);
    await new Promise((resolve) => setTimeout(resolve, 15));

    const updatedPin = houseStore.getComments().find((c) => c.id === viewerPin.id);
    expect(updatedPin?.text).toBe('Love this sunny spot near the window!');
    expect(updatedPin?.status).toBe(CommentStatus.RESOLVED);

    // Viewer CANNOT edit or delete Owner's comment
    await expect(houseStore.editCommentText('comment-owner-1', 'Tampered text')).rejects.toThrow();
    await expect(houseStore.deleteComment('comment-owner-1')).rejects.toThrow();

    cloudSync.destroy();
    houseStore.destroy();
  });
});
