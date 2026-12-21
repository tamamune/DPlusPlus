import type { AspectRatioMode } from '../../shared/types';

const SCALE_MAP: Record<AspectRatioMode, number> = {
  normal: 1.0,
  ultrawide: 1.335, // 21:9 シネスコ黒帯フィット
  zoom: 1.5, // さらに拡大フィット
};

const LABEL_MAP: Record<AspectRatioMode, string> = {
  normal: '標準 (16:9)',
  ultrawide: 'ワイド (21:9 フィット)',
  zoom: '拡大 (1.5x)',
};

const ORDER: AspectRatioMode[] = ['normal', 'ultrawide', 'zoom'];

export function getNextAspectRatio(current: AspectRatioMode): AspectRatioMode {
  const idx = ORDER.indexOf(current);
  return ORDER[(idx + 1) % ORDER.length];
}

export function getAspectRatioLabel(mode: AspectRatioMode): string {
  return LABEL_MAP[mode];
}

/**
 * video 要素へアスペクト比拡大フィット（transform: scale）を適用する
 */
export function applyAspectRatio(video: HTMLVideoElement | null, mode: AspectRatioMode): void {
  if (!video) return;
  const scale = SCALE_MAP[mode] ?? 1.0;
  if (scale === 1.0) {
    video.style.transform = '';
    video.style.transformOrigin = '';
  } else {
    video.style.transformOrigin = 'center center';
    video.style.transform = `scale(${scale})`;
  }
}
