import { VGN_IMAGE_PROMPT_VERSION } from '../domain/image-schemas.js';
import {
  CharacterProfile,
  Storyboard,
  StoryboardScene,
  StoryCharacterProfile,
} from '../domain/storyboard-schemas.js';

export interface BuildSceneImagePromptOptions {
  storyboard?: Storyboard;
  promptFix?: string;
}

function formatCharacterLock(c: StoryCharacterProfile): string {
  const parts = [
    `${c.name} (${c.ageGender})`,
    `face: ${c.facialFeatures}`,
    `hair: ${c.hairstyle}`,
    `clothing: ${c.clothing}`,
    `proportions: ${c.bodyProportions}`,
  ];
  if (c.distinctiveFeatures) {
    parts.push(`distinctive: ${c.distinctiveFeatures}`);
  }
  return `[CHARACTER LOCK - ${c.characterId}: ${parts.join('; ')}]`;
}

export class ImagePromptBuilder {
  readonly promptVersion = `${VGN_IMAGE_PROMPT_VERSION}-dynamic`;

  build(
    scene: StoryboardScene,
    character: CharacterProfile,
    options: BuildSceneImagePromptOptions = {},
  ): {
    prompt: string;
    negativePrompt: string;
    promptVersion: string;
  } {
    if (!scene.visualDescription.trim() || !scene.backgroundDescription.trim()) {
      throw new Error(`Scene ${scene.sceneIndex} is missing required visual or background description`);
    }

    const sb = options.storyboard;
    const isDynamicStory = Boolean(sb?.characterProfiles?.length || sb?.visualStyle);

    if (isDynamicStory && sb) {
      const style =
        scene.visualStyle?.trim() ||
        sb.visualStyle?.trim() ||
        'warm 2D editorial storybook illustration, expressive clean line art, cohesive palette';

      const profiles = sb.characterProfiles ?? [];
      const noCharNeeded =
        scene.requiresCharacter === false ||
        (Array.isArray(scene.characterIds) && scene.characterIds.length === 0);

      let characterBlock = '';
      if (noCharNeeded) {
        characterBlock =
          'Subject focus: environmental, object, or symbolic storytelling composition without forcing a main character into frame.';
      } else {
        const requestedIds = scene.characterIds ?? [];
        const matched =
          requestedIds.length > 0
            ? profiles.filter((p) => requestedIds.includes(p.characterId))
            : profiles.slice(0, 1);
        characterBlock =
          matched.length > 0
            ? matched.map(formatCharacterLock).join(' ')
            : `Main subject: ${character.name} (${character.styleSummary}).`;
      }

      const sem = scene.semanticAnalysis;
      const semanticLine = sem
        ? `Semantic Intent & Mood: ${sem.coreMeaning} (${sem.emotionalTone})${sem.visualMetaphor ? `; Visual Metaphor: ${sem.visualMetaphor}` : ''}.`
        : '';

      const parts = [
        `[${this.promptVersion}]`,
        `Visual Style: ${style}.`,
        `Framing Safety: 16:9 widescreen, full head with generous headroom above head (never crop top of head), centered subject safe for 9:16 crop.`,
        characterBlock,
        semanticLine,
        `Visual Story & Action: ${scene.visualDescription}.`,
        noCharNeeded ? '' : `Expression & Body Language: ${scene.characterExpression}.`,
        `Environment & Key Props: ${scene.backgroundDescription}.`,
        `Camera & Framing: ${scene.cameraDirection}.`,
        `Lighting & Atmosphere: ${scene.lightingDescription}.`,
        `Scene Integration: unified single illustration, matching light & color temperature, contact shadows, grounded perspective, no cutout edges, no stickman.`,
        `Continuity: ${scene.continuityNotes}.`,
        options.promptFix ? `Correction Focus: ${options.promptFix}.` : '',
        `Rules: no text, no subtitles, no watermark.`,
      ].filter(Boolean);

      return {
        prompt: parts.join(' '),
        negativePrompt:
          'text, subtitles, captions, speech bubbles, watermark, logo, collage, split screen, deformed hands, extra limbs, inconsistent face, inconsistent outfit',
        promptVersion: this.promptVersion,
      };
    }

    // Legacy fallback path when no dynamic storyboard cast/style is supplied
    const prompt = [
      `[${VGN_IMAGE_PROMPT_VERSION}]`,
      `Character: ${character.name} (${character.styleSummary}).`,
      `Action: ${scene.characterAction}. Expression: ${scene.characterExpression}.`,
      `Scene: ${scene.visualDescription}.`,
      `Camera: ${scene.cameraDirection}.`,
      `Background: ${scene.backgroundDescription}.`,
      `Lighting: ${scene.lightingDescription}.`,
      `Continuity: ${scene.continuityNotes}.`,
      options.promptFix ? `Correction Focus: ${options.promptFix}.` : '',
      `Strict rules: no text, no subtitles, no watermark.`,
    ]
      .filter(Boolean)
      .join(' ');

    return {
      prompt,
      negativePrompt: 'text, subtitles, watermark, logo, collage, split screen',
      promptVersion: VGN_IMAGE_PROMPT_VERSION,
    };
  }
}
