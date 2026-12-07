import * as THREE from 'three';

/** Under-damped spring for cartoon bump pop-in, wobble, and recoil settle. */
export class Spring {
  position: number;
  velocity = 0;
  target: number;

  constructor(
    public stiffness = 160,
    public damping = 12,
    initial = 0,
  ) {
    this.position = initial;
    this.target = initial;
  }

  impulse(vel: number): void {
    this.velocity += vel;
  }

  update(dt: number): number {
    const step = Math.min(dt, 0.05);
    const force = -this.stiffness * (this.position - this.target);
    const damp = -this.damping * this.velocity;
    this.velocity += (force + damp) * step;
    this.position += this.velocity * step;
    return this.position;
  }
}

/** Critically-damped smooth follow for camera look-around and pose blending. */
export function smoothDamp(
  current: number,
  target: number,
  state: { velocity: number },
  smoothTime: number,
  dt: number,
): number {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (state.velocity + omega * change) * dt;
  state.velocity = (state.velocity - omega * temp) * exp;
  return target + (change + temp) * exp;
}

/** Shortest-path angle interpolation in radians. */
export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * THREE.MathUtils.clamp(t, 0, 1);
}
