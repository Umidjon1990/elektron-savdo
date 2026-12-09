import type { Express, Request, Response } from "express";
import { isR2Configured, getPresignedUploadUrl, getPresignedDownloadUrl, generateObjectKey, getPublicUrl, s3Client, R2_BUCKET_NAME } from "./r2";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import sharp from "sharp";

const ALLOWED_WIDTHS = [160, 320, 640, 1024];
// Small in-memory LRU of ready thumbnails (bounded by bytes).
const THUMB_CACHE_MAX_BYTES = 96 * 1024 * 1024;
let thumbBytes = 0;
const thumbCache = new Map<string, Buffer>();
const inflight = new Map<string, Promise<Buffer | null>>();
let running = 0;
const waiters: Array<() => void> = [];
sharp.concurrency(2);
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 3) await new Promise<void>(r => waiters.push(r));
  running++;
  try { return await fn(); } finally { running--; waiters.shift()?.(); }
}
function remember(k: string, buf: Buffer) {
  thumbCache.set(k, buf); thumbBytes += buf.length;
  for (const [key, val] of thumbCache) {
    if (thumbBytes <= THUMB_CACHE_MAX_BYTES) break;
    thumbCache.delete(key); thumbBytes -= val.length;
  }
}
function makeThumbnail(key: string, width: number): Promise<Buffer | null> {
  const k = `${width}:${key}`;
  const existing = inflight.get(k);
  if (existing) return existing;
  const job = slot(async () => {
    try {
      const obj = await s3Client.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key }));
      const body = obj.Body as any;
      if (!body) return null;
      const input = Buffer.from(await body.transformToByteArray());
      if (input.length > 40 * 1024 * 1024) return null;
      const out = await sharp(input, { failOn: "none" }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 72 }).toBuffer();
      remember(k, out);
      return out;
    } catch (e) {
      console.error("Thumbnail failed", key, (e as Error).message);
      return null;
    }
  }).finally(() => inflight.delete(k));
  inflight.set(k, job);
  return job;
}



async function handleUploadRequest(req: Request, res: Response) {
  try {
    if (!isR2Configured()) {
      return res.status(503).json({ 
        error: "R2 storage not configured",
        message: "Please configure R2 credentials in environment variables"
      });
    }

    const { filename, name, contentType } = req.body;
    const actualFilename = filename || name;

    if (!actualFilename || !contentType) {
      return res.status(400).json({ error: "filename and contentType are required" });
    }

    const objectKey = generateObjectKey(actualFilename);
    const uploadUrl = await getPresignedUploadUrl(objectKey, contentType);
    const publicUrl = getPublicUrl(objectKey);

    res.json({
      uploadUrl,
      objectKey,
      publicUrl,
    });
  } catch (error) {
    console.error("Error generating presigned URL:", error);
    res.status(500).json({ error: "Failed to generate upload URL" });
  }
}

export function registerR2Routes(app: Express): void {
  app.post("/api/r2/request-url", handleUploadRequest);
  app.post("/api/uploads/request-url", handleUploadRequest);

  app.get("/r2/:key(*)", async (req: Request, res: Response) => {
    try {
      if (!isR2Configured()) {
        return res.status(503).json({ error: "R2 storage not configured" });
      }

      const key = req.params.key;
      const width = ALLOWED_WIDTHS.find(w => w === Number(req.query.w));

      if (width) {
        // Resized WebP thumbnail: phone photos are several MB, a card needs ~300px.
        const hit = thumbCache.get(`${width}:${key}`);
        if (hit) {
          res.setHeader("Content-Type", "image/webp");
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          res.setHeader("X-Thumb-Cache", "hit");
          return res.end(hit);
        }
        const out = await makeThumbnail(key, width);
        if (out) {
          res.setHeader("Content-Type", "image/webp");
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          return res.end(out);
        }
        // fall through to the original on any failure
      }

      const command = new GetObjectCommand({
        Bucket: R2_BUCKET_NAME,
        Key: key,
      });

      const response = await s3Client.send(command);
      
      if (response.ContentType) {
        res.setHeader("Content-Type", response.ContentType);
      }
      if (response.ContentLength) {
        res.setHeader("Content-Length", response.ContentLength);
      }
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      
      if (response.Body) {
        const stream = response.Body as NodeJS.ReadableStream;
        stream.pipe(res);
      } else {
        res.status(404).json({ error: "Object not found" });
      }
    } catch (error) {
      console.error("Error getting object:", error);
      res.status(404).json({ error: "Object not found" });
    }
  });
}
