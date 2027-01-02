/**
 * Pure domain model for household RBAC (`Owner` / `Editor` / `Viewer`),
 * PII-safe email masking, invite validation, and Firestore document payload
 * construction/parsing matching `firestore.rules`.
 * Zero DOM, Firebase SDK, or Three.js dependencies.
 */

import { sanitizeReturnOrigin } from './androidHandoffModel.js';
import { FurnitureType, HouseRole, SyncStatus } from './enums.js';
import {
  createFurnitureItem,
  getCatalogItemByType,
  isValidFurnitureType,
} from './furnitureCatalog.js';
import { clamp, clampItemToRoomBounds } from './geometryMath.js';
import { sanitizeMaterialSlots, sanitizeParametricConfig } from './parametricFurniture.js';
import { createRoomConfig } from './roomConfig.js';

export const DEFAULT_HOUSE_NAME = 'My House';
export const DEFAULT_DISPLAY_NAME = 'Homeowner';
export const DEFAULT_FLOOR_ID = 'floor-main';
export const DEFAULT_ROOM_ID = 'room-main';
export const HOUSE_SCHEMA_VERSION = 2;
export const MAX_HOUSE_NAME_LEN = 120;
export const MAX_DISPLAY_NAME_LEN = 80;
export const MIN_EMAIL_LEN = 3;
export const MAX_EMAIL_LEN = 254;
export const MAX_CLOUD_FURNITURE_ITEMS = 200;

const INVITE_EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SAFE_DOC_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const VALID_HOUSE_ROLES = new Set(Object.values(HouseRole));
const VALID_THEMES = new Set(['system', 'light', 'dark']);

/**
 * @typedef {Object} HouseMemberSummary
 * @property {string} uid
 * @property {import('./enums.js').HouseRoleValue} role
 * @property {string} displayName
 */

/**
 * @typedef {Object} HouseInviteSummary
 * @property {string} email
 * @property {string} maskedEmail
 * @property {import('./enums.js').HouseRoleValue} role
 * @property {string} houseId
 * @property {string} houseName
 * @property {string} invitedByUid
 */

/**
 * @typedef {Object} CloudHouseSummary
 * @property {string} houseId
 * @property {string} name
 * @property {string} ownerUid
 * @property {import('./enums.js').HouseRoleValue} role
 * @property {string} activeDefaultFloorId
 * @property {string[]} floorOrder
 * @property {HouseMemberSummary[]} members
 * @property {boolean} hasPendingWrites
 */

/**
 * Strips ASCII control characters (`< 0x20` and `0x7f`) and trims to `maxLen`.
 * @param {unknown} raw
 * @param {number} maxLen
 * @returns {string}
 */
function stripControlChars(raw, maxLen) {
  if (typeof raw !== 'string') {
    return '';
  }
  let out = '';
  for (let i = 0; i < raw.length && out.length < maxLen; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += raw[i];
    }
  }
  return out.trim();
}

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Masks an email address for UI labels (`"pete.clodi@gmail.com"` -> `"p***@gmail.com"`),
 * ensuring raw email PII is never rendered in text labels.
 * @param {unknown} email
 * @returns {string}
 */
export function maskEmailForDisplay(email) {
  const cleaned = stripControlChars(email, MAX_EMAIL_LEN).toLowerCase();
  const atIndex = cleaned.indexOf('@');
  if (atIndex <= 0 || atIndex === cleaned.length - 1) {
    return 'Signed-in User';
  }
  const localFirst = cleaned[0];
  const domain = cleaned.slice(atIndex + 1);
  if (!domain || domain.includes('@') || /\s/.test(domain)) {
    return 'Signed-in User';
  }
  return `${localFirst}***@${domain}`;
}

/**
 * Trims, lowercases, and validates an invitee email address (`3..254` chars).
 * Returns `null` if malformed.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function normalizeInviteEmail(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = stripControlChars(raw, MAX_EMAIL_LEN + 10).toLowerCase();
  if (
    normalized.length < MIN_EMAIL_LEN ||
    normalized.length > MAX_EMAIL_LEN ||
    !INVITE_EMAIL_PATTERN.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

/**
 * Sanitizes a household name (`1..120` chars, control chars stripped).
 * @param {unknown} raw
 * @param {string} [fallback=DEFAULT_HOUSE_NAME]
 * @returns {string}
 */
export function sanitizeHouseName(raw, fallback = DEFAULT_HOUSE_NAME) {
  const cleaned = stripControlChars(raw, MAX_HOUSE_NAME_LEN);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Sanitizes a member display name (`1..80` chars, control chars stripped).
 * If the raw name looks like an unmasked email address, masks it automatically to prevent PII leakage.
 * @param {unknown} raw
 * @param {string} [fallback=DEFAULT_DISPLAY_NAME]
 * @returns {string}
 */
export function sanitizeDisplayName(raw, fallback = DEFAULT_DISPLAY_NAME) {
  const cleaned = stripControlChars(raw, MAX_DISPLAY_NAME_LEN);
  if (cleaned.length === 0) {
    return fallback;
  }
  if (cleaned.includes('@')) {
    return maskEmailForDisplay(cleaned);
  }
  return cleaned;
}

/**
 * Checks whether a value is a valid `HouseRole` (`owner` | `editor` | `viewer`).
 * @param {unknown} role
 * @returns {role is import('./enums.js').HouseRoleValue}
 */
export function isValidHouseRole(role) {
  return (
    typeof role === 'string' &&
    VALID_HOUSE_ROLES.has(/** @type {import('./enums.js').HouseRoleValue} */ (role))
  );
}

/**
 * Checks whether a role can be assigned via family invite or member role edit (`editor` | `viewer`).
 * @param {unknown} role
 * @returns {role is 'editor' | 'viewer'}
 */
export function isValidAssignableInviteRole(role) {
  return role === HouseRole.EDITOR || role === HouseRole.VIEWER;
}

/**
 * Returns `true` when the active user may edit room geometry, furniture, and scans:
 * - Local Guest mode (`role === null` or `undefined`)
 * - Cloud `HouseRole.OWNER` or `HouseRole.EDITOR`
 * Returns `false` for `HouseRole.VIEWER`.
 * @param {import('./enums.js').HouseRoleValue | null | undefined} role
 * @returns {boolean}
 */
export function canEditHouseDesign(role) {
  if (role === null || role === undefined) {
    return true;
  }
  return role === HouseRole.OWNER || role === HouseRole.EDITOR;
}

/**
 * Returns `true` when the active user may administer members, roles, and invites (`Owner` only).
 * @param {import('./enums.js').HouseRoleValue | null | undefined} role
 * @returns {boolean}
 */
export function canAdministerHouse(role) {
  return role === HouseRole.OWNER;
}

/**
 * Returns `true` when the active user may read and post spatial comments (`Owner`, `Editor`, `Viewer`).
 * @param {import('./enums.js').HouseRoleValue | null | undefined} role
 * @returns {boolean}
 */
export function canCommentOnHouse(role) {
  return role === HouseRole.OWNER || role === HouseRole.EDITOR || role === HouseRole.VIEWER;
}

/**
 * Formats a `HouseRole` for UI badge display.
 * @param {import('./enums.js').HouseRoleValue | null | undefined} role
 * @returns {string}
 */
export function formatHouseRoleLabel(role) {
  switch (role) {
    case HouseRole.OWNER:
      return 'Owner';
    case HouseRole.EDITOR:
      return 'Editor';
    case HouseRole.VIEWER:
      return 'Viewer';
    default:
      return 'Guest';
  }
}

/**
 * Formats a `SyncStatus` enum value into a concise UI status pill string.
 * @param {import('./enums.js').SyncStatusValue} status
 * @returns {string}
 */
export function formatSyncStatusLabel(status) {
  switch (status) {
    case SyncStatus.SYNCING:
      return 'Syncing…';
    case SyncStatus.SYNCED:
      return 'Synced';
    case SyncStatus.OFFLINE_QUEUED:
      return 'Offline';
    case SyncStatus.READ_ONLY:
      return 'Read-Only';
    case SyncStatus.ERROR:
      return 'Sync Error';
    case SyncStatus.LOCAL_ONLY:
    default:
      return 'Local';
  }
}

/**
 * Validates a Firestore document ID (`houseId`, `floorId`, `roomId`) from URL query parameters.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function sanitizeSharedHouseId(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return SAFE_DOC_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/**
 * Extracts a validated `?houseId=<id>` parameter from a URL search string.
 * @param {string} search
 * @returns {string | null}
 */
export function extractSharedHouseIdFromSearch(search) {
  const params = new URLSearchParams(search);
  return sanitizeSharedHouseId(params.get('houseId'));
}

/**
 * Builds a CWE-601 safe direct share link (`https://.../?houseId=<id>`) for family members.
 * @param {string} origin
 * @param {string} houseId
 * @returns {string}
 */
export function buildHouseShareUrl(origin, houseId) {
  const safeOrigin = sanitizeReturnOrigin(origin);
  const safeHouseId = sanitizeSharedHouseId(houseId);
  if (!safeHouseId) {
    return `${safeOrigin}/`;
  }
  return `${safeOrigin}/?houseId=${encodeURIComponent(safeHouseId)}`;
}

/**
 * Converts `PlannerStore` room config and furniture items into Firestore-safe plain objects
 * (stripping any `undefined` properties and capping furniture at `MAX_CLOUD_FURNITURE_ITEMS`).
 * @param {import('./roomConfig.js').RoomConfig} roomConfig
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} furnitureItems
 * @returns {{ legacyRoomConfig: Record<string, string | number | boolean>, furniture: Array<Record<string, unknown>> }}
 */
export function serializeRoomForCloud(roomConfig, furnitureItems) {
  /** @type {Record<string, string | number | boolean>} */
  const legacyRoomConfig = {};
  for (const [key, value] of Object.entries(roomConfig)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      legacyRoomConfig[key] = value;
    }
  }

  const boundedItems = furnitureItems.slice(0, MAX_CLOUD_FURNITURE_ITEMS);
  const furniture = boundedItems.map((item) => {
    /** @type {Record<string, unknown>} */
    const clean = {
      id: String(item.id || ''),
      type: item.type,
      name: item.name,
      w: item.w,
      d: item.d,
      h: item.h,
      x: item.x,
      z: item.z,
      angle: item.angle,
      color: item.color,
    };
    if (item.drawerConfig) {
      clean.drawerConfig = {
        layout: item.drawerConfig.layout,
        sizeProfile: item.drawerConfig.sizeProfile,
        rows: item.drawerConfig.rows,
        cols: item.drawerConfig.cols,
      };
    }
    if (item.parametricConfig) {
      const safeParametric = sanitizeParametricConfig(
        item.parametricConfig,
        item.type,
        item.drawerConfig
      );
      /** @type {Record<string, unknown>} */
      const cleanParametric = {};
      for (const [k, v] of Object.entries(safeParametric)) {
        if (v !== undefined) {
          cleanParametric[k] = v;
        }
      }
      clean.parametricConfig = cleanParametric;
    }
    if (item.materialSlots) {
      const slots = sanitizeMaterialSlots(item.materialSlots);
      clean.materialSlots = {
        primaryMaterialId: slots.primaryMaterialId,
        accentColor: slots.accentColor,
        hardwareColor: slots.hardwareColor,
      };
    }
    return clean;
  });

  return { legacyRoomConfig, furniture };
}

/**
 * @param {unknown} value
 * @param {number} fallback
 * @returns {number}
 */
function finiteNumberOrFallback(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * @param {import('./enums.js').FurnitureTypeValue} type
 * @returns {{ name: string, w: number, d: number, h: number, color: string } | null}
 */
function resolveCloudFurnitureFallback(type) {
  const catalogDef = getCatalogItemByType(type);
  if (catalogDef) {
    return catalogDef;
  }
  if (type === FurnitureType.SCANNED_FURNITURE_BOX) {
    return { name: 'Scanned Furniture', w: 30, d: 20, h: 30, color: '#cbd5e1' };
  }
  return null;
}

/**
 * @param {unknown} rawEntry
 * @param {import('./roomConfig.js').RoomConfig} cfg
 * @returns {import('./furnitureCatalog.js').FurnitureItem | null}
 */
function deserializeCloudFurnitureEntry(rawEntry, cfg) {
  if (!isPlainObject(rawEntry) || !isValidFurnitureType(rawEntry.type)) {
    return null;
  }
  const fallback = resolveCloudFurnitureFallback(rawEntry.type);
  if (!fallback) {
    return null;
  }
  const rawId = typeof rawEntry.id === 'string' ? rawEntry.id.trim() : '';
  const preservedId = rawId.length > 0 ? rawId.slice(0, 64) : null;
  const item = createFurnitureItem(
    {
      type: rawEntry.type,
      name: typeof rawEntry.name === 'string' ? rawEntry.name : fallback.name,
      w: finiteNumberOrFallback(rawEntry.w, fallback.w),
      d: finiteNumberOrFallback(rawEntry.d, fallback.d),
      h: finiteNumberOrFallback(rawEntry.h, fallback.h),
      color: typeof rawEntry.color === 'string' ? rawEntry.color : fallback.color,
      drawerConfig: /** @type {import('./furnitureCatalog.js').DrawerConfig | undefined} */ (
        rawEntry.drawerConfig
      ),
      parametricConfig:
        /** @type {import('./parametricFurniture.js').ParametricConfig | undefined} */ (
          rawEntry.parametricConfig
        ),
      materialSlots: /** @type {import('./parametricFurniture.js').MaterialSlots | undefined} */ (
        rawEntry.materialSlots
      ),
    },
    {
      x: finiteNumberOrFallback(rawEntry.x, cfg.width / 2),
      z: finiteNumberOrFallback(rawEntry.z, cfg.length / 2),
      angle: finiteNumberOrFallback(rawEntry.angle, 0),
    }
  );
  const clamped = clampItemToRoomBounds(item, cfg);
  return {
    ...item,
    ...(preservedId ? { id: preservedId } : {}),
    x: clamped.x,
    z: clamped.z,
  };
}

/**
 * Sanitizes and validates a Firestore `/houses/{houseId}/rooms/{roomId}` snapshot payload
 * back into `{ cfg, furniture }` for `PlannerStore.applyRemoteCloudSnapshot`.
 * Returns `null` if the room document has no `legacyRoomConfig` and no `furniture` array yet.
 * @param {unknown} rawRoomDoc
 * @returns {{ cfg: import('./roomConfig.js').RoomConfig, furniture: import('./furnitureCatalog.js').FurnitureItem[], updatedByUid: string | null } | null}
 */
export function deserializeCloudRoomLayout(rawRoomDoc) {
  if (!isPlainObject(rawRoomDoc)) {
    return null;
  }
  const hasLegacyCfg = isPlainObject(rawRoomDoc.legacyRoomConfig);
  const hasFurniture = Array.isArray(rawRoomDoc.furniture);
  if (!hasLegacyCfg && !hasFurniture) {
    return null;
  }

  const cfg = hasLegacyCfg
    ? createRoomConfig(/** @type {Record<string, unknown>} */ (rawRoomDoc.legacyRoomConfig))
    : createRoomConfig();

  /** @type {import('./furnitureCatalog.js').FurnitureItem[]} */
  const furniture = [];
  if (hasFurniture) {
    const entries = /** @type {unknown[]} */ (rawRoomDoc.furniture).slice(
      0,
      MAX_CLOUD_FURNITURE_ITEMS
    );
    for (const rawEntry of entries) {
      const item = deserializeCloudFurnitureEntry(rawEntry, cfg);
      if (item) {
        furniture.push(item);
      }
    }
  }

  return {
    cfg,
    furniture,
    updatedByUid: typeof rawRoomDoc.updatedByUid === 'string' ? rawRoomDoc.updatedByUid : null,
  };
}

/**
 * Builds the exact `/users/{uid}` payload strictly matching `firestore.rules` `isValidUserProfile`.
 * @param {Object} params
 * @param {string} params.displayName
 * @param {string} [params.theme='system']
 * @param {number} [params.snapInches=1]
 * @param {string | null} [params.defaultHouseId=null]
 * @param {unknown} params.serverTimestampValue
 * @param {boolean} [params.includeCreatedAt=true]
 * @returns {Record<string, unknown>}
 */
export function buildUserProfilePayload({
  displayName,
  theme = 'system',
  snapInches = 1,
  defaultHouseId = null,
  serverTimestampValue,
  includeCreatedAt = true,
}) {
  const safeTheme = VALID_THEMES.has(theme) ? theme : 'system';
  const safeSnap = Number.isFinite(snapInches) ? clamp(snapInches, 0, 24) : 1;
  const safeHouseId = defaultHouseId ? sanitizeSharedHouseId(defaultHouseId) : null;

  /** @type {Record<string, unknown>} */
  const payload = {
    displayName: sanitizeDisplayName(displayName),
    theme: safeTheme,
    snapInches: safeSnap,
    defaultHouseId: safeHouseId,
    updatedAt: serverTimestampValue,
  };
  if (includeCreatedAt) {
    payload.createdAt = serverTimestampValue;
  }
  return payload;
}

/**
 * Builds the exact atomic initial house, main floor, and main room payloads strictly matching
 * `firestore.rules` (`isValidHouse`, `isValidFloor`, `isValidRoom`).
 * @param {Object} params
 * @param {string} params.uid
 * @param {string} params.displayName
 * @param {string} params.houseName
 * @param {import('./roomConfig.js').RoomConfig} params.roomConfig
 * @param {ReadonlyArray<import('./furnitureCatalog.js').FurnitureItem>} params.furnitureItems
 * @param {unknown} params.joinedAtTimestamp
 * @param {unknown} params.serverTimestampValue
 * @returns {{
 *   houseDoc: Record<string, unknown>,
 *   floorDoc: Record<string, unknown>,
 *   roomDoc: Record<string, unknown>,
 * }}
 */
export function buildInitialHouseBatchPayloads({
  uid,
  displayName,
  houseName,
  roomConfig,
  furnitureItems,
  joinedAtTimestamp,
  serverTimestampValue,
}) {
  const safeName = sanitizeHouseName(houseName);
  const safeMemberName = sanitizeDisplayName(displayName);
  const { legacyRoomConfig, furniture } = serializeRoomForCloud(roomConfig, furnitureItems);

  const houseDoc = {
    ownerUid: uid,
    name: safeName,
    schemaVersion: HOUSE_SCHEMA_VERSION,
    memberUids: [uid],
    members: {
      [uid]: {
        role: HouseRole.OWNER,
        displayName: safeMemberName,
        joinedAt: joinedAtTimestamp,
      },
    },
    floorOrder: [DEFAULT_FLOOR_ID],
    activeDefaultFloorId: DEFAULT_FLOOR_ID,
    createdAt: serverTimestampValue,
    updatedAt: serverTimestampValue,
  };

  const floorDoc = {
    name: 'Main Floor',
    levelIndex: 1,
    elevationIn: 0,
    defaultCeilingHeightIn: clamp(roomConfig.ceilingH, 48, 360),
    floorThicknessIn: 10,
    openings: [],
    createdAt: serverTimestampValue,
    updatedAt: serverTimestampValue,
  };

  const roomDoc = {
    floorId: DEFAULT_FLOOR_ID,
    name: 'Main Room',
    roomType: 'bedroom',
    furniture,
    legacyRoomConfig,
    updatedByUid: uid,
    createdAt: serverTimestampValue,
    updatedAt: serverTimestampValue,
  };

  return { houseDoc, floorDoc, roomDoc };
}

/**
 * Builds the exact `/houses/{houseId}/invites/{lowerEmail}` payload matching `firestore.rules` `isValidInvite`.
 * @param {Object} params
 * @param {string} params.email
 * @param {'editor' | 'viewer'} params.role
 * @param {string} params.houseId
 * @param {string} params.houseName
 * @param {string} params.invitedByUid
 * @param {unknown} params.serverTimestampValue
 * @param {boolean} [params.includeCreatedAt=true]
 * @returns {{ normalizedEmail: string, payload: Record<string, unknown> }}
 */
export function buildInvitePayload({
  email,
  role,
  houseId,
  houseName,
  invitedByUid,
  serverTimestampValue,
  includeCreatedAt = true,
}) {
  const normalizedEmail = normalizeInviteEmail(email);
  if (!normalizedEmail) {
    throw new Error('Enter a valid email address (for example, family@gmail.com).');
  }
  if (!isValidAssignableInviteRole(role)) {
    throw new Error('Invite role must be Viewer or Editor.');
  }
  /** @type {Record<string, unknown>} */
  const payload = {
    email: normalizedEmail,
    role,
    houseId,
    houseName: sanitizeHouseName(houseName),
    invitedByUid,
    updatedAt: serverTimestampValue,
  };
  if (includeCreatedAt) {
    payload.createdAt = serverTimestampValue;
  }
  return { normalizedEmail, payload };
}

/**
 * Parses a raw `/houses/{houseId}` document snapshot into a typed `CloudHouseSummary` for `currentUid`.
 * @param {string} houseId
 * @param {unknown} rawData
 * @param {string} currentUid
 * @param {boolean} [hasPendingWrites=false]
 * @returns {CloudHouseSummary | null}
 */
export function parseHouseSummary(houseId, rawData, currentUid, hasPendingWrites = false) {
  if (!isPlainObject(rawData) || !isPlainObject(rawData.members)) {
    return null;
  }
  const membersMap = /** @type {Record<string, unknown>} */ (rawData.members);
  const myEntry = membersMap[currentUid];
  if (!isPlainObject(myEntry) || !isValidHouseRole(myEntry.role)) {
    return null;
  }

  /** @type {HouseMemberSummary[]} */
  const members = [];
  for (const [memberUid, entry] of Object.entries(membersMap)) {
    if (!isPlainObject(entry) || !isValidHouseRole(entry.role)) {
      continue;
    }
    members.push({
      uid: memberUid,
      role: entry.role,
      displayName: sanitizeDisplayName(entry.displayName, 'Member'),
    });
  }
  members.sort((a, b) => {
    if (a.role === HouseRole.OWNER) {
      return -1;
    }
    if (b.role === HouseRole.OWNER) {
      return 1;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  const floorOrder = Array.isArray(rawData.floorOrder)
    ? rawData.floorOrder.filter((id) => typeof id === 'string' && id.length > 0)
    : [DEFAULT_FLOOR_ID];

  return {
    houseId,
    name: sanitizeHouseName(rawData.name),
    ownerUid: typeof rawData.ownerUid === 'string' ? rawData.ownerUid : '',
    role: myEntry.role,
    activeDefaultFloorId:
      typeof rawData.activeDefaultFloorId === 'string' && rawData.activeDefaultFloorId.length > 0
        ? rawData.activeDefaultFloorId
        : DEFAULT_FLOOR_ID,
    floorOrder: floorOrder.length > 0 ? floorOrder : [DEFAULT_FLOOR_ID],
    members,
    hasPendingWrites,
  };
}
