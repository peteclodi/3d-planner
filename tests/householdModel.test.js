import { describe, expect, it } from 'vitest';
import {
  buildCleanUrlWithoutHandoffCode,
  createScanHandoffContext,
  parseInboundReturnSearch,
  parseScanHandoffSearch,
} from '../src/domain/androidHandoffModel.js';
import { HouseRole, SyncStatus } from '../src/domain/enums.js';
import { FurnitureType } from '../src/domain/enums.js';
import { createFurnitureItem, getCatalogItemByType } from '../src/domain/furnitureCatalog.js';
import {
  buildHouseShareUrl,
  buildInitialHouseBatchPayloads,
  buildInvitePayload,
  buildUserProfilePayload,
  canAdministerHouse,
  canCommentOnHouse,
  canEditHouseDesign,
  deserializeCloudRoomLayout,
  extractSharedHouseIdFromSearch,
  formatHouseRoleLabel,
  formatSyncStatusLabel,
  maskEmailForDisplay,
  normalizeInviteEmail,
  parseHouseSummary,
  sanitizeDisplayName,
  sanitizeHouseName,
  serializeRoomForCloud,
} from '../src/domain/householdModel.js';
import { createRoomConfig } from '../src/domain/roomConfig.js';

const ALLOWED_USER_PROFILE_KEYS = new Set([
  'displayName',
  'theme',
  'snapInches',
  'defaultHouseId',
  'sharedHouseIds',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_HOUSE_KEYS = new Set([
  'ownerUid',
  'name',
  'schemaVersion',
  'memberUids',
  'members',
  'floorOrder',
  'activeDefaultFloorId',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_FLOOR_KEYS = new Set([
  'name',
  'levelIndex',
  'elevationIn',
  'defaultCeilingHeightIn',
  'floorThicknessIn',
  'openings',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_ROOM_KEYS = new Set([
  'floorId',
  'name',
  'roomType',
  'floorTransform',
  'perimeter',
  'ceilingProfile',
  'wallSegments',
  'floorFinish',
  'furniture',
  'legacyRoomConfig',
  'updatedByUid',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_INVITE_KEYS = new Set([
  'email',
  'role',
  'houseId',
  'houseName',
  'invitedByUid',
  'createdAt',
  'updatedAt',
]);

/**
 * Recursively checks that an object contains zero `undefined` values (required by Firestore).
 * @param {unknown} value
 * @returns {boolean}
 */
function hasUndefinedValue(value) {
  if (value === undefined) {
    return true;
  }
  if (value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((entry) => hasUndefinedValue(entry));
  }
  return Object.values(value).some((entry) => hasUndefinedValue(entry));
}

describe('householdModel PII masking, RBAC predicates, and firestore.rules schema parity', () => {
  it('masks email PII and prevents raw email addresses from leaking into display names', () => {
    expect(maskEmailForDisplay('pete.clodi@gmail.com')).toBe('p***@gmail.com');
    expect(maskEmailForDisplay('  Wife.Name@Example.ORG ')).toBe('w***@example.org');
    expect(maskEmailForDisplay('a@b.co')).toBe('a***@b.co');
    expect(maskEmailForDisplay('')).toBe('Signed-in User');
    expect(maskEmailForDisplay('not-an-email')).toBe('Signed-in User');

    expect(sanitizeDisplayName('  Pete \u0000 ')).toBe('Pete');
    expect(sanitizeDisplayName('son.account@gmail.com')).toBe('s***@gmail.com');
    expect(sanitizeHouseName('  Clodi Family Home \u0007 ')).toBe('Clodi Family Home');
    expect(sanitizeHouseName('   ')).toBe('My House');
  });

  it('normalizes and validates invite emails and RBAC role capabilities', () => {
    expect(normalizeInviteEmail('  Wife@Gmail.com ')).toBe('wife@gmail.com');
    expect(normalizeInviteEmail('invalid-email')).toBeNull();
    expect(normalizeInviteEmail('missing-tld@localhost')).toBeNull();
    expect(normalizeInviteEmail('has space@gmail.com')).toBeNull();

    // Guest (null), Owner, and Editor can edit; Viewer is strictly read-only
    expect(canEditHouseDesign(null)).toBe(true);
    expect(canEditHouseDesign(HouseRole.OWNER)).toBe(true);
    expect(canEditHouseDesign(HouseRole.EDITOR)).toBe(true);
    expect(canEditHouseDesign(HouseRole.VIEWER)).toBe(false);

    // Only Owner can administer invites & member roles
    expect(canAdministerHouse(null)).toBe(false);
    expect(canAdministerHouse(HouseRole.OWNER)).toBe(true);
    expect(canAdministerHouse(HouseRole.EDITOR)).toBe(false);
    expect(canAdministerHouse(HouseRole.VIEWER)).toBe(false);

    // All 3 household roles can comment
    expect(canCommentOnHouse(null)).toBe(false);
    expect(canCommentOnHouse(HouseRole.OWNER)).toBe(true);
    expect(canCommentOnHouse(HouseRole.EDITOR)).toBe(true);
    expect(canCommentOnHouse(HouseRole.VIEWER)).toBe(true);

    expect(formatHouseRoleLabel(HouseRole.OWNER)).toBe('Owner');
    expect(formatHouseRoleLabel(HouseRole.EDITOR)).toBe('Editor');
    expect(formatHouseRoleLabel(HouseRole.VIEWER)).toBe('Viewer');
    expect(formatSyncStatusLabel(SyncStatus.READ_ONLY)).toBe('Read-Only');
    expect(formatSyncStatusLabel(SyncStatus.OFFLINE_QUEUED)).toBe('Offline');
  });

  it('builds Firestore documents that strictly satisfy firestore.rules hasOnly whitelists with zero undefined values', () => {
    const serverTs = { _sentinel: 'SERVER_TIMESTAMP' };
    const joinedTs = { _sentinel: 'CLIENT_TIMESTAMP' };

    const userCreate = buildUserProfilePayload({
      displayName: 'Pete',
      theme: 'dark',
      snapInches: 3,
      defaultHouseId: 'house-123',
      serverTimestampValue: serverTs,
      includeCreatedAt: true,
    });
    expect(Object.keys(userCreate).every((k) => ALLOWED_USER_PROFILE_KEYS.has(k))).toBe(true);
    expect(hasUndefinedValue(userCreate)).toBe(false);
    expect('createdAt' in userCreate).toBe(true);

    const userUpdate = buildUserProfilePayload({
      displayName: 'Pete',
      defaultHouseId: 'house-123',
      serverTimestampValue: serverTs,
      includeCreatedAt: false,
    });
    expect('createdAt' in userUpdate).toBe(false);

    const roomCfg = createRoomConfig({ width: 120, length: 180 });
    const bedDef = getCatalogItemByType(FurnitureType.HOUSE_BED);
    const dresserDef = getCatalogItemByType(FurnitureType.DRESSER_3);
    const items = [
      ...(bedDef ? [createFurnitureItem(bedDef, { x: 54, z: 84 })] : []),
      ...(dresserDef ? [createFurnitureItem(dresserDef, { x: 80, z: 100 })] : []),
    ];

    const batchDocs = buildInitialHouseBatchPayloads({
      uid: 'uid-owner-1',
      displayName: 'Pete',
      houseName: 'Our House',
      roomConfig: roomCfg,
      furnitureItems: items,
      joinedAtTimestamp: joinedTs,
      serverTimestampValue: serverTs,
    });

    expect(Object.keys(batchDocs.houseDoc).every((k) => ALLOWED_HOUSE_KEYS.has(k))).toBe(true);
    expect(Object.keys(batchDocs.floorDoc).every((k) => ALLOWED_FLOOR_KEYS.has(k))).toBe(true);
    expect(Object.keys(batchDocs.roomDoc).every((k) => ALLOWED_ROOM_KEYS.has(k))).toBe(true);
    expect(hasUndefinedValue(batchDocs)).toBe(false);
    expect(batchDocs.houseDoc.schemaVersion).toBe(2);
    expect(batchDocs.houseDoc.memberUids).toEqual(['uid-owner-1']);

    const { payload: inviteDoc } = buildInvitePayload({
      email: 'Wife@Gmail.com',
      role: HouseRole.VIEWER,
      houseId: 'house-123',
      houseName: 'Our House',
      invitedByUid: 'uid-owner-1',
      serverTimestampValue: serverTs,
    });
    expect(Object.keys(inviteDoc).every((k) => ALLOWED_INVITE_KEYS.has(k))).toBe(true);
    expect(inviteDoc.email).toBe('wife@gmail.com');
    expect(() =>
      buildInvitePayload({
        email: 'bad@gmail.com',
        role: /** @type {'viewer'} */ ('owner'),
        houseId: 'house-123',
        houseName: 'Our House',
        invitedByUid: 'uid-owner-1',
        serverTimestampValue: serverTs,
      })
    ).toThrow();

    // Round-trip room serialization & house summary parsing
    const cloudRoom = serializeRoomForCloud(roomCfg, items);
    const roundTripped = deserializeCloudRoomLayout({
      ...cloudRoom,
      updatedByUid: 'uid-owner-1',
    });
    expect(roundTripped?.cfg.width).toBe(120);
    expect(roundTripped?.furniture).toHaveLength(items.length);
    expect(roundTripped?.furniture[0].id).toBe(items[0].id);

    const summary = parseHouseSummary('house-123', batchDocs.houseDoc, 'uid-owner-1');
    expect(summary?.role).toBe(HouseRole.OWNER);
    expect(summary?.members).toHaveLength(1);
  });

  it('sanitizes ?houseId= share links and round-trips optional scanId in Android handoff URLs', () => {
    expect(buildHouseShareUrl('https://evil.example.com', 'house_abc-123')).toBe(
      'https://three-d-planner-c9d93.web.app/?houseId=house_abc-123'
    );
    expect(extractSharedHouseIdFromSearch('?houseId=house_abc-123')).toBe('house_abc-123');
    expect(extractSharedHouseIdFromSearch('?houseId=../../etc/passwd')).toBeNull();

    const ctx = createScanHandoffContext({
      houseId: 'house-1',
      floorId: 'floor-main',
      roomId: 'room-main',
      scanId: 'scan-99',
    });
    const parsed = parseScanHandoffSearch(
      `?handoff=1&houseId=${ctx.houseId}&floorId=${ctx.floorId}&roomId=${ctx.roomId}&scanId=${ctx.scanId}`
    );
    expect(parsed?.scanId).toBe('scan-99');

    const inbound = parseInboundReturnSearch(
      '?handoffCode=ab3-k7m&houseId=house-1&floorId=floor-main&roomId=room-main&scanId=scan-99'
    );
    expect(inbound?.scanId).toBe('scan-99');
    expect(
      buildCleanUrlWithoutHandoffCode('/', '?handoffCode=AB3K7M&houseId=house-1&scanId=scan-99')
    ).toBe('/?houseId=house-1');
  });
});
