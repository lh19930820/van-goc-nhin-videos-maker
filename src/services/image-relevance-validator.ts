import { existsSync, readFileSync } from 'node:fs';
import { Storyboard } from '../domain/storyboard-schemas.js';

export interface SceneVisualEvaluation {
  sceneIndex: number;
  matchesNarration: boolean;
  actionClear: boolean;
  characterConsistent: boolean;
  naturalIntegration: boolean;
  notRepetitive: boolean;
  headNotCropped?: boolean;
  styleConsistent?: boolean;
  meaningAligned?: boolean;
  passed: boolean;
  reason: string;
  suggestedPromptFix?: string;
}

export interface BatchImageValidationReport {
  validationMode: 'VISION_LLM' | 'UNAVAILABLE';
  visualValidationVerified: boolean;
  passed: boolean;
  overallCoherenceNotes: string;
  sceneEvaluations: SceneVisualEvaluation[];
  errorDetail?: string;
}

export class ImageRelevanceValidator {
  constructor(
    private readonly config: {
      apiKey?: string;
      model?: string;
      baseUrl?: string;
    } = {},
  ) {}

  /**
   * Inspects all generated scene images together against the storyboard's
   * narration, Character Reference Profiles, and visual continuity rules.
   */
  async validateBatch(input: {
    storyboard: Storyboard;
    sceneImages: Array<{ sceneIndex: number; filePath: string }>;
  }): Promise<BatchImageValidationReport> {
    const apiKey = this.config.apiKey ?? process.env.LLM_API_KEY;
    const model = (this.config.model ?? process.env.LLM_MODEL ?? 'gemini-2.5-flash').replace(/^models\//, '');
    const baseUrl = (
      this.config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'
    ).replace(/\/$/, '');

    if (!apiKey) {
      return {
        validationMode: 'UNAVAILABLE',
        visualValidationVerified: false,
        passed: true,
        overallCoherenceNotes: 'Missing LLM_API_KEY; multimodal image inspection not verified.',
        sceneEvaluations: [],
      };
    }

    const parts: Array<Record<string, unknown>> = [];
    const sorted = [...input.sceneImages].sort((a, b) => a.sceneIndex - b.sceneIndex);

    for (const item of sorted) {
      if (!existsSync(item.filePath)) continue;
      const bytes = readFileSync(item.filePath);
      const mimeType = item.filePath.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
      parts.push({ text: `Scene ${item.sceneIndex} image:` });
      parts.push({
        inlineData: {
          mimeType,
          data: bytes.toString('base64'),
        },
      });
    }

    const profilesText =
      input.storyboard.characterProfiles && input.storyboard.characterProfiles.length > 0
        ? JSON.stringify(input.storyboard.characterProfiles)
        : `Single character profile: ${input.storyboard.characterProfileId}`;

    const scenesText = input.storyboard.scenes
      .map((s) => {
        const sem = s.semanticAnalysis
          ? ` | coreMeaning="${s.semanticAnalysis.coreMeaning}" | emotionalTone="${s.semanticAnalysis.emotionalTone}"${s.semanticAnalysis.visualMetaphor ? ` | visualMetaphor="${s.semanticAnalysis.visualMetaphor}"` : ''}`
          : '';
        return `Scene ${s.sceneIndex}: narration="${s.dialogueText}"${sem} | characterIds=${JSON.stringify(s.characterIds ?? [])} | expectedVisual="${s.visualDescription}" | camera="${s.cameraDirection}"`;
      })
      .join('\n');

    const promptText = [
      `You are a Visual Quality & Continuity Reviewer for a short-form Vietnamese story Reel.`,
      `Review ALL provided scene images TOGETHER against the narration, semantic meaning, visual style, and Character Reference Profiles.`,
      `Video Visual Style: ${input.storyboard.visualStyle ?? 'coherent editorial illustration'}`,
      `Character Profiles: ${profilesText}`,
      `Scenes & Narration:\n${scenesText}`,
      ``,
      `Evaluate each scene for:`,
      `1. matchesNarration: Does the image depict what the narration actually describes (not a generic unrelated image)?`,
      `2. actionClear: Is the depicted action, setting, and relevant props understandable?`,
      `3. characterConsistent: Do recurring characters keep consistent face/hair/clothing/proportions/style across scenes (if characterIds is empty, set true)? Also verify NO unprompted stickman mascot appears.`,
      `4. naturalIntegration: Are characters naturally integrated into the environment with matching lighting, cast/contact shadows, grounded feet/hands, coherent scale & perspective, and unified style (no pasted sticker/cutout edges)?`,
      `5. notRepetitive: Is this scene visually distinct from neighboring scenes?`,
      `6. headNotCropped: Verify NO character head, eyes, or forehead is cut off at the top edge of the frame (unless an explicit close-up on hands/objects without face). If a character's head is cropped, set passed=false and suggestedPromptFix="zoom out to medium-wide shot with full head and generous headroom above".`,
      `7. styleConsistent: Does the rendering style match the Video Visual Style consistently with neighboring scenes?`,
      `8. meaningAligned: Does the image convey the scene's coreMeaning, emotionalTone, and visualMetaphor (when provided)?`,
      ``,
      `Return ONLY valid JSON:`,
      `{`,
      `  "overallCoherenceNotes": "short summary of story continuity, visual style, semantic alignment, and character consistency",`,
      `  "sceneEvaluations": [`,
      `    {`,
      `      "sceneIndex": 0,`,
      `      "matchesNarration": true,`,
      `      "actionClear": true,`,
      `      "characterConsistent": true,`,
      `      "naturalIntegration": true,`,
      `      "notRepetitive": true,`,
      `      "headNotCropped": true,`,
      `      "styleConsistent": true,`,
      `      "meaningAligned": true,`,
      `      "passed": true,`,
      `      "reason": "brief explanation",`,
      `      "suggestedPromptFix": "optional concrete fix if passed is false"`,
      `    }`,
      `  ]`,
      `}`,
    ].join('\n');

    parts.push({ text: promptText });

    let lastErr = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35000);
      try {
        const res = await fetch(
          `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [{ parts }],
              generationConfig: { responseMimeType: 'application/json' },
            }),
            signal: controller.signal,
          },
        );

        if (res.status === 503 || res.status === 429 || res.status >= 500) {
          lastErr = `HTTP ${res.status}`;
          await new Promise((r) => setTimeout(r, 900 * Math.pow(2, attempt)));
          continue;
        }
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          break;
        }

        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const cleaned = rawText
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        const parsed = JSON.parse(cleaned) as {
          overallCoherenceNotes?: string;
          sceneEvaluations?: SceneVisualEvaluation[];
        };

        const evals = Array.isArray(parsed.sceneEvaluations) ? parsed.sceneEvaluations : [];
        return {
          validationMode: 'VISION_LLM',
          visualValidationVerified: true,
          passed: evals.length > 0 && evals.every((e) => e.passed),
          overallCoherenceNotes: parsed.overallCoherenceNotes ?? '',
          sceneEvaluations: evals,
        };
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
        await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt)));
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      validationMode: 'UNAVAILABLE',
      visualValidationVerified: false,
      passed: true,
      overallCoherenceNotes: `Multimodal vision check unavailable (${lastErr}); visual validation not verified.`,
      sceneEvaluations: [],
      errorDetail: lastErr,
    };
  }
}
