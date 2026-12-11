/**
 * Upload service.
 * It manages uploaded file metadata, safe preview URLs, and file deletion without product-specific logic.
 */
import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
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
  constructor(options = {}) {
    super();
    this.config = options.config || appConfig;
    this.s3Client = options.s3Client || (isR2Configured(this.config) ? createR2Client(this.config) : null);
    this.privateS3Client = options.privateS3Client || (isPrivateR2Configured(this.config) ? createPrivateR2Client(this.config) : null);
  }

  async createUploadedImagePayload(file) {
    if (!file) {
      throw new AppError("Uploaded file is required.", 422, "UPLOAD_FILE_REQUIRED");
    }

    if (!this.s3Client || !isR2Configured(this.config)) {
      throw new AppError("Cloudflare R2 upload storage is not configured.", 500, "UPLOAD_STORAGE_NOT_CONFIGURED");
    }

    const extension = normalizeImageExtension(file);
    const objectKey = createR2ObjectKey(extension, this.config);
    await this.uploadR2Object(objectKey, file.buffer, file.mimetype);
    const derivatives = await this.createImageDerivatives(file, objectKey);

    const url = createR2PublicUrl(objectKey, this.config);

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

  async createReviewMediaPayload(file, mediaType, ownerId, principal) {
    this.ensurePrivateStorageConfigured();
    const isImage = mediaType === "image";
    const extension = isImage ? ".webp" : (file.mimetype === "video/webm" ? ".webm" : ".mp4");
    const objectKey = privateObjectKey("reviews", ownerId, extension);
    let body = file.buffer;
    const mimeType = isImage ? "image/webp" : file.mimetype;
    if (isImage) {
      body = await sharp(file.buffer, { failOn: "error" })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
    }
    await this.uploadPrivateR2Object(objectKey, body, mimeType);
    return { mediaType, url: privateMediaRef(objectKey), previewUrl: this.createPrivateMediaUrl(objectKey, { principal }), objectKey, mimeType, sizeBytes: body.length };
  }

  async createSupportMediaPayload(file, ownerId, principal) {
    this.ensurePrivateStorageConfigured();
    const isImage = String(file?.mimetype || "").startsWith("image/");
    const allowedVideo = ["video/mp4", "video/webm"].includes(file?.mimetype);
    if (!file?.buffer || (!isImage && !allowedVideo)) throw new AppError("Chỉ hỗ trợ ảnh và video MP4/WebM.", 422, "SUPPORT_MEDIA_TYPE_INVALID");
    const extension = isImage ? ".webp" : (file.mimetype === "video/webm" ? ".webm" : ".mp4");
    const objectKey = privateObjectKey("support", ownerId, extension);
    let body = file.buffer;
    const mimeType = isImage ? "image/webp" : file.mimetype;
    if (isImage) body = await sharp(file.buffer, { failOn: "error" }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
    await this.uploadPrivateR2Object(objectKey, body, mimeType);
    return { type: isImage ? "image" : "video", url: privateMediaRef(objectKey), previewUrl: this.createPrivateMediaUrl(objectKey, { principal }), objectKey, mimeType, sizeBytes: body.length };
  }

  async createReturnMediaPayload(file, mediaType, ownerId, principal) {
    this.ensurePrivateStorageConfigured();
    const isImage = mediaType === "image";
    const extension = isImage ? ".webp" : (file.mimetype === "video/webm" ? ".webm" : ".mp4");
    const objectKey = privateObjectKey("returns", ownerId, extension);
    let body = file.buffer;
    const mimeType = isImage ? "image/webp" : file.mimetype;
    if (isImage) {
      body = await sharp(file.buffer, { failOn: "error" })
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 80, effort: 4 })
        .toBuffer();
    }
    await this.uploadPrivateR2Object(objectKey, body, mimeType);
    return { mediaType, url: privateMediaRef(objectKey), previewUrl: this.createPrivateMediaUrl(objectKey, { principal }), objectKey, mimeType, sizeBytes: body.length };
  }

  async createShippingMediaPayload(file, ownerId, principal) {
    this.ensurePrivateStorageConfigured();
    if (!file?.buffer || !String(file.mimetype || "").startsWith("image/")) throw new AppError("Delivery proof must be an image.", 422, "INVALID_DELIVERY_PROOF");
    const objectKey = privateObjectKey("shipping", ownerId, ".webp");
    const body = await sharp(file.buffer, { failOn: "error" }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
    await this.uploadPrivateR2Object(objectKey, body, "image/webp");
    return { url: privateMediaRef(objectKey), previewUrl: this.createPrivateMediaUrl(objectKey, { principal }), objectKey, mimeType: "image/webp", size: body.length };
  }

  async deleteReturnMedia(objectKey) {
    return this.deletePrivateMedia(objectKey, "returns");
  }

  async deleteReviewMedia(objectKey) {
    return this.deletePrivateMedia(objectKey, "reviews");
  }

  async uploadPrivateR2Object(objectKey, body, contentType) {
    this.ensurePrivateStorageConfigured();
    if (!isPrivateObjectKey(objectKey)) throw new AppError("Private media key is invalid.", 422, "PRIVATE_MEDIA_KEY_INVALID");
    await this.privateS3Client.send(new PutObjectCommand({
      Bucket: this.config.r2PrivateBucketName, Key: objectKey, Body: body, ContentType: contentType,
      CacheControl: "private, no-store, max-age=0"
    }));
  }

  ensurePrivateStorageConfigured() {
    if (this.config.privateMediaWritesEnabled !== true) {
      throw new AppError("Private media uploads are temporarily unavailable.", 503, "PRIVATE_MEDIA_WRITES_DISABLED");
    }
    if (!this.privateS3Client || !isPrivateR2Configured(this.config)) throw new AppError("Private media storage is not configured.", 503, "PRIVATE_MEDIA_STORAGE_NOT_CONFIGURED");
  }

  async deletePrivateMedia(objectKey, expectedCategory) {
    if (!this.privateS3Client || !isPrivateR2Configured(this.config) || !isPrivateObjectKey(objectKey, expectedCategory)) return false;
    await this.privateS3Client.send(new DeleteObjectCommand({ Bucket: this.config.r2PrivateBucketName, Key: objectKey }));
    return true;
  }

  createPrivateMediaUrl(objectKey, { allowLegacy = false, allowLegacyShipping = false, ttlSeconds = 600, principal } = {}) {
    const legacyShipping = Boolean(allowLegacyShipping && isLegacyShippingProofKey(objectKey, this.config));
    const bucket = isPrivateObjectKey(objectKey) ? "private" : (allowLegacy && isLegacyPrivateObjectKey(objectKey, this.config)) || legacyShipping ? "legacy" : null;
    if (!bucket || (bucket === "private" && !isPrivateR2Configured(this.config)) || (bucket === "legacy" && !isR2Configured(this.config))) throw new AppError("Private media reference is invalid or unavailable.", 404, "PRIVATE_MEDIA_NOT_FOUND");
    const boundPrincipal = normalizePrivateMediaPrincipal(principal);
    const issuedAt = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({ key: objectKey, bucket, principal: boundPrincipal, ...(legacyShipping ? { legacyShipping: true } : {}), iat: issuedAt, exp: issuedAt + Math.min(Math.max(Number(ttlSeconds) || 600, 30), 600) });
    const apiOrigin = this.config.env === "production" ? "" : String(this.config.publicBackendOrigin || "").replace(/\/+$/, "");
    return `${apiOrigin}${this.config.apiPrefix}/media/private/${signPrivateMediaToken(payload, this.config.jwtAccessSecret)}`;
  }

  createLegacyPrivateMediaUrl(value, { category, ttlSeconds = 600, principal } = {}) {
    if (!isR2Configured(this.config) || !["reviews", "support", "returns"].includes(category)) {
      throw new AppError("Legacy private media reference is invalid or unavailable.", 404, "PRIVATE_MEDIA_NOT_FOUND");
    }
    let url;
    let publicBase;
    try {
      url = new URL(String(value || ""));
      publicBase = new URL(this.config.r2PublicUrl);
    } catch {
      throw new AppError("Legacy private media reference is invalid or unavailable.", 404, "PRIVATE_MEDIA_NOT_FOUND");
    }
    if (url.origin !== publicBase.origin) throw new AppError("Legacy private media reference is invalid or unavailable.", 404, "PRIVATE_MEDIA_NOT_FOUND");
    const root = String(this.config.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
    const basePath = publicBase.pathname.replace(/\/+$/, "");
    const expectedPrefix = `${basePath}/${root}/${category}/`;
    if (!url.pathname.startsWith(expectedPrefix)) throw new AppError("Legacy private media reference is invalid or unavailable.", 404, "PRIVATE_MEDIA_NOT_FOUND");
    let fileName;
    try { fileName = decodeURIComponent(url.pathname.slice(expectedPrefix.length)); }
    catch { throw new AppError("Legacy private media reference is invalid or unavailable.", 404, "PRIVATE_MEDIA_NOT_FOUND"); }
    if (!/^[A-Za-z0-9-]+\.(?:webp|mp4|webm)$/i.test(fileName)) throw new AppError("Legacy private media reference is invalid or unavailable.", 404, "PRIVATE_MEDIA_NOT_FOUND");
    return this.createPrivateMediaUrl(`${root}/${category}/${fileName}`, { allowLegacy: true, ttlSeconds, principal });
  }

  async getPrivateMedia(token, range = null, principal = null) {
    const claims = verifyPrivateMediaToken(token, this.config.jwtAccessSecret, this.config);
    const boundPrincipal = normalizePrivateMediaPrincipal(principal, false);
    if (!claims || !boundPrincipal || !samePrivateMediaPrincipal(claims.principal, boundPrincipal)) throw new AppError("Private media link is invalid, expired, or unavailable to this session.", 403, "PRIVATE_MEDIA_ACCESS_DENIED");
    const client = claims.bucket === "private" ? this.privateS3Client : this.s3Client;
    const bucket = claims.bucket === "private" ? this.config.r2PrivateBucketName : this.config.r2BucketName;
    if (!client || !bucket) throw new AppError("Private media storage is unavailable.", 503, "PRIVATE_MEDIA_STORAGE_NOT_CONFIGURED");
    try {
      const rangeHeader = normalizeByteRange(range);
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: claims.key, ...(rangeHeader ? { Range: rangeHeader } : {}) }));
      return { body: result.Body, contentType: safeMediaType(result.ContentType), contentLength: result.ContentLength, contentRange: result.ContentRange, statusCode: Number(result.$metadata?.httpStatusCode) === 206 ? 206 : 200 };
    } catch (error) {
      if (error?.name === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404) throw new AppError("Private media was not found.", 404, "PRIVATE_MEDIA_NOT_FOUND");
      throw error;
    }
  }

  async uploadR2Object(objectKey, body, contentType) {
    await this.s3Client.send(new PutObjectCommand({
      Bucket: this.config.r2BucketName,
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
          url: createR2PublicUrl(objectKey, this.config)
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

  async getLocalDownload(folder, fileName) {
    if (!new Set(["files", "temp"]).has(folder)) throw new AppError("File folder is invalid.", 422, "INVALID_UPLOAD_FOLDER");
    const filePath = this.resolveUploadPath(folder, fileName);
    const stats = await this.getFileStats(filePath);
    return { filePath, size: stats.size, mimeType: folder === "files" ? "application/octet-stream" : "application/octet-stream" };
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
    if (folder !== "images") return `${this.config.apiPrefix}/uploads/download/${encodeURIComponent(folder)}/${encodeURIComponent(fileName)}`;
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

function isR2Configured(config = appConfig) {
  return Boolean(
    config.r2AccessKeyId
    && config.r2SecretAccessKey
    && config.r2BucketName
    && config.r2Endpoint
    && config.r2PublicUrl
  );
}

function isPrivateR2Configured(config = appConfig) {
  return Boolean(config.r2PrivateAccessKeyId && config.r2PrivateSecretAccessKey && config.r2PrivateBucketName && config.r2Endpoint && config.r2PrivateBucketName !== config.r2BucketName);
}

function createR2Client(config = appConfig) {
  return new S3Client({
    region: config.r2Region || "auto",
    endpoint: config.r2Endpoint,
    credentials: {
      accessKeyId: config.r2AccessKeyId,
      secretAccessKey: config.r2SecretAccessKey
    }
  });
}

function createPrivateR2Client(config = appConfig) {
  return new S3Client({
    region: config.r2Region || "auto",
    endpoint: config.r2Endpoint,
    credentials: { accessKeyId: config.r2PrivateAccessKeyId, secretAccessKey: config.r2PrivateSecretAccessKey }
  });
}

function privateObjectKey(category, ownerId, extension) {
  if (!isSafeOwnerId(ownerId) || !["reviews", "support", "returns", "shipping"].includes(category)) {
    throw new AppError("Private media owner or category is invalid.", 422, "PRIVATE_MEDIA_KEY_INVALID");
  }
  return `private/${category}/${Number(ownerId)}/${Date.now()}-${crypto.randomUUID()}${extension}`;
}

function isPrivateObjectKey(value, expectedCategory = null) {
  const match = /^private\/(reviews|support|returns|shipping)\/([1-9]\d{0,15})\/[A-Za-z0-9-]+\.(?:webp|mp4|webm)$/.exec(String(value || ""));
  return Boolean(match && (!expectedCategory || match[1] === expectedCategory));
}

function isLegacyPrivateObjectKey(value, config = appConfig) {
  const key = String(value || "");
  const root = String(config.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
  return new RegExp(`^${escapeRegExp(root)}/(reviews|support|returns)/[A-Za-z0-9-]+\\.(?:webp|mp4|webm)$`).test(key);
}

function isLegacyShippingProofKey(value, config = appConfig) {
  const key = String(value || "");
  const root = String(config.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
  return new RegExp(`^${escapeRegExp(root)}/[A-Za-z0-9-]+\\.(?:jpg|jpeg|png|webp)$`, "i").test(key);
}

function isSafeOwnerId(value) { return Number.isSafeInteger(Number(value)) && Number(value) > 0; }

function safeMediaType(value) {
  const type = String(value || "application/octet-stream").toLowerCase();
  return ["image/webp", "image/jpeg", "image/png", "video/mp4", "video/webm"].includes(type) ? type : "application/octet-stream";
}

function normalizeByteRange(value) {
  const range = String(value || "").trim();
  if (!range) return null;
  if (range.length > 80 || !/^bytes=\d*-\d*(?:,\d*-\d*)*$/.test(range) || range.includes(",") || range === "bytes=-") {
    throw new AppError("Requested media range is invalid.", 416, "PRIVATE_MEDIA_RANGE_INVALID");
  }
  return range;
}

function escapeRegExp(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

export function privateMediaRef(objectKey) { return `private-media://${objectKey}`; }

export function privateMediaObjectKey(reference) {
  const value = String(reference || "");
  return value.startsWith("private-media://") ? value.slice("private-media://".length) : null;
}

export function privateMediaCategory(claims, config = appConfig) {
  const key = String(claims?.key || "");
  if (claims?.bucket === "private") {
    const match = /^private\/(reviews|support|returns|shipping)\//.exec(key);
    return match?.[1] || null;
  }
  if (claims?.bucket !== "legacy") return null;
  const root = String(config.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
  const match = new RegExp(`^${escapeRegExp(root)}/(reviews|support|returns)/`).exec(key);
  if (match) return match[1];
  return claims.legacyShipping === true && isLegacyShippingProofKey(key, config) ? "shipping" : null;
}

export function signPrivateMediaToken(payload, secret = appConfig.jwtAccessSecret) {
  const key = crypto.createHash("sha256").update(String(secret)).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(String(payload), "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${encrypted.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}`;
}

export function verifyPrivateMediaToken(token, secret = appConfig.jwtAccessSecret, config = appConfig) {
  const [ivValue, encryptedValue, tagValue, extra] = String(token || "").split(".");
  if (!ivValue || !encryptedValue || !tagValue || extra || ![ivValue, encryptedValue, tagValue].every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return null;
  try {
    const key = crypto.createHash("sha256").update(String(secret)).digest();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedValue, "base64url")), decipher.final()]);
    const claims = JSON.parse(decrypted.toString("utf8"));
    if (!Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)
      || claims.iat > Math.floor(Date.now() / 1000) + 30
      || claims.exp <= Math.floor(Date.now() / 1000)
      || claims.exp - claims.iat > 600
      || claims.exp <= claims.iat) return null;
    const principal = normalizePrivateMediaPrincipal(claims.principal, false);
    if (!principal || !samePrivateMediaPrincipal(claims.principal, principal)) return null;
    claims.principal = principal;
    if (claims.bucket === "private" && isPrivateObjectKey(claims.key)) return claims;
    if (claims.bucket === "legacy" && (isLegacyPrivateObjectKey(claims.key, config) || claims.legacyShipping === true && isLegacyShippingProofKey(claims.key, config))) return claims;
    return null;
  } catch { return null; }
}

function normalizePrivateMediaPrincipal(value, throwOnInvalid = true) {
  const invalid = () => {
    if (throwOnInvalid) throw new AppError("A verified account session is required to access private media.", 403, "PRIVATE_MEDIA_PRINCIPAL_REQUIRED");
    return null;
  };
  const id = String(value?.id ?? value?.sub ?? "");
  const role = String(value?.role || "").toUpperCase();
  const expectedAudience = role === "SHIPPER" ? "shipper" : ["ADMIN", "STAFF"].includes(role) ? "admin" : role === "CUSTOMER" ? "customer" : null;
  const sessionAudience = String(value?.sessionAudience || value?.audience || "").toLowerCase();
  const authVersion = Number(value?.authVersion ?? 0);
  if (!/^[1-9]\d{0,15}$/.test(id) || !expectedAudience || sessionAudience !== expectedAudience || !Number.isSafeInteger(authVersion) || authVersion < 0) return invalid();
  return { id, role, sessionAudience, authVersion };
}

function samePrivateMediaPrincipal(left, right) {
  const a = normalizePrivateMediaPrincipal(left, false);
  const b = normalizePrivateMediaPrincipal(right, false);
  return Boolean(a && b && a.id === b.id && a.role === b.role && a.sessionAudience === b.sessionAudience && a.authVersion === b.authVersion);
}

function createR2ObjectKey(extension, config = appConfig) {
  const folder = String(config.r2Folder || "products").replace(/^\/+|\/+$/g, "") || "products";
  return `${folder}/${Date.now()}-${crypto.randomUUID()}${extension}`;
}


function createDerivativeObjectKey(originalObjectKey, suffix) {
  const parsed = path.parse(originalObjectKey);
  return `${parsed.dir ? `${parsed.dir}/` : ""}${parsed.name}-${suffix}.webp`;
}

function createR2PublicUrl(objectKey, config = appConfig) {
  return `${String(config.r2PublicUrl || "").replace(/\/+$/, "")}/${objectKey}`;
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
