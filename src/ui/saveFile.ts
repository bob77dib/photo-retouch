export interface SaveEnv {
  /** Touch-first device (phone/tablet). */
  coarsePointer: boolean;
  canShare(files: File[]): boolean;
  share(files: File[]): Promise<void>;
  download(blob: Blob, name: string): void;
}

export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

/**
 * On a phone, opens the share sheet (so the picture can go to Photos); everywhere else, or when
 * sharing is unavailable or fails, downloads the file.
 */
export async function saveBlob(blob: Blob, name: string, env: SaveEnv): Promise<SaveResult> {
  if (env.coarsePointer) {
    const file = new File([blob], name, { type: blob.type });
    if (env.canShare([file])) {
      try {
        await env.share([file]);
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
        // any other failure: fall through to a plain download
      }
    }
  }
  env.download(blob, name);
  return 'downloaded';
}

export function browserSaveEnv(): SaveEnv {
  return {
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    canShare: (files) => typeof navigator.canShare === 'function' && navigator.canShare({ files }),
    share: (files) => navigator.share({ files }),
    download(blob, name) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    },
  };
}
