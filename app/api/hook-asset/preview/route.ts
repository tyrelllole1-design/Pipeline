import { createReadStream, existsSync, statSync } from "node:fs";
import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

function isAllowedPreviewPath(p: string): boolean {
  if (typeof p !== "string") return false;
  if (!p.startsWith("/tmp/hook_")) return false;
  if (p.includes("..") || p.includes("\0")) return false;
  return true;
}

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("path");
  if (!raw) {
    return NextResponse.json({ error: "Missing path." }, { status: 400 });
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    return NextResponse.json({ error: "Invalid path." }, { status: 400 });
  }

  if (!isAllowedPreviewPath(decoded)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  if (!existsSync(decoded)) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  try {
    statSync(decoded);
  } catch {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const stream = createReadStream(decoded);
  return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
    headers: {
      "Content-Type": "video/mp4",
      "Cache-Control": "no-store",
    },
  });
}
