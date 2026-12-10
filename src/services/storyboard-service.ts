import { createHash, randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, sceneRecords, scriptVersions } from '../db/schema.js';
import { ScriptContent, ScriptContentSchema } from '../domain/script-schemas.js';
import {
  StoryboardQualityReport,
  StoryboardQualityValidator
} from '../domain/storyboard-quality-validator.js';
import {
  CharacterProfile,
  DEFAULT_DYNAMIC_CHARACTER_PROFILE,
  SemanticVisualPlan,
  SemanticVisualPlanSchema,
  Storyboard,
  StoryboardScene,
  StoryboardSchema
} from '../domain/storyboard-schemas.js';
import { LlmProvider, ProviderError, RetryPolicy } from '../ports/providers.js';
import {
  buildVgnSemanticVisualPrompt,
  VGN_SEMANTIC_VISUAL_PROMPT_VERSION,
} from '../prompts/vgn-semantic-visual-prompt.js';
import { buildVgnStoryboardPrompt, VGN_STORYBOARD_PROMPT_VERSION } from '../prompts/vgn-storyboard-prompt.js';

export class StoryboardService {
  private readonly validator = new StoryboardQualityValidator();

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    private readonly llmProvider: LlmProvider
  ) {}

  async generateStoryboard(
    jobId: string,
    scriptVersionId: string,
    options: {
      characterProfile?: CharacterProfile;
      characterReferenceChecksum?: string;
      retryPolicy?: RetryPolicy;
      modelVersion?: string;
    } = {}
  ): Promise<{
    storyboard: Storyboard;
    quality: StoryboardQualityReport;
    deduplicated: boolean;
    inputHash: string;
  }> {
    const sv = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
    if (!sv) {
      throw new Error(`ScriptVersion not found: ${scriptVersionId}`);
    }
    if (sv.jobId !== jobId) {
      throw new Error(`ScriptVersion ${scriptVersionId} does not belong to Job ${jobId}`);
    }
    if (sv.status !== 'APPROVED') {
      throw new Error(`ScriptVersion ${scriptVersionId} must be APPROVED before generating storyboard (current: ${sv.status})`);
    }
    if (!sv.contentJson) {
      throw new Error(`ScriptVersion ${scriptVersionId} is missing structured contentJson`);
    }

    const script: ScriptContent = ScriptContentSchema.parse(JSON.parse(sv.contentJson));
    const character = options.characterProfile ?? DEFAULT_DYNAMIC_CHARACTER_PROFILE;
    const inputHash = createHash('sha256')
      .update(
        JSON.stringify({
          scriptHash: sv.inputHash ?? sv.contentJson,
          characterId: character.id,
          characterReferenceChecksum: options.characterReferenceChecksum ?? 'unhashed-ref',
          semanticPromptVersion: VGN_SEMANTIC_VISUAL_PROMPT_VERSION,
          promptVersion: VGN_STORYBOARD_PROMPT_VERSION,
          provider: this.llmProvider.name,
          modelVersion: options.modelVersion ?? 'default'
        }),
        'utf8'
      )
      .digest('hex');

    const existing = this.db
      .select()
      .from(sceneRecords)
      .where(eq(sceneRecords.scriptVersionId, scriptVersionId))
      .orderBy(asc(sceneRecords.sceneIndex))
      .all();

    if (existing.length > 0) {
      const scenes = existing.map((r) => JSON.parse(r.rigKeyframesJson!) as StoryboardScene);
      const storyboard: Storyboard = {
        storyboardVersion: 1,
        jobId,
        scriptVersionId,
        characterProfileId: character.id,
        totalScenes: scenes.length,
        estimatedDurationSeconds: scenes.reduce((a, s) => a + s.estimatedDurationSeconds, 0),
        scenes
      };
      return {
        storyboard,
        quality: this.validator.validate(storyboard, script),
        deduplicated: true,
        inputHash
      };
    }

    const policy: RetryPolicy = options.retryPolicy ?? { maxRetries: 2, timeoutMs: 45000, backoffMs: 100 };

    // Step 2: Semantic Visual Storytelling Analysis (meaning, emotion, visual metaphor)
    let semanticPlan: SemanticVisualPlan | undefined;
    if (this.llmProvider.name !== 'mock-test-llm') {
      try {
        const semanticPrompt = buildVgnSemanticVisualPrompt({ script });
        const rawSemantic = await this.llmProvider.generateStructured({
          prompt: semanticPrompt,
          schemaName: 'SemanticVisualPlanSchema',
          policy,
        });
        const parsedSemantic = SemanticVisualPlanSchema.safeParse(rawSemantic);
        if (parsedSemantic.success) {
          semanticPlan = parsedSemantic.data;
        }
      } catch {
        // Non-fatal: if semantic pre-pass fails transiently, Visual Scene Planner still has semantic instructions
        semanticPlan = undefined;
      }
    }

    // Step 3: Visual Scene Planner
    const prompt = buildVgnStoryboardPrompt({ script, character, semanticPlan });
    let rawResult: unknown;
    let lastErr: unknown;
    for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
      try {
        rawResult = await this.llmProvider.generateStructured({
          prompt,
          schemaName: 'StoryboardSchema',
          policy
        });
        lastErr = undefined;
        break;
      } catch (err) {
        lastErr = err;
        const isRetryable = err instanceof ProviderError && err.category === 'RETRYABLE_TRANSIENT';
        if (!isRetryable || attempt === policy.maxRetries) {
          throw err;
        }
        if (policy.backoffMs > 0) {
          await new Promise((r) => setTimeout(r, policy.backoffMs * (attempt + 1)));
        }
      }
    }
    if (lastErr) throw lastErr;

    const supportedActions = new Set([
      'idle_breathing',
      'walking',
      'sitting',
      'thinking',
      'disappointed',
      'pointing',
    ]);
    const actionFallback: Record<string, string> = {
      running: 'walking',
      head_nod: 'idle_breathing',
      head_turn: 'idle_breathing',
      bowing: 'idle_breathing',
    };
    const rawObj =
      rawResult && typeof rawResult === 'object' && !Array.isArray(rawResult)
        ? (rawResult as Record<string, unknown>)
        : null;
    const normalizedScenes =
      rawObj && Array.isArray(rawObj['scenes'])
        ? (rawObj['scenes'] as Array<Record<string, unknown>>).map((sc) => {
            const act = typeof sc?.['characterAction'] === 'string' ? sc['characterAction'] : '';
            const mode = sc?.['animationMode'];
            const nextAction =
              (mode === undefined || mode === '2D_RIG') && act && !supportedActions.has(act)
                ? (actionFallback[act] ?? 'idle_breathing')
                : sc?.['characterAction'];
            const rawDur = sc?.['estimatedDurationSeconds'];
            const nextDur =
              typeof rawDur === 'number' && Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 2;
            return {
              ...sc,
              ...(nextAction !== undefined ? { characterAction: nextAction } : {}),
              estimatedDurationSeconds: nextDur,
            };
          })
        : rawObj?.['scenes'];

    const normalizedRaw = rawObj
      ? {
          jobId,
          scriptVersionId,
          ...rawObj,
          storyboardVersion:
            typeof rawObj['storyboardVersion'] === 'number' && rawObj['storyboardVersion'] > 0
              ? Math.floor(rawObj['storyboardVersion'])
              : 1,
          scenes: normalizedScenes,
          ...(Array.isArray(normalizedScenes)
            ? {
                totalScenes:
                  typeof rawObj['totalScenes'] === 'number' && rawObj['totalScenes'] > 0
                    ? rawObj['totalScenes']
                    : normalizedScenes.length,
                estimatedDurationSeconds:
                  typeof rawObj['estimatedDurationSeconds'] === 'number' &&
                  Number.isFinite(rawObj['estimatedDurationSeconds']) &&
                  rawObj['estimatedDurationSeconds'] > 0
                    ? rawObj['estimatedDurationSeconds']
                    : normalizedScenes.reduce(
                        (sum, s) =>
                          sum +
                          (typeof s?.['estimatedDurationSeconds'] === 'number'
                            ? s['estimatedDurationSeconds']
                            : 2),
                        0,
                      ),
              }
            : {}),
        }
      : rawResult;
    const parsed = StoryboardSchema.safeParse(normalizedRaw);
    if (!parsed.success) {
      throw new ProviderError(
        'VALIDATION_ERROR',
        this.llmProvider.name,
        `Invalid storyboard output: ${parsed.error.issues.map((i) => i.message).join('; ')}`
      );
    }

    let storyboard = parsed.data;
    let quality = this.validator.validate(storyboard, script);
    if (
      quality.status === 'VALIDATION_ERROR' &&
      quality.issues
        .filter((i) => i.severity === 'VALIDATION_ERROR')
        .every((i) => i.code === 'DIALOGUE_MISMATCH')
    ) {
      // Restore exact approved ScriptVersion dialogueText per mapped sourceSegmentIndexes
      // when segment mapping & ordering are already valid, so minor LLM copy/diacritic slips
      // do not fail the whole storyboard.
      const segTextByIndex = new Map(script.segments.map((s) => [s.segmentIndex, s.text]));
      storyboard = {
        ...storyboard,
        scenes: storyboard.scenes.map((sc) => {
          const canonical = sc.sourceSegmentIndexes
            .map((idx) => segTextByIndex.get(idx) ?? '')
            .filter(Boolean)
            .join(' ');
          return canonical ? { ...sc, dialogueText: canonical } : sc;
        }),
      };
      quality = this.validator.validate(storyboard, script);
    }
    if (quality.status === 'VALIDATION_ERROR') {
      throw new ProviderError(
        'VALIDATION_ERROR',
        this.llmProvider.name,
        `Storyboard failed quality validation: ${quality.issues.map((i) => i.message).join('; ')}`
      );
    }

    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const now = new Date().toISOString();
      for (const scene of storyboard.scenes) {
        this.db
          .insert(sceneRecords)
          .values({
            id: randomUUID(),
            jobId,
            scriptVersionId,
            sceneIndex: scene.sceneIndex,
            narrationSegment: scene.dialogueText,
            durationS: scene.estimatedDurationSeconds,
            animationMode: scene.animationMode,
            imagePrompt: `${scene.visualDescription}. ${scene.backgroundDescription}. ${scene.lightingDescription}`,
            rigKeyframesJson: JSON.stringify(scene),
            providerUsed: this.llmProvider.name,
            status: 'PENDING',
            createdAt: now,
            updatedAt: now
          })
          .run();
      }

      this.db
        .insert(jobEventLogs)
        .values({
          id: randomUUID(),
          jobId,
          sceneIndex: null,
          stage: 'STORYBOARD_GENERATION',
          level: 'INFO',
          message: `Created ${storyboard.scenes.length} scene_records (prompt=${VGN_STORYBOARD_PROMPT_VERSION}, hash=${inputHash.slice(0, 12)})`,
          createdAt: now
        })
        .run();

      this.sqlite.exec('COMMIT');
    } catch (err) {
      try {
        this.sqlite.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    }

    return { storyboard, quality, deduplicated: false, inputHash };
  }

  getStoryboard(jobId: string, scriptVersionId: string): Storyboard | null {
    const rows = this.db
      .select()
      .from(sceneRecords)
      .where(eq(sceneRecords.scriptVersionId, scriptVersionId))
      .orderBy(asc(sceneRecords.sceneIndex))
      .all();

    if (rows.length === 0) return null;
    if (rows[0]?.jobId !== jobId) {
      throw new Error(`SceneRecords for scriptVersion ${scriptVersionId} do not belong to Job ${jobId}`);
    }

    const scenes = rows.map((r) => JSON.parse(r.rigKeyframesJson!) as StoryboardScene);
    return {
      storyboardVersion: 1,
      jobId,
      scriptVersionId,
      characterProfileId: DEFAULT_DYNAMIC_CHARACTER_PROFILE.id,
      totalScenes: scenes.length,
      estimatedDurationSeconds: scenes.reduce((a, s) => a + s.estimatedDurationSeconds, 0),
      scenes
    };
  }
}
