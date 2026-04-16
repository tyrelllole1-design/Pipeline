import { execFile } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { UTApi } from "uploadthing/server";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";
import { validateDuration, type Platform } from "@/lib/hookAsset";

export const runtime = "nodejs";

const execFileAsync = promisify(execFile);
const ffmpegBin = ffmpegInstaller.path;
const utapi = new UTApi();

function isAllowedTempSource(p: string): boolean {
  if (typeof p !== "string") return false;
  if (!p.startsWith("/tmp/hook_")) return false;
  if (p.includes("..") || p.includes("\0")) return false;
  return true;
}

function isAllowedClipPath(p: string): boolean {
  if (typeof p !== "string") return false;
  if (!p.startsWith("/tmp/clip_")) return false;
  if (p.includes("..") || p.includes("\0")) return false;
  return true;
}

export async function POST(req: Request) {
  let tempPathIn: string | null = null;
  let clipPath: string | null = null;

  try {
    const body = (await req.json()) as {
      tempPath?: string;
      startSeconds?: number;
      endSeconds?: number;
      platform?: string;
    };

    const tempPath = typeof body.tempPath === "string" ? body.tempPath : "";
    const startSeconds = Number(body.startSeconds);
    const endSeconds = Number(body.endSeconds);
    const platformRaw = typeof body.platform === "string" ? body.platform : "";

    if (!isAllowedTempSource(tempPath)) {
      return NextResponse.json({ error: "Invalid tempPath." }, { status: 400 });
    }

    const durationErr = validateDuration(startSeconds, endSeconds);
    if (durationErr) {
      return NextResponse.json({ error: durationErr }, { status: 400 });
    }

    const p: Platform | null =
      platformRaw === "instagram" || platformRaw === "tiktok" ? platformRaw : null;
    if (!p) {
      return NextResponse.json({ error: "Invalid platform." }, { status: 400 });
    }

    if (!existsSync(tempPath)) {
      return NextResponse.json({ error: "Source file not found." }, { status: 404 });
    }

    tempPathIn = tempPath;
    const clipDuration = endSeconds - startSeconds;
    clipPath = `/tmp/clip_${Date.now()}.mp4`;

    if (!isAllowedClipPath(clipPath)) {
      return NextResponse.json({ error: "Invalid clip path." }, { status: 500 });
    }

    const ffmpegArgs = [
      "-y",
      "-ss",
      String(startSeconds),
      "-i",
      tempPath,
      "-t",
      String(clipDuration),
      "-c:v",
      "libx264",
      "-preset",
      "fast",
      "-crf",
      "23",
      "-c:a",
      "aac",
      clipPath,
    ];

    await execFileAsync(ffmpegBin, ffmpegArgs, { maxBuffer: 50 * 1024 * 1024 });

    if (!existsSync(clipPath)) {
      throw new Error("Encoding finished but clip file was not found.");
    }

    const buf = readFileSync(clipPath);
    const file = new File([buf], `hook-clip-${Date.now()}.mp4`, {
      type: "video/mp4",
    });

    const uploaded = await utapi.uploadFiles(file);
    const res = Array.isArray(uploaded) ? uploaded[0] : uploaded;
    if (!res || res.error || !res.data) {
      return NextResponse.json(
        {
          error: res?.error?.message ?? "Upload to UploadThing failed.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json({
      success: true,
      assetUrl: res.data.url,
      fileKey: res.data.key,
      platform: p,
      clipDuration,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Clip or upload failed.";
    return NextResponse.json(
      {
        error: message,
      },
      { status: 500 },
    );
  } finally {
    if (tempPathIn && existsSync(tempPathIn)) {
      try {
        unlinkSync(tempPathIn);
      } catch {
        /* ignore */
      }
    }
    if (clipPath && existsSync(clipPath)) {
      try {
        unlinkSync(clipPath);
      } catch {
        /* ignore */
      }
    }
  }
}
