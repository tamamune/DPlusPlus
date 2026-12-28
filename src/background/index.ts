import {
  addBlacklistItem,
  addBookmark,
  addWatchLog,
  deleteBookmark,
  deleteMediaItem,
  getAllBlacklist,
  getAllBookmarks,
  getAllMediaItems,
  getAllWatchLogs,
  removeBlacklistItem,
  upsertMediaItem,
} from '../shared/db';
import { DEFAULT_SETTINGS, generateId, SETTINGS_STORAGE_KEY } from '../shared/settings';
import type { RuntimeMessage, RuntimeResponse } from '../shared/types';

const WATCHLIST_REMOVE_TIMEOUT_MS = 20000;
const MAX_CONCURRENT_REMOVALS = 2;

interface PendingRemoval {
  requestId: string;
  tabId: number | null;
  timer: ReturnType<typeof setTimeout>;
  resolve: (res: RuntimeResponse<{ alreadyRemoved?: boolean }>) => void;
}

const pendingRemovals = new Map<string, PendingRemoval>();
const tabToRequestId = new Map<number, string>();
const removalQueue: Array<() => void> = [];
let activeRemovalCount = 0;

/**
 * お気に入り解除ジョブを完了させ、バックグラウンドタブとタイマーを確実に解放する
 */
function finalizeRemoval(
  requestId: string,
  response: RuntimeResponse<{ alreadyRemoved?: boolean }>,
  closeTab = true
): void {
  const job = pendingRemovals.get(requestId);
  if (!job) return;

  pendingRemovals.delete(requestId);
  clearTimeout(job.timer);

  if (job.tabId !== null) {
    const tabId = job.tabId;
    tabToRequestId.delete(tabId);
    if (closeTab) {
      chrome.tabs.remove(tabId).catch(() => undefined);
    }
  }

  job.resolve(response);
  activeRemovalCount = Math.max(0, activeRemovalCount - 1);
  drainRemovalQueue();
}

function drainRemovalQueue(): void {
  while (activeRemovalCount < MAX_CONCURRENT_REMOVALS && removalQueue.length > 0) {
    const next = removalQueue.shift();
    if (next) {
      activeRemovalCount += 1;
      next();
    }
  }
}

/**
 * 非アクティブタブで対象作品ページを開き、公式のお気に入り解除ボタンを自動クリックさせる
 */
function removeFromWatchlist(url: string): Promise<RuntimeResponse<{ alreadyRemoved?: boolean }>> {
  return new Promise((resolve) => {
    const startJob = () => {
      const requestId = generateId('wlrm');
      const cleanUrl = url.split('#')[0];
      const targetUrl = `${cleanUrl}#dplus-remove-watchlist=${encodeURIComponent(requestId)}`;

      const timer = setTimeout(() => {
        finalizeRemoval(requestId, {
          ok: false,
          error: 'お気に入り解除がタイムアウトしました。作品ページで直接解除してください。',
        });
      }, WATCHLIST_REMOVE_TIMEOUT_MS);

      const job: PendingRemoval = {
        requestId,
        tabId: null,
        timer,
        resolve,
      };
      pendingRemovals.set(requestId, job);

      chrome.tabs
        .create({ url: targetUrl, active: false })
        .then((tab) => {
          if (!pendingRemovals.has(requestId)) {
            if (tab.id !== undefined) {
              chrome.tabs.remove(tab.id).catch(() => undefined);
            }
            return;
          }
          if (tab.id === undefined) {
            finalizeRemoval(requestId, {
              ok: false,
              error: '解除用タブの作成に失敗しました。',
            });
            return;
          }
          job.tabId = tab.id;
          tabToRequestId.set(tab.id, requestId);
        })
        .catch((err) => {
          const text = err instanceof Error ? err.message : String(err);
          finalizeRemoval(requestId, {
            ok: false,
            error: `解除用タブを開けませんでした: ${text}`,
          });
        });
    };

    removalQueue.push(startJob);
    drainRemovalQueue();
  });
}

// 解除用バックグラウンドタブが手動で閉じられた場合のクリーンアップ
chrome.tabs.onRemoved.addListener((tabId) => {
  const requestId = tabToRequestId.get(tabId);
  if (!requestId) return;
  finalizeRemoval(
    requestId,
    {
      ok: false,
      error: 'お気に入り解除用のタブが途中で閉じられました。',
    },
    false
  );
});

/**
 * 拡張機能インストール時の初期設定
 */
chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(SETTINGS_STORAGE_KEY);
  if (!existing[SETTINGS_STORAGE_KEY]) {
    await chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: DEFAULT_SETTINGS });
  }

  if (chrome.sidePanel?.setPanelBehavior) {
    try {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
    } catch (err) {
      console.warn('[D+ Plus] sidePanel.setPanelBehavior に失敗しました:', err);
    }
  }
});

/**
 * 指定 URL を開き、必要であればタイムスタンプ位置へシークさせる
 */
async function jumpToBookmark(url: string, timestamp: number): Promise<void> {
  const cleanUrl = url.split('#')[0];
  const targetUrl = `${cleanUrl}#dplus-t=${Math.max(0, Math.floor(timestamp))}`;

  const tabs = await chrome.tabs.query({ url: 'https://www.disneyplus.com/*' });
  const matching = tabs.find((tab) => tab.url && tab.url.split('#')[0] === cleanUrl);

  if (matching && matching.id !== undefined) {
    await chrome.tabs.update(matching.id, { active: true, url: targetUrl });
    if (matching.windowId !== undefined) {
      await chrome.windows.update(matching.windowId, { focused: true });
    }
    try {
      await chrome.tabs.sendMessage(matching.id, {
        type: 'SEEK_TO_TIMESTAMP',
        payload: { timestamp },
      } satisfies RuntimeMessage);
    } catch {
      // タブ遷移直後で Content Script 未準備の場合は #dplus-t= ハッシュで処理される
    }
    return;
  }

  await chrome.tabs.create({ url: targetUrl, active: true });
}

/**
 * 既存の Disney+ タブまたは新規タブで検索画面を開き、検索キーワードを自動入力する
 */
async function searchDisneyPlus(query: string): Promise<void> {
  const trimmed = query.trim();
  if (!trimmed) return;
  const fallbackUrl = `https://www.disneyplus.com/ja-jp/browse/search#dplus-q=${encodeURIComponent(trimmed)}`;

  const tabs = await chrome.tabs.query({ url: 'https://www.disneyplus.com/*' });
  const targetTab = tabs.find((t) => t.active) ?? tabs[0];

  if (targetTab && targetTab.id !== undefined) {
    await chrome.tabs.update(targetTab.id, { active: true });
    if (targetTab.windowId !== undefined) {
      await chrome.windows.update(targetTab.windowId, { focused: true });
    }
    try {
      await chrome.tabs.sendMessage(targetTab.id, {
        type: 'EXECUTE_SEARCH',
        payload: { query: trimmed },
      } satisfies RuntimeMessage);
      return;
    } catch {
      // Content Script 未準備の場合は検索URLへ直接遷移し、#dplus-q= で自動入力する
      await chrome.tabs.update(targetTab.id, { url: fallbackUrl });
      return;
    }
  }

  await chrome.tabs.create({ url: fallbackUrl, active: true });
}

/**
 * Content Script / Popup / Side Panel からのメッセージを処理する
 */
async function handleMessage(
  message: RuntimeMessage,
  sender: chrome.runtime.MessageSender
): Promise<RuntimeResponse> {
  try {
    switch (message.type) {
      case 'OPEN_SIDE_PANEL': {
        if (chrome.sidePanel?.open && sender.tab?.windowId !== undefined) {
          await chrome.sidePanel.open({ windowId: sender.tab.windowId });
          return { ok: true };
        }
        return { ok: false, error: 'サイドパネルを開けませんでした。' };
      }

      case 'UPSERT_MEDIA_ITEM': {
        const saved = await upsertMediaItem(message.payload);
        // サイドパネル側へマイリスト更新を通知（閉じている場合の未処理エラーを抑制）
        chrome.runtime
          .sendMessage({ type: 'MEDIA_ITEMS_UPDATED' } satisfies RuntimeMessage)
          .catch(() => undefined);
        return { ok: true, data: saved };
      }

      case 'GET_MEDIA_ITEMS': {
        const items = await getAllMediaItems();
        return { ok: true, data: items };
      }

      case 'DELETE_MEDIA_ITEM': {
        await deleteMediaItem(message.payload.id);
        // サイドパネル側へマイリスト更新を通知（閉じている場合の未処理エラーを抑制）
        chrome.runtime
          .sendMessage({ type: 'MEDIA_ITEMS_UPDATED' } satisfies RuntimeMessage)
          .catch(() => undefined);
        return { ok: true };
      }

      case 'MEDIA_ITEMS_UPDATED': {
        return { ok: true };
      }

      case 'ADD_BOOKMARK': {
        const saved = await addBookmark(message.payload);
        return { ok: true, data: saved };
      }

      case 'GET_BOOKMARKS': {
        const bookmarks = await getAllBookmarks();
        return { ok: true, data: bookmarks };
      }

      case 'DELETE_BOOKMARK': {
        await deleteBookmark(message.payload.id);
        return { ok: true };
      }

      case 'LOG_WATCH': {
        const saved = await addWatchLog(message.payload);
        return { ok: true, data: saved };
      }

      case 'GET_WATCH_LOGS': {
        const logs = await getAllWatchLogs();
        return { ok: true, data: logs };
      }

      case 'ADD_BLACKLIST': {
        const saved = await addBlacklistItem(message.payload);
        return { ok: true, data: saved };
      }

      case 'GET_BLACKLIST': {
        const list = await getAllBlacklist();
        return { ok: true, data: list };
      }

      case 'REMOVE_BLACKLIST': {
        await removeBlacklistItem(message.payload.id);
        return { ok: true };
      }

      case 'JUMP_TO_BOOKMARK': {
        await jumpToBookmark(message.payload.url, message.payload.timestamp);
        return { ok: true };
      }

      case 'REMOVE_FROM_WATCHLIST': {
        return removeFromWatchlist(message.payload.url);
      }

      case 'WATCHLIST_REMOVE_RESULT': {
        const { requestId, ok, alreadyRemoved, error } = message.payload;
        finalizeRemoval(requestId, {
          ok,
          data: alreadyRemoved ? { alreadyRemoved: true } : undefined,
          error,
        });
        return { ok: true };
      }

      case 'SEARCH_DISNEY_PLUS': {
        await searchDisneyPlus(message.payload.query);
        return { ok: true };
      }

      default:
        return { ok: false, error: '未対応のメッセージタイプです。' };
    }
  } catch (err) {
    const text = err instanceof Error ? err.message : String(err);
    return { ok: false, error: text };
  }
}

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true; // 非同期レスポンスを有効化
});
