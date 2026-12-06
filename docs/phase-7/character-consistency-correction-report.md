# Character Consistency Correction Report — Stickman Concept A

**Project:** Vạn Góc Nhìn AI Reels Factory  
**Priority:** CRITICAL  
**Official Reference:** `assets/characters/official/reference/official-character-reference.jpg`  
**Status:** Corrected & Verified (Stopped for User Review)

---

## 1. Root Cause

The visual mismatch between the rendered 2D Rig character and `official-character-reference.jpg` originated in `src/engine/animation-renderer.ts`:
1. **Ignored Pivot Offsets (`pivotX`, `pivotY`)**: `resolveWorldTransforms()` in `AnimationRenderer` did not apply `part.pivotX` and `part.pivotY` when computing child world transforms, causing `head`, `leftArm`, and `rightArm` to pivot from `(0, 0)` (the hip) instead of the neck/shoulder.
2. **Missing Mitten Hands**: `AnimationRenderer` drew plain straight stick lines for arms without the white-filled, black-outlined mitten hands shown in `official-character-reference.jpg`.
3. **Missing Flat Semi-Circle Feet**: `AnimationRenderer` drew plain straight stick lines for legs without the white-filled, black-outlined flat semi-circle feet shown in `official-character-reference.jpg`.
4. **Incomplete Facial Features**: `AnimationRenderer` drew only two dot eyes with no eyebrows and no mouth, whereas `official-character-reference.jpg` uses expressive eyebrows and mouths (smile, thinking, disappointed, talking).
5. **Background Mismatch**: `AnimationRenderer` defaulted to `#FAF6F0` instead of the approved dark charcoal `#1F1F1F` with subtle warm amber center glow (`OFFICIAL_CONCEPT_A_PROFILE`).

## 2. Evidence

- Visual inspection of `assets/characters/official/reference/official-character-reference.jpg` confirmed:
  - Large round white-filled head with bold black outline (`headRadius: 56`, `strokeWidth: 7`).
  - Distinct mitten hands on every pose.
  - Distinct flat semi-circle feet on every pose.
  - Expressive eyebrows + mouth + solid dot eyes.
- Code inspection of `src/engine/animation-renderer.ts` confirmed `combineTransform()` previously omitted `part.pivotX` and `part.pivotY`, and `renderFrameRgba()` had no hand, foot, eyebrow, or mouth drawing routines.

## 3. Current Rig vs Official Reference

| Feature | Before (Old `AnimationRenderer`) | Official Reference (`official-character-reference.jpg`) | After (Corrected `AnimationRenderer`) |
| :--- | :--- | :--- | :--- |
| **Pivot Hierarchy** | `pivotX`/`pivotY` ignored (arms/head at hip) | Neck & shoulders at top of torso (`pivotY: -95`) | `pivotX`/`pivotY` applied in `combineTransform()` |
| **Hands** | None (bare stick ends) | White-filled, black-outlined mitten hands | `drawMittenHand()` at arm tips |
| **Feet** | None (bare stick ends) | White-filled, black-outlined flat semi-circle feet | `drawSemiCircleFoot()` at leg tips |
| **Face** | 2 dot eyes only | Dot eyes + expressive eyebrows + mouth | Eyes + `neutral` / `thinking` / `disappointed` / `talking` |
| **Background** | `#FAF6F0` off-white | Dark charcoal + subtle warm amber glow | `#1F1F1F` + warm amber center glow (or `light` for sheets) |

## 4. Corrected Geometry Specification

- **Rig ID**: `concept-a-rig` (`OFFICIAL_CONCEPT_A_PROFILE`: `concept-a-official-v1`)
- **Head**: Circle, `headRadius: 56`, white fill (`#FFFFFF`), black outline (`strokeWidth: 7`)
- **Torso**: `length: 105`, black ink (`#000000`), `strokeWidth: 7`
- **Arms**: `pivotY: -95`, `length: 85`, ending in `drawMittenHand` (`radius: 11 * scale`)
- **Legs**: `pivotY: 0`, `length: 110`, ending in `drawSemiCircleFoot` (`radius: 16 * scale`)

## 5. Files Changed

- `src/engine/animation-renderer.ts` — Fixed `combineTransform` to apply `pivotX`/`pivotY`, added `drawMittenHand`, `drawSemiCircleFoot`, eyebrows, mouth expressions, and dark charcoal + warm amber background.
- `tests/character-consistency.test.ts` — Added regression tests locking `CONCEPT_A_RIG_DEFINITION` geometry and generating visual comparison previews.

## 6. Animation Corrections

- All 10 clips in `src/domain/animation-clips.ts` now transform the properly pivoted `CONCEPT_A_RIG_DEFINITION` parts without distorting head radius, stroke width, or limb lengths.

## 7. Renderer Corrections

- `AnimationRenderer.renderFrameRgba()` now renders:
  - Proper hierarchical world transforms using `part.pivotX` and `part.pivotY`.
  - Mitten hands, flat semi-circle feet, eyebrows, and mouths.
  - Configurable `background: 'dark' | 'light'` and `expression: 'neutral' | 'thinking' | 'disappointed' | 'talking'`.

## 8. Regression Test Results

- `npm.cmd test -- tests/character-consistency.test.ts`: **3/3 passed**.

## 9. Before/After Visual Comparison

Generated in `assets/experiments/rig-poc/comparison/`:
- `assets/experiments/rig-poc/comparison/corrected-idle.gif` (dark background, neutral expression)
- `assets/experiments/rig-poc/comparison/corrected-walking.mp4` (dark background, walking cycle)
- `assets/experiments/rig-poc/comparison/corrected-thinking.gif` (light background, thinking expression)
- `assets/experiments/rig-poc/comparison/corrected-disappointed.gif` (light background, disappointed expression)

## 10. Remaining Limitations

- Visual continuity across a full 5-scene production Reel with real Imagen/Gemini generated backgrounds still requires human visual review.
- `talking` and `empathetic` remain proposed additions to `AnimationActionIdSchema` (not added to avoid mutating approved schemas).
