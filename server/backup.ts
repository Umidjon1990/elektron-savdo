import { gzipSync } from "node:zlib";
import type { Express, RequestHandler } from "express";
import { ListObjectsV2Command, PutObjectCommand, DeleteObjectsCommand } from "@aws-sdk/client-s3";
import { pool } from "./db";
import { isR2Configured, s3Client, R2_BUCKET_NAME } from "./integrations/r2";

// Nightly logical backup of every public table to R2 (Railway's own backups need
// the Pro plan). One gzip NDJSON file per run: {"t":"table","r":{row}} per line.
// Restore with: npx tsx script/restore-backup.ts <file.ndjson.gz> --confirm
const PREFIX = "backups/";
const KEEP = 21;
const TZ_OFFSET_MS = 5 * 3600 * 1000; // Asia/Tashkent
let running = false;

const tashkent = () => new Date(Date.now() + TZ_OFFSET_MS);
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export async function runBackup(): Promise<{ key: string; bytes: number; tables: number; rows: number }> {
  if (!isR2Configured()) throw new Error("R2 sozlanmagan");
  if (running) throw new Error("Zaxira nusxa allaqachon olinmoqda");
  running = true;
  try {
    const client = await pool.connect();
    const lines: string[] = [];
    let tables = 0, rows = 0;
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const list = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1");
      for (const { table_name } of list.rows) {
        const res = await client.query(`SELECT * FROM "${String(table_name).replace(/"/g, '""')}"`);
        tables++;
        lines.push(JSON.stringify({ t: table_name, n: res.rows.length }));
        for (const r of res.rows) { lines.push(JSON.stringify({ t: table_name, r })); rows++; }
      }
      await client.query("COMMIT");
    } catch (e) { await client.query("ROLLBACK").catch(() => {}); throw e; }
    finally { client.release(); }

    const body = gzipSync(Buffer.from(lines.join("\n"), "utf8"));
    const now = tashkent();
    const key = `${PREFIX}db-${dayKey(now)}-${now.toISOString().slice(11, 16).replace(":", "")}.ndjson.gz`;
    await s3Client.send(new PutObjectCommand({ Bucket: R2_BUCKET_NAME, Key: key, Body: body, ContentType: "application/gzip" }));
    await prune();
    console.log(`[backup] ${key} ${body.length} bayt, ${tables} jadval, ${rows} qator`);
    return { key, bytes: body.length, tables, rows };
  } finally { running = false; }
}

async function listBackups() {
  const out = await s3Client.send(new ListObjectsV2Command({ Bucket: R2_BUCKET_NAME, Prefix: PREFIX }));
  return (out.Contents || []).filter(o => o.Key).sort((a, b) => a.Key!.localeCompare(b.Key!));
}

async function prune() {
  const all = await listBackups();
  const old = all.slice(0, Math.max(0, all.length - KEEP));
  if (old.length) await s3Client.send(new DeleteObjectsCommand({ Bucket: R2_BUCKET_NAME, Delete: { Objects: old.map(o => ({ Key: o.Key! })) } }));
}

async function ensureToday() {
  try {
    if (!isR2Configured()) return;
    const now = tashkent();
    if (now.getUTCHours() < 3) return; // after 03:00 Tashkent, when the shop is quiet
    const today = `${PREFIX}db-${dayKey(now)}`;
    if ((await listBackups()).some(o => o.Key!.startsWith(today))) return;
    await runBackup();
  } catch (e) { console.error("[backup] xato:", (e as Error).message); }
}

export function startBackupScheduler() {
  if (process.env.NODE_ENV !== "production") return;
  setTimeout(ensureToday, 60_000);
  setInterval(ensureToday, 30 * 60_000).unref();
}

export function registerBackupRoutes(app: Express, deps: { auth: RequestHandler; superOnly: RequestHandler }) {
  app.get("/api/admin/backups", deps.auth, deps.superOnly, async (_req, res) => {
    try { res.json((await listBackups()).map(o => ({ key: o.Key, bytes: o.Size, at: o.LastModified })).reverse()); }
    catch (e) { res.status(500).json({ error: (e as Error).message }); }
  });
  app.post("/api/admin/backups/run", deps.auth, deps.superOnly, async (_req, res) => {
    try { res.json(await runBackup()); }
    catch (e) { res.status(500).json({ error: (e as Error).message }); }
  });
}
