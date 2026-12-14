export interface SaveEnv {
  /** iPhone or iPad: a web page can only reach the Photos app there through the share sheet. */
  ios: boolean;
  canShare(files: File[]): boolean;
  share(files: File[]): Promise<void>;
  download(blob: Blob, name: string): void;
}

export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

/**
 * On an iPhone/iPad, opens the share sheet ("이미지 저장" puts it in Photos). Everywhere else (Android,
 * computers), or when sharing is unavailable or fails, saves the file straight to the device's downloads,
 * which Android gallery apps show.
 */
export async function saveBlob(blob: Blob, name: string, env: SaveEnv): Promise<SaveResult> {
  if (env.ios) {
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

/** iPhone/iPad, including iPads whose browser reports itself as a Mac (they have a touch screen; Macs don't). */
export function isIOS(userAgent: string, platform: string, maxTouchPoints: number): boolean {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return platform === 'MacIntel' && maxTouchPoints > 1;
}

export function browserSaveEnv(): SaveEnv {
  return {
    ios: isIOS(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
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
