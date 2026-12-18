import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { asc, eq, sql } from 'drizzle-orm';
import type { AppDatabase, SqliteClient } from '../db/client.js';
import { jobEventLogs, sceneAttempts, sceneRecords, scriptVersions } from '../db/schema.js';
import { ImageQualityValidator } from '../domain/image-quality-validator.js';
import { ImageTechnicalValidation, ImageVisualReviewStatus } from '../domain/image-schemas.js';
import {
  CharacterProfile,
  DEFAULT_DYNAMIC_CHARACTER_PROFILE,
  Storyboard
} from '../domain/storyboard-schemas.js';
import { ImageGenerationProvider, ProviderError, RetryPolicy } from '../ports/providers.js';
import { ImagePromptBuilder } from '../prompts/vgn-image-prompt.js';
import { BatchImageValidationReport, ImageRelevanceValidator } from './image-relevance-validator.js';

export function computeFileSha256(filePath: string): string {
  if (!existsSync(filePath)) {
    throw new ProviderError('AUTH_OR_CONFIG_ERROR', 'character-reference', `Missing reference file: ${filePath}`);
  }
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export interface GeneratedSceneImageResult {
  readonly sceneId: string;
  readonly sceneIndex: number;
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly filePath: string;
  readonly inputHash: string;
  readonly characterReferenceChecksum: string;
  readonly technicalValidation: ImageTechnicalValidation;
  readonly visualReviewStatus: ImageVisualReviewStatus;
  readonly deduplicated: boolean;
}

export class ImageGenerationService {
  private readonly promptBuilder = new ImagePromptBuilder();
  private readonly validator = new ImageQualityValidator();
  private readonly relevanceValidator = new ImageRelevanceValidator();
  public lastValidationReport: BatchImageValidationReport | null = null;
  public lastRegenerations: Array<{ sceneIndex: number; reason: string; regenerated: boolean }> = [];

  constructor(
    private readonly db: AppDatabase,
    private readonly sqlite: SqliteClient,
    private readonly imageProvider: ImageGenerationProvider
  ) {}

  async generateSceneImages(
    jobId: string,
    scriptVersionId: string,
    storyboard: Storyboard,
    options: {
      characterProfile?: CharacterProfile;
      retryPolicy?: RetryPolicy;
      expectedAspectRatio?: number;
      sceneDelayMs?: number;
    } = {}
  ): Promise<GeneratedSceneImageResult[]> {
    const sv = this.db.select().from(scriptVersions).where(eq(scriptVersions.id, scriptVersionId)).get();
    if (!sv) throw new Error(`ScriptVersion not found: ${scriptVersionId}`);
    if (sv.jobId !== jobId) throw new Error(`ScriptVersion ${scriptVersionId} does not belong to Job ${jobId}`);
    if (sv.status !== 'APPROVED') {
      throw new Error(`ScriptVersion ${scriptVersionId} must be APPROVED before image generation`);
    }

    const character = options.characterProfile ?? DEFAULT_DYNAMIC_CHARACTER_PROFILE;
    const referenceChecksum =
      character.referenceImagePath && existsSync(character.referenceImagePath)
        ? computeFileSha256(character.referenceImagePath)
        : 'no-static-ref';

    const dbScenes = this.db
      .select()
      .from(sceneRecords)
      .where(eq(sceneRecords.scriptVersionId, scriptVersionId))
      .orderBy(asc(sceneRecords.sceneIndex))
      .all();

    if (dbScenes.length !== storyboard.scenes.length) {
      throw new Error(`Scene count mismatch: DB has ${dbScenes.length}, Storyboard has ${storyboard.scenes.length}`);
    }

    const policy: RetryPolicy = options.retryPolicy ?? { maxRetries: 2, timeoutMs: 30000, backoffMs: 100 };
    const envDelay = Number(process.env.IMAGE_SCENE_DELAY_MS);
    const defaultDelay = this.imageProvider.name.includes('cloudflare') ? 2500 : 0;
    const sceneDelayMs =
      options.sceneDelayMs ??
      (Number.isFinite(envDelay) && envDelay >= 0 ? envDelay : defaultDelay);
    const results: GeneratedSceneImageResult[] = [];
    this.lastRegenerations = [];
    let generatedCount = 0;
    let primaryCharacterRefPath = character.referenceImagePath;
    const isDynamicStory = Boolean(storyboard.characterProfiles?.length || storyboard.visualStyle);

    for (let i = 0; i < storyboard.scenes.length; i++) {
      const scene = storyboard.scenes[i]!;
      const dbScene = dbScenes[i]!;
      const { prompt, promptVersion } = this.promptBuilder.build(scene, character, { storyboard });

      const inputHash = createHash('sha256')
        .update(
          JSON.stringify({
            sceneIndex: scene.sceneIndex,
            prompt,
            promptVersion,
            storyboardVersion: storyboard.storyboardVersion,
            characterId: storyboard.characterProfileId ?? character.id,
            referenceChecksum: isDynamicStory ? 'dynamic-story' : referenceChecksum,
            provider: this.imageProvider.name,
            aspectRatio: '16:9'
          }),
          'utf8'
        )
        .digest('hex');

      const existingAttempts = this.db
        .select()
        .from(sceneAttempts)
        .where(eq(sceneAttempts.sceneId, dbScene.id))
        .all();

      const reusable = existingAttempts.find((a) => {
        if (a.status !== 'COMPLETED' || !a.outputAssetPath || !existsSync(a.outputAssetPath)) return false;
        const snap = JSON.parse(a.inputSnapshotJson) as { inputHash?: string };
        return snap.inputHash === inputHash;
      });

      if (reusable && reusable.outputAssetPath) {
        const tech = await this.validator.validateTechnical(reusable.outputAssetPath, {
          expectedAspectRatio: options.expectedAspectRatio
        });
        results.push({
          sceneId: dbScene.id,
          sceneIndex: scene.sceneIndex,
          attemptId: reusable.id,
          attemptNumber: reusable.attemptNumber,
          filePath: reusable.outputAssetPath,
          inputHash,
          characterReferenceChecksum: referenceChecksum,
          technicalValidation: tech,
          visualReviewStatus: this.validator.evaluateVisual().status,
          deduplicated: true
        });
        continue;
      }

      if (generatedCount > 0 && sceneDelayMs > 0) {
        await new Promise((r) => setTimeout(r, sceneDelayMs));
      }

      let genRes: { assetPath: string; width: number; height: number; modelVersion: string } | undefined;
      let lastErr: unknown;
      for (let attempt = 0; attempt <= policy.maxRetries; attempt++) {
        try {
          genRes = await this.imageProvider.generateSceneImage({
            prompt,
            referenceImagePath: primaryCharacterRefPath,
            aspectRatio: '16:9',
            idempotencyKey: inputHash,
            policy
          });
          generatedCount += 1;
          lastErr = undefined;
          break;
        } catch (err) {
          lastErr = err;
          const isRateLimited = err instanceof ProviderError && err.category === 'RATE_LIMITED_429';
          const isRetryable =
            isRateLimited ||
            (err instanceof ProviderError && err.category === 'RETRYABLE_TRANSIENT');
          if (!isRetryable || attempt === policy.maxRetries) throw err;
          const delayMs = isRateLimited
            ? Math.min(30000, err.retryAfterMs ?? Math.max(policy.backoffMs, 5000) * Math.pow(2, attempt))
            : policy.backoffMs * (attempt + 1);
          if (delayMs > 0) {
            await new Promise((r) => setTimeout(r, delayMs));
          }
        }
      }
      if (lastErr || !genRes) throw lastErr;

      if (isDynamicStory && i === 0 && genRes.assetPath && existsSync(genRes.assetPath)) {
        primaryCharacterRefPath = genRes.assetPath;
      }

      const tech = await this.validator.validateTechnical(genRes.assetPath, {
        expectedAspectRatio: options.expectedAspectRatio
      });
      const visual = this.validator.evaluateVisual();

      this.sqlite.exec('BEGIN IMMEDIATE');
      try {
        const maxRow = this.db
          .select({ maxNum: sql<number>`COALESCE(MAX(${sceneAttempts.attemptNumber}), 0)` })
          .from(sceneAttempts)
          .where(eq(sceneAttempts.sceneId, dbScene.id))
          .get();

        const attemptNumber = (maxRow?.maxNum ?? 0) + 1;
        const attemptId = randomUUID();
        const now = new Date().toISOString();

        this.db
          .insert(sceneAttempts)
          .values({
            id: attemptId,
            sceneId: dbScene.id,
            attemptNumber,
            status: 'COMPLETED',
            providerUsed: this.imageProvider.name,
            inputSnapshotJson: JSON.stringify({
              inputHash,
              promptVersion,
              prompt,
              modelVersion: genRes.modelVersion,
              characterReferenceChecksum: referenceChecksum,
              supportsReferenceImage: Boolean(this.imageProvider.capabilities.supportsReferenceImage)
            }),
            outputAssetPath: tech.filePath,
            startedAt: now,
            completedAt: now,
            createdAt: now
          })
          .run();

        this.db
          .update(sceneRecords)
          .set({ imageAssetPath: tech.filePath, imagePrompt: prompt, providerUsed: this.imageProvider.name, updatedAt: now })
          .where(eq(sceneRecords.id, dbScene.id))
          .run();

        this.db
          .insert(jobEventLogs)
          .values({
            id: randomUUID(),
            jobId,
            sceneIndex: scene.sceneIndex,
            stage: 'IMAGE_GENERATION',
            level: 'INFO',
            message: `Generated image attempt #${attemptNumber} (${tech.width}x${tech.height}, sha256=${tech.checksumSha256.slice(0, 12)})`,
            createdAt: now
          })
          .run();

        this.sqlite.exec('COMMIT');
        results.push({
          sceneId: dbScene.id,
          sceneIndex: scene.sceneIndex,
          attemptId,
          attemptNumber,
          filePath: tech.filePath,
          inputHash,
          characterReferenceChecksum: referenceChecksum,
          technicalValidation: tech,
          visualReviewStatus: visual.status,
          deduplicated: false
        });
      } catch (err) {
        try {
          this.sqlite.exec('ROLLBACK');
        } catch {
          // ignore
        }
        throw err;
      }
    }

    // Review all scene images together for narration relevance & character consistency
    if (isDynamicStory && results.length > 0) {
      const report = await this.relevanceValidator.validateBatch({
        storyboard,
        sceneImages: results.map((r) => ({ sceneIndex: r.sceneIndex, filePath: r.filePath })),
      });
      this.lastValidationReport = report;

      if (!report.visualValidationVerified) {
        this.db
          .insert(jobEventLogs)
          .values({
            id: randomUUID(),
            jobId,
            sceneIndex: null,
            stage: 'IMAGE_GENERATION',
            level: 'WARN',
            message: report.overallCoherenceNotes,
            createdAt: new Date().toISOString(),
          })
          .run();
      }

      if (report.visualValidationVerified && !report.passed) {
        const failed = report.sceneEvaluations.filter((e) => !e.passed);
        for (const f of failed) {
          const idx = results.findIndex((r) => r.sceneIndex === f.sceneIndex);
          const scene = storyboard.scenes.find((s) => s.sceneIndex === f.sceneIndex);
          if (idx < 0 || !scene) continue;
          const regenPrompt = this.promptBuilder.build(scene, character, {
            storyboard,
            promptFix: f.suggestedPromptFix ?? f.reason,
          });
          const regenHash = createHash('sha256')
            .update(`${results[idx]!.inputHash}-regen-${Date.now()}`, 'utf8')
            .digest('hex');
          try {
            const regenRes = await this.imageProvider.generateSceneImage({
              prompt: regenPrompt.prompt,
              referenceImagePath: primaryCharacterRefPath,
              aspectRatio: '16:9',
              idempotencyKey: regenHash,
              policy,
            });
            const regenTech = await this.validator.validateTechnical(regenRes.assetPath, {
              expectedAspectRatio: options.expectedAspectRatio,
            });

            const sceneId = results[idx]!.sceneId;
            const now = new Date().toISOString();
            const maxRow = this.db
              .select({ maxNum: sql<number>`COALESCE(MAX(${sceneAttempts.attemptNumber}), 0)` })
              .from(sceneAttempts)
              .where(eq(sceneAttempts.sceneId, sceneId))
              .get();
            const regenAttemptNumber = (maxRow?.maxNum ?? 0) + 1;
            const regenAttemptId = randomUUID();

            this.sqlite.exec('BEGIN IMMEDIATE');
            try {
              this.db
                .insert(sceneAttempts)
                .values({
                  id: regenAttemptId,
                  sceneId,
                  attemptNumber: regenAttemptNumber,
                  status: 'COMPLETED',
                  providerUsed: this.imageProvider.name,
                  inputSnapshotJson: JSON.stringify({
                    inputHash: regenHash,
                    promptVersion: regenPrompt.promptVersion,
                    prompt: regenPrompt.prompt,
                    regeneratedFromReason: f.reason,
                    modelVersion: regenRes.modelVersion,
                    characterReferenceChecksum: referenceChecksum,
                    supportsReferenceImage: Boolean(this.imageProvider.capabilities.supportsReferenceImage),
                  }),
                  outputAssetPath: regenTech.filePath,
                  startedAt: now,
                  completedAt: now,
                  createdAt: now,
                })
                .run();

              this.db
                .update(sceneRecords)
                .set({
                  imageAssetPath: regenTech.filePath,
                  imagePrompt: regenPrompt.prompt,
                  providerUsed: this.imageProvider.name,
                  updatedAt: now,
                })
                .where(eq(sceneRecords.id, sceneId))
                .run();

              this.db
                .insert(jobEventLogs)
                .values({
                  id: randomUUID(),
                  jobId,
                  sceneIndex: f.sceneIndex,
                  stage: 'IMAGE_GENERATION',
                  level: 'INFO',
                  message: `Regenerated image attempt #${regenAttemptNumber} after visual review (${f.reason})`,
                  createdAt: now,
                })
                .run();

              this.sqlite.exec('COMMIT');
            } catch (dbErr) {
              try {
                this.sqlite.exec('ROLLBACK');
              } catch {
                // ignore
              }
              throw dbErr;
            }

            results[idx] = {
              ...results[idx]!,
              attemptId: regenAttemptId,
              attemptNumber: regenAttemptNumber,
              filePath: regenTech.filePath,
              technicalValidation: regenTech,
              deduplicated: false,
            };
            this.lastRegenerations.push({
              sceneIndex: f.sceneIndex,
              reason: f.reason,
              regenerated: true,
            });
          } catch {
            this.lastRegenerations.push({
              sceneIndex: f.sceneIndex,
              reason: f.reason,
              regenerated: false,
            });
          }
        }
        // Re-evaluate batch after regeneration
        this.lastValidationReport = await this.relevanceValidator.validateBatch({
          storyboard,
          sceneImages: results.map((r) => ({ sceneIndex: r.sceneIndex, filePath: r.filePath })),
        });
      }
    }

    return results;
  }
}
