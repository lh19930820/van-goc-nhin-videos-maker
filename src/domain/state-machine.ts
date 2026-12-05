import { JobStatus, SceneStatus } from './schemas.js';

const VALID_JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  PENDING: ['RUNNING', 'CANCELLED', 'FAILED'],
  RUNNING: ['QC_RUNNING', 'FAILED', 'CANCELLED', 'PENDING'],
  QC_RUNNING: ['PENDING_APPROVAL', 'FAILED', 'CANCELLED'],
  PENDING_APPROVAL: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: [],
  REJECTED: ['RUNNING', 'CANCELLED'],
  FAILED: ['PENDING', 'RUNNING', 'CANCELLED'],
  CANCELLED: []
};

const VALID_SCENE_TRANSITIONS: Record<SceneStatus, readonly SceneStatus[]> = {
  PENDING: ['RUNNING', 'FAILED'],
  RUNNING: ['COMPLETED', 'FAILED', 'PENDING'],
  COMPLETED: ['PENDING', 'RUNNING'],
  FAILED: ['PENDING', 'RUNNING']
};

export function canTransitionJob(from: JobStatus, to: JobStatus): boolean {
  return VALID_JOB_TRANSITIONS[from].includes(to);
}

export function assertJobTransition(from: JobStatus, to: JobStatus): void {
  if (!canTransitionJob(from, to)) {
    throw new Error(`Invalid job transition: ${from} -> ${to}`);
  }
}

export function canTransitionScene(from: SceneStatus, to: SceneStatus): boolean {
  return VALID_SCENE_TRANSITIONS[from].includes(to);
}

export function assertSceneTransition(from: SceneStatus, to: SceneStatus): void {
  if (!canTransitionScene(from, to)) {
    throw new Error(`Invalid scene transition: ${from} -> ${to}`);
  }
}

export interface InvalidationPlan {
  readonly keepUnaffectedScenes: boolean;
  readonly keepVoiceAndSubtitles: boolean;
  readonly regenerateScenes: boolean;
  readonly regenerateVoiceAndSubtitles: boolean;
  readonly invalidateFinalRender: boolean;
  readonly invalidateQcReports: boolean;
  readonly invalidateApprovals: boolean;
}

export function computeInvalidationOnSceneRetry(): InvalidationPlan {
  return {
    keepUnaffectedScenes: true,
    keepVoiceAndSubtitles: true,
    regenerateScenes: false,
    regenerateVoiceAndSubtitles: false,
    invalidateFinalRender: true,
    invalidateQcReports: true,
    invalidateApprovals: true
  };
}

export function computeInvalidationOnScriptChange(): InvalidationPlan {
  return {
    keepUnaffectedScenes: false,
    keepVoiceAndSubtitles: false,
    regenerateScenes: true,
    regenerateVoiceAndSubtitles: true,
    invalidateFinalRender: true,
    invalidateQcReports: true,
    invalidateApprovals: true
  };
}
