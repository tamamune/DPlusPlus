import React, { useEffect, useState } from 'react';
import { PanelRightOpen, RotateCcw } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  clampPlaybackRate,
  loadSettings,
  saveSettings,
  subscribeSettings,
} from '../shared/settings';
import type { PartialUserSettings, UserSettings } from '../shared/types';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    void loadSettings().then(setSettings);
    return subscribeSettings(setSettings);
  }, []);

  const update = async (partial: PartialUserSettings) => {
    const next = await saveSettings(partial);
    setSettings(next);
  };

  const openSidePanel = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId !== undefined && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  };

  return (
    <div className="popup-container">
      <div className="popup-header">
        <div className="popup-brand">
          <div className="popup-logo">D+</div>
          <div>
            <div className="popup-title">D+ Plus</div>
            <div className="popup-sub">Disney+ 視聴環境拡張</div>
          </div>
        </div>
      </div>

      <div className="popup-card">
        <div className="popup-section-label">再生速度</div>
        <div className="speed-row">
          <button
            type="button"
            className="btn"
            onClick={() => update({ playbackRate: clampPlaybackRate(settings.playbackRate - 0.1) })}
          >
            −0.1
          </button>
          <div className="speed-value">{settings.playbackRate.toFixed(1)}x</div>
          <button
            type="button"
            className="btn"
            onClick={() => update({ playbackRate: clampPlaybackRate(settings.playbackRate + 0.1) })}
          >
            ＋0.1
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => update({ playbackRate: 1.0 })}
            title="1.0xにリセット"
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>

      <div className="popup-card">
        <div className="popup-section-label">クイック切替</div>
        <label className="toggle-row">
          <span>イントロを自動スキップ</span>
          <input
            type="checkbox"
            checked={settings.autoSkip.intro}
            onChange={(e) => update({ autoSkip: { intro: e.target.checked } })}
          />
        </label>
        <label className="toggle-row">
          <span>あらすじを自動スキップ</span>
          <input
            type="checkbox"
            checked={settings.autoSkip.recap}
            onChange={(e) => update({ autoSkip: { recap: e.target.checked } })}
          />
        </label>
        <label className="toggle-row">
          <span>ポストクレジット保護（映画）</span>
          <input
            type="checkbox"
            checked={settings.autoSkip.blockAutoNextOnMovies}
            onChange={(e) => update({ autoSkip: { blockAutoNextOnMovies: e.target.checked } })}
          />
        </label>
        <label className="toggle-row">
          <span>一時停止オーバーレイ非表示</span>
          <input
            type="checkbox"
            checked={settings.ui.hidePauseOverlay}
            onChange={(e) => update({ ui: { hidePauseOverlay: e.target.checked } })}
          />
        </label>
        <label className="toggle-row">
          <span>ネタバレ防止ぼかし</span>
          <input
            type="checkbox"
            checked={settings.ui.spoilerBlur}
            onChange={(e) => update({ ui: { spoilerBlur: e.target.checked } })}
          />
        </label>
        <label className="toggle-row">
          <span>ナイトモード（音量均一化）</span>
          <input
            type="checkbox"
            checked={settings.audio.nightModeEnabled}
            onChange={(e) => update({ audio: { nightModeEnabled: e.target.checked } })}
          />
        </label>
        {settings.audio.nightModeEnabled && (
          <div className="warning-note">
            ※DRM動画で無音になる場合はOFFに戻してください。
          </div>
        )}
      </div>

      <button type="button" className="btn btn-primary" onClick={openSidePanel}>
        <PanelRightOpen size={16} />
        サイドパネルを開く
      </button>
    </div>
  );
};
