export const MAX_LISTING_VIDEO_BYTES = 200 * 1024 * 1024;
export const LISTING_VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime';
export const VIDEO_PROBE_TIMEOUT_MS = 20_000;
const SUPPORTED_TYPES = new Set(LISTING_VIDEO_ACCEPT.split(','));

export interface ListingVideoMetadata {
  duration: number;
  width: number;
  height: number;
}

const unreadableMessage = 'ویدیو خراب است یا مرورگر امکان پخش آن را ندارد. فایل دیگری با فرمت MP4، WebM یا MOV انتخاب کنید.';

/** Probe local media with a deadline; the temporary player and URL never escape. */
export async function validateListingVideo(
  file: File,
  { signal, timeoutMs = VIDEO_PROBE_TIMEOUT_MS }: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<ListingVideoMetadata> {
  if (signal?.aborted) throw new DOMException('Video validation cancelled', 'AbortError');
  if (!SUPPORTED_TYPES.has(file.type)) throw new Error('فقط ویدیو با فرمت MP4، WebM یا MOV انتخاب کنید.');
  if (!file.size) throw new Error('فایل ویدیو خالی است. فایل دیگری انتخاب کنید.');
  if (file.size > MAX_LISTING_VIDEO_BYTES) throw new Error('ویدیو نباید بیش از ۲۰۰ مگابایت باشد.');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('زمان بررسی ویدیو معتبر نیست.');

  return new Promise((resolve, reject) => {
    let player: HTMLVideoElement | undefined;
    let objectUrl: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (player) {
        player.onloadedmetadata = null;
        player.onloadeddata = null;
        player.onerror = null;
        player.onabort = null;
        try { player.pause(); player.removeAttribute('src'); player.load(); } catch { /* Release what the browser permits. */ }
      }
      if (objectUrl) { try { URL.revokeObjectURL(objectUrl); } catch { /* Keep settlement independent of cleanup. */ } }
    };
    const finish = (error?: Error, metadata?: ListingVideoMetadata) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve(metadata!);
    };
    const abort = () => finish(new DOMException('Video validation cancelled', 'AbortError'));
    const metadata = (): ListingVideoMetadata | null => {
      if (!player) return null;
      const { duration, videoWidth: width, videoHeight: height } = player;
      if (![duration, width, height].every(value => Number.isFinite(value) && value > 0)) {
        finish(new Error(unreadableMessage));
        return null;
      }
      return { duration, width, height };
    };
    try {
      player = document.createElement('video');
      player.preload = 'auto';
      player.muted = true;
      player.playsInline = true;
      player.onloadedmetadata = () => {
        const info = metadata();
        if (info && player!.readyState >= 2) finish(undefined, info);
      };
      // Metadata alone can exist for an unsupported or damaged video stream.
      player.onloadeddata = () => {
        const info = metadata();
        if (info) finish(undefined, info);
      };
      player.onerror = () => finish(new Error(unreadableMessage));
      player.onabort = () => finish(new Error('خواندن ویدیو متوقف شد. دوباره فایل را انتخاب کنید.'));
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) { abort(); return; }
      timer = setTimeout(() => finish(new Error('بررسی ویدیو بیش از حد طول کشید. دوباره تلاش کنید یا فایل دیگری انتخاب کنید.')), timeoutMs);
      objectUrl = URL.createObjectURL(file);
      player.src = objectUrl;
      player.load();
    } catch {
      finish(new Error('خواندن ویدیو انجام نشد. دوباره تلاش کنید یا فایل دیگری انتخاب کنید.'));
    }
  });
}
