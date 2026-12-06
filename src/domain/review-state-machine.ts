import { z } from 'zod';

export const ReviewStatusSchema = z.enum([
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'REGENERATION_REQUESTED',
]);
export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

export const ReviewActionSchema = z.enum(['APPROVE', 'REJECT', 'REQUEST_REGENERATION']);
export type ReviewAction = z.infer<typeof ReviewActionSchema>;

const PERMITTED_TRANSITIONS: Record<ReviewStatus, readonly ReviewStatus[]> = {
  PENDING_REVIEW: ['APPROVED', 'REJECTED', 'REGENERATION_REQUESTED'],
  APPROVED: [],
  REJECTED: [],
  REGENERATION_REQUESTED: [],
};

export function canTransitionReview(from: ReviewStatus, to: ReviewStatus): boolean {
  return PERMITTED_TRANSITIONS[from].includes(to);
}

export function assertReviewTransition(from: ReviewStatus, to: ReviewStatus): void {
  if (!canTransitionReview(from, to)) {
    throw new Error(`Invalid review state transition: ${from} -> ${to}`);
  }
}

export function mapActionToTargetStatus(action: ReviewAction): ReviewStatus {
  switch (action) {
    case 'APPROVE':
      return 'APPROVED';
    case 'REJECT':
      return 'REJECTED';
    case 'REQUEST_REGENERATION':
      return 'REGENERATION_REQUESTED';
  }
}
