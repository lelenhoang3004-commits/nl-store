/**
 * Upload service.
 * It manages uploaded file metadata, safe preview URLs, and file deletion without product-specific logic.
 */
import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";
import { appConfig } from "../config/app.config.js";
import { BaseService } from "./base.service.js";
import { AppError } from "../utils/app-error.util.js";
import { logger } from "../utils/logger.util.js";

const UPLOAD_FOLDERS = Object.freeze({
  images: appConfig.uploadImagePath,
  files: appConfig.uploadFilePath,
  temp: appConfig.uploadTempPath
});

const IMAGE_DERIVATIVES = Object.freeze({
  thumbnail: { suffix: "thumb", width: 480 },
  medium: { suffix: "medium", width: 1000 }
});
const WEBP_QUALITY = 84;

const LEGACY_UPLOAD_LOST_MESSAGE = "Ảnh cũ đã mất, vui lòng tải lại ảnh.";

export class UploadService extends BaseService {
  constructor() {
    super();
    this.s3Client = isR2Configured() ? createR2Client() : null;
  }

  async createUploadedImagePayload(file) {
    if (!file) {
      throw new AppError("Uploaded file is required.", 422, "UPLOAD_FILE_REQUIRED");
    }

    if (!this.s3Client || !isR2Configured()) {
      throw new AppError("Cloudflare R2 upload storage is not configured.", 500, "UPLOAD_STORAGE_NOT_CONFIGURED");
    }

    const extension = normalizeImageExtension(file);
    const objectKey = createR2ObjectKey(extension);
    await this.uploadR2Object(objectKey, file.buffer, file.mimetype);
    const derivatives = await this.createImageDerivatives(file, objectKey);

    const url = createR2PublicUrl(objectKey);

    if (!isHttpsUrl(url)) {
      throw new AppError("Upload failed because storage did not return a valid HTTPS URL.", 502, "UPLOAD_STORAGE_URL_INVALID");
    }

    return {
      originalName: file.originalname,
      fileName: path.basename(objectKey),
      objectKey,
      mimeType: file.mimetype,
      size: file.size,
      folder: "images",
      extension,
      url,
      thumbnailUrl: derivatives.thumbnail?.url || null,
      mediumUrl: derivatives.medium?.url || null,
      derivatives
    };
  }

  async createUploadedImagesPayload(files = []) {
    const uploaded = [];
    for (const file of files) {
      uploaded.push(await this.createUploadedImagePayload(file));
    }
    return uploaded;
  }

  async createReviewMediaPayload(file, mediaType) {
    if (!this.s3Client || !isR2Configured()) {
      throw new AppError("Cloudflare R2 upload storage is not configured.", 503, "UPLOAD_STORAGE_NOT_CONFIGURED");
    }
    const isImage = mediaType === "image";
    const extension = isImage ? ".webp" : (file.mimetype === "video/webm" ? ".webm" : ".mp4");
    const root = String(appConfig.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
    const objectKey = `${root}/reviews/${Date.now()}-${crypto.randomUUID()}${extension}`;
    let body = file.buffer;
    const mimeType = isImage ? "image/webp" : file.mimetype;
    if (isImage) {
      body = await sharp(file.buffer, { failOn: "error" })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
    }
    await this.uploadR2Object(objectKey, body, mimeType);
    const url = createR2PublicUrl(objectKey);
    if (!isHttpsUrl(url)) {
      await this.deleteReviewMedia(objectKey);
      throw new AppError("Upload failed because storage did not return a valid HTTPS URL.", 502, "UPLOAD_STORAGE_URL_INVALID");
    }
    return { mediaType, url, objectKey, mimeType, sizeBytes: body.length };
  }

  async createSupportMediaPayload(file) {
    if (!this.s3Client || !isR2Configured()) throw new AppError("Cloudflare R2 upload storage is not configured.", 503, "UPLOAD_STORAGE_NOT_CONFIGURED");
    const isImage = String(file?.mimetype || "").startsWith("image/");
    const allowedVideo = ["video/mp4", "video/webm"].includes(file?.mimetype);
    if (!file?.buffer || (!isImage && !allowedVideo)) throw new AppError("Chỉ hỗ trợ ảnh và video MP4/WebM.", 422, "SUPPORT_MEDIA_TYPE_INVALID");
    const root = String(appConfig.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
    const extension = isImage ? ".webp" : (file.mimetype === "video/webm" ? ".webm" : ".mp4");
    const objectKey = `${root}/support/${Date.now()}-${crypto.randomUUID()}${extension}`;
    let body = file.buffer;
    const mimeType = isImage ? "image/webp" : file.mimetype;
    if (isImage) body = await sharp(file.buffer, { failOn: "error" }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
    await this.uploadR2Object(objectKey, body, mimeType);
    const url = createR2PublicUrl(objectKey);
    if (!isHttpsUrl(url)) { await this.s3Client.send(new DeleteObjectCommand({ Bucket: appConfig.r2BucketName, Key: objectKey })); throw new AppError("Upload URL is not HTTPS.", 502, "UPLOAD_STORAGE_URL_INVALID"); }
    return { type: isImage ? "image" : "video", url, objectKey, mimeType, sizeBytes: body.length };
  }

  async createReturnMediaPayload(file, mediaType) {
    if (!this.s3Client || !isR2Configured()) {
      throw new AppError("Cloudflare R2 upload storage is not configured.", 503, "UPLOAD_STORAGE_NOT_CONFIGURED");
    }
    const isImage = mediaType === "image";
    const extension = isImage ? ".webp" : (file.mimetype === "video/webm" ? ".webm" : ".mp4");
    const root = String(appConfig.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
    const objectKey = `${root}/returns/${Date.now()}-${crypto.randomUUID()}${extension}`;
    let body = file.buffer;
    const mimeType = isImage ? "image/webp" : file.mimetype;
    if (isImage) {
      body = await sharp(file.buffer, { failOn: "error" })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
    }
    await this.uploadR2Object(objectKey, body, mimeType);
    const url = createR2PublicUrl(objectKey);
    if (!isHttpsUrl(url)) {
      await this.deleteReturnMedia(objectKey);
      throw new AppError("Upload failed because storage did not return a valid HTTPS URL.", 502, "UPLOAD_STORAGE_URL_INVALID");
    }
    return { mediaType, url, objectKey, mimeType, sizeBytes: body.length };
  }

  async deleteReturnMedia(objectKey) {
    if (!this.s3Client || !isR2Configured() || !String(objectKey).includes("/returns/")) return false;
    await this.s3Client.send(new DeleteObjectCommand({ Bucket: appConfig.r2BucketName, Key: objectKey }));
    return true;
  }

  async deleteReviewMedia(objectKey) {
    if (!this.s3Client || !isR2Configured() || !String(objectKey).includes("/reviews/")) return false;
    await this.s3Client.send(new DeleteObjectCommand({ Bucket: appConfig.r2BucketName, Key: objectKey }));
    return true;
  }

  async uploadR2Object(objectKey, body, contentType) {
    await this.s3Client.send(new PutObjectCommand({
      Bucket: appConfig.r2BucketName,
      Key: objectKey,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable"
    }));
  }

  async createImageDerivatives(file, originalObjectKey) {
    const derivatives = {};

    for (const [name, config] of Object.entries(IMAGE_DERIVATIVES)) {
      try {
        const buffer = await sharp(file.buffer, { failOn: "none" })
          .rotate()
          .resize({ width: config.width, withoutEnlargement: true })
          .webp({ quality: WEBP_QUALITY })
          .toBuffer();
        const objectKey = createDerivativeObjectKey(originalObjectKey, config.suffix);
        await this.uploadR2Object(objectKey, buffer, "image/webp");
        derivatives[name] = {
          objectKey,
          fileName: path.basename(objectKey),
          mimeType: "image/webp",
          size: buffer.length,
          width: config.width,
          url: createR2PublicUrl(objectKey)
        };
      } catch (error) {
        logger.warn("Image derivative generation failed; original upload remains available.", {
          derivative: name,
          originalName: file.originalname,
          objectKey: originalObjectKey,
          message: error?.message
        });
        derivatives[name] = null;
      }
    }

    return derivatives;
  }

  createUploadedFilePayload(file, folder) {
    if (!file) {
      throw new AppError("Uploaded file is required.", 422, "UPLOAD_FILE_REQUIRED");
    }

    return {
      originalName: file.originalname,
      fileName: file.filename,
      mimeType: file.mimetype,
      size: file.size,
      folder,
      extension: path.extname(file.filename).toLowerCase(),
      url: this.createPublicUrl(folder, file.filename)
    };
  }

  createUploadedFilesPayload(files = [], folder) {
    return files.map((file) => this.createUploadedFilePayload(file, folder));
  }

  async getPreview(folder, fileName) {
    if (folder === "images") {
      throw new AppError(LEGACY_UPLOAD_LOST_MESSAGE, 404, "OLD_UPLOAD_IMAGE_LOST");
    }

    const filePath = this.resolveUploadPath(folder, fileName);
    const stats = await this.getFileStats(filePath);

    return {
      fileName,
      folder,
      size: stats.size,
      updatedAt: stats.mtime.toISOString(),
      url: this.createPublicUrl(folder, fileName)
    };
  }

  async deleteFile(folder, fileName) {
    if (folder === "images") {
      throw new AppError(LEGACY_UPLOAD_LOST_MESSAGE, 404, "OLD_UPLOAD_IMAGE_LOST");
    }

    const filePath = this.resolveUploadPath(folder, fileName);

    await this.getFileStats(filePath);
    await fs.unlink(filePath);

    logger.info("Uploaded file deleted.", {
      folder,
      fileName
    });

    return {
      fileName,
      folder,
      deleted: true
    };
  }

  createPublicUrl(folder, fileName) {
    return `/uploads/${folder}/${encodeURIComponent(fileName)}`;
  }

  resolveUploadPath(folder, fileName) {
    const folderPath = UPLOAD_FOLDERS[folder];

    if (!folderPath) {
      throw new AppError("Upload folder is invalid.", 422, "INVALID_UPLOAD_FOLDER");
    }

    const resolvedPath = path.resolve(folderPath, fileName);
    const resolvedFolder = path.resolve(folderPath);

    if (!resolvedPath.startsWith(`${resolvedFolder}${path.sep}`)) {
      throw new AppError("File path is invalid.", 422, "INVALID_FILE_PATH");
    }

    return resolvedPath;
  }

  async getFileStats(filePath) {
    try {
      return await fs.stat(filePath);
    } catch {
      throw new AppError("Uploaded file was not found.", 404, "UPLOAD_FILE_NOT_FOUND");
    }
  }
}

function isR2Configured() {
  return Boolean(
    appConfig.r2AccessKeyId
    && appConfig.r2SecretAccessKey
    && appConfig.r2BucketName
    && appConfig.r2Endpoint
    && appConfig.r2PublicUrl
  );
}

function createR2Client() {
  return new S3Client({
    region: appConfig.r2Region || "auto",
    endpoint: appConfig.r2Endpoint,
    credentials: {
      accessKeyId: appConfig.r2AccessKeyId,
      secretAccessKey: appConfig.r2SecretAccessKey
    }
  });
}

function createR2ObjectKey(extension) {
  const folder = String(appConfig.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
  return `${folder}/${Date.now()}-${crypto.randomUUID()}${extension}`;
}


function createDerivativeObjectKey(originalObjectKey, suffix) {
  const parsed = path.parse(originalObjectKey);
  return `${parsed.dir ? `${parsed.dir}/` : ""}${parsed.name}-${suffix}.webp`;
}

function createR2PublicUrl(objectKey) {
  return `${String(appConfig.r2PublicUrl || "").replace(/\/+$/, "")}/${objectKey}`;
}

function normalizeImageExtension(file) {
  const extension = path.extname(file.originalname || "").toLowerCase();
  if ([".jpg", ".jpeg", ".png", ".webp"].includes(extension)) return extension;
  const mimeExtensions = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp"
  };
  return mimeExtensions[file.mimetype] || extension || ".jpg";
}

function isHttpsUrl(value) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}
