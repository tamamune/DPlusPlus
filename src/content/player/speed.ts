import { clampPlaybackRate } from '../../shared/settings';

/**
 * video.playbackRate を制御するコントローラー
 */
export class SpeedController {
  private video: HTMLVideoElement | null = null;
  private currentRate = 1.0;
  private boundReapply = () => this.apply();

  public setVideo(video: HTMLVideoElement | null): void {
    if (this.video) {
      this.video.removeEventListener('loadedmetadata', this.boundReapply);
      this.video.removeEventListener('play', this.boundReapply);
      this.video.removeEventListener('ratechange', this.onRateChange);
    }
    this.video = video;
    if (this.video) {
      this.video.addEventListener('loadedmetadata', this.boundReapply);
      this.video.addEventListener('play', this.boundReapply);
      this.video.addEventListener('ratechange', this.onRateChange);
      this.apply();
    }
  }

  public setRate(rate: number): number {
    this.currentRate = clampPlaybackRate(rate);
    this.apply();
    return this.currentRate;
  }

  public getRate(): number {
    return this.currentRate;
  }

  public step(delta: number): number {
    return this.setRate(this.currentRate + delta);
  }

  public reset(): number {
    return this.setRate(1.0);
  }

  private apply(): void {
    if (!this.video) return;
    if (Math.abs(this.video.playbackRate - this.currentRate) > 0.001) {
      this.video.playbackRate = this.currentRate;
    }
  }

  /**
   * Disney+ 側で速度がリセットされた場合に設定速度を維持する
   */
  private onRateChange = (): void => {
    if (!this.video) return;
    if (Math.abs(this.video.playbackRate - this.currentRate) > 0.001) {
      this.video.playbackRate = this.currentRate;
    }
  };
}
