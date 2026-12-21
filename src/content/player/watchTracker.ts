import { extractContentId, normalizeTitle } from '../../shared/settings';
import type { RuntimeMessage } from '../../shared/types';

/**
 * 視聴ログ自動記録（90%到達）および #dplus-t= シーク連携を担当する
 */
export class WatchTracker {
  private video: HTMLVideoElement | null = null;
  private loggedIds = new Set<string>();
  private lastCheck = 0;
  private pendingSeekSeconds: number | null = null;

  constructor(private onToast: (message: string) => void) {
    this.parseHashTimestamp();
  }

  public setVideo(video: HTMLVideoElement | null): void {
    if (this.video) {
      this.video.removeEventListener('timeupdate', this.onTimeUpdate);
      this.video.removeEventListener('loadedmetadata', this.onLoadedMetadata);
    }
    this.video = video;
    if (this.video) {
      this.video.addEventListener('timeupdate', this.onTimeUpdate);
      this.video.addEventListener('loadedmetadata', this.onLoadedMetadata);
      if (this.pendingSeekSeconds !== null && this.video.readyState >= 1) {
        this.applyPendingSeek();
      }
    }
  }

  public onUrlChange(): void {
    this.parseHashTimestamp();
    if (this.video && this.pendingSeekSeconds !== null && this.video.readyState >= 1) {
      this.applyPendingSeek();
    }
  }

  public seekTo(seconds: number): void {
    if (!this.video) {
      this.pendingSeekSeconds = seconds;
      return;
    }
    this.video.currentTime = Math.max(0, Math.min(seconds, this.video.duration || seconds));
    this.onToast(`${Math.floor(seconds)}秒地点へジャンプしました`);
  }

  private parseHashTimestamp(): void {
    const match = location.hash.match(/dplus-t=(\d+(?:\.\d+)?)/);
    if (match) {
      const sec = Number(match[1]);
      if (Number.isFinite(sec) && sec >= 0) {
        this.pendingSeekSeconds = sec;
      }
    }
  }

  private onLoadedMetadata = (): void => {
    this.applyPendingSeek();
  };

  private applyPendingSeek(): void {
    if (!this.video || this.pendingSeekSeconds === null) return;
    const target = this.pendingSeekSeconds;
    this.pendingSeekSeconds = null;
    try {
      this.video.currentTime = Math.max(0, Math.min(target, this.video.duration || target));
      this.onToast('しおりの再生位置へジャンプしました');
    } catch {
      // シーク不可状態の場合は無視
    }
  }

  private onTimeUpdate = (): void => {
    if (!this.video) return;
    const now = Date.now();
    if (now - this.lastCheck < 5000) return;
    this.lastCheck = now;

    const { currentTime, duration } = this.video;
    if (!Number.isFinite(duration) || duration <= 60) return;

    const progress = Math.round((currentTime / duration) * 100);
    if (progress < 90) return;

    const mediaId = extractContentId(location.href);
    if (this.loggedIds.has(mediaId)) return;
    this.loggedIds.add(mediaId);

    const title = normalizeTitle(document.title) || mediaId;
    const message: RuntimeMessage = {
      type: 'LOG_WATCH',
      payload: {
        id: `log_${mediaId}_${Date.now()}`,
        mediaId,
        title,
        url: location.href.split('#')[0],
        progress: Math.min(100, progress),
        watchedAt: Date.now(),
      },
    };
    chrome.runtime.sendMessage(message).catch(() => undefined);
    this.onToast(`視聴ログを記録しました: ${title}`);
  };
}
