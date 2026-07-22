// Media device enumeration, permission querying, stream acquisition and
// hot-plug handling. Browser-only (guards for non-DOM test environments).

import type { DeviceInfo, PermissionStatus } from '../types.ts';

export interface DeviceLists {
  cameras: DeviceInfo[];
  inputs: DeviceInfo[];
  outputs: DeviceInfo[];
}

function hasMediaDevices(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.enumerateDevices === 'function'
  );
}

export class DeviceManager {
  private changeHandler: (() => void) | null = null;

  async queryPermission(name: 'camera' | 'microphone'): Promise<PermissionStatus> {
    try {
      const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
      if (!perms || typeof perms.query !== 'function') return 'unknown';
      // The Permissions API PermissionName type doesn't include camera/microphone
      // in all TS libs, so we cast.
      const result = await perms.query({ name } as unknown as PermissionDescriptor);
      return result.state as PermissionStatus;
    } catch {
      return 'unknown';
    }
  }

  async enumerate(): Promise<DeviceLists> {
    const lists: DeviceLists = { cameras: [], inputs: [], outputs: [] };
    if (!hasMediaDevices()) return lists;
    const devices = await navigator.mediaDevices.enumerateDevices();
    let camN = 0;
    let inN = 0;
    let outN = 0;
    for (const d of devices) {
      const info: DeviceInfo = {
        deviceId: d.deviceId,
        label: d.label,
        kind: d.kind,
      };
      if (d.kind === 'videoinput') {
        info.label = d.label || `Camera ${++camN}`;
        lists.cameras.push(info);
      } else if (d.kind === 'audioinput') {
        info.label = d.label || `Microphone ${++inN}`;
        lists.inputs.push(info);
      } else if (d.kind === 'audiooutput') {
        info.label = d.label || `Output ${++outN}`;
        lists.outputs.push(info);
      }
    }
    return lists;
  }

  async getCameraStream(deviceId: string | null): Promise<MediaStream> {
    if (!hasMediaDevices() || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error('Camera access is not available in this browser.');
    }
    const video: MediaTrackConstraints = {
      width: { ideal: 960 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    };
    if (deviceId) video.deviceId = { exact: deviceId };
    return navigator.mediaDevices.getUserMedia({ video, audio: false });
  }

  async getMicStream(deviceId: string | null): Promise<MediaStream> {
    if (!hasMediaDevices() || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error('Microphone access is not available in this browser.');
    }
    // Raw signal for the vocoder: disable processing that alters dynamics.
    const audio: MediaTrackConstraints = {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    };
    if (deviceId) audio.deviceId = { exact: deviceId };
    return navigator.mediaDevices.getUserMedia({ audio, video: false });
  }

  onDeviceChange(cb: () => void): void {
    if (!hasMediaDevices()) return;
    this.changeHandler = cb;
    navigator.mediaDevices.addEventListener('devicechange', cb);
  }

  dispose(): void {
    if (this.changeHandler && hasMediaDevices()) {
      navigator.mediaDevices.removeEventListener('devicechange', this.changeHandler);
    }
    this.changeHandler = null;
  }
}

/** Human-readable message for a getUserMedia error. */
export function describeMediaError(err: unknown): string {
  const e = err as { name?: string; message?: string };
  switch (e?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Permission denied. Allow access in Chrome’s site settings, then retry.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'The selected device was not found. Choose a different device.';
    case 'NotReadableError':
      return 'The device is in use by another app or unavailable. Close other apps and retry.';
    case 'AbortError':
      return 'The device request was aborted. Retry.';
    default:
      return e?.message || 'Unknown media device error.';
  }
}
