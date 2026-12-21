import {
  DEFAULT_SETTINGS,
  extractContentId,
  generateId,
  isPlayPageUrl,
  isTitleDetailPageUrl,
  loadSettings,
  normalizeTitle,
  saveSettings,
  subscribeSettings,
} from '../shared/settings';
import type { MediaItem, RuntimeMessage, SceneBookmark, UserSettings } from '../shared/types';
import { PageObserver } from './observer';
import { applyAspectRatio, getAspectRatioLabel, getNextAspectRatio } from './player/aspectRatio';
import { NightModeAudioController } from './player/audio';
import { togglePictureInPicture } from './player/pip';
import { registerShortcuts } from './player/shortcuts';
import { SpeedController } from './player/speed';
import { WatchTracker } from './player/watchTracker';
import { OverlayManager, type OverlayBarMode } from './ui/overlay';
import { PageEnhancer } from './ui/pageEnhancer';
import pageStylesCss from './ui/styles.css?inline';
import { executeDisneyPlusSearch, parseSearchQueryFromHash } from './searchHelper';
import { runWatchlistAutoRemoveIfNeeded } from './watchlistRemover';

/**
 * D+ Plus Content Script エントリポイント
 */
class DPlusContentApp {
  private settings: UserSettings = DEFAULT_SETTINGS;
  private video: HTMLVideoElement | null = null;
  private toastMessage: string | null = null;
  private toastTimer: number | null = null;

  private speedController = new SpeedController();
  private audioController = new NightModeAudioController();
  private overlayManager = new OverlayManager();
  private pageEnhancer: PageEnhancer;
  private watchTracker: WatchTracker;
  private observer: PageObserver;

  constructor() {
    this.pageEnhancer = new PageEnhancer((msg) => this.showToast(msg));
    this.watchTracker = new WatchTracker((msg) => this.showToast(msg));
    this.observer = new PageObserver({
      onUrlChange: () => {
        this.watchTracker.onUrlChange();
        this.pageEnhancer.scheduleEnhance();
        this.renderOverlay();
        const q = parseSearchQueryFromHash(location.hash);
        if (q) {
          executeDisneyPlusSearch(q, (msg) => this.showToast(msg));
        }
      },
      onVideoChange: (video) => this.handleVideoChange(video),
      onDomMutated: () => this.pageEnhancer.scheduleEnhance(),
      onToast: (msg) => this.showToast(msg),
      getSettings: () => this.settings,
    });
  }

  public async start(): Promise<void> {
    this.injectPageStyles();
    this.settings = await loadSettings();
    this.speedController.setRate(this.settings.playbackRate);
    this.pageEnhancer.applySettingsToRoot(this.settings);
    this.overlayManager.mount();

    subscribeSettings((next) => {
      this.settings = next;
      this.speedController.setRate(next.playbackRate);
      this.pageEnhancer.applySettingsToRoot(next);
      applyAspectRatio(this.video, next.ui.aspectRatio);
      this.audioController.apply(this.video, next.audio.nightModeEnabled);
      this.renderOverlay();
    });

    registerShortcuts({
      getVideo: () => this.video,
      getSettings: () => this.settings,
      onSpeedStep: (delta) => this.handleSpeedStep(delta),
      onSpeedReset: () => this.handleSpeedReset(),
      onTogglePiP: () => void this.handleTogglePiP(),
      onCycleAspectRatio: () => this.handleCycleAspectRatio(),
      onTogglePauseOverlay: () => this.handleTogglePauseOverlay(),
      onQuickBookmark: () => this.handleSaveBookmark('クイックしおり'),
      onToast: (msg) => this.showToast(msg),
    });

    chrome.runtime.onMessage.addListener((message: RuntimeMessage) => {
      if (message.type === 'SEEK_TO_TIMESTAMP') {
        this.watchTracker.seekTo(message.payload.timestamp);
      } else if (message.type === 'EXECUTE_SEARCH') {
        executeDisneyPlusSearch(message.payload.query, (msg) => this.showToast(msg));
      }
    });

    this.observer.start();
    void this.pageEnhancer.refreshData();
    this.renderOverlay();

    const initialQuery = parseSearchQueryFromHash(location.hash);
    if (initialQuery) {
      executeDisneyPlusSearch(initialQuery, (msg) => this.showToast(msg));
    }
  }

  private injectPageStyles(): void {
    const id = 'dplus-page-styles';
    if (document.getElementById(id)) return;
    const style = document.createElement('style');
    style.id = id;
    style.textContent = pageStylesCss;
    document.head.appendChild(style);
  }

  private handleVideoChange(video: HTMLVideoElement | null): void {
    this.video = video;
    this.speedController.setVideo(video);
    this.watchTracker.setVideo(video);
    applyAspectRatio(video, this.settings.ui.aspectRatio);
    if (video && this.settings.audio.nightModeEnabled) {
      this.audioController.apply(video, true);
    }
    this.renderOverlay();
  }

  private handleSpeedStep(delta: number): void {
    const next = this.speedController.step(delta);
    void saveSettings({ playbackRate: next });
    this.showToast(`再生速度: ${next.toFixed(1)}x`);
  }

  private handleSpeedReset(): void {
    const next = this.speedController.reset();
    void saveSettings({ playbackRate: next });
    this.showToast('再生速度: 1.0x（標準）');
  }

  private handleCycleAspectRatio(): void {
    const next = getNextAspectRatio(this.settings.ui.aspectRatio);
    void saveSettings({ ui: { aspectRatio: next } });
    applyAspectRatio(this.video, next);
    this.showToast(`アスペクト比: ${getAspectRatioLabel(next)}`);
  }

  private async handleTogglePiP(): Promise<void> {
    const result = await togglePictureInPicture(this.video);
    this.showToast(result.message);
  }

  private handleToggleNightMode(): void {
    const nextEnabled = !this.settings.audio.nightModeEnabled;
    const res = this.audioController.apply(this.video, nextEnabled);
    if (res.ok) {
      void saveSettings({ audio: { nightModeEnabled: nextEnabled } });
    }
    if (res.message) {
      this.showToast(res.message);
    }
  }

  private handleTogglePauseOverlay(): void {
    const next = !this.settings.ui.hidePauseOverlay;
    void saveSettings({ ui: { hidePauseOverlay: next } });
    this.showToast(next ? '一時停止オーバーレイ: 非表示' : '一時停止オーバーレイ: 表示');
  }

  private handleSaveBookmark(note: string): void {
    const timestamp = Math.floor(this.video?.currentTime ?? 0);
    const url = location.href.split('#')[0];
    const mediaId = extractContentId(url);
    const mediaTitle = normalizeTitle(document.title) || mediaId;

    const bookmark: SceneBookmark = {
      id: generateId('bm'),
      mediaId,
      mediaTitle,
      url,
      timestamp,
      note,
      createdAt: Date.now(),
    };

    chrome.runtime
      .sendMessage({ type: 'ADD_BOOKMARK', payload: bookmark } satisfies RuntimeMessage)
      .then(() => this.showToast(`しおりを保存しました: ${mediaTitle}`))
      .catch(() => this.showToast('しおりの保存に失敗しました'));
  }

  private handleAddToMyList(): void {
    const url = location.href.split('#')[0];
    const id = extractContentId(url);
    const title = normalizeTitle(document.title) || id;
    const ogImage = document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content;

    const item: MediaItem = {
      id,
      title,
      url,
      thumbnailUrl: ogImage || undefined,
      folders: ['お気に入り'],
      tags: [],
      status: 'watching',
      memo: '',
      updatedAt: Date.now(),
    };

    chrome.runtime
      .sendMessage({ type: 'UPSERT_MEDIA_ITEM', payload: item } satisfies RuntimeMessage)
      .then(() => this.showToast(`マイリストに追加しました: ${title}`))
      .catch(() => this.showToast('マイリスト追加に失敗しました'));
  }

  private handleOpenSidePanel(): void {
    chrome.runtime
      .sendMessage({ type: 'OPEN_SIDE_PANEL' } satisfies RuntimeMessage)
      .catch(() => this.showToast('拡張機能アイコンからサイドパネルを開いてください'));
  }

  private showToast(message: string): void {
    this.toastMessage = message;
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.renderOverlay();
    this.toastTimer = window.setTimeout(() => {
      this.toastMessage = null;
      this.toastTimer = null;
      this.renderOverlay();
    }, 2400);
  }

  private getBarMode(): OverlayBarMode {
    const url = location.href;
    const isPlay = isPlayPageUrl(url);
    const isTitle = isTitleDetailPageUrl(url);

    if (isPlay && this.video !== null) {
      return 'player';
    }
    if (this.video !== null && !this.video.muted && !isTitle) {
      return 'player';
    }
    if (isTitle) {
      return 'title';
    }
    return 'none';
  }

  private renderOverlay(): void {
    this.overlayManager.render({
      barMode: this.getBarMode(),
      settings: this.settings,
      toast: this.toastMessage,
      onSpeedStep: (delta) => this.handleSpeedStep(delta),
      onSpeedReset: () => this.handleSpeedReset(),
      onCycleAspectRatio: () => this.handleCycleAspectRatio(),
      onTogglePiP: () => void this.handleTogglePiP(),
      onToggleNightMode: () => this.handleToggleNightMode(),
      onTogglePauseOverlay: () => this.handleTogglePauseOverlay(),
      onSaveBookmark: (note) => this.handleSaveBookmark(note),
      onAddToMyList: () => this.handleAddToMyList(),
      onOpenSidePanel: () => this.handleOpenSidePanel(),
      getCurrentTime: () => this.video?.currentTime ?? 0,
    });
  }
}

// 二重起動防止
const GLOBAL_FLAG = '__dplus_plus_initialized__';
if (!(window as unknown as Record<string, boolean>)[GLOBAL_FLAG]) {
  (window as unknown as Record<string, boolean>)[GLOBAL_FLAG] = true;
  // お気に入り解除用バックグラウンドタブの場合は自動解除処理のみを実行する
  const isAutoRemoveTab = runWatchlistAutoRemoveIfNeeded();
  if (!isAutoRemoveTab) {
    const app = new DPlusContentApp();
    void app.start();
  }
}
