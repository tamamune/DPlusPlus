import type { UserSettings } from '../../shared/types';

export interface ShortcutHandlers {
  getVideo: () => HTMLVideoElement | null;
  getSettings: () => UserSettings;
  onSpeedStep: (delta: number) => void;
  onSpeedReset: () => void;
  onTogglePiP: () => void;
  onCycleAspectRatio: () => void;
  onTogglePauseOverlay: () => void;
  onQuickBookmark: () => void;
  onToast: (message: string) => void;
}

/**
 * テキスト入力欄にフォーカスがあるか判定する
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return false;
}

/**
 * 字幕（TextTrack）のON/OFFを切り替える
 */
function toggleSubtitles(video: HTMLVideoElement): string {
  const tracks = Array.from(video.textTracks).filter(
    (t) => t.kind === 'subtitles' || t.kind === 'captions'
  );
  if (tracks.length === 0) {
    // ネイティブ TextTrack が取得できない場合は字幕メニューボタンを探して通知
    const ccBtn = document.querySelector<HTMLElement>(
      '[data-testid*="subtitle"], [data-testid*="audio-subtitles"], [aria-label*="字幕"], [aria-label*="Subtitles"]'
    );
    if (ccBtn) {
      ccBtn.click();
      return '字幕・音声メニューを開きました';
    }
    return '字幕トラックが見つかりません';
  }

  const anyShowing = tracks.some((t) => t.mode === 'showing');
  if (anyShowing) {
    for (const t of tracks) t.mode = 'disabled';
    return '字幕: OFF';
  }

  const jaTrack = tracks.find((t) => t.language.startsWith('ja'));
  const target = jaTrack ?? tracks[0];
  target.mode = 'showing';
  return `字幕: ON (${target.label || target.language || '標準'})`;
}

/**
 * 音声トラック切替を試行する
 */
function cycleAudioTrack(): string {
  const menuBtn = document.querySelector<HTMLElement>(
    '[data-testid*="audio-subtitles"], [data-testid*="audio-track"], [aria-label*="音声"], [aria-label*="Audio"]'
  );
  if (menuBtn) {
    menuBtn.click();
    return '音声・字幕メニューを開きました';
  }
  return '音声トラック切替ボタンが見つかりません';
}

/**
 * 拡張キーボードショートカットを登録する
 */
export function registerShortcuts(handlers: ShortcutHandlers): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (isEditableTarget(event.target)) return;

    const video = handlers.getVideo();
    const key = event.key;

    // プレーヤー表示中のみ有効なショートカット
    if (!video) return;

    switch (key) {
      case '[':
        event.preventDefault();
        handlers.onSpeedStep(-0.1);
        return;
      case ']':
        event.preventDefault();
        handlers.onSpeedStep(0.1);
        return;
      case '\\':
        event.preventDefault();
        handlers.onSpeedReset();
        return;
      case 'ArrowLeft': {
        const sec = handlers.getSettings().shortcuts.seekSeconds;
        if (sec !== 10) {
          event.preventDefault();
          event.stopPropagation();
          video.currentTime = Math.max(0, video.currentTime - sec);
          handlers.onToast(`−${sec}秒`);
        }
        return;
      }
      case 'ArrowRight': {
        const sec = handlers.getSettings().shortcuts.seekSeconds;
        if (sec !== 10) {
          event.preventDefault();
          event.stopPropagation();
          const max = Number.isFinite(video.duration) ? video.duration : video.currentTime + sec;
          video.currentTime = Math.min(max, video.currentTime + sec);
          handlers.onToast(`＋${sec}秒`);
        }
        return;
      }
      case 'c':
      case 'C':
        event.preventDefault();
        handlers.onToast(toggleSubtitles(video));
        return;
      case 'a':
      case 'A':
        event.preventDefault();
        handlers.onToast(cycleAudioTrack());
        return;
      case 'p':
      case 'P':
        event.preventDefault();
        handlers.onTogglePiP();
        return;
      case 'z':
      case 'Z':
        event.preventDefault();
        handlers.onCycleAspectRatio();
        return;
      case 'h':
      case 'H':
        event.preventDefault();
        handlers.onTogglePauseOverlay();
        return;
      case 'b':
      case 'B':
        event.preventDefault();
        handlers.onQuickBookmark();
        return;
      default:
        return;
    }
  };

  window.addEventListener('keydown', onKeyDown, true);
  return () => window.removeEventListener('keydown', onKeyDown, true);
}
