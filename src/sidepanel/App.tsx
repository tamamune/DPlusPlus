import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Clock,
  ExternalLink,
  FolderHeart,
  History,
  ListOrdered,
  Plus,
  Search,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  clearWatchLogs,
  deleteBookmark,
  deleteMediaItem,
  getAllBlacklist,
  getAllBookmarks,
  getAllMediaItems,
  getAllWatchLogs,
  getTimelineProgressMap,
  removeBlacklistItem,
  setTimelineEntryWatched,
  upsertMediaItem,
} from '../shared/db';
import {
  DEFAULT_SETTINGS,
  clampPlaybackRate,
  clampSeekSeconds,
  extractContentId,
  formatTime,
  loadSettings,
  normalizeTitle,
  saveSettings,
  subscribeSettings,
} from '../shared/settings';
import { PRESET_TIMELINES } from '../shared/timelines';
import type {
  BlacklistItem,
  MediaItem,
  MediaStatus,
  PartialUserSettings,
  RuntimeMessage,
  SceneBookmark,
  SubtitlePreset,
  UserSettings,
  WatchLog,
} from '../shared/types';

type TabKey = 'mylist' | 'logs' | 'bookmarks' | 'timeline' | 'settings';

const STATUS_LABELS: Record<MediaStatus, string> = {
  plan: '観たい',
  watching: '視聴中',
  completed: '視聴済',
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<TabKey>('mylist');
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [notice, setNotice] = useState<string | null>(null);

  // データステート
  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [bookmarks, setBookmarks] = useState<SceneBookmark[]>([]);
  const [watchLogs, setWatchLogs] = useState<WatchLog[]>([]);
  const [blacklist, setBlacklist] = useState<BlacklistItem[]>([]);

  // マイリストフィルタ・編集
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | MediaStatus>('all');
  const [folderFilter, setFolderFilter] = useState('all');
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [editFolders, setEditFolders] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editStatus, setEditStatus] = useState<MediaStatus>('plan');
  const [editMemo, setEditMemo] = useState('');

  // しおりフィルタ
  const [bmQuery, setBmQuery] = useState('');

  // タイムライン
  const [selectedTimelineId, setSelectedTimelineId] = useState(PRESET_TIMELINES[0].id);
  const [timelineProgress, setTimelineProgress] = useState<Record<string, boolean>>({});
  const [tlPhaseFilter, setTlPhaseFilter] = useState('all');
  const [tlTypeFilter, setTlTypeFilter] = useState<'all' | 'movie' | 'drama'>('all');
  const [tlOnlyUnwatched, setTlOnlyUnwatched] = useState(false);

  const activeTimeline =
    PRESET_TIMELINES.find((t) => t.id === selectedTimelineId) ?? PRESET_TIMELINES[0];
  const progressKey = activeTimeline.progressGroupId ?? activeTimeline.id;

  const flash = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2600);
  }, []);

  const refreshMediaItems = useCallback(async () => {
    const items = await getAllMediaItems();
    setMediaItems(items);
  }, []);

  const refreshAll = useCallback(async () => {
    const [items, bms, logs, bl, tlMap] = await Promise.all([
      getAllMediaItems(),
      getAllBookmarks(),
      getAllWatchLogs(),
      getAllBlacklist(),
      getTimelineProgressMap(progressKey),
    ]);
    setMediaItems(items);
    setBookmarks(bms);
    setWatchLogs(logs);
    setBlacklist(bl);
    setTimelineProgress(tlMap);
  }, [progressKey]);

  useEffect(() => {
    void loadSettings().then(setSettings);
    void refreshAll();
    const unsub = subscribeSettings(setSettings);
    return unsub;
  }, [refreshAll]);

  // マイリストタブ表示時（切替時）に最新データを再読込
  useEffect(() => {
    if (activeTab === 'mylist') {
      void refreshMediaItems();
    }
  }, [activeTab, refreshMediaItems]);

  // マイリスト表示中の再表示・フォーカス復帰時に最新データを再読込
  useEffect(() => {
    if (activeTab !== 'mylist') return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshMediaItems();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [activeTab, refreshMediaItems]);

  // バックグラウンドからのマイリスト更新通知を受信して即時反映
  useEffect(() => {
    const handleMessage = (message: RuntimeMessage) => {
      if (message?.type === 'MEDIA_ITEMS_UPDATED') {
        void refreshMediaItems();
      }
    };
    chrome.runtime.onMessage.addListener(handleMessage);
    return () => {
      chrome.runtime.onMessage.removeListener(handleMessage);
    };
  }, [refreshMediaItems]);

  useEffect(() => {
    void getTimelineProgressMap(progressKey).then(setTimelineProgress);
  }, [progressKey]);

  const updateSettings = async (partial: PartialUserSettings) => {
    const next = await saveSettings(partial);
    setSettings(next);
  };

  // --- マイリスト ---
  const allFolders = useMemo(() => {
    const set = new Set<string>();
    for (const item of mediaItems) {
      for (const f of item.folders) {
        if (f.trim()) set.add(f.trim());
      }
    }
    return Array.from(set).sort();
  }, [mediaItems]);

  const filteredMedia = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return mediaItems.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (folderFilter !== 'all' && !item.folders.includes(folderFilter)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q)) ||
        (item.memo ?? '').toLowerCase().includes(q)
      );
    });
  }, [mediaItems, searchText, statusFilter, folderFilter]);

  const handleAddCurrentTab = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url || !tab.url.startsWith('https://www.disneyplus.com/')) {
      flash('Disney+ の作品ページを開いた状態で追加してください。');
      return;
    }
    const cleanUrl = tab.url.split('#')[0];
    const item: MediaItem = {
      id: extractContentId(cleanUrl),
      title: normalizeTitle(tab.title ?? '') || extractContentId(cleanUrl),
      url: cleanUrl,
      folders: ['お気に入り'],
      tags: [],
      status: 'plan',
      memo: '',
      updatedAt: Date.now(),
    };
    await upsertMediaItem(item);
    await refreshAll();
    flash(`マイリストに追加しました: ${item.title}`);
  };

  const openEditor = (item: MediaItem) => {
    setEditingItem(item);
    setEditFolders(item.folders.join(', '));
    setEditTags(item.tags.join(', '));
    setEditStatus(item.status);
    setEditMemo(item.memo ?? '');
  };

  const handleSaveEditor = async () => {
    if (!editingItem) return;
    const folders = editFolders
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = editTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await upsertMediaItem({
      ...editingItem,
      folders,
      tags,
      status: editStatus,
      memo: editMemo.trim(),
    });
    setEditingItem(null);
    await refreshAll();
    flash('作品情報を更新しました。');
  };

  const handleDeleteMedia = async (id: string) => {
    await deleteMediaItem(id);
    await refreshAll();
    flash('マイリストから削除しました。');
  };

  // --- しおり ---
  const filteredBookmarks = useMemo(() => {
    const q = bmQuery.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter(
      (b) => b.mediaTitle.toLowerCase().includes(q) || b.note.toLowerCase().includes(q)
    );
  }, [bookmarks, bmQuery]);

  const handleJumpBookmark = async (bm: SceneBookmark) => {
    await chrome.runtime.sendMessage({
      type: 'JUMP_TO_BOOKMARK',
      payload: { url: bm.url, timestamp: bm.timestamp },
    } satisfies RuntimeMessage);
    flash(`${formatTime(bm.timestamp)} へジャンプします。`);
  };

  const handleDeleteBookmark = async (id: string) => {
    await deleteBookmark(id);
    await refreshAll();
  };

  // --- 視聴ログ・ブラックリスト ---
  const handleClearLogs = async () => {
    await clearWatchLogs();
    await refreshAll();
    flash('視聴ログをすべて削除しました。');
  };

  const handleRemoveBlacklist = async (id: string) => {
    await removeBlacklistItem(id);
    await refreshAll();
    flash('非表示を解除しました（ページ再読み込み後に反映）。');
  };

  // --- タイムライン ---
  const tlPhases = useMemo(() => {
    const set = new Set<string>();
    for (const entry of activeTimeline.entries) {
      set.add(entry.phase);
    }
    return Array.from(set);
  }, [activeTimeline]);

  const filteredTimelineEntries = useMemo(() => {
    return activeTimeline.entries.filter((entry) => {
      if (tlPhaseFilter !== 'all' && entry.phase !== tlPhaseFilter) return false;
      if (tlTypeFilter === 'movie' && entry.type !== 'movie') return false;
      if (tlTypeFilter === 'drama' && entry.type === 'movie') return false;
      if (tlOnlyUnwatched && timelineProgress[entry.id]) return false;
      return true;
    });
  }, [activeTimeline, tlPhaseFilter, tlTypeFilter, tlOnlyUnwatched, timelineProgress]);

  const watchedCount = activeTimeline.entries.filter((e) => timelineProgress[e.id]).length;
  const progressPercent =
    activeTimeline.entries.length > 0
      ? Math.round((watchedCount / activeTimeline.entries.length) * 100)
      : 0;

  const handleToggleTimeline = async (entryId: string, watched: boolean) => {
    await setTimelineEntryWatched(progressKey, entryId, watched);
    setTimelineProgress((prev) => ({ ...prev, [entryId]: watched }));
  };

  const openUrl = (url: string) => {
    void chrome.tabs.create({ url, active: true });
  };

  return (
    <div className="sp-shell">
      <header className="sp-header">
        <div className="sp-header-top">
          <div className="sp-brand">
            <div className="sp-logo">D+</div>
            <div>
              <div className="sp-title">D+ Plus</div>
              <div className="sp-sub">コレクション・しおり・設定</div>
            </div>
          </div>
          <button type="button" className="sp-btn" onClick={() => void refreshAll()}>
            更新
          </button>
        </div>

        <nav className="sp-tabs" role="tablist">
          <button
            type="button"
            className={`sp-tab ${activeTab === 'mylist' ? 'active' : ''}`}
            onClick={() => {
              if (activeTab === 'mylist') {
                void refreshMediaItems();
              } else {
                setActiveTab('mylist');
              }
            }}
          >
            <FolderHeart size={15} />
            マイリスト
          </button>
          <button
            type="button"
            className={`sp-tab ${activeTab === 'logs' ? 'active' : ''}`}
            onClick={() => setActiveTab('logs')}
          >
            <History size={15} />
            視聴ログ
          </button>
          <button
            type="button"
            className={`sp-tab ${activeTab === 'bookmarks' ? 'active' : ''}`}
            onClick={() => setActiveTab('bookmarks')}
          >
            <Bookmark size={15} />
            しおり
          </button>
          <button
            type="button"
            className={`sp-tab ${activeTab === 'timeline' ? 'active' : ''}`}
            onClick={() => setActiveTab('timeline')}
          >
            <ListOrdered size={15} />
            時系列
          </button>
          <button
            type="button"
            className={`sp-tab ${activeTab === 'settings' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={15} />
            設定
          </button>
        </nav>
      </header>

      <main className="sp-body">
        {notice && <div className="sp-notice">{notice}</div>}

        {/* --- マイリストタブ --- */}
        {activeTab === 'mylist' && (
          <>
            <div className="sp-card">
              <div className="sp-row-between">
                <div className="sp-section-title">独自マイリスト ({filteredMedia.length})</div>
                <button
                  type="button"
                  className="sp-btn sp-btn-primary"
                  onClick={() => void handleAddCurrentTab()}
                >
                  <Plus size={14} />
                  現在の作品を追加
                </button>
              </div>
              <div className="sp-row">
                <Search size={14} color="#8ba3cc" />
                <input
                  type="text"
                  className="sp-input"
                  placeholder="タイトル・タグ・メモで検索..."
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
              </div>
              <div className="sp-row">
                <select
                  className="sp-select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | MediaStatus)}
                >
                  <option value="all">ステータス: すべて</option>
                  <option value="plan">観たい</option>
                  <option value="watching">視聴中</option>
                  <option value="completed">視聴済</option>
                </select>
                <select
                  className="sp-select"
                  value={folderFilter}
                  onChange={(e) => setFolderFilter(e.target.value)}
                >
                  <option value="all">フォルダ: すべて</option>
                  {allFolders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {editingItem && (
              <div className="sp-card">
                <div className="sp-section-title">編集: {editingItem.title}</div>
                <label className="sp-muted">ステータス</label>
                <select
                  className="sp-select"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as MediaStatus)}
                >
                  <option value="plan">観たい</option>
                  <option value="watching">視聴中</option>
                  <option value="completed">視聴済</option>
                </select>
                <label className="sp-muted">フォルダ（カンマ区切り）</label>
                <input
                  type="text"
                  className="sp-input"
                  value={editFolders}
                  onChange={(e) => setEditFolders(e.target.value)}
                />
                <label className="sp-muted">タグ（カンマ区切り）</label>
                <input
                  type="text"
                  className="sp-input"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                />
                <label className="sp-muted">個人メモ</label>
                <textarea
                  className="sp-textarea"
                  rows={2}
                  value={editMemo}
                  onChange={(e) => setEditMemo(e.target.value)}
                />
                <div className="sp-row">
                  <button
                    type="button"
                    className="sp-btn sp-btn-primary"
                    onClick={() => void handleSaveEditor()}
                  >
                    保存
                  </button>
                  <button type="button" className="sp-btn" onClick={() => setEditingItem(null)}>
                    キャンセル
                  </button>
                </div>
              </div>
            )}

            {filteredMedia.length === 0 ? (
              <div className="sp-empty">登録されている作品がありません。</div>
            ) : (
              filteredMedia.map((item) => (
                <div key={item.id} className="sp-card">
                  <div className="sp-row-between">
                    <div className="sp-item-title">{item.title}</div>
                    <span className="sp-chip">{STATUS_LABELS[item.status]}</span>
                  </div>
                  <div className="sp-chip-group">
                    {item.folders.map((f) => (
                      <span key={f} className="sp-chip sp-chip-muted">
                        📁 {f}
                      </span>
                    ))}
                    {item.tags.map((t) => (
                      <span key={t} className="sp-chip sp-chip-muted">
                        #{t}
                      </span>
                    ))}
                  </div>
                  {item.memo && <div className="sp-muted">{item.memo}</div>}
                  <div className="sp-row">
                    <button type="button" className="sp-btn" onClick={() => openUrl(item.url)}>
                      <ExternalLink size={13} />
                      開く
                    </button>
                    <button type="button" className="sp-btn" onClick={() => openEditor(item)}>
                      編集
                    </button>
                    <button
                      type="button"
                      className="sp-btn sp-btn-danger"
                      onClick={() => void handleDeleteMedia(item.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {/* --- 視聴ログ・ブラックリストタブ --- */}
        {activeTab === 'logs' && (
          <>
            <div className="sp-card">
              <div className="sp-row-between">
                <div className="sp-section-title">視聴ログ ({watchLogs.length})</div>
                {watchLogs.length > 0 && (
                  <button
                    type="button"
                    className="sp-btn sp-btn-danger"
                    onClick={() => void handleClearLogs()}
                  >
                    全削除
                  </button>
                )}
              </div>
              <div className="sp-muted">再生位置90%に到達すると自動で記録されます。</div>
            </div>

            {watchLogs.length === 0 ? (
              <div className="sp-empty">まだ視聴ログはありません。</div>
            ) : (
              watchLogs.map((log) => (
                <div key={log.id} className="sp-card">
                  <div className="sp-row-between">
                    <div className="sp-item-title">{log.title}</div>
                    <span className="sp-chip">{log.progress}%</span>
                  </div>
                  <div className="sp-row-between">
                    <span className="sp-muted">
                      {new Date(log.watchedAt).toLocaleString('ja-JP')}
                    </span>
                    <button type="button" className="sp-btn" onClick={() => openUrl(log.url)}>
                      <ExternalLink size={13} />
                      開く
                    </button>
                  </div>
                </div>
              ))
            )}

            <div className="sp-card">
              <div className="sp-section-title">
                非表示ブラックリスト ({blacklist.length})
              </div>
              <div className="sp-muted">
                作品カード右上の「×」ボタンから追加できます。
              </div>
              {blacklist.length === 0 ? (
                <div className="sp-muted">非表示中の作品はありません。</div>
              ) : (
                blacklist.map((b) => (
                  <div key={b.id} className="sp-row-between">
                    <span style={{ fontSize: 12 }}>{b.title}</span>
                    <button
                      type="button"
                      className="sp-btn"
                      onClick={() => void handleRemoveBlacklist(b.id)}
                    >
                      解除
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* --- シーンしおりタブ --- */}
        {activeTab === 'bookmarks' && (
          <>
            <div className="sp-card">
              <div className="sp-section-title">シーンしおり ({filteredBookmarks.length})</div>
              <input
                type="text"
                className="sp-input"
                placeholder="作品名・メモで検索..."
                value={bmQuery}
                onChange={(e) => setBmQuery(e.target.value)}
              />
              <div className="sp-muted">
                プレーヤー画面で「B」キーまたはオーバーレイの「しおり」ボタンで追加できます。
              </div>
            </div>

            {filteredBookmarks.length === 0 ? (
              <div className="sp-empty">シーンしおりはまだありません。</div>
            ) : (
              filteredBookmarks.map((bm) => (
                <div key={bm.id} className="sp-card">
                  <div className="sp-row-between">
                    <div className="sp-item-title">{bm.mediaTitle}</div>
                    <span className="sp-chip">
                      <Clock size={11} style={{ marginRight: 3 }} />
                      {formatTime(bm.timestamp)}
                    </span>
                  </div>
                  <div className="sp-muted">{bm.note}</div>
                  <div className="sp-row">
                    <button
                      type="button"
                      className="sp-btn sp-btn-primary"
                      onClick={() => void handleJumpBookmark(bm)}
                    >
                      <ExternalLink size={13} />
                      この位置へジャンプ
                    </button>
                    <button
                      type="button"
                      className="sp-btn sp-btn-danger"
                      onClick={() => void handleDeleteBookmark(bm.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {/* --- タイムラインタブ --- */}
        {activeTab === 'timeline' && (
          <>
            <div className="sp-card">
              <select
                className="sp-select"
                value={selectedTimelineId}
                onChange={(e) => {
                  setSelectedTimelineId(e.target.value);
                  setTlPhaseFilter('all');
                }}
              >
                {PRESET_TIMELINES.map((tl) => (
                  <option key={tl.id} value={tl.id}>
                    {tl.name}
                  </option>
                ))}
              </select>
              <div className="sp-muted">{activeTimeline.description}</div>
              <div className="sp-row-between">
                <span style={{ fontSize: 12, fontWeight: 700 }}>
                  視聴進捗: {watchedCount} / {activeTimeline.entries.length} ({progressPercent}%)
                </span>
                <span className="sp-muted">表示中: {filteredTimelineEntries.length}件</span>
              </div>
              <div className="sp-progress-bar">
                <div className="sp-progress-fill" style={{ width: `${progressPercent}%` }} />
              </div>
              <div className="sp-row">
                <select
                  className="sp-select"
                  value={tlPhaseFilter}
                  onChange={(e) => setTlPhaseFilter(e.target.value)}
                >
                  <option value="all">フェーズ: すべて</option>
                  {tlPhases.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  className="sp-select"
                  value={tlTypeFilter}
                  onChange={(e) => setTlTypeFilter(e.target.value as 'all' | 'movie' | 'drama')}
                >
                  <option value="all">種別: すべて</option>
                  <option value="movie">映画のみ</option>
                  <option value="drama">ドラマ・SP</option>
                </select>
              </div>
              <label className="sp-toggle-row">
                <span className="sp-muted">未視聴のみ表示</span>
                <input
                  type="checkbox"
                  checked={tlOnlyUnwatched}
                  onChange={(e) => setTlOnlyUnwatched(e.target.checked)}
                />
              </label>
            </div>

            {filteredTimelineEntries.length === 0 ? (
              <div className="sp-empty">条件に一致する作品がありません。</div>
            ) : (
              filteredTimelineEntries.map((entry) => {
                const watched = Boolean(timelineProgress[entry.id]);
                const typeLabel =
                  entry.type === 'movie'
                    ? '映画'
                    : entry.type === 'series'
                    ? 'ドラマ'
                    : 'スペシャル';
                return (
                  <div
                    key={entry.id}
                    className={`sp-timeline-item ${watched ? 'watched' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={watched}
                      onChange={(e) => void handleToggleTimeline(entry.id, e.target.checked)}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 600 }}>{entry.title}</div>
                      <div className="sp-tl-badges">
                        <span className="sp-badge-year">{entry.releaseYear}年</span>
                        <span className="sp-badge-phase">{entry.phase}</span>
                        <span className={`sp-badge-type sp-badge-type-${entry.type}`}>
                          {typeLabel}
                        </span>
                        <span className="sp-tl-era">劇中: {entry.year}</span>
                      </div>
                      {entry.note && <div className="sp-tl-note">{entry.note}</div>}
                    </div>
                    <button
                      type="button"
                      className="sp-btn"
                      title="Disney+ で検索"
                      onClick={() => {
                        void chrome.runtime.sendMessage({
                          type: 'SEARCH_DISNEY_PLUS',
                          payload: { query: entry.searchQuery },
                        } satisfies RuntimeMessage);
                      }}
                    >
                      <Search size={12} />
                    </button>
                  </div>
                );
              })
            )}
          </>
        )}

        {/* --- 設定タブ --- */}
        {activeTab === 'settings' && (
          <>
            <div className="sp-card">
              <div className="sp-section-title">Phase 1: プレーヤー基本操作</div>
              <div className="sp-row-between">
                <span style={{ fontSize: 12 }}>デフォルト再生速度</span>
                <div className="sp-row">
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() =>
                      void updateSettings({
                        playbackRate: clampPlaybackRate(settings.playbackRate - 0.1),
                      })
                    }
                  >
                    −
                  </button>
                  <span style={{ fontWeight: 700, color: '#5ee7ff', minWidth: 38, textAlign: 'center' }}>
                    {settings.playbackRate.toFixed(1)}x
                  </span>
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() =>
                      void updateSettings({
                        playbackRate: clampPlaybackRate(settings.playbackRate + 0.1),
                      })
                    }
                  >
                    ＋
                  </button>
                </div>
              </div>

              <label className="sp-toggle-row">
                <span>イントロを自動スキップ</span>
                <input
                  type="checkbox"
                  checked={settings.autoSkip.intro}
                  onChange={(e) => void updateSettings({ autoSkip: { intro: e.target.checked } })}
                />
              </label>
              <label className="sp-toggle-row">
                <span>あらすじを自動スキップ</span>
                <input
                  type="checkbox"
                  checked={settings.autoSkip.recap}
                  onChange={(e) => void updateSettings({ autoSkip: { recap: e.target.checked } })}
                />
              </label>
              <label className="sp-toggle-row">
                <span>次のエピソードへ自動遷移</span>
                <input
                  type="checkbox"
                  checked={settings.autoSkip.nextEpisode}
                  onChange={(e) =>
                    void updateSettings({ autoSkip: { nextEpisode: e.target.checked } })
                  }
                />
              </label>
              <div className="sp-row-between">
                <span style={{ fontSize: 12 }}>左右キー シーク秒数</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  className="sp-input"
                  style={{ width: 72, textAlign: 'center' }}
                  value={settings.shortcuts.seekSeconds}
                  onChange={(e) =>
                    void updateSettings({
                      shortcuts: { seekSeconds: clampSeekSeconds(Number(e.target.value)) },
                    })
                  }
                />
              </div>
              <label className="sp-toggle-row">
                <span>一時停止オーバーレイを非表示</span>
                <input
                  type="checkbox"
                  checked={settings.ui.hidePauseOverlay}
                  onChange={(e) =>
                    void updateSettings({ ui: { hidePauseOverlay: e.target.checked } })
                  }
                />
              </label>
            </div>

            <div className="sp-card">
              <div className="sp-section-title">Phase 2: UI改善・ネタバレ防止</div>
              <label className="sp-toggle-row">
                <span>ネタバレ防止ぼかしフィルター</span>
                <input
                  type="checkbox"
                  checked={settings.ui.spoilerBlur}
                  onChange={(e) => void updateSettings({ ui: { spoilerBlur: e.target.checked } })}
                />
              </label>
              <label className="sp-toggle-row">
                <span>視聴済み作品をグレーアウト</span>
                <input
                  type="checkbox"
                  checked={settings.ui.hideWatchedItems}
                  onChange={(e) =>
                    void updateSettings({ ui: { hideWatchedItems: e.target.checked } })
                  }
                />
              </label>
            </div>

            <div className="sp-card">
              <div className="sp-section-title">Phase 3: 特化機能・高度なカスタマイズ</div>
              <label className="sp-toggle-row">
                <span>ポストクレジット自動遷移ブロック（映画）</span>
                <input
                  type="checkbox"
                  checked={settings.autoSkip.blockAutoNextOnMovies}
                  onChange={(e) =>
                    void updateSettings({
                      autoSkip: { blockAutoNextOnMovies: e.target.checked },
                    })
                  }
                />
              </label>
              <div className="sp-row-between">
                <span style={{ fontSize: 12 }}>字幕スタイルプリセット</span>
                <select
                  className="sp-select"
                  style={{ width: 150 }}
                  value={settings.ui.subtitlePreset}
                  onChange={(e) =>
                    void updateSettings({
                      ui: { subtitlePreset: e.target.value as SubtitlePreset },
                    })
                  }
                >
                  <option value="default">標準</option>
                  <option value="large">大きめ</option>
                  <option value="transparent">背景透過</option>
                  <option value="highContrast">高コントラスト（黄）</option>
                </select>
              </div>
              <label className="sp-toggle-row">
                <span>ナイトモード（音量均一化）</span>
                <input
                  type="checkbox"
                  checked={settings.audio.nightModeEnabled}
                  onChange={(e) =>
                    void updateSettings({ audio: { nightModeEnabled: e.target.checked } })
                  }
                />
              </label>
              <div className="sp-warning">
                DRM（Widevine）保護された動画では Web Audio API 接続時に音声が無音になる場合があります。無音になった場合はこのトグルをOFFに戻して完全にバイパスしてください。
              </div>
            </div>

            <div className="sp-card">
              <div className="sp-section-title">キーボードショートカット一覧</div>
              <div className="sp-muted" style={{ lineHeight: 1.8 }}>
                <code>[</code> / <code>]</code> : 倍速 −0.1 / ＋0.1<br />
                <code>\</code> : 再生速度を 1.0x にリセット<br />
                <code>←</code> / <code>→</code> : カスタム秒数シーク<br />
                <code>C</code> : 字幕 ON/OFF（メニュー切替）<br />
                <code>A</code> : 音声トラックメニューを開く<br />
                <code>P</code> : ピクチャー・イン・ピクチャー<br />
                <code>Z</code> : アスペクト比切替<br />
                <code>H</code> : 一時停止オーバーレイ非表示切替<br />
                <code>B</code> : 現在位置にシーンしおり追加
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
};
