import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import ffprobeInstaller from "@ffprobe-installer/ffprobe";
import { detectPlatform } from "@/lib/hookAsset";

export const runtime = "nodejs";

/** Requires `yt-dlp` on the server PATH (or set YT_DLP_PATH). Serverless hosts like Vercel rarely ship yt-dlp; prefer Docker/VM or a worker. */
const execFileAsync = promisify(execFile);

const ffprobeBin = ffprobeInstaller.path;
const YT_DLP = process.env.YT_DLP_PATH ?? "yt-dlp";

function isSafeHookTempPath(p: string): boolean {
  if (!p.startsWith("/tmp/hook_")) return false;
  if (p.includes("..") || p.includes("\0")) return false;
  return true;
}

async function runYtDlp(tempPath: string, url: string): Promise<void> {
  const args = [
    "-f",
    "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
    "--merge-output-format",
    "mp4",
    "--no-playlist",
    "-o",
    tempPath,
    url,
  ];
  await execFileAsync(YT_DLP, args, { maxBuffer: 50 * 1024 * 1024 });
}

async function probeDurationSeconds(filePath: string): Promise<number> {
  const args = [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ];
  const { stdout } = await execFileAsync(ffprobeBin, args);
  const n = parseFloat(String(stdout).trim());
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error("Could not read video duration.");
  }
  return n;
}

export async function POST(req: Request) {
  let tempPath: string | null = null;

  try {
    const body = (await req.json()) as { url?: string };
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!url) {
      return NextResponse.json({ error: "Missing url." }, { status: 400 });
    }

    const platform = detectPlatform(url);
    if (!platform) {
      return NextResponse.json(
        { error: "Unsupported URL. Use a public Instagram or TikTok link." },
        { status: 400 },
      );
    }

    const ts = Date.now();
    const rand = randomBytes(6).toString("hex");
    const tempId = `hook_${ts}_${rand}`;
    tempPath = `/tmp/${tempId}.mp4`;

    if (!isSafeHookTempPath(tempPath)) {
      return NextResponse.json({ error: "Invalid temp path." }, { status: 500 });
    }

    await runYtDlp(tempPath, url);

    if (!existsSync(tempPath)) {
      throw new Error("Download finished but file was not found.");
    }

    const durationSeconds = await probeDurationSeconds(tempPath);

    return NextResponse.json({
      tempPath,
      platform,
      durationSeconds,
      tempId,
    });
  } catch (e) {
    if (tempPath && existsSync(tempPath)) {
      try {
        unlinkSync(tempPath);
      } catch {
        /* ignore */
      }
    }
    const message =
      e instanceof Error && e.message ? e.message : "Could not download video.";
    return NextResponse.json(
      {
        error: "Could not download video. Check the link is public.",
        detail: process.env.NODE_ENV === "development" ? message : undefined,
      },
      { status: 500 },
    );
  }
}
