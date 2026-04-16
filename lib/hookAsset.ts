export type Platform = "instagram" | "tiktok";

export interface VideoMeta {
  platform: Platform;
  originalUrl: string;
  tempPath: string;
  durationSeconds: number;
}

export interface ClipRequest {
  tempPath: string;
  startSeconds: number;
  endSeconds: number;
}

export function detectPlatform(url: string): Platform | null {
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase();
    if (host === "instagram.com" || host.endsWith(".instagram.com")) {
      return "instagram";
    }
    if (
      host === "tiktok.com" ||
      host.endsWith(".tiktok.com") ||
      host === "vm.tiktok.com" ||
      host === "vt.tiktok.com"
    ) {
      return "tiktok";
    }
    return null;
  } catch {
    return null;
  }
}

export function validateDuration(startSeconds: number, endSeconds: number): string | null {
  if (!Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) {
    return "Start and end must be valid numbers.";
  }
  if (startSeconds < 0) return "Start must be at least 0.";
  if (endSeconds <= startSeconds) return "End must be greater than start.";
  const len = endSeconds - startSeconds;
  if (len < 4 || len > 15) return "Clip must be between 4 and 15 seconds.";
  return null;
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}
