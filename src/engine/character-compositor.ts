import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { StoryboardScene } from '../domain/storyboard-schemas.js';

const execFileAsync = promisify(execFile);

/**
 * Selects the closest officially approved Stickman Concept A sprite
 * from assets/characters/official/ matching the scene's action and expression.
 */
export function selectOfficialCharacterSprite(scene: StoryboardScene): string {
  const posesDir = join(process.cwd(), 'assets', 'characters', 'official', 'poses');
  const exprDir = join(process.cwd(), 'assets', 'characters', 'official', 'expressions');
  const expr = `${scene.characterExpression} ${scene.visualDescription}`.toLowerCase();

  let candidate: string;
  switch (scene.characterAction) {
    case 'sitting':
    case 'thinking':
      candidate = join(posesDir, '05-sitting-thinking.png');
      break;
    case 'walking':
      candidate = join(posesDir, '04-walking.png');
      break;
    case 'pointing':
      candidate = join(posesDir, '06-explaining.png');
      break;
    case 'disappointed':
      candidate = join(exprDir, '03-sad.png');
      break;
    case 'idle_breathing':
    default:
      if (/sad|buồn|lo|sợ|cô đơn|trầm|guilt|worry|lonely|melancholy|tear|sigh/.test(expr)) {
        candidate = join(exprDir, '03-sad.png');
      } else if (/happy|vui|ấm|cười|smile|warm|peace|hope|relief/.test(expr)) {
        candidate = join(exprDir, '02-happy.png');
      } else if (/surpris|ngạc nhiên|shock|wide/.test(expr)) {
        candidate = join(exprDir, '04-surprised.png');
      } else if (/angry|giận|bực|frustrat/.test(expr)) {
        candidate = join(exprDir, '05-angry.png');
      } else {
        const variants = ['01-standing-front.png', '02-side-profile.png', '06-explaining.png'];
        candidate = join(posesDir, variants[scene.sceneIndex % variants.length]!);
      }
      break;
  }

  if (existsSync(candidate)) {
    return candidate;
  }
  return join(posesDir, '01-standing-front.png');
}

/**
 * Composites the officially approved Stickman Concept A sprite onto a 16:9
 * topic-accurate scene background using FFmpeg floodfill cutout so the
 * character identity is 100% locked to official-character-reference.jpg.
 */
export async function compositeOfficialCharacterOnScene(input: {
  backgroundPath: string;
  scene: StoryboardScene;
}): Promise<void> {
  const spritePath = selectOfficialCharacterSprite(input.scene);
  if (!existsSync(spritePath) || !existsSync(input.backgroundPath)) {
    return;
  }

  const tmpOut = `${input.backgroundPath}.comp.jpg`;
  const xRatios = [0.24, 0.76, 0.5, 0.3];
  const xRatio = xRatios[input.scene.sceneIndex % xRatios.length] ?? 0.5;
  const charHeightPx = input.scene.characterAction === 'sitting' ? 400 : 440;

  // Clean near-white exterior to 255, floodfill from (0,0) to alpha=0 while keeping
  // the stickman's white interior head/hands/feet opaque, then overlay on background.
  const filterComplex = [
    `[1:v]lutrgb=r='if(gt(val,235),255,val)':g='if(gt(val,235),255,val)':b='if(gt(val,235),255,val)',format=rgba,floodfill=x=0:y=0:s0=255:s1=255:s2=255:s3=255:d0=0:d1=0:d2=0:d3=0,scale=-1:${charHeightPx}[char]`,
    `[0:v][char]overlay=x=(W-w)*${xRatio}:y=H-h-24:format=auto`,
  ].join(';');

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        input.backgroundPath,
        '-i',
        spritePath,
        '-filter_complex',
        filterComplex,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        tmpOut,
      ],
      { timeout: 15000 },
    );
    if (existsSync(tmpOut)) {
      renameSync(tmpOut, input.backgroundPath);
    }
  } finally {
    if (existsSync(tmpOut)) {
      try {
        unlinkSync(tmpOut);
      } catch {
        // ignore cleanup error
      }
    }
  }
}
