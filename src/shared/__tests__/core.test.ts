import { describe, expect, it } from 'vitest';
import { parseSearchQueryFromHash } from '../../content/searchHelper';
import {
  classifyWatchlistButton,
  parseRemoveWatchlistRequestId,
} from '../../content/watchlistRemover';
import {
  DEFAULT_SETTINGS,
  clampPlaybackRate,
  clampSeekSeconds,
  extractContentId,
  formatTime,
  isPlayPageUrl,
  isTitleDetailPageUrl,
  mergeSettings,
  normalizeTitle,
} from '../settings';
import { PRESET_TIMELINES } from '../timelines';

describe('settings ヘルパー', () => {
  it('倍速値を 0.5x〜3.0x の範囲かつ 0.1 刻みに丸める', () => {
    expect(clampPlaybackRate(0.1)).toBe(0.5);
    expect(clampPlaybackRate(4.5)).toBe(3.0);
    expect(clampPlaybackRate(1.15)).toBe(1.2);
    expect(clampPlaybackRate(1.2 + 0.1)).toBe(1.3);
    expect(clampPlaybackRate(Number.NaN)).toBe(1.0);
  });

  it('シーク秒数を 1〜60 の整数に丸める', () => {
    expect(clampSeekSeconds(0)).toBe(1);
    expect(clampSeekSeconds(120)).toBe(60);
    expect(clampSeekSeconds(7.6)).toBe(8);
    expect(clampSeekSeconds(Number.NaN)).toBe(5);
  });

  it('秒数を MM:SS / HH:MM:SS 形式に変換する', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(65)).toBe('01:05');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(-10)).toBe('00:00');
  });

  it('Disney+ URL からコンテンツ ID を抽出する', () => {
    expect(
      extractContentId('https://www.disneyplus.com/ja-jp/play/entity-abc123')
    ).toBe('entity-abc123');
    expect(
      extractContentId('https://www.disneyplus.com/video/12345-67890')
    ).toBe('12345-67890');
    expect(
      extractContentId('https://www.disneyplus.com/ja-jp/movies/iron-man/xyz')
    ).toBe('iron-man');
  });

  it('部分設定を安全にディープマージする', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, {
      playbackRate: 1.5,
      autoSkip: { nextEpisode: true },
      shortcuts: { seekSeconds: 10 },
    });
    expect(merged.playbackRate).toBe(1.5);
    expect(merged.autoSkip.intro).toBe(true);
    expect(merged.autoSkip.nextEpisode).toBe(true);
    expect(merged.ui.hidePauseOverlay).toBe(false);
    expect(merged.shortcuts.seekSeconds).toBe(10);
    // 初期状態では DRM 回避のためナイトモードは OFF
    expect(merged.audio.nightModeEnabled).toBe(false);
  });

  it('タイトル末尾の Disney+ サフィックスを除去する', () => {
    expect(normalizeTitle('アベンジャーズ | Disney+')).toBe('アベンジャーズ');
    expect(normalizeTitle('ロキ - Disney+')).toBe('ロキ');
  });

  it('タイトル詳細ページと再生ページの URL を正しく判定する', () => {
    expect(
      isTitleDetailPageUrl('https://www.disneyplus.com/ja-jp/browse/entity-abc123')
    ).toBe(true);
    expect(
      isTitleDetailPageUrl('https://www.disneyplus.com/ja-jp/movies/iron-man/xyz')
    ).toBe(true);
    expect(
      isTitleDetailPageUrl('https://www.disneyplus.com/ja-jp/series/loki/xyz')
    ).toBe(true);
    expect(
      isTitleDetailPageUrl('https://www.disneyplus.com/ja-jp/browse/watchlist')
    ).toBe(false);
    expect(
      isPlayPageUrl('https://www.disneyplus.com/ja-jp/play/entity-abc123')
    ).toBe(true);
    expect(
      isPlayPageUrl('https://www.disneyplus.com/ja-jp/browse/entity-abc123')
    ).toBe(false);
  });
});

describe('PRESET_TIMELINES データ整合性', () => {
  it('すべてのタイムラインとエントリが一意の ID と妥当な公開年を持つ', () => {
    const tlIds = new Set<string>();
    for (const tl of PRESET_TIMELINES) {
      expect(tlIds.has(tl.id)).toBe(false);
      tlIds.add(tl.id);
      expect(tl.entries.length).toBeGreaterThan(0);

      const entryIds = new Set<string>();
      for (const entry of tl.entries) {
        expect(entryIds.has(entry.id)).toBe(false);
        entryIds.add(entry.id);
        expect(entry.title.trim().length).toBeGreaterThan(0);
        expect(entry.searchQuery.trim().length).toBeGreaterThan(0);
        expect(entry.releaseYear).toBeGreaterThanOrEqual(1970);
        expect(entry.releaseYear).toBeLessThanOrEqual(2030);
      }
    }
  });

  it('MCU 公開順（Phase 1〜）と時系列順の両方が存在し、ドラマ作品を多数含む', () => {
    const mcuRelease = PRESET_TIMELINES.find((t) => t.id === 'mcu-release-order');
    const mcuChrono = PRESET_TIMELINES.find((t) => t.id === 'mcu-timeline');
    expect(mcuRelease).toBeDefined();
    expect(mcuChrono).toBeDefined();
    expect(mcuRelease?.entries[0].id).toBe('im1');
    expect(mcuRelease?.entries[0].phase).toBe('Phase 1');
    expect(mcuRelease?.entries[0].releaseYear).toBe(2008);
    expect(mcuRelease?.progressGroupId).toBe(mcuChrono?.progressGroupId);

    const seriesCount = mcuRelease?.entries.filter((e) => e.type === 'series').length ?? 0;
    expect(seriesCount).toBeGreaterThanOrEqual(15);
  });

  it('X-MEN 時系列順と公開順の両方が存在し、映画とシリーズを含み進捗グループを共有する', () => {
    const xmenChrono = PRESET_TIMELINES.find((t) => t.id === 'xmen-timeline');
    const xmenRelease = PRESET_TIMELINES.find((t) => t.id === 'xmen-release-order');
    expect(xmenChrono).toBeDefined();
    expect(xmenRelease).toBeDefined();
    expect(xmenChrono?.progressGroupId).toBe(xmenRelease?.progressGroupId);
    expect(xmenChrono?.entries.some((e) => e.type === 'movie')).toBe(true);
    expect(xmenChrono?.entries.some((e) => e.type === 'series')).toBe(true);
  });

  it('エージェント・オブ・シールドとMCU主要4映画・カーターの連動順序が正しい', () => {
    const aosMcu = PRESET_TIMELINES.find((t) => t.id === 'aos-mcu-timeline');
    const mcuChrono = PRESET_TIMELINES.find((t) => t.id === 'mcu-timeline');
    const mcuRelease = PRESET_TIMELINES.find((t) => t.id === 'mcu-release-order');
    expect(aosMcu).toBeDefined();
    expect(mcuChrono).toBeDefined();
    expect(mcuRelease).toBeDefined();
    expect(aosMcu?.progressGroupId).toBe('mcu-timeline');

    const indexOfId = (tl: typeof aosMcu, id: string) =>
      tl!.entries.findIndex((e) => e.id === id);

    // 主要4映画が正しい話数区分の間に配置されていること
    for (const tl of [aosMcu, mcuChrono, mcuRelease]) {
      expect(indexOfId(tl, 'aos-s1-2')).toBeGreaterThan(-1);
      expect(indexOfId(tl, 'aos-s1-2')).toBeLessThan(indexOfId(tl, 'cap2'));
      expect(indexOfId(tl, 'cap2')).toBeLessThan(indexOfId(tl, 'aos-s1-3'));

      expect(indexOfId(tl, 'aos-s2-2')).toBeLessThan(indexOfId(tl, 'av2'));
      expect(indexOfId(tl, 'av2')).toBeLessThan(indexOfId(tl, 'aos-s2-3'));

      expect(indexOfId(tl, 'aos-s3-2')).toBeLessThan(indexOfId(tl, 'cap3'));
      expect(indexOfId(tl, 'cap3')).toBeLessThan(indexOfId(tl, 'aos-s3-3'));

      expect(indexOfId(tl, 'aos-s5-1')).toBeLessThan(indexOfId(tl, 'av3'));
      expect(indexOfId(tl, 'av3')).toBeLessThan(indexOfId(tl, 'aos-s5-2'));
    }

    // aos-mcu-timeline でエージェント・カーターS1/S2が放送順の位置に配置されていること
    expect(indexOfId(aosMcu, 'aos-s2-1')).toBeLessThan(indexOfId(aosMcu, 'ac-s1'));
    expect(indexOfId(aosMcu, 'ac-s1')).toBeLessThan(indexOfId(aosMcu, 'aos-s2-2'));
    expect(indexOfId(aosMcu, 'aos-s3-1')).toBeLessThan(indexOfId(aosMcu, 'ac-s2'));
    expect(indexOfId(aosMcu, 'ac-s2')).toBeLessThan(indexOfId(aosMcu, 'aos-s3-2'));
  });
});

describe('watchlistRemover ヘルパー', () => {
  it('URL ハッシュから requestId を正しく抽出する', () => {
    expect(parseRemoveWatchlistRequestId('#dplus-remove-watchlist=wlrm_123_abc')).toBe(
      'wlrm_123_abc'
    );
    expect(
      parseRemoveWatchlistRequestId('#foo=1&dplus-remove-watchlist=req%20id&bar=2')
    ).toBe('req id');
    expect(parseRemoveWatchlistRequestId('#dplus-t=120')).toBeNull();
    expect(parseRemoveWatchlistRequestId('')).toBeNull();
  });

  it('日本語・英語のお気に入り解除ボタンを remove と判定する', () => {
    expect(
      classifyWatchlistButton({
        testId: '',
        ariaLabel: 'お気に入りから削除',
        text: '',
        ariaPressed: null,
        hasCheckIcon: false,
      })
    ).toBe('remove');
    expect(
      classifyWatchlistButton({
        testId: 'watchlist-remove-button',
        ariaLabel: 'Remove from Watchlist',
        text: '',
        ariaPressed: null,
        hasCheckIcon: false,
      })
    ).toBe('remove');
    expect(
      classifyWatchlistButton({
        testId: '',
        ariaLabel: 'マイリストから削除',
        text: '',
        ariaPressed: null,
        hasCheckIcon: false,
      })
    ).toBe('remove');
  });

  it('watchlist 系ボタンで aria-pressed=true またはチェックアイコン付きなら remove と判定する', () => {
    expect(
      classifyWatchlistButton({
        testId: 'watchlist-btn',
        ariaLabel: 'お気に入り',
        text: '',
        ariaPressed: 'true',
        hasCheckIcon: false,
      })
    ).toBe('remove');
    expect(
      classifyWatchlistButton({
        testId: 'watchlist-toggle',
        ariaLabel: 'Watchlist',
        text: '',
        ariaPressed: null,
        hasCheckIcon: true,
      })
    ).toBe('remove');
  });

  it('お気に入り追加ボタンを add と判定し、無関係ボタンを unknown と判定する', () => {
    expect(
      classifyWatchlistButton({
        testId: 'add-to-watchlist',
        ariaLabel: 'お気に入りに追加',
        text: '',
        ariaPressed: 'false',
        hasCheckIcon: false,
      })
    ).toBe('add');
    expect(
      classifyWatchlistButton({
        testId: '',
        ariaLabel: 'Add to Watchlist',
        text: 'Watchlist',
        ariaPressed: null,
        hasCheckIcon: false,
      })
    ).toBe('add');
    expect(
      classifyWatchlistButton({
        testId: 'play-button',
        ariaLabel: '再生',
        text: '再生',
        ariaPressed: null,
        hasCheckIcon: false,
      })
    ).toBe('unknown');
  });
});

describe('searchHelper ヘルパー', () => {
  it('URL ハッシュから検索クエリを正しく抽出・デコードする', () => {
    expect(
      parseSearchQueryFromHash(`#dplus-q=${encodeURIComponent('キャプテン・アメリカ')}`)
    ).toBe('キャプテン・アメリカ');
    expect(
      parseSearchQueryFromHash(`#foo=1&dplus-q=${encodeURIComponent('アイアンマン')}&bar=2`)
    ).toBe('アイアンマン');
    expect(parseSearchQueryFromHash('#dplus-t=120')).toBeNull();
    expect(parseSearchQueryFromHash('')).toBeNull();
  });
});
