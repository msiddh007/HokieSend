import type { ImagePickerAsset } from 'expo-image-picker';
import { Platform } from 'react-native';

import type { VideoContentType } from '@/types';

// Keep in sync with backend/utils/storage.py
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 90;
// trimmed clips often come out a few hundredths of a second over
const DURATION_TOLERANCE_SECONDS = 1;

/** The upload format the backend accepts for this file, or null if it isn't MP4/MOV. */
export function videoContentType(asset: ImagePickerAsset): VideoContentType | null {
  const mime = (asset.mimeType ?? asset.file?.type ?? '').toLowerCase();
  if (mime === 'video/mp4') return 'video/mp4';
  if (mime === 'video/quicktime') return 'video/quicktime';

  // the picker doesn't always know the type, so fall back to the file extension
  const name = (asset.fileName ?? asset.file?.name ?? asset.uri).toLowerCase().split('?')[0];
  if (/\.(mp4|m4v)$/.test(name)) return 'video/mp4';
  if (/\.mov$/.test(name)) return 'video/quicktime';
  return null;
}

/** Length in seconds. The picker reports milliseconds; on web it can be missing, so read it from the file. */
export async function videoDurationSeconds(asset: ImagePickerAsset): Promise<number | null> {
  if (asset.duration != null && asset.duration > 0) {
    return asset.duration / 1000;
  }
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    const objectUrl = asset.file ? URL.createObjectURL(asset.file) : null;
    return new Promise((resolve) => {
      const el = document.createElement('video');
      const done = (seconds: number | null) => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        resolve(seconds);
      };
      el.preload = 'metadata';
      el.onloadedmetadata = () => done(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null);
      el.onerror = () => done(null);
      el.src = objectUrl ?? asset.uri;
    });
  }
  return null;
}

/** Why this video can't be posted, or null if it's fine. Size and length are checked again on the server. */
export function videoProblem(
  contentType: VideoContentType | null,
  sizeBytes: number | null,
  durationSeconds: number | null
): string | null {
  if (contentType === null) {
    return 'Videos must be MP4 or MOV files.';
  }
  if (sizeBytes !== null && sizeBytes > MAX_VIDEO_BYTES) {
    return 'That video is over 100 MB. Trim it or pick a shorter one.';
  }
  if (durationSeconds !== null && durationSeconds > MAX_VIDEO_SECONDS + DURATION_TOLERANCE_SECONDS) {
    return `Videos can be at most ${MAX_VIDEO_SECONDS} seconds long.`;
  }
  return null;
}

/** The picked file as a Blob, ready to upload. */
export async function readVideoFile(asset: ImagePickerAsset): Promise<Blob> {
  if (asset.file) {
    return asset.file;
  }
  // React Native can read a local file:// URI into a native-backed Blob without loading it into JS memory
  const response = await fetch(asset.uri);
  return response.blob();
}

/**
 * PUTs the file to the signed URL from api.posts.videoUploadUrl. Content-Type must match what was
 * requested or storage rejects the signature. Uses XMLHttpRequest because fetch can't report progress.
 */
export function uploadVideo(
  uploadUrl: string,
  file: Blob,
  contentType: VideoContentType,
  onProgress?: (fraction: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(event.loaded / event.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
      } else {
        reject(new Error(`Video upload failed (${xhr.status}). Try again.`));
      }
    };
    // also what a browser reports when the bucket's CORS rules block the upload
    xhr.onerror = () => reject(new Error('Video upload failed. Check your connection and try again.'));
    xhr.ontimeout = () => reject(new Error('Video upload timed out. Try again.'));
    xhr.send(file);
  });
}
