import { extractContentId } from '../../shared/settings';
import type {
  BlacklistItem,
  RuntimeMessage,
  RuntimeResponse,
  UserSettings,
  WatchLog,
} from '../../shared/types';

/**
 * ページ内のエピソードカード・視聴済みカード・ブラックリスト・「ランダム再生」ボタンを管理する
 */
export class PageEnhancer {
  private watchedIds = new Set<string>();
  private blacklistIds = new Set<string>();
  private randomBtnHost: HTMLElement | null = null;
  private scanTimer: number | null = null;

  constructor(private onToast: (message: string) => void) {}

  public applySettingsToRoot(settings: UserSettings): void {
    const root = document.documentElement;
    root.classList.toggle('dplus-hide-pause-overlay', settings.ui.hidePauseOverlay);
    root.classList.toggle('dplus-spoiler-blur', settings.ui.spoilerBlur);
    root.classList.toggle('dplus-hide-watched', settings.ui.hideWatchedItems);

    root.classList.remove(
      'dplus-subtitle-large',
      'dplus-subtitle-transparent',
      'dplus-subtitle-highContrast'
    );
    if (settings.ui.subtitlePreset !== 'default') {
      root.classList.add(`dplus-subtitle-${settings.ui.subtitlePreset}`);
    }
  }

  public async refreshData(): Promise<void> {
    try {
      const logsRes = (await chrome.runtime.sendMessage({
        type: 'GET_WATCH_LOGS',
      } satisfies RuntimeMessage)) as { ok: boolean; data?: WatchLog[] };
      if (logsRes?.ok && Array.isArray(logsRes.data)) {
        this.watchedIds = new Set(logsRes.data.map((l) => l.mediaId));
      }

      const blRes = (await chrome.runtime.sendMessage({
        type: 'GET_BLACKLIST',
      } satisfies RuntimeMessage)) as { ok: boolean; data?: BlacklistItem[] };
      if (blRes?.ok && Array.isArray(blRes.data)) {
        this.blacklistIds = new Set(blRes.data.map((b) => b.id));
      }
    } catch {
      // バックグラウンド未準備時はスキップ
    }
    this.enhancePage();
  }

  public scheduleEnhance(): void {
    if (this.scanTimer !== null) return;
    this.scanTimer = window.setTimeout(() => {
      this.scanTimer = null;
      this.enhancePage();
    }, 350);
  }

  private enhancePage(): void {
    this.markCards();
    this.updateRandomEpisodeButton();
  }

  private isWatchlistPage(): boolean {
    return location.pathname.toLowerCase().includes('/watchlist');
  }

  /**
   * 作品カードにエピソード判定・視聴済み判定・ブラックリスト非表示属性・お気に入り解除ボタンを付与する
   */
  private markCards(): void {
    const isWatchlist = this.isWatchlistPage();
    const isSeriesPage =
      location.pathname.includes('/series/') || location.pathname.includes('/browse/entity-');
    const links = Array.from(
      document.querySelectorAll<HTMLAnchorElement>(
        'a[href*="/entity-"], a[href*="/browse/entity-"], a[href*="/play/"], a[href*="/video/"], a[href*="/movies/"], a[href*="/series/"]'
      )
    );

    for (const link of links) {
      const href = link.getAttribute('href');
      if (!href) continue;
      const fullUrl = new URL(href, location.origin).href;
      const contentId = extractContentId(fullUrl);
      const card =
        link.closest<HTMLElement>('[data-testid*="set-item"], [role="listitem"], article, li') ??
        link;

      // エピソード一覧ページではネタバレぼかし対象としてマーク
      if (isSeriesPage && (href.includes('/play/') || href.includes('/video/'))) {
        card.setAttribute('data-dplus-episode', 'true');
      }

      // 視聴済みマーク
      if (this.watchedIds.has(contentId)) {
        card.setAttribute('data-dplus-watched', 'true');
      } else {
        card.removeAttribute('data-dplus-watched');
      }

      // ブラックリスト非表示マーク
      if (this.blacklistIds.has(contentId)) {
        card.setAttribute('data-dplus-hidden', 'true');
      } else {
        card.removeAttribute('data-dplus-hidden');
      }

      if (card.getBoundingClientRect().width < 120) continue;

      if (isWatchlist) {
        // お気に入り一覧ページでは公式「お気に入り解除」ボタンを注入する
        if (!card.hasAttribute('data-dplus-wl-ready')) {
          card.setAttribute('data-dplus-wl-ready', 'true');
          this.attachWatchlistRemoveButton(card, link, fullUrl, contentId);
        }
      } else if (!card.hasAttribute('data-dplus-bl-ready')) {
        // 通常一覧ではホバー時のローカル非表示ボタンを注入（1カード1回）
        card.setAttribute('data-dplus-bl-ready', 'true');
        this.attachHideButton(card, link, contentId);
      }
    }
  }

  /**
   * お気に入り一覧カード上に「✕ お気に入り解除」ボタンを配置する
   */
  private attachWatchlistRemoveButton(
    card: HTMLElement,
    link: HTMLAnchorElement,
    fullUrl: string,
    contentId: string
  ): void {
    const style = window.getComputedStyle(card);
    if (style.position === 'static') {
      card.style.position = 'relative';
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '✕ お気に入り解除';
    btn.title = 'D+ Plus: この作品を公式のお気に入りからすぐ解除する';
    btn.style.cssText = [
      'position:absolute',
      'top:8px',
      'right:8px',
      'z-index:30',
      'padding:5px 10px',
      'border-radius:999px',
      'border:1px solid rgba(255,130,130,0.85)',
      'background:rgba(165,28,48,0.92)',
      'color:#fff5f5',
      'font-family:"Segoe UI","Yu Gothic UI",sans-serif',
      'font-size:11px',
      'font-weight:700',
      'line-height:1.2',
      'cursor:pointer',
      'opacity:0',
      'transform:translateY(-2px)',
      'transition:opacity 0.15s ease, transform 0.15s ease, background 0.15s ease',
      'box-shadow:0 4px 14px rgba(0,0,0,0.5)',
      'white-space:nowrap',
      'pointer-events:auto',
    ].join(';');

    const showBtn = () => {
      if (btn.disabled) return;
      btn.style.opacity = '1';
      btn.style.transform = 'translateY(0)';
    };
    const hideBtn = () => {
      if (btn.disabled) return;
      btn.style.opacity = '0';
      btn.style.transform = 'translateY(-2px)';
    };

    card.addEventListener('mouseenter', showBtn);
    card.addEventListener('mouseleave', hideBtn);
    card.addEventListener('focusin', showBtn);
    card.addEventListener('focusout', hideBtn);

    let busy = false;
    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (busy) return;
      busy = true;
      btn.disabled = true;
      btn.style.opacity = '0';

      const title =
        link.getAttribute('aria-label') ||
        card.querySelector('img')?.getAttribute('alt') ||
        link.textContent?.trim() ||
        contentId;

      // 解除処理中オーバーレイを表示
      const overlay = document.createElement('div');
      overlay.textContent = '解除中...';
      overlay.style.cssText = [
        'position:absolute',
        'inset:0',
        'z-index:25',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'background:rgba(10,16,32,0.72)',
        'color:#eef6ff',
        'font-family:"Segoe UI","Yu Gothic UI",sans-serif',
        'font-size:13px',
        'font-weight:700',
        'border-radius:8px',
        'pointer-events:auto',
      ].join(';');
      card.appendChild(overlay);

      try {
        const res = (await chrome.runtime.sendMessage({
          type: 'REMOVE_FROM_WATCHLIST',
          payload: { url: fullUrl, title },
        } satisfies RuntimeMessage)) as RuntimeResponse<{ alreadyRemoved?: boolean }>;

        if (res?.ok) {
          card.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
          card.style.opacity = '0';
          card.style.transform = 'scale(0.94)';
          window.setTimeout(() => {
            card.setAttribute('data-dplus-hidden', 'true');
            overlay.remove();
          }, 260);
          const msg = res.data?.alreadyRemoved
            ? `「${title}」は既に解除済みでした`
            : `「${title}」をお気に入りから解除しました`;
          this.onToast(msg);
        } else {
          overlay.remove();
          busy = false;
          btn.disabled = false;
          btn.style.opacity = '1';
          this.onToast(res?.error || `「${title}」のお気に入り解除に失敗しました`);
        }
      } catch (err) {
        overlay.remove();
        busy = false;
        btn.disabled = false;
        btn.style.opacity = '1';
        const text = err instanceof Error ? err.message : String(err);
        this.onToast(`お気に入り解除エラー: ${text}`);
      }
    });

    card.appendChild(btn);
  }

  private attachHideButton(
    card: HTMLElement,
    link: HTMLAnchorElement,
    contentId: string
  ): void {
    const style = window.getComputedStyle(card);
    if (style.position === 'static') {
      card.style.position = 'relative';
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '×';
    btn.title = 'D+ Plus: この作品を非表示にする（ブラックリスト）';
    btn.style.cssText = [
      'position:absolute',
      'top:6px',
      'right:6px',
      'z-index:20',
      'width:22px',
      'height:22px',
      'border-radius:999px',
      'border:1px solid rgba(255,255,255,0.28)',
      'background:rgba(10,16,32,0.82)',
      'color:#e6f0ff',
      'font-size:13px',
      'line-height:1',
      'cursor:pointer',
      'opacity:0',
      'transition:opacity 0.15s ease',
      'display:flex',
      'align-items:center',
      'justify-content:center',
    ].join(';');

    card.addEventListener('mouseenter', () => {
      btn.style.opacity = '0.9';
    });
    card.addEventListener('mouseleave', () => {
      btn.style.opacity = '0';
    });

    btn.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const title =
        link.getAttribute('aria-label') ||
        card.querySelector('img')?.getAttribute('alt') ||
        link.textContent?.trim() ||
        contentId;

      this.blacklistIds.add(contentId);
      card.setAttribute('data-dplus-hidden', 'true');
      await chrome.runtime.sendMessage({
        type: 'ADD_BLACKLIST',
        payload: { id: contentId, title, addedAt: Date.now() },
      } satisfies RuntimeMessage);
      this.onToast(`非表示リストに追加しました: ${title}`);
    });

    card.appendChild(btn);
  }

  /**
   * シリーズページに「ランダム再生」ボタンを表示する（Shadow DOM で隔離）
   */
  private updateRandomEpisodeButton(): void {
    const isSeries =
      location.pathname.includes('/series/') ||
      (location.pathname.includes('/browse/entity-') &&
        document.querySelectorAll('a[href*="/play/"]').length >= 2);

    if (!isSeries) {
      this.randomBtnHost?.remove();
      this.randomBtnHost = null;
      return;
    }

    if (this.randomBtnHost && document.body.contains(this.randomBtnHost)) {
      return;
    }

    const host = document.createElement('div');
    host.id = 'dplus-random-episode-host';
    host.style.cssText = 'position:fixed;right:20px;bottom:24px;z-index:2147483640;';
    const shadow = host.attachShadow({ mode: 'open' });

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'ランダム再生';
    btn.style.cssText = [
      'padding:10px 16px',
      'border-radius:999px',
      'border:1px solid rgba(0,214,255,0.55)',
      'background:linear-gradient(135deg, rgba(14,29,64,0.94), rgba(20,56,112,0.94))',
      'color:#f1f6ff',
      'font-family:"Segoe UI","Yu Gothic UI",sans-serif',
      'font-size:13px',
      'font-weight:600',
      'cursor:pointer',
      'box-shadow:0 8px 24px rgba(0,0,0,0.42)',
    ].join(';');

    btn.addEventListener('click', () => {
      const episodeLinks = Array.from(
        document.querySelectorAll<HTMLAnchorElement>('a[href*="/play/"], a[href*="/video/"]')
      );
      if (episodeLinks.length === 0) {
        this.onToast('再生できるエピソードが見つかりませんでした');
        return;
      }
      const chosen = episodeLinks[Math.floor(Math.random() * episodeLinks.length)];
      this.onToast('ランダムなエピソードへ移動します');
      chosen.click();
    });

    shadow.appendChild(btn);
    document.body.appendChild(host);
    this.randomBtnHost = host;
  }
}
