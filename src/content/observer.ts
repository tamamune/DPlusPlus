import type { UserSettings } from '../shared/types';

export interface ObserverCallbacks {
  onUrlChange: (url: string) => void;
  onVideoChange: (video: HTMLVideoElement | null) => void;
  onDomMutated?: () => void;
  onToast: (message: string) => void;
  getSettings: () => UserSettings;
}

const SKIP_COOLDOWN_MS = 4000;

/**
 * ボタン要素のラベル・テキスト・data-testid を正規化して取得する
 */
function getElementDescriptor(el: HTMLElement): string {
  const testId = el.getAttribute('data-testid') ?? '';
  const aria = el.getAttribute('aria-label') ?? '';
  const text = (el.textContent ?? '').trim();
  return `${testId} ${aria} ${text}`.toLowerCase();
}

/**
 * 要素が画面上で可視状態にあるか簡易判定する
 */
function isVisible(el: HTMLElement): boolean {
  if (el.offsetParent === null) {
    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') {
      return false;
    }
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * SPA遷移監視・<video>要素検知・自動スキップ・ポストクレジット自動遷移ブロックを担当する
 */
export class PageObserver {
  private callbacks: ObserverCallbacks;
  private mutationObserver: MutationObserver | null = null;
  private lastUrl = location.href;
  private currentVideo: HTMLVideoElement | null = null;
  private lastSkipAt: Record<string, number> = {};
  private restoreHistory: (() => void) | null = null;
  private checkTimer: number | null = null;

  constructor(callbacks: ObserverCallbacks) {
    this.callbacks = callbacks;
  }

  public start(): void {
    this.hookHistoryApi();
    this.scan();

    this.mutationObserver = new MutationObserver(() => {
      // 高頻度な DOM 更新を間引いてスキャンする
      if (this.checkTimer !== null) return;
      this.checkTimer = window.setTimeout(() => {
        this.checkTimer = null;
        this.scan();
      }, 250);
    });

    this.mutationObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  public stop(): void {
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
    if (this.checkTimer !== null) {
      window.clearTimeout(this.checkTimer);
      this.checkTimer = null;
    }
    this.restoreHistory?.();
    this.restoreHistory = null;
  }

  private hookHistoryApi(): void {
    const origPush = history.pushState.bind(history);
    const origReplace = history.replaceState.bind(history);

    const notifyIfChanged = () => {
      if (location.href !== this.lastUrl) {
        this.lastUrl = location.href;
        this.callbacks.onUrlChange(this.lastUrl);
        // SPA遷移後にvideo要素やボタンを即時再確認
        window.setTimeout(() => this.scan(), 150);
      }
    };

    history.pushState = (...args: Parameters<History['pushState']>) => {
      origPush(...args);
      notifyIfChanged();
    };

    history.replaceState = (...args: Parameters<History['replaceState']>) => {
      origReplace(...args);
      notifyIfChanged();
    };

    window.addEventListener('popstate', notifyIfChanged);
    window.addEventListener('hashchange', notifyIfChanged);

    this.restoreHistory = () => {
      history.pushState = origPush;
      history.replaceState = origReplace;
      window.removeEventListener('popstate', notifyIfChanged);
      window.removeEventListener('hashchange', notifyIfChanged);
    };
  }

  private scan(): void {
    if (location.href !== this.lastUrl) {
      this.lastUrl = location.href;
      this.callbacks.onUrlChange(this.lastUrl);
    }

    const video = this.findPrimaryVideo();
    if (video !== this.currentVideo) {
      this.currentVideo = video;
      this.callbacks.onVideoChange(video);
    }

    if (video) {
      this.checkAutoSkipButtons();
    }

    this.callbacks.onDomMutated?.();
  }

  /**
   * メインプレーヤーの <video> 要素を探す
   */
  private findPrimaryVideo(): HTMLVideoElement | null {
    const videos = Array.from(document.querySelectorAll('video'));
    if (videos.length === 0) return null;
    // 一番大きい可視 video を優先
    let best: HTMLVideoElement | null = null;
    let bestArea = 0;
    for (const v of videos) {
      const rect = v.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    return best ?? videos[0];
  }

  private canTrigger(key: string): boolean {
    const now = Date.now();
    const prev = this.lastSkipAt[key] ?? 0;
    if (now - prev < SKIP_COOLDOWN_MS) return false;
    this.lastSkipAt[key] = now;
    return true;
  }

  /**
   * 自動スキップおよびポストクレジット自動遷移ブロックのボタンを検知してクリックする
   */
  private checkAutoSkipButtons(): void {
    const settings = this.callbacks.getSettings();
    const { intro, recap, nextEpisode, blockAutoNextOnMovies } = settings.autoSkip;
    if (!intro && !recap && !nextEpisode && !blockAutoNextOnMovies) return;

    const buttons = Array.from(
      document.querySelectorAll<HTMLElement>(
        'button, [role="button"], [data-testid*="skip"], [data-testid*="up-next"], [data-testid*="credits"]'
      )
    );

    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const desc = getElementDescriptor(btn);

      // 映画・ポストクレジット対策：自動遷移をキャンセルしクレジット視聴を維持する
      if (blockAutoNextOnMovies) {
        const isWatchCredits =
          desc.includes('クレジットを観る') ||
          desc.includes('クレジットを見る') ||
          desc.includes('watch credits') ||
          desc.includes('keep watching') ||
          desc.includes('dismiss-up-next');
        if (isWatchCredits && this.canTrigger('blockAutoNext')) {
          btn.click();
          this.callbacks.onToast('自動遷移をキャンセルしました（ポストクレジット保護）');
          return;
        }
      }

      // イントロをスキップ
      if (intro) {
        const isIntro =
          desc.includes('イントロをスキップ') ||
          desc.includes('オープニングをスキップ') ||
          desc.includes('skip intro') ||
          desc.includes('skip-intro');
        if (isIntro && this.canTrigger('intro')) {
          btn.click();
          this.callbacks.onToast('イントロを自動スキップしました');
          return;
        }
      }

      // あらすじをスキップ
      if (recap) {
        const isRecap =
          desc.includes('あらすじをスキップ') ||
          desc.includes('前回のあらすじ') ||
          desc.includes('skip recap') ||
          desc.includes('skip-recap');
        if (isRecap && this.canTrigger('recap')) {
          btn.click();
          this.callbacks.onToast('あらすじを自動スキップしました');
          return;
        }
      }

      // 次のエピソードへ自動再生（ポストクレジット保護ONかつ映画ページの場合は抑止）
      if (nextEpisode) {
        const isMovieLike =
          location.pathname.includes('/movies/') ||
          (blockAutoNextOnMovies &&
            document.body.innerText.includes('クレジットを観る'));
        const isNext =
          desc.includes('次のエピソード') ||
          desc.includes('次の作品を再生') ||
          desc.includes('next episode') ||
          desc.includes('up-next-play');
        if (isNext && !isMovieLike && this.canTrigger('nextEpisode')) {
          btn.click();
          this.callbacks.onToast('次のエピソードへ自動遷移します');
          return;
        }
      }
    }
  }
}
