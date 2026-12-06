# Character Restoration Report — Stickman Concept A

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Status:** Restored & Verified — Stopped for User Visual Approval  
**Mode:** Restore & Reuse Approved Character (No Redesign)

---

## 1. Original Approved Character Assets Found

The previously approved Stickman Concept A character exists in the repository at:
- **Master Reference Sheet**: `assets/characters/official/reference/official-character-reference.jpg`
- **Approved Pose Sprites**:
  - `assets/characters/official/poses/01-standing-front.png`
  - `assets/characters/official/poses/02-side-profile.png`
  - `assets/characters/official/poses/03-back-view.png`
  - `assets/characters/official/poses/04-walking.png`
  - `assets/characters/official/poses/05-sitting-thinking.png`
  - `assets/characters/official/poses/06-explaining.png`
- **Approved Expression Sprites**:
  - `assets/characters/official/expressions/01-face-closeup.png`
  - `assets/characters/official/expressions/02-happy.png`
  - `assets/characters/official/expressions/03-sad.png`
  - `assets/characters/official/expressions/04-surprised.png`
  - `assets/characters/official/expressions/05-angry.png`
- **Approved Animation Reference**:
  - `assets/experiments/animation-test/scene-01-animation-test.mp4`

## 2. Root Cause of Mismatch

- In Phase 7C.2, `AnimationRenderer` (`src/engine/animation-renderer.ts`) **procedurally redrew** a stickman from scratch using raw pixel-buffer primitives (`drawFilledCircle`, `drawCapsuleLine`, `drawQuadraticBezierStroke`) instead of using the approved PNG assets in `assets/characters/official/poses/` and `expressions/`.
- Procedural pixel-buffer primitives cannot reproduce the exact hand-crafted ink line weight, organic limb curvature, mitten silhouette, semi-circle feet, and facial expression of the approved character.

## 3. Limitation & Compatible Restoration Proposal

- **Limitation**: A pure procedural vector/pixel Rig (`AnimationRenderer.renderFrameRgba`) will always approximate rather than match `official-character-reference.jpg` and `01-standing-front.png`.
- **Compatible Restoration Method**:
  1. Replace procedural character drawing in `AnimationRenderer` with **Sprite-Based Pose Compositing** using the exact approved PNGs in `assets/characters/official/poses/` and `assets/characters/official/expressions/` (mapped from `AnimationActionIdSchema`: `idle_breathing` -> `01-standing-front.png`, `walking` -> `04-walking.png`, `thinking` -> `05-sitting-thinking.png`, `disappointed` -> `03-sad.png`, `pointing` -> `06-explaining.png`, etc.).
  2. Apply subtle, non-distorting 2D motion (breathing scale/bob, horizontal walk translation, pose crossfades) via FFmpeg without altering the character's face, hands, feet, or proportions.
  3. For complex motion scenes (`AI_I2V`), continue using `01-standing-front.png` / `scene-01.jpg` as the image-to-video seed (matching `scene-01-animation-test.mp4`).

## 4. Restoration Implementation & Verification

- Refactored `src/engine/animation-renderer.ts` to composite the exact approved PNGs via FFmpeg (`scale=...:flags=lanczos` + subtle non-distorting breathing/walk translation), removing all procedural character-drawing primitives.
- Added `getApprovedSpritePath(actionId)` with strict mapping (`idle_breathing`, `walking`, `sitting`, `thinking`, `disappointed`, `pointing`) and explicit `UnsupportedActionSpriteError` for unmapped actions.
- Updated `src/services/rig-animation-service.ts` to pass `actionId: clip.actionId` to `AnimationRenderer`.
- Verified:
  - `npm.cmd run build` (`tsc --noEmit`): **0 errors**
  - `npm.cmd test -- tests/phase7c2.test.ts tests/character-consistency.test.ts`: **14/14 passed**
  - Rendered previews in `assets/experiments/rig-poc/comparison/`: `corrected-idle.gif`, `corrected-walking.mp4`, `corrected-thinking.gif`, `corrected-disappointed.gif`.

## 5. Next Step (Awaiting User Visual Approval)

Stopped per instructions. Please visually inspect the restored previews and confirm before proceeding to Phase 7C.3.
