import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import path from "path";
import { runMigrations } from "./migrate";
import compression from "compression";
import helmet from "helmet";
import { startBackupScheduler } from "./backup";
import rateLimit from "express-rate-limit";
import { tenantFromSlug } from "./tenant";

const app = express();
const httpServer = createServer(app);

app.set("trust proxy", 1);
app.use(helmet({
  // CSP is left off on purpose: the app loads inline scripts, QR images and R2 media.
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));
app.use(compression());

const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "So'rovlar limiti oshdi, 1 daqiqadan keyin qaytadan urinib ko'ring" },
  validate: { xForwardedForHeader: false },
});
app.use("/api/", apiLimiter);

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: "Juda ko'p urinish, 15 daqiqadan keyin qaytadan urinib ko'ring" },
  validate: { xForwardedForHeader: false },
});
app.use("/api/auth/", authLimiter);

app.use("/assets", express.static(path.resolve(process.cwd(), "attached_assets"), { maxAge: "7d" }));
app.use(express.static(path.resolve(process.cwd(), "client/public")));

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(
  express.json({
    limit: '5mb',
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false, limit: '5mb' }));

app.use(tenantFromSlug);

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

const isDev = process.env.NODE_ENV !== "production";

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let responseSummary: string | undefined;

  if (isDev) {
    const originalResJson = res.json;
    res.json = function (bodyJson, ...args) {
      if (Array.isArray(bodyJson)) {
        responseSummary = `[${bodyJson.length} items]`;
      } else if (bodyJson && typeof bodyJson === "object") {
        const keys = Object.keys(bodyJson);
        responseSummary = `{${keys.slice(0, 8).join(",")}${keys.length > 8 ? ",…" : ""}}`;
      } else if (bodyJson !== undefined) {
        responseSummary = String(bodyJson).slice(0, 200);
      }
      return originalResJson.apply(res, [bodyJson, ...args]);
    };
  }

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      // Routine production successes create substantial console I/O under
      // load. Keep only slow requests and failures outside development.
      if (!isDev && res.statusCode < 400 && duration < 1000) return;

      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (isDev && responseSummary) {
        logLine += ` :: ${responseSummary}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  // Run database migrations on startup
  await runMigrations();
  
  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      reusePort: true,
    },
    () => {
      log(`serving on port ${port}`);
      startBackupScheduler();
    },
  );
})();
