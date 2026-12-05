import crypto from "crypto";
import path from "path";
import type { Request, Response, NextFunction } from "express";

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
const REVOKED_JTIS = new Map<string, number>();

function getSigningSecret(): string {
  return process.env.ADMIN_SESSION_SECRET || EPHEMERAL_SECRET;
}

function pruneRevokedTokens() {
  const now = Date.now();
  for (const [jti, exp] of REVOKED_JTIS.entries()) {
    if (exp <= now) {
      REVOKED_JTIS.delete(jti);
    }
  }
}

export function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function isSafeYouTubeCaptionUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== "443") return false;
    const host = parsed.hostname.toLowerCase();
    const isAllowedHost =
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host.endsWith(".googlevideo.com");
    if (!isAllowedHost) return false;
    if (host.includes("youtube.com") && !parsed.pathname.startsWith("/api/timedtext")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSafeYouTubeThumbnailUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || !raw.trim()) return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password || (parsed.port && parsed.port !== "443")) return false;
    const host = parsed.hostname.toLowerCase();
    return host === "i.ytimg.com" || host === "img.youtube.com";
  } catch {
    return false;
  }
}

export function sanitizeFilename(raw: unknown): string {
  const str = typeof raw === "string" ? raw : "document";
  const base = path.basename(str).replace(/[^\w.\- ()]/g, "_").trim();
  return (base || "document").slice(0, 180);
}

export function stripDangerousKeys(obj: unknown): void {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj)) {
    obj.forEach(stripDangerousKeys);
    return;
  }
  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      delete record[key];
    } else {
      stripDangerousKeys(record[key]);
    }
  }
}

export function isValidSafeId(raw: unknown): raw is string {
  return typeof raw === "string" && /^[a-zA-Z0-9_-]{1,120}$/.test(raw.trim());
}

export function isValidEmail(raw: unknown): raw is string {
  return (
    typeof raw === "string" &&
    raw.trim().length >= 3 &&
    raw.trim().length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim())
  );
}

export function sanitizeString(raw: unknown, maxLen = 500): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, maxLen);
}

export function sanitizeStringArray(raw: unknown, maxItems = 50, maxItemLen = 200): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .slice(0, maxItems)
    .map((item) => item.trim().slice(0, maxItemLen));
}

const ALLOWED_CLASS_LEVELS = new Set(["11th", "12th"]);
const ALLOWED_SUBJECTS = new Set(["Biology", "Physics", "Chemistry", "Mathematics"]);
const ALLOWED_ATTACHMENT_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);

function hasBytesPrefix(buf: Buffer, prefix: number[]): boolean {
  return buf.length >= prefix.length && prefix.every((b, idx) => buf[idx] === b);
}

export function matchesMimeMagicBytes(mimeType: string, buf: Buffer): boolean {
  switch (mimeType) {
    case "application/pdf":
      return hasBytesPrefix(buf, [0x25, 0x50, 0x44, 0x46]); // %PDF
    case "image/png":
      return hasBytesPrefix(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
    case "image/jpg":
      return hasBytesPrefix(buf, [0xff, 0xd8, 0xff]);
    case "image/webp":
      return (
        buf.length >= 12 &&
        hasBytesPrefix(buf, [0x52, 0x49, 0x46, 0x46]) &&
        buf.subarray(8, 12).toString("ascii") === "WEBP"
      );
    default:
      return false;
  }
}

export function validatePdfBase64(raw: unknown): { valid: boolean; error?: string; value?: string } {
  if (raw === undefined || raw === null || raw === "") return { valid: true, value: "" };
  if (typeof raw !== "string") return { valid: false, error: "Invalid PDF base64 payload." };
  const cleaned = raw.trim();
  if (cleaned.length > 16 * 1024 * 1024) {
    return { valid: false, error: "Encoded PDF exceeds maximum allowed size." };
  }
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(cleaned)) {
    return { valid: false, error: "Invalid base64 encoding for PDF payload." };
  }
  const head = Buffer.from(cleaned.slice(0, 32), "base64");
  if (!matchesMimeMagicBytes("application/pdf", head)) {
    return { valid: false, error: "Invalid PDF file signature in payload." };
  }
  return { valid: true, value: cleaned };
}

export function validateAttachedFile(raw: unknown): {
  valid: boolean;
  error?: string;
  file?: { name: string; mimeType: string; base64: string };
} {
  if (raw === undefined || raw === null) return { valid: true };
  if (typeof raw !== "object") {
    return { valid: false, error: "Invalid attachment payload." };
  }
  const obj = raw as Record<string, unknown>;
  const name = sanitizeFilename(obj.name || "attachment");
  const mimeType = sanitizeString(obj.mimeType, 100).toLowerCase();
  const base64 = typeof obj.base64 === "string" ? obj.base64.trim() : "";

  if (!ALLOWED_ATTACHMENT_MIMES.has(mimeType)) {
    return {
      valid: false,
      error: "Unsupported attachment type. Only PDF, PNG, JPEG, and WEBP files are allowed.",
    };
  }

  // ~10MB decoded max (~14MB base64)
  if (base64.length > 14 * 1024 * 1024) {
    return { valid: false, error: "Attached file exceeds the 10MB limit." };
  }

  if (base64.length > 0) {
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(base64)) {
      return { valid: false, error: "Invalid base64 attachment encoding." };
    }
    const headerBuf = Buffer.from(base64.slice(0, 64), "base64");
    if (!matchesMimeMagicBytes(mimeType, headerBuf)) {
      return {
        valid: false,
        error: "Attachment file content does not match its declared MIME type.",
      };
    }
  }

  return {
    valid: true,
    file: { name: name || "attachment", mimeType, base64 },
  };
}

export function validateMessages(
  raw: unknown
): Array<{ role: "user" | "model"; content: string }> | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const cleaned: Array<{ role: "user" | "model"; content: string }> = [];
  for (const item of raw.slice(-30)) {
    if (!item || typeof item !== "object") continue;
    const msg = item as Record<string, unknown>;
    const role = msg.role === "model" ? "model" : "user";
    const content = sanitizeString(msg.content, 12000);
    if (content) cleaned.push({ role, content });
  }
  return cleaned.length > 0 ? cleaned : null;
}

export function validateStudentPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  data?: {
    id: string;
    name: string;
    email: string;
    classLevel: string;
    targetExam: string;
  };
} {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Invalid student payload." };
  }
  const body = raw as Record<string, unknown>;
  const name = sanitizeString(body.name, 120);
  if (!name) return { valid: false, error: "Valid student name is required." };
  if (!isValidEmail(body.email)) {
    return { valid: false, error: "Valid email address is required." };
  }
  const classLevel = sanitizeString(body.classLevel, 10);
  if (!ALLOWED_CLASS_LEVELS.has(classLevel)) {
    return { valid: false, error: "classLevel must be '11th' or '12th'." };
  }
  const id = isValidSafeId(body.id) ? body.id.trim() : `usr_${Date.now()}`;
  const targetExam = sanitizeString(body.targetExam, 80) || "CBSE Board";

  return {
    valid: true,
    data: {
      id,
      name,
      email: body.email.trim().toLowerCase(),
      classLevel,
      targetExam,
    },
  };
}

export function validateStatsPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  data?: {
    email: string;
    addStudyTimeSeconds?: number;
    completedTasksCount?: number;
    masteredModelsCount?: number;
  };
} {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Invalid stats payload." };
  }
  const body = raw as Record<string, unknown>;
  if (!isValidEmail(body.email)) {
    return { valid: false, error: "Valid email address is required." };
  }

  const out: {
    email: string;
    addStudyTimeSeconds?: number;
    completedTasksCount?: number;
    masteredModelsCount?: number;
  } = { email: body.email.trim().toLowerCase() };

  if (body.addStudyTimeSeconds !== undefined) {
    const val = Number(body.addStudyTimeSeconds);
    if (!Number.isFinite(val) || val < 0 || val > 86400) {
      return { valid: false, error: "addStudyTimeSeconds must be between 0 and 86400." };
    }
    out.addStudyTimeSeconds = Math.floor(val);
  }
  if (body.completedTasksCount !== undefined) {
    const val = Number(body.completedTasksCount);
    if (!Number.isInteger(val) || val < 0 || val > 10000) {
      return { valid: false, error: "completedTasksCount must be a non-negative integer." };
    }
    out.completedTasksCount = val;
  }
  if (body.masteredModelsCount !== undefined) {
    const val = Number(body.masteredModelsCount);
    if (!Number.isInteger(val) || val < 0 || val > 10000) {
      return { valid: false, error: "masteredModelsCount must be a non-negative integer." };
    }
    out.masteredModelsCount = val;
  }

  return { valid: true, data: out };
}

export function validateChapterPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  data?: {
    id: string;
    number: number;
    title: string;
    classLevel: string;
    subject: string;
    topics: string[];
    pdfUrl?: string;
    youtubeVideoUrl?: string;
  };
} {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Invalid chapter payload." };
  }
  const body = raw as Record<string, unknown>;
  if (!isValidSafeId(body.id)) {
    return { valid: false, error: "Valid chapter id is required." };
  }
  const title = sanitizeString(body.title, 200);
  if (!title) return { valid: false, error: "Chapter title is required." };
  const classLevel = sanitizeString(body.classLevel, 10);
  if (!ALLOWED_CLASS_LEVELS.has(classLevel)) {
    return { valid: false, error: "classLevel must be '11th' or '12th'." };
  }
  const subject = sanitizeString(body.subject, 30);
  if (!ALLOWED_SUBJECTS.has(subject)) {
    return { valid: false, error: "Invalid subject name." };
  }
  const num = Number(body.number);
  if (!Number.isInteger(num) || num < 1 || num > 100) {
    return { valid: false, error: "Chapter number must be an integer between 1 and 100." };
  }
  if (body.pdfUrl !== undefined && body.pdfUrl !== "" && !isSafeHttpUrl(body.pdfUrl)) {
    return { valid: false, error: "pdfUrl must use http:// or https://." };
  }
  if (
    body.youtubeVideoUrl !== undefined &&
    body.youtubeVideoUrl !== "" &&
    !isSafeHttpUrl(body.youtubeVideoUrl)
  ) {
    return { valid: false, error: "youtubeVideoUrl must use http:// or https://." };
  }

  return {
    valid: true,
    data: {
      id: body.id.trim(),
      number: num,
      title,
      classLevel,
      subject,
      topics: sanitizeStringArray(body.topics, 50, 180),
      pdfUrl: isSafeHttpUrl(body.pdfUrl) ? body.pdfUrl.trim() : undefined,
      youtubeVideoUrl: isSafeHttpUrl(body.youtubeVideoUrl)
        ? body.youtubeVideoUrl.trim()
        : undefined,
    },
  };
}

export function validateModel3DPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  data?: {
    id: string;
    name: string;
    category: string;
    description: string;
    nodes: string[];
    subject: string;
    classLevel: string;
    scannedAt: string;
    mastered: boolean;
  };
} {
  if (!raw || typeof raw !== "object") {
    return { valid: false, error: "Invalid 3D model payload." };
  }
  const body = raw as Record<string, unknown>;
  const name = sanitizeString(body.name, 160);
  if (!name) return { valid: false, error: "Model name is required." };
  const id = isValidSafeId(body.id) ? body.id.trim() : `model_${Date.now()}`;
  const classLevel = ALLOWED_CLASS_LEVELS.has(sanitizeString(body.classLevel, 10))
    ? sanitizeString(body.classLevel, 10)
    : "11th";
  const subject = ALLOWED_SUBJECTS.has(sanitizeString(body.subject, 30))
    ? sanitizeString(body.subject, 30)
    : "Biology";

  return {
    valid: true,
    data: {
      id,
      name,
      category: sanitizeString(body.category, 100) || "Science",
      description: sanitizeString(body.description, 1000),
      nodes: sanitizeStringArray(body.nodes, 25, 120),
      subject,
      classLevel,
      scannedAt: sanitizeString(body.scannedAt, 40) || "Just Now",
      mastered: Boolean(body.mastered),
    },
  };
}

/**
 * Constant-time string comparison using keyed HMAC-SHA256 digests so
 * neither string content nor length leaks via timing side channels.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const ephemeralKey = crypto.randomBytes(32);
  const digestA = crypto.createHmac("sha256", ephemeralKey).update(a, "utf8").digest();
  const digestB = crypto.createHmac("sha256", ephemeralKey).update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function issueAdminToken(): string {
  pruneRevokedTokens();
  const exp = Date.now() + 1000 * 60 * 60 * 2; // 2 hours
  const jti = crypto.randomBytes(16).toString("hex");
  const payload = Buffer.from(JSON.stringify({ role: "admin", exp, jti })).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function revokeAdminToken(token: string): void {
  pruneRevokedTokens();
  if (!token || typeof token !== "string") return;
  const parts = token.split(".");
  if (parts.length !== 2) return;
  try {
    const decoded = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    if (typeof decoded?.jti === "string" && typeof decoded?.exp === "number") {
      REVOKED_JTIS.set(decoded.jti, decoded.exp);
    }
  } catch {
    // Ignore malformed token on logout
  }
}

export function verifyAdminToken(token: string): boolean {
  if (!token || typeof token !== "string") return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("base64url");
  if (!timingSafeEqualStrings(sig, expectedSig)) return false;

  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (decoded?.role !== "admin" || typeof decoded?.exp !== "number" || decoded.exp <= Date.now()) {
      return false;
    }
    if (typeof decoded?.jti === "string" && REVOKED_JTIS.has(decoded.jti)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization || "";
  return authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

export function requireAdminAuth(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!verifyAdminToken(token)) {
    return res.status(401).json({ error: "Admin authentication required." });
  }
  next();
}
