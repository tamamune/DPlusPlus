import React, { useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { formatTime } from '../../shared/settings';
import type { AspectRatioMode, UserSettings } from '../../shared/types';
import { getAspectRatioLabel } from '../player/aspectRatio';

export type OverlayBarMode = 'none' | 'player' | 'title';

export interface OverlayProps {
  barMode: OverlayBarMode;
  settings: UserSettings;
  toast: string | null;
  onSpeedStep: (delta: number) => void;
  onSpeedReset: () => void;
  onCycleAspectRatio: (current: AspectRatioMode) => void;
  onTogglePiP: () => void;
  onToggleNightMode: () => void;
  onTogglePauseOverlay: () => void;
  onSaveBookmark: (note: string) => void;
  onAddToMyList: () => void;
  onOpenSidePanel: () => void;
  getCurrentTime: () => number;
}

const SHADOW_CSS = `
:host {
  all: initial;
  font-family: "Segoe UI", "Yu Gothic UI", "Meiryo", sans-serif;
}
.dplus-root {
  position: fixed;
  right: 18px;
  top: 18px;
  z-index: 2147483645;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none;
}
.dplus-bar {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 12px;
  background: rgba(11, 20, 42, 0.84);
  border: 1px solid rgba(0, 214, 255, 0.32);
  backdrop-filter: blur(10px);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
  color: #edf3ff;
  font-size: 12px;
}
.dplus-btn {
  appearance: none;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #edf3ff;
  border-radius: 7px;
  padding: 4px 8px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  line-height: 1.2;
  transition: background 0.15s ease, border-color 0.15s ease;
  white-space: nowrap;
}
.dplus-btn:hover {
  background: rgba(0, 214, 255, 0.2);
  border-color: rgba(0, 214, 255, 0.55);
}
.dplus-btn.active {
  background: rgba(0, 198, 255, 0.28);
  border-color: rgba(0, 214, 255, 0.85);
  color: #e8fbff;
}
.dplus-speed {
  min-width: 40px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: #5ee7ff;
  cursor: pointer;
}
.dplus-divider {
  width: 1px;
  height: 18px;
  background: rgba(255, 255, 255, 0.16);
  margin: 0 2px;
}
.dplus-badge {
  pointer-events: auto;
  border: 1px solid rgba(0, 214, 255, 0.45);
  background: rgba(11, 20, 42, 0.88);
  color: #5ee7ff;
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.4);
}
.dplus-popover {
  pointer-events: auto;
  width: 260px;
  padding: 10px;
  border-radius: 10px;
  background: rgba(11, 20, 42, 0.96);
  border: 1px solid rgba(0, 214, 255, 0.38);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  color: #edf3ff;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dplus-popover-title {
  font-size: 12px;
  font-weight: 700;
  color: #5ee7ff;
}
.dplus-input {
  width: 100%;
  box-sizing: border-box;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
  padding: 6px 8px;
  font-size: 12px;
  outline: none;
}
.dplus-input:focus {
  border-color: #00d6ff;
}
.dplus-row {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.dplus-toast {
  position: fixed;
  left: 50%;
  bottom: 84px;
  transform: translateX(-50%);
  z-index: 2147483646;
  padding: 8px 16px;
  border-radius: 999px;
  background: rgba(11, 20, 42, 0.92);
  border: 1px solid rgba(0, 214, 255, 0.55);
  color: #f4f9ff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}
`;

const OverlayUI: React.FC<OverlayProps> = ({
  barMode,
  settings,
  toast,
  onSpeedStep,
  onSpeedReset,
  onCycleAspectRatio,
  onTogglePiP,
  onToggleNightMode,
  onTogglePauseOverlay,
  onSaveBookmark,
  onAddToMyList,
  onOpenSidePanel,
  getCurrentTime,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [bookmarkOpen, setBookmarkOpen] = useState(false);
  const [note, setNote] = useState('');

  const handleSaveBookmark = () => {
    onSaveBookmark(note.trim() || 'メモなし');
    setNote('');
    setBookmarkOpen(false);
  };

  return (
    <>
      {barMode !== 'none' && (
        <div className="dplus-root">
          {!expanded ? (
            <button
              type="button"
              className="dplus-badge"
              onClick={() => setExpanded(true)}
              title="D+ Plus コントロールを表示"
            >
              {barMode === 'player' ? `D+ ${settings.playbackRate.toFixed(1)}x` : 'D+ Plus'}
            </button>
          ) : barMode === 'title' ? (
            <div className="dplus-bar" role="toolbar" aria-label="D+ Plus 作品ページツールバー">
              <span
                className="dplus-speed"
                style={{ cursor: 'default', minWidth: 'auto', padding: '0 4px' }}
              >
                D+
              </span>
              <div className="dplus-divider" />
              <button
                type="button"
                className="dplus-btn active"
                onClick={onAddToMyList}
                title="独自マイリストに追加"
              >
                ＋マイリスト
              </button>
              <button
                type="button"
                className="dplus-btn"
                onClick={onOpenSidePanel}
                title="D+ Plus サイドパネルを開く"
              >
                パネル
              </button>
              <button
                type="button"
                className="dplus-btn"
                onClick={() => setExpanded(false)}
                title="バーを折りたたむ"
              >
                ×
              </button>
            </div>
          ) : (
            <div className="dplus-bar" role="toolbar" aria-label="D+ Plus プレーヤーコントロール">
              <button
                type="button"
                className="dplus-btn"
                onClick={() => onSpeedStep(-0.1)}
                title="減速 ([)"
              >
                −
              </button>
              <span
                className="dplus-speed"
                onClick={onSpeedReset}
                title="1.0x にリセット (\)"
              >
                {settings.playbackRate.toFixed(1)}x
              </span>
              <button
                type="button"
                className="dplus-btn"
                onClick={() => onSpeedStep(0.1)}
                title="加速 (])"
              >
                ＋
              </button>

              <div className="dplus-divider" />

              <button
                type="button"
                className={`dplus-btn ${settings.ui.aspectRatio !== 'normal' ? 'active' : ''}`}
                onClick={() => onCycleAspectRatio(settings.ui.aspectRatio)}
                title={`アスペクト比切替 (Z) - 現在: ${getAspectRatioLabel(settings.ui.aspectRatio)}`}
              >
                {settings.ui.aspectRatio === 'normal'
                  ? '16:9'
                  : settings.ui.aspectRatio === 'ultrawide'
                  ? '21:9'
                  : '1.5x'}
              </button>

              <button
                type="button"
                className="dplus-btn"
                onClick={onTogglePiP}
                title="ピクチャー・イン・ピクチャー (P)"
              >
                PiP
              </button>

              <button
                type="button"
                className={`dplus-btn ${settings.audio.nightModeEnabled ? 'active' : ''}`}
                onClick={onToggleNightMode}
                title="ナイトモード（音量均一化）"
              >
                Night
              </button>

              <button
                type="button"
                className={`dplus-btn ${settings.ui.hidePauseOverlay ? 'active' : ''}`}
                onClick={onTogglePauseOverlay}
                title="一時停止時のオーバーレイ非表示 (H)"
              >
                UI隠す
              </button>

              <div className="dplus-divider" />

              <button
                type="button"
                className="dplus-btn"
                onClick={() => setBookmarkOpen((v) => !v)}
                title="現在位置にシーンしおりを追加 (B)"
              >
                しおり
              </button>
              <button
                type="button"
                className="dplus-btn"
                onClick={onAddToMyList}
                title="独自マイリストに追加"
              >
                ＋リスト
              </button>
              <button
                type="button"
                className="dplus-btn"
                onClick={onOpenSidePanel}
                title="D+ Plus サイドパネルを開く"
              >
                パネル
              </button>
              <button
                type="button"
                className="dplus-btn"
                onClick={() => {
                  setBookmarkOpen(false);
                  setExpanded(false);
                }}
                title="バーを折りたたむ"
              >
                ×
              </button>
            </div>
          )}

          {bookmarkOpen && expanded && barMode === 'player' && (
            <div className="dplus-popover">
              <div className="dplus-popover-title">
                シーンしおりを追加 ({formatTime(getCurrentTime())})
              </div>
              <input
                type="text"
                className="dplus-input"
                placeholder="このシーンのメモ..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveBookmark();
                  if (e.key === 'Escape') setBookmarkOpen(false);
                }}
                autoFocus
              />
              <div className="dplus-row">
                <button
                  type="button"
                  className="dplus-btn"
                  onClick={() => setBookmarkOpen(false)}
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  className="dplus-btn active"
                  onClick={handleSaveBookmark}
                >
                  保存
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {toast && <div className="dplus-toast">{toast}</div>}
    </>
  );
};

/**
 * Shadow DOM 内にオーバーレイ UI をマウント・更新するホストマネージャー
 */
export class OverlayManager {
  private host: HTMLElement | null = null;
  private root: Root | null = null;

  public mount(): void {
    if (this.host && document.documentElement.contains(this.host)) return;
    const host = document.createElement('div');
    host.id = 'dplus-overlay-shadow-host';
    const shadow = host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    shadow.appendChild(style);

    const container = document.createElement('div');
    shadow.appendChild(container);
    document.documentElement.appendChild(host);

    this.host = host;
    this.root = createRoot(container);
  }

  public render(props: OverlayProps): void {
    if (!this.root) this.mount();
    this.root?.render(<OverlayUI {...props} />);
  }

  public unmount(): void {
    this.root?.unmount();
    this.root = null;
    this.host?.remove();
    this.host = null;
  }
}
