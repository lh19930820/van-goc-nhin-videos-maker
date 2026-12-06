import { z } from 'zod';

export const MusicMoodSchema = z.enum([
  'CALM',
  'EMOTIONAL',
  'INSPIRATIONAL',
  'TENSE',
  'REFLECTIVE',
  'POSITIVE',
]);
export type MusicMood = z.infer<typeof MusicMoodSchema>;

export const MusicLicenseStatusSchema = z.enum([
  'LICENSED_COMMERCIAL',
  'INTERNAL_TEST',
  'UNVERIFIED',
]);
export type MusicLicenseStatus = z.infer<typeof MusicLicenseStatusSchema>;

export const MusicAssetMetadataSchema = z.object({
  assetId: z.string().trim().min(1),
  filename: z.string().trim().min(1),
  filePath: z.string().trim().min(1),
  durationS: z.number().finite().positive(),
  format: z.string().trim().min(1),
  mood: MusicMoodSchema,
  genre: z.string().trim().min(1),
  source: z.string().trim().min(1),
  licenseInfo: z.string().trim().min(1),
  licenseStatus: MusicLicenseStatusSchema,
  sha256: z.string().regex(/^[a-fA-F0-9]{64}$/, 'Expected 64-char SHA-256 hex'),
});
export type MusicAssetMetadata = z.infer<typeof MusicAssetMetadataSchema>;
