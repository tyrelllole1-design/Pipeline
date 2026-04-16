"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  detectPlatform,
  formatTime,
  validateDuration,
  type Platform,
} from "@/lib/hookAsset";

type Step = "input" | "fetching" | "trim" | "clipping" | "done" | "error";

export type HookAssetResult = {
  assetUrl: string;
  fileKey: string;
  platform: Platform;
  clipDuration: number;
};

type Props = {
  onAssetReady?: (result: HookAssetResult) => void;
};

const FILMSTRIP_FRAMES = 12;
const NUDGE = 0.1;
const MIN_CLIP = 4;
const MAX_CLIP = 15;

function clampStartForEnd(end: number, duration: number, start: number): number {
  const low = Math.max(0, end - MAX_CLIP);
  const high = Math.min(end - MIN_CLIP, duration - MIN_CLIP);
  if (low > high) return Math.max(0, Math.min(start, duration - MIN_CLIP));
  return Math.min(Math.max(start, low), high);
}

function clampEndForStart(start: number, duration: number, end: number): number {
  const low = start + MIN_CLIP;
  const high = Math.min(start + MAX_CLIP, duration);
  if (low > high) return Math.min(duration, Math.max(end, MIN_CLIP));
  return Math.min(Math.max(end, low), high);
}

async function captureFilmstrip(
  video: HTMLVideoElement,
  frameCount: number,
): Promise<string[]> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not available.");

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) throw new Error("Video dimensions unknown.");

  const h = 56;
  const w = Math.max(40, Math.round((vw / vh) * h));
  canvas.width = w;
  canvas.height = h;

  const duration = video.duration;
  const urls: string[] = [];

  const seekAndGrab = (t: number) =>
    new Promise<void>((resolve, reject) => {
      const onSeeked = () => {
        video.removeEventListener("seeked", onSeeked);
        video.removeEventListener("error", onErr);
        try {
          ctx.drawImage(video, 0, 0, w, h);
          urls.push(canvas.toDataURL("image/jpeg", 0.72));
        } catch (e) {
          reject(e);
          return;
        }
        resolve();
      };
      const onErr = () => {
        video.removeEventListener("seeked", onSeeked);
        video.removeEventListener("error", onErr);
        reject(new Error("seek failed"));
      };
      video.addEventListener("seeked", onSeeked);
      video.addEventListener("error", onErr);
      video.currentTime = Math.min(t, Math.max(0, duration - 0.05));
    });

  for (let i = 0; i < frameCount; i++) {
    const t = (duration * (i + 0.5)) / frameCount;
    await seekAndGrab(t);
  }

  return urls;
}

type TrimmerProps = {
  durationSeconds: number;
  trimStart: number;
  trimEnd: number;
  filmstripUrls: string[];
  onChange: (start: number, end: number) => void;
};

function FrameTrimmerStrip({
  durationSeconds,
  trimStart,
  trimEnd,
  filmstripUrls,
  onChange,
}: TrimmerProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<"start" | "end" | null>(null);
  const trimRef = useRef({ start: trimStart, end: trimEnd });
  trimRef.current = { start: trimStart, end: trimEnd };

  const startPct =
    durationSeconds > 0 ? (trimStart / durationSeconds) * 100 : 0;
  const endPct = durationSeconds > 0 ? (trimEnd / durationSeconds) * 100 : 100;

  const timeFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el || durationSeconds <= 0) return 0;
      const rect = el.getBoundingClientRect();
      const x = Math.min(Math.max(clientX - rect.left, 0), rect.width);
      return (x / rect.width) * durationSeconds;
    },
    [durationSeconds],
  );

  const beginDrag = useCallback(
    (mode: "start" | "end") => (e: React.PointerEvent) => {
      e.preventDefault();
      dragRef.current = mode;
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);

      const handleMove = (ev: PointerEvent) => {
        const m = dragRef.current;
        if (!m || durationSeconds <= 0) return;
        const t = timeFromClientX(ev.clientX);
        const { start, end } = trimRef.current;
        if (m === "start") {
          const next = clampStartForEnd(end, durationSeconds, t);
          if (next !== start) onChange(next, end);
        } else {
          const next = clampEndForStart(start, durationSeconds, t);
          if (next !== end) onChange(start, next);
        }
      };

      const handleUp = () => {
        dragRef.current = null;
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", handleUp);
        window.removeEventListener("pointercancel", handleUp);
      };

      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", handleUp);
      window.addEventListener("pointercancel", handleUp);
    },
    [durationSeconds, onChange, timeFromClientX],
  );

  const nudgeStart = (delta: number) => {
    const next = clampStartForEnd(
      trimEnd,
      durationSeconds,
      trimStart + delta,
    );
    onChange(next, trimEnd);
  };

  const nudgeEnd = (delta: number) => {
    const next = clampEndForStart(
      trimStart,
      durationSeconds,
      trimEnd + delta,
    );
    onChange(trimStart, next);
  };

  const handleStyle = (pct: number): React.CSSProperties => ({
    position: "absolute",
    left: `${pct}%`,
    top: -4,
    width: 14,
    marginLeft: -7,
    height: 64,
    borderRadius: 4,
    background: "linear-gradient(180deg, #ffd60a 0%, #ffcc00 100%)",
    boxShadow: "0 1px 4px rgba(0,0,0,0.45)",
    cursor: "ew-resize",
    touchAction: "none",
    zIndex: 4,
  });

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "auto 1fr auto",
        gap: 10,
        alignItems: "center",
        width: "100%",
      }}
    >
      {/* Start: step backward / forward */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          minWidth: 72,
        }}
      >
        <span style={{ fontSize: 11, opacity: 0.75, textAlign: "center" }}>
          Start
        </span>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            aria-label="Move start earlier"
            onClick={() => nudgeStart(-NUDGE)}
            style={nudgeBtn}
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Move start later"
            onClick={() => nudgeStart(NUDGE)}
            style={nudgeBtn}
          >
            ▶
          </button>
        </div>
        <span style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
          {formatTime(trimStart)}
        </span>
      </div>

      {/* Filmstrip + trim overlay */}
      <div style={{ minWidth: 0 }}>
        <div
          ref={trackRef}
          style={{
            position: "relative",
            height: 56,
            borderRadius: 8,
            overflow: "hidden",
            background: "#1a1a1a",
            userSelect: "none",
          }}
        >
          <div
            style={{
              display: "flex",
              height: "100%",
              width: "100%",
            }}
          >
            {filmstripUrls.map((src, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={i}
                src={src}
                alt=""
                draggable={false}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: "100%",
                  objectFit: "cover",
                  pointerEvents: "none",
                }}
              />
            ))}
          </div>

          <div
            style={{
              position: "absolute",
              inset: 0,
              background: `linear-gradient(90deg,
                rgba(0,0,0,0.62) 0%,
                rgba(0,0,0,0.62) ${startPct}%,
                transparent ${startPct}%,
                transparent ${endPct}%,
                rgba(0,0,0,0.62) ${endPct}%,
                rgba(0,0,0,0.62) 100%)`,
              pointerEvents: "none",
            }}
          />

          <button
            type="button"
            aria-label="Trim start handle"
            onPointerDown={beginDrag("start")}
            style={handleStyle(startPct)}
          />
          <button
            type="button"
            aria-label="Trim end handle"
            onPointerDown={beginDrag("end")}
            style={handleStyle(endPct)}
          />
        </div>
      </div>

      {/* End: step backward / forward */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          minWidth: 72,
        }}
      >
        <span style={{ fontSize: 11, opacity: 0.75, textAlign: "center" }}>
          End
        </span>
        <div style={{ display: "flex", gap: 4 }}>
          <button
            type="button"
            aria-label="Move end earlier"
            onClick={() => nudgeEnd(-NUDGE)}
            style={nudgeBtn}
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Move end later"
            onClick={() => nudgeEnd(NUDGE)}
            style={nudgeBtn}
          >
            ▶
          </button>
        </div>
        <span style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
          {formatTime(trimEnd)}
        </span>
      </div>
    </div>
  );
}

const nudgeBtn: React.CSSProperties = {
  width: 32,
  height: 32,
  padding: 0,
  fontSize: 14,
  borderRadius: 6,
  border: "1px solid #ccc",
  background: "#f5f5f5",
  cursor: "pointer",
};

export default function HookAssetIngestor({ onAssetReady }: Props) {
  const [step, setStep] = useState<Step>("input");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const [tempPath, setTempPath] = useState<string | null>(null);
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [filmstripUrls, setFilmstripUrls] = useState<string[] | null>(null);
  const [filmstripStatus, setFilmstripStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");

  const hiddenVideoRef = useRef<HTMLVideoElement>(null);

  const [result, setResult] = useState<HookAssetResult | null>(null);

  const selectionError = useMemo(
    () => validateDuration(trimStart, trimEnd),
    [trimStart, trimEnd],
  );

  const selectionDuration = useMemo(
    () => Math.max(0, trimEnd - trimStart),
    [trimStart, trimEnd],
  );

  const setTrimRange = useCallback((start: number, end: number) => {
    setTrimStart(start);
    setTrimEnd(end);
  }, []);

  useEffect(() => {
    if (!previewUrl || step !== "trim") {
      setFilmstripUrls(null);
      setFilmstripStatus("idle");
      return;
    }

    const video = hiddenVideoRef.current;
    if (!video) return;

    let cancelled = false;
    setFilmstripStatus("loading");
    setFilmstripUrls(null);

    const run = () => {
      void (async () => {
        try {
          const urls = await captureFilmstrip(video, FILMSTRIP_FRAMES);
          if (!cancelled) {
            setFilmstripUrls(urls);
            setFilmstripStatus("ready");
          }
        } catch {
          if (!cancelled) setFilmstripStatus("error");
        }
      })();
    };

    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = previewUrl;

    const onLoaded = () => run();
    video.addEventListener("loadeddata", onLoaded, { once: true });

    return () => {
      cancelled = true;
      video.removeEventListener("loadeddata", onLoaded);
      video.removeAttribute("src");
      video.load();
    };
  }, [previewUrl, step]);

  const reset = useCallback(() => {
    setStep("input");
    setError(null);
    setTempPath(null);
    setPlatform(null);
    setDurationSeconds(0);
    setTrimStart(0);
    setTrimEnd(0);
    setPreviewUrl(null);
    setFilmstripUrls(null);
    setFilmstripStatus("idle");
    setResult(null);
    setUrl("");
  }, []);

  const handleFetch = async () => {
    setError(null);
    const p = detectPlatform(url);
    if (!p) {
      setError("Paste a public Instagram or TikTok URL.");
      setStep("error");
      return;
    }

    setStep("fetching");
    try {
      const res = await fetch("/api/hook-asset/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = (await res.json()) as {
        tempPath?: string;
        platform?: Platform;
        durationSeconds?: number;
        error?: string;
        detail?: string;
      };

      if (!res.ok) {
        throw new Error(data.error ?? "Fetch failed.");
      }

      if (
        !data.tempPath ||
        !data.platform ||
        typeof data.durationSeconds !== "number"
      ) {
        throw new Error("Invalid response from server.");
      }

      setTempPath(data.tempPath);
      setPlatform(data.platform);
      setDurationSeconds(data.durationSeconds);
      setTrimStart(0);
      setTrimEnd(Math.min(15, data.durationSeconds));
      setPreviewUrl(
        `/api/hook-asset/preview?path=${encodeURIComponent(data.tempPath)}`,
      );
      setStep("trim");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not fetch video.");
      setStep("error");
    }
  };

  const handleClip = async () => {
    if (!tempPath || !platform) return;
    const err = validateDuration(trimStart, trimEnd);
    if (err) {
      setError(err);
      return;
    }

    setStep("clipping");
    setError(null);
    try {
      const res = await fetch("/api/hook-asset/clip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tempPath,
          startSeconds: trimStart,
          endSeconds: trimEnd,
          platform,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        assetUrl?: string;
        fileKey?: string;
        platform?: Platform;
        clipDuration?: number;
        error?: string;
      };

      if (!res.ok || !data.success) {
        throw new Error(data.error ?? "Clip or upload failed.");
      }

      if (
        !data.assetUrl ||
        !data.fileKey ||
        !data.platform ||
        typeof data.clipDuration !== "number"
      ) {
        throw new Error("Invalid response from server.");
      }

      const payload: HookAssetResult = {
        assetUrl: data.assetUrl,
        fileKey: data.fileKey,
        platform: data.platform,
        clipDuration: data.clipDuration,
      };
      setResult(payload);
      onAssetReady?.(payload);
      setPreviewUrl(null);
      setTempPath(null);
      setFilmstripUrls(null);
      setStep("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Clip or upload failed.");
      setStep("error");
    }
  };

  const clipInvalid = Boolean(selectionError);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* Hidden video: filmstrip capture (same-origin preview URL) */}
      <video ref={hiddenVideoRef} muted playsInline preload="auto" style={{ display: "none" }} />

      {step === "input" || step === "error" ? (
        <>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span>Instagram Reels or TikTok URL</span>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
              style={{ padding: 8, fontSize: 14 }}
            />
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" onClick={handleFetch} disabled={!url.trim()}>
              Fetch
            </button>
            <button type="button" onClick={reset}>
              Reset
            </button>
          </div>
        </>
      ) : null}

      {step === "fetching" ? <p>Downloading…</p> : null}

      {step === "trim" ? (
        <>
          {previewUrl ? (
            <video
              controls
              src={previewUrl}
              style={{ width: "100%", maxHeight: 360, background: "#000" }}
            />
          ) : null}

          {filmstripStatus === "loading" ? (
            <p style={{ fontSize: 14, opacity: 0.85 }}>
              Building frame strip…
            </p>
          ) : null}
          {filmstripStatus === "error" ? (
            <p style={{ fontSize: 14, color: "crimson" }}>
              Could not build frame preview; use the video above to time your
              clip.
            </p>
          ) : null}

          {filmstripUrls && filmstripUrls.length > 0 ? (
            <FrameTrimmerStrip
              durationSeconds={durationSeconds}
              trimStart={trimStart}
              trimEnd={trimEnd}
              filmstripUrls={filmstripUrls}
              onChange={setTrimRange}
            />
          ) : null}

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <p style={{ margin: 0 }}>
              Selection: {selectionDuration.toFixed(1)}s (need 4–15s)
              {selectionError ? (
                <span style={{ color: "crimson" }}> — {selectionError}</span>
              ) : null}
            </p>
            <p style={{ fontSize: 12, opacity: 0.8, margin: 0 }}>
              Full duration: {durationSeconds.toFixed(1)}s — drag the yellow
              handles on the strip or use ◀ ▶ to nudge by {NUDGE}s.
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={handleClip}
              disabled={clipInvalid || filmstripStatus === "loading"}
            >
              Clip &amp; Upload
            </button>
            <button type="button" onClick={reset}>
              Reset
            </button>
          </div>
        </>
      ) : null}

      {step === "clipping" ? <p>Clipping and uploading…</p> : null}

      {step === "done" && result ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <p>
            <strong>Done.</strong> Platform: {result.platform}, clip length:{" "}
            {result.clipDuration.toFixed(1)}s
          </p>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span>Asset URL</span>
            <input readOnly value={result.assetUrl} style={{ padding: 8 }} />
          </label>
          <p style={{ fontSize: 12, wordBreak: "break-all" }}>
            fileKey: {result.fileKey}
          </p>
          <button type="button" onClick={reset}>
            Ingest another
          </button>
        </div>
      ) : null}

      {error ? (
        <p style={{ color: "crimson" }} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
