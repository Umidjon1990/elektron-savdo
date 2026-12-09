// Emergency restore of a backup made by server/backup.ts.
//   DATABASE_URL=... npx tsx script/restore-backup.ts backups/db-2026-12-10-0300.ndjson.gz --confirm
// Existing rows are kept (ON CONFLICT DO NOTHING); restore into an EMPTY database
// for a full recovery. The file may be a local path or an R2 key.
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import pg from "pg";

const [source, flag] = process.argv.slice(2);
if (!source || flag !== "--confirm") { console.error("Foydalanish: restore-backup.ts <fayl yoki R2 kaliti> --confirm"); process.exit(1); }

async function load(): Promise<Buffer> {
  if (fs.existsSync(source)) return fs.readFileSync(source);
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const { s3Client, R2_BUCKET_NAME } = await import("../server/integrations/r2");
  const o = await s3Client.send(new GetObjectCommand({ Bucket: R2_BUCKET_NAME, Key: source }));
  return Buffer.from(await (o.Body as any).transformToByteArray());
}

const text = gunzipSync(await load()).toString("utf8");
const byTable = new Map<string, any[]>();
for (const line of text.split("\n")) {
  if (!line) continue;
  const o = JSON.parse(line);
  if (!byTable.has(o.t)) byTable.set(o.t, []);
  if (o.r) byTable.get(o.t)!.push(o.r);
}
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const c = await pool.connect();
try {
  await c.query("BEGIN");
  await c.query("SET LOCAL session_replication_role = replica").catch(() => console.warn("FK tekshiruvi o'chirilmadi (superuser emas)"));
  for (const [t, rows] of byTable) {
    for (let i = 0; i < rows.length; i += 500) {
      await c.query(`INSERT INTO "${t}" SELECT * FROM json_populate_recordset(null::"${t}", $1::json) ON CONFLICT DO NOTHING`, [JSON.stringify(rows.slice(i, i + 500))]);
    }
    console.log(`${t}: ${rows.length}`);
  }
  await c.query("COMMIT");
  console.log("Tiklash tugadi");
} catch (e) { await c.query("ROLLBACK"); console.error("Xato, hech narsa o'zgarmadi:", (e as Error).message); process.exit(1); }
finally { c.release(); await pool.end(); }
