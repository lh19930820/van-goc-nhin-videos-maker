import { AnimationActionId } from './storyboard-schemas.js';
import { AnimationClip, AnimationClipSchema } from './rig-schemas.js';

const CLIPS: Record<AnimationActionId, AnimationClip> = {
  idle_breathing: AnimationClipSchema.parse({
    clipId: 'clip-idle-breathing',
    clipVersion: '1.0.0',
    actionId: 'idle_breathing',
    durationSeconds: 2.0,
    loop: true,
    keyframes: [
      { timeSeconds: 0, easing: 'easeInOut', transforms: { torso: { dx: 0, dy: 0, angleDeg: 0 }, leftArm: { dx: 0, dy: 0, angleDeg: 18 }, rightArm: { dx: 0, dy: 0, angleDeg: -18 } } },
      { timeSeconds: 1.0, easing: 'easeInOut', transforms: { torso: { dx: 0, dy: -4, angleDeg: 0 }, leftArm: { dx: 0, dy: 0, angleDeg: 22 }, rightArm: { dx: 0, dy: 0, angleDeg: -22 } } },
      { timeSeconds: 2.0, easing: 'easeInOut', transforms: { torso: { dx: 0, dy: 0, angleDeg: 0 }, leftArm: { dx: 0, dy: 0, angleDeg: 18 }, rightArm: { dx: 0, dy: 0, angleDeg: -18 } } }
    ]
  }),
  walking: AnimationClipSchema.parse({
    clipId: 'clip-walking',
    clipVersion: '1.0.0',
    actionId: 'walking',
    durationSeconds: 1.0,
    loop: true,
    keyframes: [
      { timeSeconds: 0, easing: 'linear', transforms: { leftLeg: { dx: 0, dy: 0, angleDeg: 22 }, rightLeg: { dx: 0, dy: 0, angleDeg: -22 }, leftArm: { dx: 0, dy: 0, angleDeg: -18 }, rightArm: { dx: 0, dy: 0, angleDeg: 18 } } },
      { timeSeconds: 0.5, easing: 'linear', transforms: { leftLeg: { dx: 0, dy: 0, angleDeg: -22 }, rightLeg: { dx: 0, dy: 0, angleDeg: 22 }, leftArm: { dx: 0, dy: 0, angleDeg: 18 }, rightArm: { dx: 0, dy: 0, angleDeg: -18 } } },
      { timeSeconds: 1.0, easing: 'linear', transforms: { leftLeg: { dx: 0, dy: 0, angleDeg: 22 }, rightLeg: { dx: 0, dy: 0, angleDeg: -22 }, leftArm: { dx: 0, dy: 0, angleDeg: -18 }, rightArm: { dx: 0, dy: 0, angleDeg: 18 } } }
    ]
  }),
  running: AnimationClipSchema.parse({
    clipId: 'clip-running',
    clipVersion: '1.0.0',
    actionId: 'running',
    durationSeconds: 0.6,
    loop: true,
    keyframes: [
      { timeSeconds: 0, easing: 'linear', transforms: { torso: { dx: 0, dy: -4, angleDeg: 12 }, leftLeg: { dx: 0, dy: 0, angleDeg: 40 }, rightLeg: { dx: 0, dy: 0, angleDeg: -35 }, leftArm: { dx: 0, dy: 0, angleDeg: -40 }, rightArm: { dx: 0, dy: 0, angleDeg: 40 } } },
      { timeSeconds: 0.3, easing: 'linear', transforms: { torso: { dx: 0, dy: -10, angleDeg: 14 }, leftLeg: { dx: 0, dy: 0, angleDeg: -35 }, rightLeg: { dx: 0, dy: 0, angleDeg: 40 }, leftArm: { dx: 0, dy: 0, angleDeg: 40 }, rightArm: { dx: 0, dy: 0, angleDeg: -40 } } },
      { timeSeconds: 0.6, easing: 'linear', transforms: { torso: { dx: 0, dy: -4, angleDeg: 12 }, leftLeg: { dx: 0, dy: 0, angleDeg: 40 }, rightLeg: { dx: 0, dy: 0, angleDeg: -35 }, leftArm: { dx: 0, dy: 0, angleDeg: -40 }, rightArm: { dx: 0, dy: 0, angleDeg: 40 } } }
    ]
  }),
  sitting: AnimationClipSchema.parse({
    clipId: 'clip-sitting',
    clipVersion: '1.0.0',
    actionId: 'sitting',
    durationSeconds: 1.0,
    loop: false,
    keyframes: [
      { timeSeconds: 0, easing: 'easeInOut', transforms: { root: { dx: 0, dy: 0, angleDeg: 0 }, leftLeg: { dx: 0, dy: 0, angleDeg: 10 }, rightLeg: { dx: 0, dy: 0, angleDeg: -10 } } },
      { timeSeconds: 1.0, easing: 'easeInOut', transforms: { root: { dx: 0, dy: 35, angleDeg: 0 }, leftLeg: { dx: 0, dy: 0, angleDeg: 75 }, rightLeg: { dx: 0, dy: 0, angleDeg: 65 } } }
    ]
  }),
  pointing: AnimationClipSchema.parse({
    clipId: 'clip-pointing',
    clipVersion: '1.0.0',
    actionId: 'pointing',
    durationSeconds: 0.8,
    loop: false,
    keyframes: [
      { timeSeconds: 0, easing: 'easeOut', transforms: { rightArm: { dx: 0, dy: 0, angleDeg: -18 }, head: { dx: 0, dy: 0, angleDeg: 0 } } },
      { timeSeconds: 0.8, easing: 'easeOut', transforms: { rightArm: { dx: 0, dy: 0, angleDeg: -85 }, head: { dx: 0, dy: 0, angleDeg: 6 } } }
    ]
  }),
  head_nod: AnimationClipSchema.parse({
    clipId: 'clip-head-nod',
    clipVersion: '1.0.0',
    actionId: 'head_nod',
    durationSeconds: 0.8,
    loop: true,
    keyframes: [
      { timeSeconds: 0, easing: 'easeInOut', transforms: { head: { dx: 0, dy: 0, angleDeg: 0 } } },
      { timeSeconds: 0.4, easing: 'easeInOut', transforms: { head: { dx: 0, dy: 10, angleDeg: 12 } } },
      { timeSeconds: 0.8, easing: 'easeInOut', transforms: { head: { dx: 0, dy: 0, angleDeg: 0 } } }
    ]
  }),
  head_turn: AnimationClipSchema.parse({
    clipId: 'clip-head-turn',
    clipVersion: '1.0.0',
    actionId: 'head_turn',
    durationSeconds: 1.0,
    loop: false,
    keyframes: [
      { timeSeconds: 0, easing: 'easeInOut', transforms: { head: { dx: 0, dy: 0, angleDeg: 0 } } },
      { timeSeconds: 1.0, easing: 'easeInOut', transforms: { head: { dx: 12, dy: 0, angleDeg: 8 } } }
    ]
  }),
  bowing: AnimationClipSchema.parse({
    clipId: 'clip-bowing',
    clipVersion: '1.0.0',
    actionId: 'bowing',
    durationSeconds: 1.5,
    loop: false,
    keyframes: [
      { timeSeconds: 0, easing: 'easeInOut', transforms: { torso: { dx: 0, dy: 0, angleDeg: 0 }, head: { dx: 0, dy: 0, angleDeg: 0 } } },
      { timeSeconds: 1.5, easing: 'easeInOut', transforms: { torso: { dx: 0, dy: 8, angleDeg: 18 }, head: { dx: 8, dy: 16, angleDeg: 22 } } }
    ]
  }),
  thinking: AnimationClipSchema.parse({
    clipId: 'clip-thinking',
    clipVersion: '1.0.0',
    actionId: 'thinking',
    durationSeconds: 1.2,
    loop: false,
    keyframes: [
      { timeSeconds: 0, easing: 'easeOut', transforms: { head: { dx: 0, dy: 0, angleDeg: 0 }, rightArm: { dx: 0, dy: 0, angleDeg: -18 } } },
      { timeSeconds: 1.2, easing: 'easeOut', transforms: { head: { dx: -4, dy: 4, angleDeg: -10 }, rightArm: { dx: 0, dy: 0, angleDeg: -130 } } }
    ]
  }),
  disappointed: AnimationClipSchema.parse({
    clipId: 'clip-disappointed',
    clipVersion: '1.0.0',
    actionId: 'disappointed',
    durationSeconds: 1.4,
    loop: false,
    keyframes: [
      { timeSeconds: 0, easing: 'easeInOut', transforms: { torso: { dx: 0, dy: 0, angleDeg: 0 }, head: { dx: 0, dy: 0, angleDeg: 0 }, leftArm: { dx: 0, dy: 0, angleDeg: 18 }, rightArm: { dx: 0, dy: 0, angleDeg: -18 } } },
      { timeSeconds: 1.4, easing: 'easeInOut', transforms: { torso: { dx: 0, dy: 10, angleDeg: 12 }, head: { dx: 6, dy: 16, angleDeg: 18 }, leftArm: { dx: 0, dy: 0, angleDeg: 8 }, rightArm: { dx: 0, dy: 0, angleDeg: -8 } } }
    ]
  })
};

export function getAnimationClip(actionId: AnimationActionId): AnimationClip {
  return CLIPS[actionId];
}
