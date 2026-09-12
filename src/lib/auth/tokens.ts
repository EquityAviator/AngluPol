// ============================================================================
// Token utilities — cryptographically secure random tokens (requirements 14/40)
// ----------------------------------------------------------------------------
// - Tokens are generated from crypto.randomBytes (CSPRNG), base64url-encoded.
// - Only a SHA-256 hash is persisted; the raw token is shown to the teacher ONCE.
// - Tokens contain no student names, no sequential IDs, no timestamps.
// ============================================================================

import { createHash, randomBytes, timingSafeEqual } from "crypto";

export function generateSecureToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function tokenHint(token: string): string {
  return token.slice(-4);
}

export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}
