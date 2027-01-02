/**
 * Pure 3D spatial & threaded comment domain model, RBAC permission helpers,
 * thread grouping/filtering, and Firestore payload builders/parsers strictly
 * matching `firestore.rules` (`isValidComment` & `/houses/{houseId}/comments/{commentId}`).
 * Zero DOM, Three.js, or Firebase SDK dependencies.
 */

import { CommentStatus, CommentTargetKind, HouseRole } from './enums.js';
import { sanitizeDisplayName } from './householdModel.js';

export const MAX_COMMENT_TEXT_LEN = 1000;
export const MAX_COMMENT_ID_LEN = 128;
export const MAX_COMMENT_AUTHOR_NAME_LEN = 80;

const SAFE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const VALID_TARGET_KINDS = new Set(Object.values(CommentTargetKind));
const VALID_COMMENT_STATUSES = new Set(Object.values(CommentStatus));

/**
 * @typedef {Object} CommentAnchorPosIn
 * @property {number} x
 * @property {number} y
 * @property {number} z
 */

/**
 * @typedef {Object} CommentCameraBookmark
 * @property {[number, number, number]} pos
 * @property {[number, number, number]} target
 */

/**
 * @typedef {Object} CommentRecord
 * @property {string} id
 * @property {string} floorId
 * @property {string} roomId
 * @property {import('./enums.js').CommentTargetKindValue} targetKind
 * @property {string | null} targetId
 * @property {CommentAnchorPosIn | null} anchorPosIn
 * @property {CommentCameraBookmark | null} cameraBookmark
 * @property {string | null} parentCommentId
 * @property {string} authorUid
 * @property {string} authorName
 * @property {string} text
 * @property {import('./enums.js').CommentStatusValue} status
 * @property {number} createdAtMs
 * @property {number} updatedAtMs
 */

/**
 * @typedef {CommentRecord & { replies: CommentRecord[] }} CommentThread
 */

/**
 * @typedef {Object} CommentThreadFilterOptions
 * @property {string | null} [floorId]
 * @property {string | null} [roomId]
 * @property {'all' | import('./enums.js').CommentStatusValue} [status]
 */

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates a bounded Firestore entity ID (`1..128` chars).
 * @param {unknown} raw
 * @returns {string | null}
 */
function sanitizeBoundedId(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_COMMENT_ID_LEN) {
    return null;
  }
  return SAFE_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/**
 * Validates an optional free-form target identifier (`<= 128` chars, control chars stripped).
 * @param {unknown} raw
 * @returns {string | null}
 */
function sanitizeOptionalTargetId(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  let out = '';
  for (let i = 0; i < raw.length && out.length < MAX_COMMENT_ID_LEN; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += raw[i];
    }
  }
  const trimmed = out.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Checks whether `value` is a valid `CommentTargetKind` enum value.
 * @param {unknown} value
 * @returns {value is import('./enums.js').CommentTargetKindValue}
 */
export function isValidCommentTargetKind(value) {
  return (
    typeof value === 'string' &&
    VALID_TARGET_KINDS.has(/** @type {import('./enums.js').CommentTargetKindValue} */ (value))
  );
}

/**
 * Checks whether `value` is a valid `CommentStatus` enum value (`'open' | 'resolved'`).
 * @param {unknown} value
 * @returns {value is import('./enums.js').CommentStatusValue}
 */
export function isValidCommentStatus(value) {
  return (
    typeof value === 'string' &&
    VALID_COMMENT_STATUSES.has(/** @type {import('./enums.js').CommentStatusValue} */ (value))
  );
}

/**
 * Sanitizes comment text (`1..1000` chars): normalizes `\r\n`/`\r` to `\n`, strips ASCII control
 * characters other than `\n`, trims leading/trailing whitespace, and returns `null` when empty.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function sanitizeCommentText(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalizedNewlines = raw.replace(/\r\n?/g, '\n');
  let out = '';
  for (let i = 0; i < normalizedNewlines.length; i += 1) {
    const code = normalizedNewlines.charCodeAt(i);
    if (code === 0x0a || (code >= 0x20 && code !== 0x7f)) {
      out += normalizedNewlines[i];
    }
  }
  const trimmed = out.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const bounded = trimmed.slice(0, MAX_COMMENT_TEXT_LEN).trim();
  return bounded.length > 0 ? bounded : null;
}

/**
 * Validates a 3D anchor position in inches (`{ x, y, z }` finite numbers) or returns `null`.
 * Matches `firestore.rules` `isValidAnchorPos`.
 * @param {unknown} pos
 * @returns {CommentAnchorPosIn | null}
 */
export function validateAnchorPosIn(pos) {
  if (!isPlainObject(pos)) {
    return null;
  }
  const { x, y, z } = pos;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z)
  ) {
    return null;
  }
  return { x, y, z };
}

/**
 * Validates a 3-element numeric vector `[x, y, z]`.
 * @param {unknown} vec
 * @returns {[number, number, number] | null}
 */
function validateVec3Tuple(vec) {
  if (!Array.isArray(vec) || vec.length !== 3) {
    return null;
  }
  const [x, y, z] = vec;
  if (
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    typeof z !== 'number' ||
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(z)
  ) {
    return null;
  }
  return [x, y, z];
}

/**
 * Validates a camera bookmark (`{ pos: [x,y,z], target: [x,y,z] }` finite numbers) or returns `null`.
 * Matches `firestore.rules` `isValidCameraBookmark`.
 * @param {unknown} bm
 * @returns {CommentCameraBookmark | null}
 */
export function validateCameraBookmark(bm) {
  if (!isPlainObject(bm)) {
    return null;
  }
  const pos = validateVec3Tuple(bm.pos);
  const target = validateVec3Tuple(bm.target);
  if (!pos || !target) {
    return null;
  }
  return { pos, target };
}

/**
 * Returns `true` when the user's household role permits creating comments (`owner | editor | viewer`).
 * Matches `firestore.rules:757-761`.
 * @param {import('./enums.js').HouseRoleValue | null | undefined} role
 * @returns {boolean}
 */
export function canCreateComment(role) {
  return role === HouseRole.OWNER || role === HouseRole.EDITOR || role === HouseRole.VIEWER;
}

/**
 * Returns `true` when the signed-in user may edit a comment's text (`authorUid === currentUid`).
 * Matches `firestore.rules:768-773`.
 * @param {Pick<CommentRecord, 'authorUid'> | null | undefined} comment
 * @param {string | null | undefined} currentUid
 * @returns {boolean}
 */
export function canEditCommentText(comment, currentUid) {
  return Boolean(comment && currentUid && comment.authorUid === currentUid);
}

/**
 * Returns `true` when the user may resolve/reopen a comment (`authorUid === currentUid` or `owner`/`editor`).
 * Matches `firestore.rules:768-781`.
 * @param {Pick<CommentRecord, 'authorUid'> | null | undefined} comment
 * @param {string | null | undefined} currentUid
 * @param {import('./enums.js').HouseRoleValue | null | undefined} role
 * @returns {boolean}
 */
export function canToggleCommentStatus(comment, currentUid, role) {
  if (!comment || !currentUid) {
    return false;
  }
  return comment.authorUid === currentUid || role === HouseRole.OWNER || role === HouseRole.EDITOR;
}

/**
 * Returns `true` when the user may delete a comment (`authorUid === currentUid` or `owner`).
 * Matches `firestore.rules:783-784`.
 * @param {Pick<CommentRecord, 'authorUid'> | null | undefined} comment
 * @param {string | null | undefined} currentUid
 * @param {import('./enums.js').HouseRoleValue | null | undefined} role
 * @returns {boolean}
 */
export function canDeleteComment(comment, currentUid, role) {
  if (!comment || !currentUid) {
    return false;
  }
  return comment.authorUid === currentUid || role === HouseRole.OWNER;
}

/**
 * Chronological comparator for comments (`createdAtMs` ascending, tie-broken by `id`).
 * @param {CommentRecord} a
 * @param {CommentRecord} b
 * @returns {number}
 */
function compareCommentsChronological(a, b) {
  if (a.createdAtMs !== b.createdAtMs) {
    return a.createdAtMs - b.createdAtMs;
  }
  return a.id.localeCompare(b.id);
}

/**
 * Normalizes optional thread filter parameters.
 * @param {CommentThreadFilterOptions} filterOptions
 * @returns {{ floorId: string | null, roomId: string | null, status: 'all' | import('./enums.js').CommentStatusValue }}
 */
function normalizeThreadFilters(filterOptions) {
  const floorId =
    typeof filterOptions.floorId === 'string' && filterOptions.floorId.length > 0
      ? filterOptions.floorId
      : null;
  const roomId =
    typeof filterOptions.roomId === 'string' && filterOptions.roomId.length > 0
      ? filterOptions.roomId
      : null;
  const status =
    filterOptions.status === CommentStatus.OPEN || filterOptions.status === CommentStatus.RESOLVED
      ? filterOptions.status
      : 'all';
  return { floorId, roomId, status };
}

/**
 * Groups flat comments into root threads with chronological `replies[]` (matched by `parentCommentId`),
 * filtering by optional `floorId`, `roomId`, and `status` (`'all' | 'open' | 'resolved'`).
 * @param {ReadonlyArray<CommentRecord>} comments
 * @param {CommentThreadFilterOptions} [filterOptions={}]
 * @returns {CommentThread[]}
 */
export function buildCommentThreads(comments, filterOptions = {}) {
  if (!Array.isArray(comments) || comments.length === 0) {
    return [];
  }
  const filters = normalizeThreadFilters(filterOptions);

  /** @type {CommentRecord[]} */
  const roots = [];
  /** @type {Map<string, CommentRecord[]>} */
  const repliesByParent = new Map();

  for (const comment of comments) {
    if (
      (filters.floorId && comment.floorId !== filters.floorId) ||
      (filters.roomId && comment.roomId !== filters.roomId)
    ) {
      continue;
    }
    if (comment.parentCommentId) {
      const bucket = repliesByParent.get(comment.parentCommentId) ?? [];
      bucket.push(comment);
      repliesByParent.set(comment.parentCommentId, bucket);
    } else {
      roots.push(comment);
    }
  }

  roots.sort(compareCommentsChronological);

  /** @type {CommentThread[]} */
  const threads = [];
  for (const root of roots) {
    if (filters.status !== 'all' && root.status !== filters.status) {
      continue;
    }
    const replies = (repliesByParent.get(root.id) ?? []).slice().sort(compareCommentsChronological);
    threads.push({ ...root, replies });
  }
  return threads;
}

/**
 * Extracts epoch milliseconds from Firestore Timestamp-like objects, Dates, or numbers.
 * @param {unknown} rawTs
 * @returns {number}
 */
function parseTimestampMs(rawTs) {
  if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
    return rawTs;
  }
  if (rawTs instanceof Date && Number.isFinite(rawTs.getTime())) {
    return rawTs.getTime();
  }
  if (isPlainObject(rawTs)) {
    if (typeof rawTs.toMillis === 'function') {
      const ms = /** @type {() => unknown} */ (rawTs.toMillis)();
      if (typeof ms === 'number' && Number.isFinite(ms)) {
        return ms;
      }
    }
    if (typeof rawTs.seconds === 'number' && Number.isFinite(rawTs.seconds)) {
      const nanos =
        typeof rawTs.nanoseconds === 'number' && Number.isFinite(rawTs.nanoseconds)
          ? rawTs.nanoseconds
          : 0;
      return rawTs.seconds * 1000 + Math.floor(nanos / 1e6);
    }
  }
  return 0;
}

/**
 * Builds the exact Firestore `/houses/{houseId}/comments/{commentId}` create payload strictly
 * matching `firestore.rules` `isValidComment` (`hasOnly` 13 keys, `status == 'open'`, zero `undefined`).
 * @param {Object} params
 * @param {string} params.floorId
 * @param {string} params.roomId
 * @param {import('./enums.js').CommentTargetKindValue} params.targetKind
 * @param {string | null} [params.targetId=null]
 * @param {CommentAnchorPosIn | null} [params.anchorPosIn=null]
 * @param {CommentCameraBookmark | null} [params.cameraBookmark=null]
 * @param {string | null} [params.parentCommentId=null]
 * @param {string} params.authorUid
 * @param {string} params.authorName
 * @param {string} params.text
 * @param {unknown} params.serverTimestampValue
 * @returns {Record<string, unknown>}
 */
export function buildCommentCreatePayload({
  floorId,
  roomId,
  targetKind,
  targetId = null,
  anchorPosIn = null,
  cameraBookmark = null,
  parentCommentId = null,
  authorUid,
  authorName,
  text,
  serverTimestampValue,
}) {
  const safeFloorId = sanitizeBoundedId(floorId);
  const safeRoomId = sanitizeBoundedId(roomId);
  const safeAuthorUid = sanitizeOptionalTargetId(authorUid);
  if (!safeFloorId) {
    throw new Error('Comment requires a valid floorId.');
  }
  if (!safeRoomId) {
    throw new Error('Comment requires a valid roomId.');
  }
  if (!isValidCommentTargetKind(targetKind)) {
    throw new Error('Comment requires a valid targetKind.');
  }
  if (!safeAuthorUid) {
    throw new Error('Comment requires a valid authorUid.');
  }
  const safeText = sanitizeCommentText(text);
  if (!safeText) {
    throw new Error('Comment text cannot be empty.');
  }

  return {
    floorId: safeFloorId,
    roomId: safeRoomId,
    targetKind,
    targetId: sanitizeOptionalTargetId(targetId),
    anchorPosIn: validateAnchorPosIn(anchorPosIn),
    cameraBookmark: validateCameraBookmark(cameraBookmark),
    parentCommentId: sanitizeBoundedId(parentCommentId),
    authorUid: safeAuthorUid,
    authorName: sanitizeDisplayName(authorName, 'Family Member').slice(
      0,
      MAX_COMMENT_AUTHOR_NAME_LEN
    ),
    text: safeText,
    status: CommentStatus.OPEN,
    createdAt: serverTimestampValue,
    updatedAt: serverTimestampValue,
  };
}

/**
 * Builds the exact Firestore author-update payload strictly matching `firestore.rules:768-773`
 * (`affectedKeys().hasOnly(['text', 'authorName', 'status', 'updatedAt'])`).
 * @param {Object} params
 * @param {string} [params.text]
 * @param {string} [params.authorName]
 * @param {import('./enums.js').CommentStatusValue} [params.status]
 * @param {unknown} params.serverTimestampValue
 * @returns {Record<string, unknown>}
 */
export function buildCommentAuthorUpdatePayload({
  text,
  authorName,
  status,
  serverTimestampValue,
}) {
  /** @type {Record<string, unknown>} */
  const payload = {};

  if (text !== undefined) {
    const safeText = sanitizeCommentText(text);
    if (!safeText) {
      throw new Error('Comment text cannot be empty.');
    }
    payload.text = safeText;
  }
  if (authorName !== undefined) {
    payload.authorName = sanitizeDisplayName(authorName, 'Family Member').slice(
      0,
      MAX_COMMENT_AUTHOR_NAME_LEN
    );
  }
  if (status !== undefined) {
    if (!isValidCommentStatus(status)) {
      throw new Error('Comment status must be open or resolved.');
    }
    payload.status = status;
  }

  if (Object.keys(payload).length === 0) {
    throw new Error('At least one editable comment field must be provided.');
  }

  payload.updatedAt = serverTimestampValue;
  return payload;
}

/**
 * Builds the exact Firestore Owner/Editor status-toggle payload strictly matching
 * `firestore.rules:775-780` (`affectedKeys().hasOnly(['status', 'updatedAt'])`).
 * @param {import('./enums.js').CommentStatusValue} status
 * @param {unknown} serverTimestampValue
 * @returns {{ status: import('./enums.js').CommentStatusValue, updatedAt: unknown }}
 */
export function buildCommentStatusTogglePayload(status, serverTimestampValue) {
  if (!isValidCommentStatus(status)) {
    throw new Error('Comment status must be open or resolved.');
  }
  return {
    status,
    updatedAt: serverTimestampValue,
  };
}

/**
 * Parses and sanitizes a Firestore `/houses/{houseId}/comments/{commentId}` document snapshot
 * into a typed `CommentRecord`. Returns `null` if required fields are missing or invalid.
 * @param {string} commentId
 * @param {unknown} raw
 * @returns {CommentRecord | null}
 */
export function parseFirestoreCommentDoc(commentId, raw) {
  const safeId = sanitizeOptionalTargetId(commentId);
  if (!safeId || !isPlainObject(raw)) {
    return null;
  }
  const floorId = sanitizeBoundedId(raw.floorId);
  const roomId = sanitizeBoundedId(raw.roomId);
  const authorUid = sanitizeOptionalTargetId(raw.authorUid);
  const text = sanitizeCommentText(raw.text);
  if (!floorId || !roomId || !authorUid || !text || !isValidCommentTargetKind(raw.targetKind)) {
    return null;
  }

  const status = isValidCommentStatus(raw.status) ? raw.status : CommentStatus.OPEN;
  const createdAtMs = parseTimestampMs(raw.createdAt);
  const updatedAtMs = parseTimestampMs(raw.updatedAt) || createdAtMs;

  return {
    id: safeId,
    floorId,
    roomId,
    targetKind: raw.targetKind,
    targetId: sanitizeOptionalTargetId(raw.targetId),
    anchorPosIn: validateAnchorPosIn(raw.anchorPosIn),
    cameraBookmark: validateCameraBookmark(raw.cameraBookmark),
    parentCommentId: sanitizeBoundedId(raw.parentCommentId),
    authorUid,
    authorName: sanitizeDisplayName(raw.authorName, 'Family Member').slice(
      0,
      MAX_COMMENT_AUTHOR_NAME_LEN
    ),
    text,
    status,
    createdAtMs,
    updatedAtMs,
  };
}
