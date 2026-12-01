import * as THREE from 'three';

/**
 * Low-pass exponential smoothing filter with dynamic alpha.
 */
class LowPassFilter {
  private initialized = false;
  private y = 0;
  private s = 0;

  filter(value: number, alpha: number): number {
    if (!this.initialized) {
      this.s = value;
      this.initialized = true;
    } else {
      this.s = alpha * value + (1 - alpha) * this.s;
    }
    this.y = value;
    return this.s;
  }

  lastRaw(): number {
    return this.y;
  }

  hasLast(): boolean {
    return this.initialized;
  }

  reset(): void {
    this.initialized = false;
    this.y = 0;
    this.s = 0;
  }
}

/**
 * 1 Euro Filter: adaptive cutoff filter delivering sub-millimeter hover
 * stability with near-zero lag during rapid hand motion.
 */
export class OneEuroFilter {
  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTimeSec = -1;

  constructor(
    private minCutoff = 1.5,
    private beta = 0.08,
    private dCutoff = 1.0
  ) {}

  setParams(minCutoff: number, beta: number, dCutoff = 1.0): void {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastTimeSec = -1;
  }

  private alpha(cutoff: number, dt: number): number {
    const tau = 1.0 / (2.0 * Math.PI * Math.max(cutoff, 0.0001));
    return 1.0 / (1.0 + tau / Math.max(dt, 0.0001));
  }

  filter(value: number, timestampSec: number): number {
    if (this.lastTimeSec < 0) {
      this.lastTimeSec = timestampSec;
      return this.xFilter.filter(value, 1.0);
    }
    const dt = Math.max(timestampSec - this.lastTimeSec, 1 / 240);
    this.lastTimeSec = timestampSec;

    const prevRaw = this.xFilter.hasLast() ? this.xFilter.lastRaw() : value;
    const dValue = (value - prevRaw) / dt;
    const edValue = this.dxFilter.filter(dValue, this.alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edValue);
    return this.xFilter.filter(value, this.alpha(cutoff, dt));
  }
}

/**
 * Zero-allocation 3D One-Euro filter writing directly into a target Vector3.
 */
export class OneEuroFilter3D {
  private readonly fx: OneEuroFilter;
  private readonly fy: OneEuroFilter;
  private readonly fz: OneEuroFilter;

  constructor(minCutoff = 1.6, beta = 0.1, dCutoff = 1.0) {
    this.fx = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fy = new OneEuroFilter(minCutoff, beta, dCutoff);
    this.fz = new OneEuroFilter(minCutoff, beta, dCutoff);
  }

  setParams(minCutoff: number, beta: number): void {
    this.fx.setParams(minCutoff, beta);
    this.fy.setParams(minCutoff, beta);
    this.fz.setParams(minCutoff, beta);
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
    this.fz.reset();
  }

  filterInto(
    x: number,
    y: number,
    z: number,
    timestampSec: number,
    out: THREE.Vector3
  ): THREE.Vector3 {
    out.set(
      this.fx.filter(x, timestampSec),
      this.fy.filter(y, timestampSec),
      this.fz.filter(z, timestampSec)
    );
    return out;
  }
}
