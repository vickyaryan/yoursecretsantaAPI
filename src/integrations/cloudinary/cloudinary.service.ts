import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
]);
const MAX_FILE_SIZE_BYTES = 4 * 1024 * 1024;

export interface UploadedImageFile {
  mimetype: string;
  size: number;
  buffer: Buffer;
  originalname?: string;
}

@Injectable()
export class CloudinaryService {
  private configured = false;

  constructor(private readonly config: ConfigService) {
    const cloudName = this.config.get<string>('cloudinary.cloudName');
    const apiKey = this.config.get<string>('cloudinary.apiKey');
    const apiSecret = this.config.get<string>('cloudinary.apiSecret');
    if (cloudName && apiKey && apiSecret) {
      cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret });
      this.configured = true;
    }
  }

  isConfigured(): boolean {
    return this.configured;
  }

  validateFile(file: UploadedImageFile) {
    if (!file) {
      throw new BadRequestException('No image file provided');
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(
        'Unsupported image type. Allowed: JPEG, PNG, WebP, AVIF',
      );
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new BadRequestException('Image file size must not exceed 4MB');
    }
  }

  private getLocalUploadDir(): string {
    const cwd = process.cwd();
    const rootDir = fsSync.existsSync(path.join(cwd, 'frontend', 'public'))
      ? cwd
      : path.resolve(cwd, '..');
    return path.join(rootDir, 'frontend', 'public', 'uploads', 'products');
  }

  private extFromMime(mimetype: string): string {
    if (mimetype === 'image/png') return 'png';
    if (mimetype === 'image/webp') return 'webp';
    if (mimetype === 'image/avif') return 'avif';
    return 'jpg';
  }

  async uploadProductImage(
    file: UploadedImageFile,
    folder = 'yoursecretsanta/products',
  ): Promise<{ url: string; publicId: string }> {
    this.validateFile(file);
    if (!this.configured) {
      const uploadDir = this.getLocalUploadDir();
      await fs.mkdir(uploadDir, { recursive: true });
      const filename = `${crypto.randomUUID()}.${this.extFromMime(file.mimetype)}`;
      await fs.writeFile(path.join(uploadDir, filename), file.buffer);
      return {
        url: `/uploads/products/${filename}`,
        publicId: `local:${filename}`,
      };
    }

    return new Promise((resolve, reject) => {
      const upload = cloudinary.uploader.upload_stream(
        { folder, resource_type: 'image' },
        (error, result) => {
          if (error || !result) {
            return reject(error || new Error('Cloudinary upload failed'));
          }
          resolve({ url: result.secure_url, publicId: result.public_id });
        },
      );
      upload.end(file.buffer);
    });
  }

  async deleteImage(publicId: string): Promise<void> {
    if (!publicId) return;
    if (publicId.startsWith('local:')) {
      const filename = path.basename(publicId.slice('local:'.length));
      const target = path.join(this.getLocalUploadDir(), filename);
      await fs.unlink(target).catch(() => {});
      return;
    }
    if (!this.configured) return;
    await cloudinary.uploader.destroy(publicId);
  }
}
