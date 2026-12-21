import type { PartialUserSettings, UserSettings } from './types';

export const SETTINGS_STORAGE_KEY = 'dplus_settings';

/**
 * デフォルト設定値
 * DRM干渉を防ぐため、ナイトモードは初期値 false とする
 */
export const DEFAULT_SETTINGS: UserSettings = {
  playbackRate: 1.0,
  autoSkip: {
    intro: true,
    recap: true,
    nextEpisode: false,
    blockAutoNextOnMovies: true,
  },
  ui: {
    hidePauseOverlay: false,
    spoilerBlur: false,
    hideWatchedItems: false,
    aspectRatio: 'normal',
    subtitlePreset: 'default',
  },
  audio: {
    nightModeEnabled: false,
  },
  shortcuts: {
    seekSeconds: 5,
  },
};

/**
 * 倍速値を 0.5x 〜 3.0x の範囲かつ 0.1 刻みに丸める
 */
export function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1.0;
  const clamped = Math.min(3.0, Math.max(0.5, rate));
  return Math.round(clamped * 10) / 10;
}

/**
 * シーク秒数を 1 〜 60 秒の整数に丸める
 */
export function clampSeekSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return 5;
  return Math.min(60, Math.max(1, Math.round(seconds)));
}

/**
 * 秒数を HH:MM:SS または MM:SS 形式の文字列に変換する
 */
export function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/**
 * Disney+ の URL からコンテンツ ID を抽出する
 */
export function extractContentId(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const idKeywords = ['video', 'play', 'movies', 'series', 'entity', 'browse'];
    for (let i = 0; i < segments.length; i++) {
      if (idKeywords.includes(segments[i]) && segments[i + 1]) {
        // play/entity-xxx や browse/entity-xxx の両方に対応
        return segments[i + 1];
      }
    }
    return segments[segments.length - 1] ?? parsed.pathname;
  } catch {
    return url.trim() || 'unknown';
  }
}

/**
 * 既存設定と部分設定を安全にディープマージする
 */
export function mergeSettings(
  base: UserSettings,
  partial?: PartialUserSettings | null
): UserSettings {
  if (!partial) {
    return {
      ...base,
      autoSkip: { ...base.autoSkip },
      ui: { ...base.ui },
      audio: { ...base.audio },
      shortcuts: { ...base.shortcuts },
    };
  }

  return {
    playbackRate:
      partial.playbackRate !== undefined
        ? clampPlaybackRate(partial.playbackRate)
        : base.playbackRate,
    autoSkip: {
      ...base.autoSkip,
      ...(partial.autoSkip ?? {}),
    },
    ui: {
      ...base.ui,
      ...(partial.ui ?? {}),
    },
    audio: {
      ...base.audio,
      ...(partial.audio ?? {}),
    },
    shortcuts: {
      seekSeconds:
        partial.shortcuts?.seekSeconds !== undefined
          ? clampSeekSeconds(partial.shortcuts.seekSeconds)
          : base.shortcuts.seekSeconds,
    },
  };
}

/**
 * chrome.storage.local から設定を読み込む
 */
export async function loadSettings(): Promise<UserSettings> {
  if (typeof chrome === 'undefined' || !chrome.storage?.local) {
    return mergeSettings(DEFAULT_SETTINGS);
  }
  const result = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  const stored = result[SETTINGS_STORAGE_KEY] as PartialUserSettings | undefined;
  return mergeSettings(DEFAULT_SETTINGS, stored);
}

/**
 * chrome.storage.local に部分設定を保存し、更新後の設定を返す
 */
export async function saveSettings(partial: PartialUserSettings): Promise<UserSettings> {
  const current = await loadSettings();
  const next = mergeSettings(current, partial);
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: next });
  }
  return next;
}

/**
 * 設定変更を購読する（解除関数を返す）
 */
export function subscribeSettings(callback: (settings: UserSettings) => void): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => undefined;
  }
  const listener = (
    changes: { [key: string]: chrome.storage.StorageChange },
    areaName: string
  ) => {
    if (areaName !== 'local' || !changes[SETTINGS_STORAGE_KEY]) return;
    const next = mergeSettings(
      DEFAULT_SETTINGS,
      changes[SETTINGS_STORAGE_KEY].newValue as PartialUserSettings | undefined
    );
    callback(next);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

/**
 * ユニークID生成ヘルパー
 */
export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * URL がタイトル詳細ページ（作品ページ）かどうかを判定する
 */
export function isTitleDetailPageUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.includes('/watchlist')) return false;
    return (
      pathname.includes('/browse/entity-') ||
      pathname.includes('/entity-') ||
      pathname.includes('/movies/') ||
      pathname.includes('/series/')
    );
  } catch {
    return false;
  }
}

/**
 * URL が本編再生ページかどうかを判定する
 */
export function isPlayPageUrl(url: string): boolean {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    return pathname.includes('/play/') || pathname.includes('/video/');
  } catch {
    return false;
  }
}

/**
 * URL からタイトルの仮文字列を生成する（タイトル取得失敗時のフォールバック）
 */
export function normalizeTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*\|\s*Disney\+.*$/i, '')
    .replace(/\s*-\s*Disney\+.*$/i, '')
    .replace(/\s+ディズニープラス.*$/i, '')
    .trim();
}
