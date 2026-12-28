/**
 * D+ Plus 拡張機能 共通型定義
 */

export type AspectRatioMode = 'normal' | 'ultrawide' | 'zoom';

export type SubtitlePreset = 'default' | 'large' | 'transparent' | 'highContrast';

export type MediaStatus = 'plan' | 'watching' | 'completed';

/**
 * chrome.storage.local に永続化するユーザー設定
 */
export interface UserSettings {
  playbackRate: number;
  autoSkip: {
    intro: boolean;
    recap: boolean;
    nextEpisode: boolean;
    blockAutoNextOnMovies: boolean; // ポストクレジット対策
  };
  ui: {
    hidePauseOverlay: boolean;
    spoilerBlur: boolean;
    hideWatchedItems: boolean;
    aspectRatio: AspectRatioMode;
    subtitlePreset: SubtitlePreset;
  };
  audio: {
    nightModeEnabled: boolean;
  };
  shortcuts: {
    seekSeconds: number;
  };
}

/**
 * 部分更新用のディープパーシャル型
 */
export interface PartialUserSettings {
  playbackRate?: number;
  autoSkip?: Partial<UserSettings['autoSkip']>;
  ui?: Partial<UserSettings['ui']>;
  audio?: Partial<UserSettings['audio']>;
  shortcuts?: Partial<UserSettings['shortcuts']>;
}

/**
 * 独自マイリストの作品レコード（IndexedDB）
 */
export interface MediaItem {
  id: string; // Disney+のコンテンツID
  title: string;
  url: string;
  thumbnailUrl?: string;
  folders: string[]; // 独自フォルダ名
  tags: string[];
  status: MediaStatus;
  memo?: string;
  updatedAt: number;
}

/**
 * タイムスタンプ付きシーンしおり（IndexedDB）
 */
export interface SceneBookmark {
  id: string;
  mediaId: string;
  mediaTitle: string;
  url: string;
  timestamp: number; // 秒数
  note: string;
  createdAt: number;
}

/**
 * 自動記録される視聴ログ（IndexedDB）
 */
export interface WatchLog {
  id: string;
  mediaId: string;
  title: string;
  url: string;
  progress: number; // 0〜100（%）
  watchedAt: number;
}

/**
 * 「続けて観る」等で非表示にするローカルブラックリスト項目
 */
export interface BlacklistItem {
  id: string;
  title: string;
  addedAt: number;
}

/**
 * タイムライン視聴順トラッカーのプリセット定義
 */
export interface TimelineEntry {
  id: string;
  title: string;
  releaseYear: number; // 公開年・配信開始年
  year: string; // 劇中年代
  phase: string;
  type: 'movie' | 'series' | 'special';
  searchQuery: string;
  note?: string; // 連動ポイントや視聴タイミングの補足メモ
}

export interface TimelineDefinition {
  id: string;
  name: string;
  description: string;
  progressGroupId?: string; // 視聴進捗を共有するグループID
  entries: TimelineEntry[];
}

/**
 * タイムライン視聴進捗レコード（IndexedDB）
 */
export interface TimelineProgress {
  id: string; // `${timelineId}:${entryId}`
  timelineId: string;
  entryId: string;
  watched: boolean;
  updatedAt: number;
}

/**
 * Content Script ⇔ Background 間のメッセージ型
 */
export type RuntimeMessage =
  | { type: 'OPEN_SIDE_PANEL' }
  | { type: 'UPSERT_MEDIA_ITEM'; payload: MediaItem }
  | { type: 'GET_MEDIA_ITEMS' }
  | { type: 'DELETE_MEDIA_ITEM'; payload: { id: string } }
  | { type: 'ADD_BOOKMARK'; payload: SceneBookmark }
  | { type: 'GET_BOOKMARKS' }
  | { type: 'DELETE_BOOKMARK'; payload: { id: string } }
  | { type: 'LOG_WATCH'; payload: WatchLog }
  | { type: 'GET_WATCH_LOGS' }
  | { type: 'ADD_BLACKLIST'; payload: BlacklistItem }
  | { type: 'GET_BLACKLIST' }
  | { type: 'REMOVE_BLACKLIST'; payload: { id: string } }
  | { type: 'JUMP_TO_BOOKMARK'; payload: { url: string; timestamp: number } }
  | { type: 'GET_ACTIVE_TAB_MEDIA' }
  | { type: 'SEEK_TO_TIMESTAMP'; payload: { timestamp: number } }
  | { type: 'REMOVE_FROM_WATCHLIST'; payload: { url: string; title: string } }
  | {
      type: 'WATCHLIST_REMOVE_RESULT';
      payload: {
        requestId: string;
        ok: boolean;
        alreadyRemoved?: boolean;
        error?: string;
      };
    }
  | { type: 'SEARCH_DISNEY_PLUS'; payload: { query: string } }
  | { type: 'EXECUTE_SEARCH'; payload: { query: string } }
  | { type: 'MEDIA_ITEMS_UPDATED' };

export interface RuntimeResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
