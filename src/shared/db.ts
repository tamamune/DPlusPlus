import Dexie, { type EntityTable } from 'dexie';
import type {
  BlacklistItem,
  MediaItem,
  SceneBookmark,
  TimelineProgress,
  WatchLog,
} from './types';

/**
 * D+ Plus 拡張機能用 IndexedDB データベース定義
 */
export class DPlusDatabase extends Dexie {
  mediaItems!: EntityTable<MediaItem, 'id'>;
  bookmarks!: EntityTable<SceneBookmark, 'id'>;
  watchLogs!: EntityTable<WatchLog, 'id'>;
  blacklist!: EntityTable<BlacklistItem, 'id'>;
  timelineProgress!: EntityTable<TimelineProgress, 'id'>;

  constructor() {
    super('DPlusDatabase');
    this.version(1).stores({
      mediaItems: 'id, status, updatedAt, *folders, *tags',
      bookmarks: 'id, mediaId, createdAt',
      watchLogs: 'id, mediaId, watchedAt',
      blacklist: 'id, addedAt',
      timelineProgress: 'id, timelineId',
    });
  }
}

export const db = new DPlusDatabase();

// --- マイリスト操作 ---

export async function getAllMediaItems(): Promise<MediaItem[]> {
  return db.mediaItems.orderBy('updatedAt').reverse().toArray();
}

export async function upsertMediaItem(item: MediaItem): Promise<MediaItem> {
  const next: MediaItem = {
    ...item,
    updatedAt: Date.now(),
  };
  await db.mediaItems.put(next);
  return next;
}

export async function deleteMediaItem(id: string): Promise<void> {
  await db.mediaItems.delete(id);
}

// --- シーンしおり操作 ---

export async function getAllBookmarks(): Promise<SceneBookmark[]> {
  return db.bookmarks.orderBy('createdAt').reverse().toArray();
}

export async function addBookmark(bookmark: SceneBookmark): Promise<SceneBookmark> {
  await db.bookmarks.put(bookmark);
  return bookmark;
}

export async function updateBookmarkNote(id: string, note: string): Promise<void> {
  await db.bookmarks.update(id, { note });
}

export async function deleteBookmark(id: string): Promise<void> {
  await db.bookmarks.delete(id);
}

// --- 視聴ログ操作 ---

export async function getAllWatchLogs(): Promise<WatchLog[]> {
  return db.watchLogs.orderBy('watchedAt').reverse().toArray();
}

export async function addWatchLog(log: WatchLog): Promise<WatchLog> {
  await db.watchLogs.put(log);
  return log;
}

export async function clearWatchLogs(): Promise<void> {
  await db.watchLogs.clear();
}

export async function deleteWatchLog(id: string): Promise<void> {
  await db.watchLogs.delete(id);
}

// --- ブラックリスト操作 ---

export async function getAllBlacklist(): Promise<BlacklistItem[]> {
  return db.blacklist.orderBy('addedAt').reverse().toArray();
}

export async function addBlacklistItem(item: BlacklistItem): Promise<BlacklistItem> {
  await db.blacklist.put(item);
  return item;
}

export async function removeBlacklistItem(id: string): Promise<void> {
  await db.blacklist.delete(id);
}

// --- タイムライン進捗操作 ---

export async function getTimelineProgressMap(
  timelineId: string
): Promise<Record<string, boolean>> {
  const rows = await db.timelineProgress.where('timelineId').equals(timelineId).toArray();
  const map: Record<string, boolean> = {};
  for (const row of rows) {
    map[row.entryId] = row.watched;
  }
  return map;
}

export async function setTimelineEntryWatched(
  timelineId: string,
  entryId: string,
  watched: boolean
): Promise<void> {
  const id = `${timelineId}:${entryId}`;
  await db.timelineProgress.put({
    id,
    timelineId,
    entryId,
    watched,
    updatedAt: Date.now(),
  });
}
