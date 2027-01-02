import { describe, expect, it } from 'vitest';
import {
  buildCommentAuthorUpdatePayload,
  buildCommentCreatePayload,
  buildCommentStatusTogglePayload,
  buildCommentThreads,
  canCreateComment,
  canDeleteComment,
  canEditCommentText,
  canToggleCommentStatus,
  MAX_COMMENT_TEXT_LEN,
  parseFirestoreCommentDoc,
  sanitizeCommentText,
  validateAnchorPosIn,
  validateCameraBookmark,
} from '../src/domain/commentModel.js';
import { CommentStatus, CommentTargetKind, HouseRole } from '../src/domain/enums.js';

const ALLOWED_COMMENT_KEYS = new Set([
  'floorId',
  'roomId',
  'targetKind',
  'targetId',
  'anchorPosIn',
  'cameraBookmark',
  'parentCommentId',
  'authorUid',
  'authorName',
  'text',
  'status',
  'createdAt',
  'updatedAt',
]);

const ALLOWED_AUTHOR_UPDATE_KEYS = new Set(['text', 'authorName', 'status', 'updatedAt']);
const ALLOWED_STATUS_TOGGLE_KEYS = new Set(['status', 'updatedAt']);

/**
 * Recursively checks that an object contains zero `undefined` values.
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

describe('commentModel sanitization, RBAC, threading, and firestore.rules parity', () => {
  it('sanitizes comment text preserving newlines while stripping control chars and capping at 1000', () => {
    expect(sanitizeCommentText('  Move dresser here?\r\nLine 2\u0000\u0007  ')).toBe(
      'Move dresser here?\nLine 2'
    );
    expect(sanitizeCommentText('   \t\r\n  ')).toBeNull();
    expect(sanitizeCommentText('')).toBeNull();
    expect(sanitizeCommentText(null)).toBeNull();

    const longText = 'a'.repeat(1500);
    const sanitizedLong = sanitizeCommentText(longText);
    expect(sanitizedLong).not.toBeNull();
    expect(sanitizedLong?.length).toBe(MAX_COMMENT_TEXT_LEN);
  });

  it('validates 3D anchor positions and camera bookmarks strictly', () => {
    expect(validateAnchorPosIn({ x: 42.5, y: 36, z: 88 })).toEqual({ x: 42.5, y: 36, z: 88 });
    expect(validateAnchorPosIn({ x: Number.NaN, y: 0, z: 0 })).toBeNull();
    expect(validateAnchorPosIn({ x: 1, y: 2 })).toBeNull();
    expect(validateAnchorPosIn(null)).toBeNull();

    expect(validateCameraBookmark({ pos: [120, 90, 180], target: [54, 30, 84] })).toEqual({
      pos: [120, 90, 180],
      target: [54, 30, 84],
    });
    expect(validateCameraBookmark({ pos: [1, 2], target: [1, 2, 3] })).toBeNull();
    expect(
      validateCameraBookmark({ pos: [1, Number.POSITIVE_INFINITY, 3], target: [0, 0, 0] })
    ).toBeNull();
    expect(validateCameraBookmark('bad')).toBeNull();
  });

  it('enforces RBAC permission helpers matching firestore.rules lines 757-784', () => {
    expect(canCreateComment(HouseRole.OWNER)).toBe(true);
    expect(canCreateComment(HouseRole.EDITOR)).toBe(true);
    expect(canCreateComment(HouseRole.VIEWER)).toBe(true);
    expect(canCreateComment(null)).toBe(false);

    const viewerComment = { authorUid: 'uid-viewer' };

    // Only the comment author can edit comment text
    expect(canEditCommentText(viewerComment, 'uid-viewer')).toBe(true);
    expect(canEditCommentText(viewerComment, 'uid-owner')).toBe(false);
    expect(canEditCommentText(viewerComment, 'uid-editor')).toBe(false);

    // Author, Owner, or Editor can resolve/reopen; another Viewer cannot
    expect(canToggleCommentStatus(viewerComment, 'uid-viewer', HouseRole.VIEWER)).toBe(true);
    expect(canToggleCommentStatus(viewerComment, 'uid-owner', HouseRole.OWNER)).toBe(true);
    expect(canToggleCommentStatus(viewerComment, 'uid-editor', HouseRole.EDITOR)).toBe(true);
    expect(canToggleCommentStatus(viewerComment, 'uid-other-viewer', HouseRole.VIEWER)).toBe(false);

    // Author or Owner can delete; Editor and other Viewers cannot
    expect(canDeleteComment(viewerComment, 'uid-viewer', HouseRole.VIEWER)).toBe(true);
    expect(canDeleteComment(viewerComment, 'uid-owner', HouseRole.OWNER)).toBe(true);
    expect(canDeleteComment(viewerComment, 'uid-editor', HouseRole.EDITOR)).toBe(false);
    expect(canDeleteComment(viewerComment, 'uid-other-viewer', HouseRole.VIEWER)).toBe(false);
  });

  it('groups flat comments into root threads with chronological replies and filters accurately', () => {
    /** @type {import('../src/domain/commentModel.js').CommentRecord[]} */
    const flat = [
      {
        id: 'c-reply-2',
        floorId: 'floor-1',
        roomId: 'room-a',
        targetKind: CommentTargetKind.POINT_3D,
        targetId: null,
        anchorPosIn: null,
        cameraBookmark: null,
        parentCommentId: 'c-root-1',
        authorUid: 'u2',
        authorName: 'Partner',
        text: 'Second reply',
        status: CommentStatus.OPEN,
        createdAtMs: 3000,
        updatedAtMs: 3000,
      },
      {
        id: 'c-root-2',
        floorId: 'floor-1',
        roomId: 'room-a',
        targetKind: CommentTargetKind.FURNITURE,
        targetId: 'f_123',
        anchorPosIn: { x: 50, y: 24, z: 60 },
        cameraBookmark: null,
        parentCommentId: null,
        authorUid: 'u1',
        authorName: 'Pete',
        text: 'Resolved note',
        status: CommentStatus.RESOLVED,
        createdAtMs: 2500,
        updatedAtMs: 2600,
      },
      {
        id: 'c-root-1',
        floorId: 'floor-1',
        roomId: 'room-a',
        targetKind: CommentTargetKind.POINT_3D,
        targetId: null,
        anchorPosIn: { x: 20, y: 40, z: 30 },
        cameraBookmark: { pos: [100, 80, 140], target: [20, 40, 30] },
        parentCommentId: null,
        authorUid: 'u1',
        authorName: 'Pete',
        text: 'Put sconces here',
        status: CommentStatus.OPEN,
        createdAtMs: 1000,
        updatedAtMs: 1000,
      },
      {
        id: 'c-reply-1',
        floorId: 'floor-1',
        roomId: 'room-a',
        targetKind: CommentTargetKind.POINT_3D,
        targetId: null,
        anchorPosIn: null,
        cameraBookmark: null,
        parentCommentId: 'c-root-1',
        authorUid: 'u3',
        authorName: 'Mom',
        text: 'First reply',
        status: CommentStatus.OPEN,
        createdAtMs: 2000,
        updatedAtMs: 2000,
      },
      {
        id: 'c-other-room',
        floorId: 'floor-2',
        roomId: 'room-b',
        targetKind: CommentTargetKind.ROOM,
        targetId: null,
        anchorPosIn: null,
        cameraBookmark: null,
        parentCommentId: null,
        authorUid: 'u1',
        authorName: 'Pete',
        text: 'Upper floor paint color',
        status: CommentStatus.OPEN,
        createdAtMs: 4000,
        updatedAtMs: 4000,
      },
    ];

    const allRoomA = buildCommentThreads(flat, {
      floorId: 'floor-1',
      roomId: 'room-a',
      status: 'all',
    });
    expect(allRoomA.map((t) => t.id)).toEqual(['c-root-1', 'c-root-2']);
    expect(allRoomA[0].replies.map((r) => r.id)).toEqual(['c-reply-1', 'c-reply-2']);
    expect(allRoomA[1].replies).toEqual([]);

    const openRoomA = buildCommentThreads(flat, { roomId: 'room-a', status: CommentStatus.OPEN });
    expect(openRoomA.map((t) => t.id)).toEqual(['c-root-1']);

    const resolvedRoomA = buildCommentThreads(flat, {
      roomId: 'room-a',
      status: CommentStatus.RESOLVED,
    });
    expect(resolvedRoomA.map((t) => t.id)).toEqual(['c-root-2']);

    const floor2 = buildCommentThreads(flat, { floorId: 'floor-2' });
    expect(floor2.map((t) => t.id)).toEqual(['c-other-room']);
  });

  it('builds create, author-update, and status-toggle Firestore payloads strictly matching firestore.rules', () => {
    const ts = { _type: 'serverTimestamp' };

    const createPayload = buildCommentCreatePayload({
      floorId: 'floor-main',
      roomId: 'room-main',
      targetKind: CommentTargetKind.POINT_3D,
      anchorPosIn: { x: 40, y: 48, z: 12 },
      cameraBookmark: { pos: [120, 90, 180], target: [40, 48, 12] },
      authorUid: 'uid-viewer-1',
      authorName: 'family.member@gmail.com',
      text: '  Should we paint this wall sage green? \n Looks great!  ',
      serverTimestampValue: ts,
    });

    expect(hasUndefinedValue(createPayload)).toBe(false);
    expect(Object.keys(createPayload).sort()).toEqual(Array.from(ALLOWED_COMMENT_KEYS).sort());
    expect(createPayload.status).toBe(CommentStatus.OPEN);
    expect(createPayload.authorName).toBe('f***@gmail.com');
    expect(createPayload.text).toBe('Should we paint this wall sage green? \n Looks great!');
    expect(createPayload.createdAt).toBe(ts);
    expect(createPayload.updatedAt).toBe(ts);

    expect(() =>
      buildCommentCreatePayload({
        floorId: 'floor-main',
        roomId: 'room-main',
        targetKind: CommentTargetKind.ROOM,
        authorUid: 'uid-1',
        authorName: 'Pete',
        text: '   ',
        serverTimestampValue: ts,
      })
    ).toThrow();

    const authorUpdate = buildCommentAuthorUpdatePayload({
      text: 'Updated note',
      status: CommentStatus.RESOLVED,
      serverTimestampValue: ts,
    });
    expect(hasUndefinedValue(authorUpdate)).toBe(false);
    for (const key of Object.keys(authorUpdate)) {
      expect(ALLOWED_AUTHOR_UPDATE_KEYS.has(key)).toBe(true);
    }
    expect(authorUpdate).toEqual({
      text: 'Updated note',
      status: CommentStatus.RESOLVED,
      updatedAt: ts,
    });

    const togglePayload = buildCommentStatusTogglePayload(CommentStatus.RESOLVED, ts);
    expect(Object.keys(togglePayload).sort()).toEqual(
      Array.from(ALLOWED_STATUS_TOGGLE_KEYS).sort()
    );
    expect(togglePayload).toEqual({ status: CommentStatus.RESOLVED, updatedAt: ts });

    // Parse Firestore doc snapshot with Timestamp-like `.toMillis()`
    const parsed = parseFirestoreCommentDoc('comment-42', {
      ...createPayload,
      createdAt: { toMillis: () => 1700000001000 },
      updatedAt: { seconds: 1700000005, nanoseconds: 500_000_000 },
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe('comment-42');
    expect(parsed?.createdAtMs).toBe(1700000001000);
    expect(parsed?.updatedAtMs).toBe(1700000005500);
    expect(parsed?.anchorPosIn).toEqual({ x: 40, y: 48, z: 12 });

    expect(parseFirestoreCommentDoc('bad-doc', { floorId: 'floor-main' })).toBeNull();
  });
});
