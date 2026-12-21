/**
 * 映画向けナイトモード（音量均一化）
 *
 * 【DRM (Widevine) 干渉回避設計】
 * 保護された動画要素へ createMediaElementSource() を適用すると
 * ブラウザ仕様により音声がミュートになるケースがあるため、
 * ユーザーがナイトモードを明示的に ON にするまで AudioContext / Source を一切生成しない。
 * OFF に戻した場合は Dry パスへ切り替えて即座にバイパスする。
 */
export class NightModeAudioController {
  private audioContext: AudioContext | null = null;
  private connectedVideo: HTMLVideoElement | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private compressorNode: DynamicsCompressorNode | null = null;
  private wetGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private enabled = false;

  public apply(
    video: HTMLVideoElement | null,
    enabled: boolean
  ): { ok: boolean; message?: string } {
    this.enabled = enabled;

    // 一度も ON にしておらず OFF の場合は何も触らない（DRM安全性最優先）
    if (!enabled && !this.audioContext) {
      return { ok: true };
    }

    if (!video) {
      return { ok: false, message: '動画要素が見つかりません' };
    }

    try {
      if (enabled) {
        if (!this.audioContext || this.connectedVideo !== video) {
          this.disconnect();
          this.connect(video);
        }
        if (this.audioContext?.state === 'suspended') {
          void this.audioContext.resume();
        }
        if (this.wetGain && this.dryGain && this.audioContext) {
          const now = this.audioContext.currentTime;
          this.wetGain.gain.setTargetAtTime(1.0, now, 0.05);
          this.dryGain.gain.setTargetAtTime(0.0, now, 0.05);
        }
        return {
          ok: true,
          message: 'ナイトモード ON（DRM環境で無音になる場合はOFFに戻してください）',
        };
      }

      // OFF 時: Dry パスへバイパス
      if (this.wetGain && this.dryGain && this.audioContext) {
        const now = this.audioContext.currentTime;
        this.wetGain.gain.setTargetAtTime(0.0, now, 0.05);
        this.dryGain.gain.setTargetAtTime(1.0, now, 0.05);
      }
      return { ok: true, message: 'ナイトモード OFF（バイパス）' };
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err);
      return { ok: false, message: `ナイトモード切替エラー: ${text}` };
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private connect(video: HTMLVideoElement): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('このブラウザは Web Audio API に対応していません');
    }

    const ctx = new AudioCtx();
    const source = ctx.createMediaElementSource(video);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -24;
    compressor.knee.value = 30;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.25;

    const wetGain = ctx.createGain();
    const dryGain = ctx.createGain();
    wetGain.gain.value = 0;
    dryGain.gain.value = 1;

    // Wet (コンプレッサー経由) パス
    source.connect(compressor);
    compressor.connect(wetGain);
    wetGain.connect(ctx.destination);

    // Dry (バイパス) パス
    source.connect(dryGain);
    dryGain.connect(ctx.destination);

    this.audioContext = ctx;
    this.connectedVideo = video;
    this.sourceNode = source;
    this.compressorNode = compressor;
    this.wetGain = wetGain;
    this.dryGain = dryGain;
  }

  public disconnect(): void {
    try {
      this.sourceNode?.disconnect();
      this.compressorNode?.disconnect();
      this.wetGain?.disconnect();
      this.dryGain?.disconnect();
      if (this.audioContext) {
        void this.audioContext.close();
      }
    } catch {
      // 破棄時エラーは無視
    }
    this.audioContext = null;
    this.connectedVideo = null;
    this.sourceNode = null;
    this.compressorNode = null;
    this.wetGain = null;
    this.dryGain = null;
  }
}
