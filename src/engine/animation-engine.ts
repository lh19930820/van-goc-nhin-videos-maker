import {
  AnimationClip,
  AnimationClipSchema,
  EasingType,
  PartTransform,
  PoseKeyframe,
  RigDefinition,
  RigDefinitionSchema,
} from '../domain/rig-schemas.js';

export interface EvaluatedPose {
  timeSeconds: number;
  parts: Record<string, PartTransform>;
}

export interface EvaluatedFrame {
  frameIndex: number;
  timeSeconds: number;
  parts: Record<string, PartTransform>;
}

const IDENTITY_TRANSFORM: PartTransform = {
  dx: 0,
  dy: 0,
  angleDeg: 0,
};

/**
 * Applies an easing curve to a normalized progress value t in [0, 1].
 */
export function applyEasing(t: number, easing: EasingType): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return clamped;
    case 'easeIn':
      return clamped * clamped;
    case 'easeOut':
      return 1 - (1 - clamped) * (1 - clamped);
    case 'easeInOut':
      return clamped < 0.5
        ? 2 * clamped * clamped
        : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpTransform(a: PartTransform, b: PartTransform, t: number): PartTransform {
  return {
    dx: lerp(a.dx, b.dx, t),
    dy: lerp(a.dy, b.dy, t),
    angleDeg: lerp(a.angleDeg, b.angleDeg, t),
  };
}

/**
 * Evaluates a clip at a given time in seconds, returning local transforms for all parts.
 */
export function evaluateClipAtTime(
  rig: RigDefinition,
  clip: AnimationClip,
  timeSeconds: number,
): EvaluatedPose {
  const keyframes = clip.keyframes;
  const clampedTime = Math.max(0, Math.min(clip.durationSeconds, timeSeconds));

  let prevKf: PoseKeyframe = keyframes[0]!;
  let nextKf: PoseKeyframe = keyframes[keyframes.length - 1]!;

  for (let i = 0; i < keyframes.length - 1; i++) {
    const curr = keyframes[i]!;
    const next = keyframes[i + 1]!;
    if (clampedTime >= curr.timeSeconds && clampedTime <= next.timeSeconds) {
      prevKf = curr;
      nextKf = next;
      break;
    }
  }

  const span = nextKf.timeSeconds - prevKf.timeSeconds;
  const rawT = span > 0 ? (clampedTime - prevKf.timeSeconds) / span : 0;
  const easedT = applyEasing(rawT, prevKf.easing);

  const parts: Record<string, PartTransform> = {};
  for (const part of rig.parts) {
    const prevPose = prevKf.transforms[part.id] ?? IDENTITY_TRANSFORM;
    const nextPose = nextKf.transforms[part.id] ?? IDENTITY_TRANSFORM;
    parts[part.id] = lerpTransform(prevPose, nextPose, easedT);
  }

  return {
    timeSeconds: clampedTime,
    parts,
  };
}

/**
 * Evaluates keyframed 2D rig animations at a fixed frame rate (default 30fps).
 */
export class AnimationEngine {
  private rig: RigDefinition | null = null;
  private clip: AnimationClip | null = null;

  loadRig(rig: RigDefinition): void {
    this.rig = RigDefinitionSchema.parse(rig);
  }

  loadClip(clip: AnimationClip): void {
    this.clip = AnimationClipSchema.parse(clip);
  }

  getRig(): RigDefinition {
    if (!this.rig) {
      throw new Error('AnimationEngine: Rig not loaded');
    }
    return this.rig;
  }

  getClip(): AnimationClip {
    if (!this.clip) {
      throw new Error('AnimationEngine: Clip not loaded');
    }
    return this.clip;
  }

  /**
   * Evaluates all frames for the loaded clip over `durationSeconds` (defaults to clip.durationSeconds).
   * If `durationSeconds` > `clip.durationSeconds` and `clip.loop` is true, time wraps modulo `clip.durationSeconds`.
   * Otherwise time clamps to `clip.durationSeconds`.
   */
  evaluateFrames(fps = 30, durationSeconds?: number): EvaluatedFrame[] {
    const rig = this.getRig();
    const clip = this.getClip();
    if (fps <= 0) {
      throw new Error('AnimationEngine: fps must be positive');
    }

    const targetDuration = durationSeconds ?? clip.durationSeconds;
    const totalFrames = Math.max(1, Math.round(targetDuration * fps));
    const frames: EvaluatedFrame[] = [];

    for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
      const rawTime = frameIndex / fps;
      const evalTime =
        clip.loop && clip.durationSeconds > 0
          ? rawTime % clip.durationSeconds
          : Math.min(rawTime, clip.durationSeconds);
      const pose = evaluateClipAtTime(rig, clip, evalTime);
      frames.push({
        frameIndex,
        timeSeconds: rawTime,
        parts: pose.parts,
      });
    }

    return frames;
  }
}
