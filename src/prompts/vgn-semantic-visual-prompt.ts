import { ScriptContent } from '../domain/script-schemas.js';

export const VGN_SEMANTIC_VISUAL_PROMPT_VERSION = 'vgn-semantic-visual-v1';

/**
 * Step 2 of the Visual Storytelling Pipeline:
 * Analyzes script segments for underlying meaning, emotional tone, and visual metaphors
 * BEFORE visual scene planning or image prompt generation.
 */
export function buildVgnSemanticVisualPrompt(input: { script: ScriptContent }): string {
  const { script } = input;
  const segmentsText = script.segments
    .map((s) => `[${s.segmentIndex}] (${s.purpose}, ${s.estimatedDurationSeconds}s): ${s.text}`)
    .join('\n');

  return [
    `You are a Semantic Visual Storytelling Analyst for "Vạn Góc Nhìn" short-form Vietnamese story Reels.`,
    `Your ONLY job in this step is to extract the visual meaning, emotional state, and concrete visual metaphor for each script segment.`,
    `Do NOT translate words literally or rely on generic keyword illustrations (e.g., do not default to "person looking sad" or "crowd").`,
    ``,
    `For each segment, determine:`,
    `- coreMeaning: What is the true subtext or human insight behind these words? (concise English)`,
    `- emotionalTone: What specific emotional atmosphere should the viewer feel? (e.g., quiet longing, tense restraint, warm relief)`,
    `- visualMetaphor: A concrete symbolic object, lighting contrast, spatial framing, or lived-in human gesture that conveys this meaning visually (e.g., "an untouched bowl of warm soup beside an empty chair", "a reflection blurred by rain on glass"). If direct human action is stronger than an object metaphor, describe that concrete action.`,
    `- suggestedShotFocus: Choose one of "character_action", "symbolic_object", or "environment_mood".`,
    ``,
    `Script (${script.title} — Topic: ${script.topic}):`,
    segmentsText,
    ``,
    `Return ONLY valid JSON (no markdown) matching:`,
    `{`,
    `  "segments": [`,
    `    {`,
    `      "segmentIndex": 0,`,
    `      "coreMeaning": "concise English subtext",`,
    `      "emotionalTone": "specific emotional atmosphere",`,
    `      "visualMetaphor": "concrete visual metaphor or lived-in action",`,
    `      "suggestedShotFocus": "character_action"`,
    `    }`,
    `  ]`,
    `}`,
  ].join('\n');
}
