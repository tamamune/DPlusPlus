/**
 * Disney+ Web版の検索画面遷移＆検索キーワード自動入力ヘルパー
 *
 * Disney+ は /ja-jp/search?q=... 形式では 404 になるため、
 * 公式の検索ナビゲーションまたは /browse/search 画面を開き、
 * React 管理下の検索入力欄へ直接値をセットして検索を実行する。
 */

const SEARCH_INPUT_SELECTORS = [
  'input[type="search"]',
  'input[id*="search" i]',
  'input[data-testid*="search" i]',
  'input[placeholder*="検索"]',
  'input[placeholder*="Search" i]',
  'input[aria-label*="検索"]',
  'input[aria-label*="Search" i]',
].join(', ');

const SEARCH_NAV_SELECTORS = [
  'a[href*="/search"]',
  '[data-testid*="search" i]',
  'a[aria-label*="検索"]',
  'a[aria-label*="Search" i]',
  'button[aria-label*="検索"]',
  'button[aria-label*="Search" i]',
].join(', ');

/**
 * URL ハッシュから #dplus-q=<encoded> の検索クエリを抽出する
 */
export function parseSearchQueryFromHash(hash: string): string | null {
  const match = hash.match(/dplus-q=([^&]+)/);
  if (!match) return null;
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded || null;
  } catch {
    return null;
  }
}

/**
 * React の controlled input に確実に値を反映させて input / change イベントを発火する
 */
function setReactInputValue(input: HTMLInputElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  )?.set;

  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }

  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function findSearchInput(): HTMLInputElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLInputElement>(SEARCH_INPUT_SELECTORS));
  return candidates.find((el) => el.offsetParent !== null || el.getBoundingClientRect().width > 0) ?? candidates[0] ?? null;
}

function clickSearchNav(): boolean {
  const navItems = Array.from(document.querySelectorAll<HTMLElement>(SEARCH_NAV_SELECTORS));
  const nav = navItems.find((el) => {
    const tag = el.tagName.toLowerCase();
    return tag === 'a' || tag === 'button' || el.getAttribute('role') === 'button';
  });
  if (!nav) return false;
  nav.click();
  return true;
}

function clearSearchHash(): void {
  if (!location.hash.includes('dplus-q=')) return;
  const cleaned = location.hash
    .replace(/([#&])dplus-q=[^&]*/g, '')
    .replace(/^#&/, '#')
    .replace(/^#$/, '');
  const nextUrl = `${location.pathname}${location.search}${cleaned}`;
  history.replaceState(null, '', nextUrl);
}

let activeCancel: (() => void) | null = null;

/**
 * Disney+ 上で検索画面を開き、指定クエリを入力して検索を実行する
 */
export function executeDisneyPlusSearch(
  query: string,
  onToast?: (message: string) => void
): void {
  const trimmed = query.trim();
  if (!trimmed) return;

  // 進行中の待機処理があればキャンセル
  activeCancel?.();

  let done = false;
  let observer: MutationObserver | null = null;
  let pollTimer: number | null = null;
  let timeoutTimer: number | null = null;

  const cleanup = () => {
    done = true;
    observer?.disconnect();
    observer = null;
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (timeoutTimer !== null) {
      window.clearTimeout(timeoutTimer);
      timeoutTimer = null;
    }
    if (activeCancel === cleanup) {
      activeCancel = null;
    }
  };
  activeCancel = cleanup;

  const tryFill = (): boolean => {
    if (done) return false;
    const input = findSearchInput();
    if (!input) return false;

    input.focus();
    setReactInputValue(input, trimmed);
    clearSearchHash();
    onToast?.(`「${trimmed}」で検索しました`);
    cleanup();
    return true;
  };

  // すでに検索入力欄が表示されていれば即座に入力
  if (tryFill()) return;

  // 検索画面へ遷移
  const clicked = clickSearchNav();
  if (!clicked && !location.pathname.toLowerCase().includes('/search')) {
    location.href = `https://www.disneyplus.com/ja-jp/browse/search#dplus-q=${encodeURIComponent(trimmed)}`;
    return;
  }

  observer = new MutationObserver(() => {
    tryFill();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  pollTimer = window.setInterval(() => {
    tryFill();
  }, 200);

  timeoutTimer = window.setTimeout(() => {
    if (!done) {
      clearSearchHash();
      onToast?.('検索入力欄が見つかりませんでした。検索バーへ手動入力してください。');
      cleanup();
    }
  }, 10000);
}
