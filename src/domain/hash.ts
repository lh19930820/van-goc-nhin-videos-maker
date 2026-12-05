import { createHash } from 'node:crypto';
import { InputHashPayload, InputHashPayloadSchema } from './schemas.js';

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeInputHash(payload: InputHashPayload): string {
  const validated = InputHashPayloadSchema.parse(payload);
  const canonicalJson = JSON.stringify(canonicalize(validated));
  return createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
}
