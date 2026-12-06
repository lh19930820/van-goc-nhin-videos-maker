import { VGN_IMAGE_PROMPT_VERSION } from '../domain/image-schemas.js';
import { CharacterProfile, StoryboardScene } from '../domain/storyboard-schemas.js';

export class ImagePromptBuilder {
  readonly promptVersion = VGN_IMAGE_PROMPT_VERSION;

  build(scene: StoryboardScene, character: CharacterProfile): {
    prompt: string;
    negativePrompt: string;
    promptVersion: string;
  } {
    if (!scene.visualDescription.trim() || !scene.backgroundDescription.trim()) {
      throw new Error(`Scene ${scene.sceneIndex} is missing required visual or background description`);
    }

    const prompt = [
      `[${this.promptVersion}]`,
      `Character: ${character.name} (${character.styleSummary}).`,
      `Action: ${scene.characterAction}. Expression: ${scene.characterExpression}.`,
      `Scene: ${scene.visualDescription}.`,
      `Camera: ${scene.cameraDirection}.`,
      `Background: ${scene.backgroundDescription}.`,
      `Lighting: ${scene.lightingDescription}.`,
      `Continuity: ${scene.continuityNotes}.`,
      `Strict rules: pure black-and-white stickman, round head, single black ink line, mitten hands, semi-circle feet, no text, no subtitles, no watermark.`
    ].join(' ');

    const negativePrompt =
      'text, subtitles, watermark, logo, 3d, anime, realistic human, extra characters, bright neon colors, collage, split screen';

    return { prompt, negativePrompt, promptVersion: this.promptVersion };
  }
}
