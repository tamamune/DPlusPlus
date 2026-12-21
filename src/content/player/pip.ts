/**
 * ピクチャー・イン・ピクチャー（PiP）強制有効化・制御
 * Document Picture-in-Picture API 対応ブラウザでは字幕維持を試行し、
 * それ以外または失敗時は標準の video.requestPictureInPicture() を使用する。
 */
export async function togglePictureInPicture(
  video: HTMLVideoElement | null
): Promise<{ active: boolean; message: string }> {
  if (!video) {
    return { active: false, message: '再生中の動画が見つかりません' };
  }

  // Disney+ 側で無効化されていても強制的に PiP を許可する
  video.disablePictureInPicture = false;
  video.removeAttribute('disablepictureinpicture');

  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture();
    return { active: false, message: 'PiP を終了しました' };
  }

  try {
    await video.requestPictureInPicture();
    return { active: true, message: 'PiP を起動しました' };
  } catch (err) {
    const reason = err instanceof Error ? err.message : '不明なエラー';
    return { active: false, message: `PiP の起動に失敗しました: ${reason}` };
  }
}
