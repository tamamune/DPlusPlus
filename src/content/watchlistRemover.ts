import type { RuntimeMessage } from '../shared/types';

export interface WatchlistButtonDescriptor {
  testId: string;
  ariaLabel: string;
  text: string;
  ariaPressed: string | null;
  hasCheckIcon: boolean;
}

export type WatchlistButtonAction = 'remove' | 'add' | 'unknown';

const FIND_TIMEOUT_MS = 15000;
const POLL_INTERVAL_MS = 300;
const CONFIRM_MAX_MS = 3500;
const CONFIRM_FALLBACK_MS = 2500;

/**
 * URL ハッシュから #dplus-remove-watchlist=<requestId> を抽出する
 */
export function parseRemoveWatchlistRequestId(hash: string): string | null {
  const match = hash.match(/dplus-remove-watchlist=([^&]+)/);
  if (!match) return null;
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

/**
 * ボタン要素の属性・文言から「お気に入り解除」「お気に入り追加」「無関係」を分類する
 */
export function classifyWatchlistButton(desc: WatchlistButtonDescriptor): WatchlistButtonAction {
  const combined = `${desc.testId} ${desc.ariaLabel} ${desc.text}`.toLowerCase();

  const removeKeywords = [
    'お気に入りから削除',
    'お気に入りから外す',
    'お気に入りを解除',
    'お気に入り解除',
    'ウォッチリストから削除',
    'ウォッチリストから外す',
    'マイリストから削除',
    'remove from watchlist',
    'remove-from-watchlist',
    'remove_from_watchlist',
    'in watchlist',
    'added to watchlist',
  ];
  if (removeKeywords.some((kw) => combined.includes(kw))) {
    return 'remove';
  }

  const addKeywords = [
    'お気に入りに追加',
    'お気に入り登録',
    'ウォッチリストに追加',
    'マイリストに追加',
    'add to watchlist',
    'add-to-watchlist',
    'add_to_watchlist',
  ];
  const isAddKeyword = addKeywords.some((kw) => combined.includes(kw));

  const isWatchlistRelated =
    combined.includes('watchlist') ||
    combined.includes('お気に入り') ||
    combined.includes('ウォッチリスト') ||
    combined.includes('マイリスト');

  if (isWatchlistRelated && (desc.ariaPressed === 'true' || desc.hasCheckIcon)) {
    return 'remove';
  }

  if (isAddKeyword) {
    return 'add';
  }

  return 'unknown';
}

function getButtonDescriptor(el: HTMLElement): WatchlistButtonDescriptor {
  const testId = el.getAttribute('data-testid') ?? '';
  const ariaLabel = el.getAttribute('aria-label') ?? '';
  const text = (el.textContent ?? '').trim();
  const ariaPressed = el.getAttribute('aria-pressed');
  const hasCheckIcon = Boolean(
    el.querySelector(
      '[data-testid*="check"], [data-testid*="added"], [aria-label*="チェック"], svg[class*="check"]'
    )
  );
  return { testId, ariaLabel, text, ariaPressed, hasCheckIcon };
}

function sendResult(
  requestId: string,
  ok: boolean,
  alreadyRemoved?: boolean,
  error?: string
): void {
  const message: RuntimeMessage = {
    type: 'WATCHLIST_REMOVE_RESULT',
    payload: { requestId, ok, alreadyRemoved, error },
  };
  chrome.runtime.sendMessage(message).catch(() => undefined);
}

/**
 * 作品ページがバックグラウンド解除用タブとして開かれた場合、
 * 公式の「お気に入りから削除」ボタンを自動クリックして結果を Background へ報告する。
 */
export function runWatchlistAutoRemoveIfNeeded(): boolean {
  const requestId = parseRemoveWatchlistRequestId(location.hash);
  if (!requestId) return false;

  let finished = false;
  let clicked = false;
  let observer: MutationObserver | null = null;
  let pollTimer: number | null = null;
  let findTimeout: number | null = null;
  let confirmTimeout: number | null = null;

  const cleanup = () => {
    observer?.disconnect();
    observer = null;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (findTimeout !== null) {
      window.clearTimeout(findTimeout);
      findTimeout = null;
    }
    if (confirmTimeout !== null) {
      window.clearTimeout(confirmTimeout);
      confirmTimeout = null;
    }
  };

  const finish = (ok: boolean, alreadyRemoved?: boolean, error?: string) => {
    if (finished) return;
    finished = true;
    cleanup();
    sendResult(requestId, ok, alreadyRemoved, error);
  };

  const scanButtons = () => {
    if (finished) return;

    const candidates = Array.from(document.querySelectorAll<HTMLElement>('button, [role="button"]'));
    let foundAddButton = false;

    for (const btn of candidates) {
      const action = classifyWatchlistButton(getButtonDescriptor(btn));

      if (clicked) {
        // クリック後に「追加」状態へ変化したら解除完了と判定
        if (action === 'add') {
          finish(true, false);
          return;
        }
        continue;
      }

      if (action === 'remove') {
        clicked = true;
        btn.click();

        // 状態変化を最大 CONFIRM_MAX_MS 待ちつつ、CONFIRM_FALLBACK_MS 経過で完了扱い
        const fallbackTimer = window.setTimeout(() => {
          finish(true, false);
        }, CONFIRM_FALLBACK_MS);
        confirmTimeout = window.setTimeout(() => {
          window.clearTimeout(fallbackTimer);
          finish(true, false);
        }, CONFIRM_MAX_MS);
        return;
      }

      if (action === 'add') {
        foundAddButton = true;
      }
    }

    // まだクリックしていない状態で「追加」ボタンのみ見つかった場合は既に解除済み（誤再追加しない）
    if (!clicked && foundAddButton) {
      finish(true, true);
    }
  };

  observer = new MutationObserver(() => {
    scanButtons();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true });

  pollTimer = window.setInterval(scanButtons, POLL_INTERVAL_MS);
  findTimeout = window.setTimeout(() => {
    if (!clicked) {
      finish(false, false, 'お気に入り解除ボタンが見つかりませんでした。');
    } else {
      finish(true, false);
    }
  }, FIND_TIMEOUT_MS);

  // 初回即時チェック
  scanButtons();
  return true;
}
