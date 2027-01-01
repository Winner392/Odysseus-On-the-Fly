import {
  AndroidOsState,
  AndroidPermissionRecord,
  AndroidResourceKey,
  RemotePermissionPolicy,
} from '../types/odysseus';

export interface AndroidResourceMeta {
  key: AndroidResourceKey;
  label: string;
  androidPermission: string;
  description: string;
  browserPermissionName?: string;
}

export const ANDROID_RESOURCES: AndroidResourceMeta[] = [
  {
    key: 'geolocation',
    label: 'GPS Location',
    androidPermission: 'android.permission.ACCESS_FINE_LOCATION',
    description: 'Read current phone GPS coordinates and accuracy.',
    browserPermissionName: 'geolocation',
  },
  {
    key: 'camera',
    label: 'Camera',
    androidPermission: 'android.permission.CAMERA',
    description: 'Capture on-demand snapshots from the phone camera.',
    browserPermissionName: 'camera',
  },
  {
    key: 'microphone',
    label: 'Microphone',
    androidPermission: 'android.permission.RECORD_AUDIO',
    description: 'Sample ambient audio levels or record voice input.',
    browserPermissionName: 'microphone',
  },
  {
    key: 'notifications',
    label: 'Notifications',
    androidPermission: 'android.permission.POST_NOTIFICATIONS',
    description: 'Deliver Android status-bar notifications from Odysseus PC.',
    browserPermissionName: 'notifications',
  },
  {
    key: 'clipboard',
    label: 'Clipboard',
    androidPermission: 'android.permission.READ_CLIPBOARD',
    description: 'Read or write text snippets with the Android clipboard.',
    browserPermissionName: 'clipboard-read',
  },
  {
    key: 'storage',
    label: 'Local Files (SAF)',
    androidPermission: 'android.permission.READ_MEDIA_IMAGES / SAF',
    description: 'Share explicitly selected Android phone files or folders only.',
  },
  {
    key: 'sensors',
    label: 'Motion & Sensors',
    androidPermission: 'android.permission.HIGH_SAMPLING_RATE_SENSORS',
    description: 'Read device orientation, accelerometer, and battery telemetry.',
  },
];

export interface SharedLocalFileEntry {
  name: string;
  size: number;
  type: string;
  lastModified: number;
}

// Explicit user-selected files via Android Storage Access Framework / File Picker (in-memory only)
let grantedLocalFiles: SharedLocalFileEntry[] = [];
let latestSensorReading: {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  accelX: number | null;
  accelY: number | null;
  accelZ: number | null;
  updatedAt: string | null;
} = {
  alpha: null,
  beta: null,
  gamma: null,
  accelX: null,
  accelY: null,
  accelZ: null,
  updatedAt: null,
};
let sensorListenersActive = false;

export function detectDeviceEnvironment(): {
  platform: 'android' | 'ios' | 'desktop';
  isAndroid: boolean;
  isSecureContext: boolean;
  userAgentSummary: string;
  suggestedDeviceName: string;
} {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroid = /Android/i.test(ua);
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const platform: 'android' | 'ios' | 'desktop' = isAndroid
    ? 'android'
    : isIos
      ? 'ios'
      : 'desktop';

  let modelHint = isAndroid ? 'Android Phone' : isIos ? 'iOS Device' : 'Desktop Browser';
  if (isAndroid) {
    const match = ua.match(/Android\s[\d.]+;\s*([^;)]+)/i);
    if (match?.[1] && !/Build/i.test(match[1])) {
      modelHint = match[1].trim().slice(0, 32);
    } else if (match?.[1]) {
      modelHint = match[1].replace(/\s*Build\/.*$/i, '').trim().slice(0, 32) || 'Android Phone';
    }
  }

  return {
    platform,
    isAndroid,
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
    userAgentSummary: ua.slice(0, 120),
    suggestedDeviceName: modelHint,
  };
}

export function createInitialPermissionRecords(
  savedPolicies?: Partial<Record<AndroidResourceKey, RemotePermissionPolicy>>
): Record<AndroidResourceKey, AndroidPermissionRecord> {
  const now = new Date().toISOString();
  const map = {} as Record<AndroidResourceKey, AndroidPermissionRecord>;
  for (const res of ANDROID_RESOURCES) {
    const policy = savedPolicies?.[res.key] || 'deny';
    map[res.key] = {
      key: res.key,
      label: res.label,
      androidPermission: res.androidPermission,
      description: res.description,
      osState: 'prompt',
      remotePolicy: policy,
      updatedAt: now,
      lastError: null,
    };
  }
  return map;
}

export async function probeAndroidOsPermissions(
  current: Record<AndroidResourceKey, AndroidPermissionRecord>
): Promise<Record<AndroidResourceKey, AndroidPermissionRecord>> {
  const next: Record<AndroidResourceKey, AndroidPermissionRecord> = { ...current };
  const now = new Date().toISOString();

  const queryOne = async (name: string): Promise<AndroidOsState | null> => {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) return null;
    try {
      const status = await navigator.permissions.query({
        name: name as PermissionName,
      });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    } catch {
      return null;
    }
    return null;
  };

  for (const meta of ANDROID_RESOURCES) {
    let osState: AndroidOsState = next[meta.key].osState;

    if (meta.key === 'notifications') {
      if (typeof Notification === 'undefined') {
        osState = 'unsupported';
      } else if (Notification.permission === 'granted') {
        osState = 'granted';
      } else if (Notification.permission === 'denied') {
        osState = 'denied';
      } else {
        osState = 'prompt';
      }
    } else if (meta.key === 'geolocation') {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        osState = 'unsupported';
      } else {
        const queried = await queryOne('geolocation');
        if (queried) osState = queried;
      }
    } else if (meta.key === 'camera' || meta.key === 'microphone') {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        osState = 'unsupported';
      } else {
        const queried = await queryOne(meta.key);
        if (queried) osState = queried;
      }
    } else if (meta.key === 'clipboard') {
      if (typeof navigator === 'undefined' || !navigator.clipboard) {
        osState = 'unsupported';
      } else {
        const queried = await queryOne('clipboard-read');
        if (queried) osState = queried;
      }
    } else if (meta.key === 'storage') {
      osState = grantedLocalFiles.length > 0 ? 'granted' : 'prompt';
    } else if (meta.key === 'sensors') {
      if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
        osState = 'unsupported';
      } else if (sensorListenersActive) {
        osState = 'granted';
      }
    }

    next[meta.key] = {
      ...next[meta.key],
      osState,
      updatedAt: now,
    };
  }

  return next;
}

export function getGrantedLocalFiles(): SharedLocalFileEntry[] {
  return grantedLocalFiles;
}

export function clearGrantedLocalFiles(): void {
  grantedLocalFiles = [];
}

function attachSensorListeners(): void {
  if (sensorListenersActive || typeof window === 'undefined') return;
  sensorListenersActive = true;
  window.addEventListener('deviceorientation', (ev) => {
    latestSensorReading = {
      ...latestSensorReading,
      alpha: typeof ev.alpha === 'number' ? Number(ev.alpha.toFixed(2)) : null,
      beta: typeof ev.beta === 'number' ? Number(ev.beta.toFixed(2)) : null,
      gamma: typeof ev.gamma === 'number' ? Number(ev.gamma.toFixed(2)) : null,
      updatedAt: new Date().toISOString(),
    };
  });
  window.addEventListener('devicemotion', (ev) => {
    const acc = ev.accelerationIncludingGravity;
    if (acc) {
      latestSensorReading = {
        ...latestSensorReading,
        accelX: typeof acc.x === 'number' ? Number(acc.x.toFixed(2)) : null,
        accelY: typeof acc.y === 'number' ? Number(acc.y.toFixed(2)) : null,
        accelZ: typeof acc.z === 'number' ? Number(acc.z.toFixed(2)) : null,
        updatedAt: new Date().toISOString(),
      };
    }
  });
}

/**
 * Explicitly triggers the real Android OS / browser runtime permission dialog
 * for a given local phone resource.
 */
export async function requestAndroidOsPermission(
  key: AndroidResourceKey
): Promise<{ osState: AndroidOsState; error?: string; detail?: string }> {
  if (key === 'geolocation') {
    if (!('geolocation' in navigator)) {
      return { osState: 'unsupported', error: 'Geolocation API is not available on this device.' };
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            osState: 'granted',
            detail: `GPS lock verified (±${Math.round(pos.coords.accuracy)}m)`,
          }),
        (err) =>
          resolve({
            osState: err.code === err.PERMISSION_DENIED ? 'denied' : 'prompt',
            error:
              err.code === err.PERMISSION_DENIED
                ? 'Location permission denied in Android. Enable it in Android Site/App Permissions.'
                : err.message || 'Could not acquire GPS fix.',
          }),
        { enableHighAccuracy: true, timeout: 12_000, maximumAge: 15_000 }
      );
    });
  }

  if (key === 'camera') {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { osState: 'unsupported', error: 'Camera access requires HTTPS and MediaDevices support.' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((t) => t.stop());
      return { osState: 'granted', detail: 'Android Camera permission granted.' };
    } catch (err) {
      const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      return {
        osState: denied ? 'denied' : 'prompt',
        error: denied
          ? 'Camera permission denied in Android settings.'
          : err instanceof Error
            ? err.message
            : 'Camera access unavailable.',
      };
    }
  }

  if (key === 'microphone') {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { osState: 'unsupported', error: 'Microphone access requires HTTPS and MediaDevices support.' };
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      return { osState: 'granted', detail: 'Android Microphone permission granted.' };
    } catch (err) {
      const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      return {
        osState: denied ? 'denied' : 'prompt',
        error: denied
          ? 'Microphone permission denied in Android settings.'
          : err instanceof Error
            ? err.message
            : 'Microphone access unavailable.',
      };
    }
  }

  if (key === 'notifications') {
    if (typeof Notification === 'undefined') {
      return { osState: 'unsupported', error: 'Notifications API is unavailable in this browser.' };
    }
    try {
      const result = await Notification.requestPermission();
      return {
        osState: result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'prompt',
        detail: result === 'granted' ? 'Android POST_NOTIFICATIONS granted.' : undefined,
        error:
          result === 'denied'
            ? 'Notification permission denied in Android. Re-enable in Android App Notifications.'
            : undefined,
      };
    } catch (err) {
      return {
        osState: 'prompt',
        error: err instanceof Error ? err.message : 'Notification permission request failed.',
      };
    }
  }

  if (key === 'clipboard') {
    if (!navigator.clipboard?.readText) {
      return { osState: 'unsupported', error: 'Clipboard API requires HTTPS on Android Chrome.' };
    }
    try {
      await navigator.clipboard.readText();
      return { osState: 'granted', detail: 'Clipboard permission verified.' };
    } catch (err) {
      const denied = err instanceof DOMException && err.name === 'NotAllowedError';
      return {
        osState: denied ? 'denied' : 'prompt',
        error: denied
          ? 'Clipboard permission denied in Android browser.'
          : 'Tap Grant while focused to authorize clipboard access.',
      };
    }
  }

  if (key === 'storage') {
    // Use Android Storage Access Framework / file picker so user explicitly grants specific files
    try {
      const files = await new Promise<FileList | null>((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.onchange = () => resolve(input.files);
        input.oncancel = () => resolve(null);
        input.click();
      });

      if (!files || files.length === 0) {
        return {
          osState: grantedLocalFiles.length > 0 ? 'granted' : 'prompt',
          error: 'No files selected from Android storage.',
        };
      }

      grantedLocalFiles = Array.from(files).map((f) => ({
        name: f.name,
        size: f.size,
        type: f.type || 'application/octet-stream',
        lastModified: f.lastModified,
      }));
      return {
        osState: 'granted',
        detail: `Granted access to ${grantedLocalFiles.length} local file${grantedLocalFiles.length === 1 ? '' : 's'} via Android picker.`,
      };
    } catch (err) {
      return {
        osState: 'prompt',
        error: err instanceof Error ? err.message : 'File picker failed.',
      };
    }
  }

  if (key === 'sensors') {
    if (!('DeviceOrientationEvent' in window)) {
      return { osState: 'unsupported', error: 'Motion & orientation sensors are not supported here.' };
    }
    try {
      const orientationCtor = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof orientationCtor.requestPermission === 'function') {
        const result = await orientationCtor.requestPermission();
        if (result !== 'granted') {
          return { osState: 'denied', error: 'Motion sensor permission was denied.' };
        }
      }
      attachSensorListeners();
      return { osState: 'granted', detail: 'Motion & orientation sensors active.' };
    } catch (err) {
      return {
        osState: 'denied',
        error: err instanceof Error ? err.message : 'Unable to enable motion sensors.',
      };
    }
  }

  return { osState: 'unsupported', error: 'Unknown resource.' };
}

/**
 * Executes a local phone resource read/action ONLY after verifying the Android OS grant.
 */
export async function executeLocalPhoneResource(
  resource: AndroidResourceKey,
  permissions: Record<AndroidResourceKey, AndroidPermissionRecord>,
  action: string,
  params: Record<string, unknown> = {}
): Promise<{ ok: boolean; data?: unknown; error?: string; code?: string }> {
  const record = permissions[resource];
  if (!record || record.osState !== 'granted') {
    return {
      ok: false,
      code: 'ANDROID_OS_PERMISSION_REQUIRED',
      error: `Android permission ${record?.androidPermission || resource} must be granted on this device before accessing ${record?.label || resource}.`,
    };
  }

  if (action === 'device.location') {
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            ok: true,
            data: {
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyMeters: Math.round(pos.coords.accuracy),
              altitude: pos.coords.altitude,
              timestamp: new Date(pos.timestamp).toISOString(),
            },
          }),
        (err) =>
          resolve({
            ok: false,
            code: 'GEOLOCATION_ERROR',
            error: err.message || 'Unable to acquire Android GPS location.',
          }),
        { enableHighAccuracy: true, timeout: 12_000, maximumAge: 10_000 }
      );
    });
  }

  if (action === 'device.camera_snapshot') {
    const facingMode = params.facingMode === 'user' ? 'user' : 'environment';
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => setTimeout(r, 250));
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      stream.getTracks().forEach((t) => t.stop());
      return {
        ok: true,
        data: {
          mimeType: 'image/jpeg',
          width: canvas.width,
          height: canvas.height,
          facingMode,
          capturedAt: new Date().toISOString(),
          base64Length: dataUrl.length,
          imageDataUrl: dataUrl,
        },
      };
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      return {
        ok: false,
        code: 'CAMERA_ERROR',
        error: err instanceof Error ? err.message : 'Camera capture failed.',
      };
    }
  }

  if (action === 'device.microphone_sample') {
    const durationMs =
      typeof params.durationMs === 'number'
        ? Math.min(5000, Math.max(500, params.durationMs))
        : 1500;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      let peakRms = 0;
      const started = Date.now();
      while (Date.now() - started < durationMs) {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i += 1) {
          const normalized = (buf[i] - 128) / 128;
          sum += normalized * normalized;
        }
        peakRms = Math.max(peakRms, Math.sqrt(sum / buf.length));
        await new Promise((r) => setTimeout(r, 120));
      }
      await audioCtx.close();
      stream.getTracks().forEach((t) => t.stop());
      return {
        ok: true,
        data: {
          durationMs,
          peakAmplitude: Number(peakRms.toFixed(4)),
          approxDb: Number((20 * Math.log10(Math.max(peakRms, 0.0001))).toFixed(1)),
          sampledAt: new Date().toISOString(),
        },
      };
    } catch (err) {
      stream?.getTracks().forEach((t) => t.stop());
      return {
        ok: false,
        code: 'MICROPHONE_ERROR',
        error: err instanceof Error ? err.message : 'Microphone sampling failed.',
      };
    }
  }

  if (action === 'device.clipboard_read') {
    try {
      const text = await navigator.clipboard.readText();
      return {
        ok: true,
        data: { text: text.slice(0, 8000), length: text.length, readAt: new Date().toISOString() },
      };
    } catch (err) {
      return {
        ok: false,
        code: 'CLIPBOARD_ERROR',
        error: err instanceof Error ? err.message : 'Unable to read Android clipboard.',
      };
    }
  }

  if (action === 'device.clipboard_write') {
    const text = typeof params.text === 'string' ? params.text.slice(0, 8000) : '';
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, data: { writtenLength: text.length, writtenAt: new Date().toISOString() } };
    } catch (err) {
      return {
        ok: false,
        code: 'CLIPBOARD_ERROR',
        error: err instanceof Error ? err.message : 'Unable to write to Android clipboard.',
      };
    }
  }

  if (action === 'device.notify') {
    const title =
      typeof params.title === 'string' && params.title.trim()
        ? params.title.trim().slice(0, 100)
        : 'Odysseus PC';
    const body = typeof params.body === 'string' ? params.body.slice(0, 300) : '';
    try {
      new Notification(title, { body });
      return { ok: true, data: { delivered: true, title, body, deliveredAt: new Date().toISOString() } };
    } catch (err) {
      return {
        ok: false,
        code: 'NOTIFICATION_ERROR',
        error: err instanceof Error ? err.message : 'Notification dispatch failed.',
      };
    }
  }

  if (action === 'device.files_list') {
    return {
      ok: true,
      data: {
        fileCount: grantedLocalFiles.length,
        files: grantedLocalFiles,
        note: 'Only files explicitly selected via Android Storage Access Framework are exposed.',
      },
    };
  }

  if (action === 'device.sensors') {
    attachSensorListeners();
    let battery: { level: number; charging: boolean } | null = null;
    try {
      const navBattery = navigator as unknown as {
        getBattery?: () => Promise<{ level: number; charging: boolean }>;
      };
      if (typeof navBattery.getBattery === 'function') {
        const b = await navBattery.getBattery();
        battery = { level: Math.round(b.level * 100), charging: b.charging };
      }
    } catch {
      battery = null;
    }
    return {
      ok: true,
      data: {
        orientationAndMotion: latestSensorReading,
        battery,
        online: navigator.onLine,
        sampledAt: new Date().toISOString(),
      },
    };
  }

  return { ok: false, code: 'UNSUPPORTED_ACTION', error: `Unsupported action ${action}` };
}
