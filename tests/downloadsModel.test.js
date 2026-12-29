import { describe, expect, it } from 'vitest';
import {
  ArtifactFormat,
  DetectedDevice,
  detectUserDevice,
  DownloadPlatform,
  formatBytes,
  isRemoteWebVersionNewer,
  isSafeDownloadUrl,
  parseDownloadsManifest,
  parseWebVersionManifest,
  recommendedPlatformForDevice,
} from '../src/domain/downloadsModel.js';

describe('downloadsModel', () => {
  it('detects device classes and recommends the right platform', () => {
    expect(detectUserDevice('Mozilla/5.0 (Linux; Android 15; Pixel 10a)')).toBe(
      DetectedDevice.ANDROID
    );
    expect(recommendedPlatformForDevice(DetectedDevice.ANDROID)).toBe(DownloadPlatform.ANDROID);
    expect(detectUserDevice('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)')).toBe(
      DetectedDevice.CHROME_OS
    );
    expect(recommendedPlatformForDevice(DetectedDevice.CHROME_OS)).toBe(DownloadPlatform.WEB);
    expect(detectUserDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(
      DetectedDevice.WINDOWS
    );
    expect(detectUserDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)')).toBe(DetectedDevice.APPLE);
  });

  it('validates download URL allow-list strictly', () => {
    expect(
      isSafeDownloadUrl(
        'https://github.com/peteclodi/3d-planner/releases/download/latest/3d-planner-room-scanner-android.apk'
      )
    ).toBe(true);
    expect(isSafeDownloadUrl('/downloads/files/3d-planner-room-scanner-android.apk')).toBe(true);
    expect(isSafeDownloadUrl('https://evil.example/app.apk')).toBe(false);
    expect(
      isSafeDownloadUrl('http://github.com/peteclodi/3d-planner/releases/download/a.apk')
    ).toBe(false);
  });

  it('parses valid downloads manifest and drops unsafe artifacts', () => {
    const validSha = 'a'.repeat(64);
    const parsed = parseDownloadsManifest({
      schemaVersion: 1,
      appVersion: '1.0.42',
      commitSha: 'abcdef1234567890',
      shortSha: 'abcdef1',
      builtAt: '2026-12-29T12:00:00Z',
      runId: '123456',
      androidSigningMode: 'debug',
      runUrl: 'https://github.com/peteclodi/3d-planner/releases/tag/latest',
      artifacts: [
        {
          id: 'android-room-scanner-apk',
          platform: DownloadPlatform.ANDROID,
          format: ArtifactFormat.APK,
          label: 'ARCore Room Scanner APK',
          filename: '3d-planner-room-scanner-android.apk',
          url: 'https://github.com/peteclodi/3d-planner/releases/download/latest/3d-planner-room-scanner-android.apk',
          arch: 'arm64-v8a / armeabi-v7a / x86_64',
          contentType: 'application/vnd.android.package-archive',
          sizeBytes: 19_500_000,
          sha256: validSha,
          recommended: true,
        },
        {
          id: 'bad-traversal',
          platform: DownloadPlatform.ANDROID,
          format: ArtifactFormat.APK,
          label: 'Bad',
          filename: '../evil.apk',
          url: 'https://github.com/peteclodi/3d-planner/releases/download/latest/evil.apk',
          arch: 'arm64-v8a',
          contentType: 'application/vnd.android.package-archive',
          sizeBytes: 1000,
          sha256: validSha,
          recommended: false,
        },
      ],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.artifacts).toHaveLength(1);
    expect(formatBytes(parsed?.artifacts[0].sizeBytes ?? 0)).toBe('18.6 MB');
  });

  it('compares web versions without downgrading', () => {
    const local = {
      appVersion: '1.0.10',
      buildHash: 'hash1',
      commitSha: 'aaaaaaa',
      builtAt: '2026-12-29T12:00:00Z',
    };
    const newer = parseWebVersionManifest({
      schemaVersion: 1,
      appVersion: '1.0.11',
      buildHash: 'hash2',
      commitSha: 'bbbbbbb',
      shortSha: 'bbbbbbb',
      builtAt: '2026-12-29T12:05:00Z',
    });
    const older = parseWebVersionManifest({
      schemaVersion: 1,
      appVersion: '1.0.9',
      buildHash: 'hash0',
      commitSha: '0000000',
      shortSha: '0000000',
      builtAt: '2026-12-29T13:00:00Z',
    });
    expect(newer && isRemoteWebVersionNewer(local, newer)).toBe(true);
    expect(older && isRemoteWebVersionNewer(local, older)).toBe(false);
    expect(
      isRemoteWebVersionNewer(local, {
        ...local,
        schemaVersion: 1,
        shortSha: 'aaaaaaa',
      })
    ).toBe(false);
  });
});
