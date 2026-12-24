import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

const SAFE_RESPONDENT_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    env.CLOUDINARY_CLOUD_NAME &&
      env.CLOUDINARY_API_KEY &&
      env.CLOUDINARY_API_SECRET
  );
}

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
  });
}

export async function verifyCloudinaryConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  error?: string;
}> {
  if (!isCloudinaryConfigured()) {
    return {
      configured: false,
      connected: false,
      error: 'Cloudinary credentials not set in backend/.env',
    };
  }
  try {
    await cloudinary.api.ping();
    return { configured: true, connected: true };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      error: err instanceof Error ? err.message : 'Cloudinary ping failed',
    };
  }
}

export async function uploadImageBuffer(
  buffer: Buffer,
  mimeType: string,
  folder: string
): Promise<{ url: string; publicId: string }> {
  if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
    throw new AppError('Only PNG, JPEG, WEBP, and GIF images are allowed.', 400);
  }

  if (!isCloudinaryConfigured()) {
    throw new AppError('Cloudinary is not configured in backend/.env', 503);
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `ai-forms/${folder}`,
        resource_type: 'image',
      },
      (error, result) => {
        if (error || !result) {
          reject(new AppError('Failed to upload image to Cloudinary.', 502));
          return;
        }
        resolve({ url: result.secure_url, publicId: result.public_id });
      }
    );
    stream.end(buffer);
  });
}

export async function uploadRespondentFileBuffer(params: {
  buffer: Buffer;
  mimeType: string;
  originalName: string;
  folder: string;
  allowedTypes?: string | null;
  maxSizeMb?: number | null;
}): Promise<{ url: string; publicId: string; name: string; size: number; type: string }> {
  const maxBytes = (params.maxSizeMb || 5) * 1024 * 1024;
  if (params.buffer.byteLength > maxBytes) {
    throw new AppError(`File exceeds maximum size of ${params.maxSizeMb || 5} MB.`, 400);
  }

  if (!SAFE_RESPONDENT_MIME.has(params.mimeType)) {
    throw new AppError(`Unsupported file type (${params.mimeType}).`, 400);
  }

  if (params.allowedTypes && params.allowedTypes.trim()) {
    const allowedTokens = params.allowedTypes
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const ext = path.extname(params.originalName).toLowerCase();
    const mime = params.mimeType.toLowerCase();
    const matches = allowedTokens.some((tok) => {
      if (tok.startsWith('.')) return ext === tok;
      if (tok.endsWith('/*')) return mime.startsWith(tok.slice(0, -1));
      return mime === tok;
    });
    if (!matches) {
      throw new AppError(`File must match allowed types: ${params.allowedTypes}`, 400);
    }
  }

  if (!isCloudinaryConfigured()) {
    throw new AppError('Cloudinary is not configured in backend/.env', 503);
  }

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `ai-forms/${params.folder}`,
        resource_type: 'auto',
      },
      (error, result) => {
        if (error || !result) {
          reject(new AppError('Failed to upload file to Cloudinary.', 502));
          return;
        }
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          name: params.originalName,
          size: params.buffer.byteLength,
          type: params.mimeType,
        });
      }
    );
    stream.end(params.buffer);
  });
}
