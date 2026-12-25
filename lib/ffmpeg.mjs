// Pure Node.js FFmpeg / FFprobe command builders, metadata parsers, and SRT formatter.
// Zero external dependencies.
import path from "node:path";

export const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".webm", ".mkv", ".gif"]);
export const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".ogg", ".m4a", ".aac", ".flac"]);

export function installHints() {
  return [
    "FFmpeg / FFprobe not found on this machine. Install FFmpeg:",
    "  macOS:   brew install ffmpeg",
    "  Windows: winget install Gyan.FFmpeg",
    "  Linux:   sudo apt install ffmpeg",
    "Then verify with `omg video-studio status` (or override the path via `omg plugin program video-studio ffmpeg <path>`).",
  ].join("\n");
}

/** Validates a project-relative file path (forward slashes, no traversal). */
export function inProject(file, label = "File") {
  const clean = String(file ?? "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
  if (!clean || path.posix.isAbsolute(clean) || /^[A-Za-z]:/.test(clean) || clean.split("/").includes("..")) {
    throw new Error(`${label} must be a path inside the project; got "${file}".`);
  }
  return clean;
}

export function sanitizeBaseName(name, fallback = "clip") {
  const clean = String(name ?? "")
    .replace(/\.[^.]+$/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return clean || fallback;
}

/** Parses rational FFprobe frame rate strings like "60000/1001" or "30/1". */
export function parseFrameRate(raw) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Number(raw.toFixed(3));
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const parts = raw.trim().split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0 && num > 0) {
      return Number((num / den).toFixed(3));
    }
    return undefined;
  }
  const single = Number(raw);
  return Number.isFinite(single) && single > 0 ? Number(single.toFixed(3)) : undefined;
}

/** Parses `ffprobe -v quiet -print_format json -show_format -show_streams` stdout. */
export function parseFfprobeOutput(jsonText) {
  let raw;
  try {
    raw = typeof jsonText === "string" ? JSON.parse(jsonText) : jsonText;
  } catch (cause) {
    throw new Error(`Could not parse ffprobe JSON output: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (!raw || typeof raw !== "object") {
    throw new Error("ffprobe returned empty metadata.");
  }

  const format = raw.format ?? {};
  const streams = Array.isArray(raw.streams) ? raw.streams : [];
  const videoStream = streams.find((s) => s?.codec_type === "video");
  const audioStreams = streams.filter((s) => s?.codec_type === "audio");

  const duration = Number(format.duration ?? videoStream?.duration);
  const sizeBytes = Number(format.size);
  const bitRate = Number(format.bit_rate ?? videoStream?.bit_rate);

  const video = videoStream
    ? {
        codec: videoStream.codec_name ?? "unknown",
        width: Number.isFinite(Number(videoStream.width)) ? Number(videoStream.width) : undefined,
        height: Number.isFinite(Number(videoStream.height)) ? Number(videoStream.height) : undefined,
        fps: parseFrameRate(videoStream.avg_frame_rate) ?? parseFrameRate(videoStream.r_frame_rate),
        pixFmt: videoStream.pix_fmt ?? undefined,
      }
    : undefined;

  const audio = audioStreams.map((s) => ({
    codec: s.codec_name ?? "unknown",
    sampleRate: Number.isFinite(Number(s.sample_rate)) ? Number(s.sample_rate) : undefined,
    channels: Number.isFinite(Number(s.channels)) ? Number(s.channels) : undefined,
    bitRate: Number.isFinite(Number(s.bit_rate)) ? Number(s.bit_rate) : undefined,
  }));

  return {
    formatName: format.format_name ?? undefined,
    durationSec: Number.isFinite(duration) ? Number(duration.toFixed(3)) : undefined,
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : undefined,
    bitRate: Number.isFinite(bitRate) ? bitRate : undefined,
    video,
    audio,
    hasAudio: audio.length > 0,
  };
}

/** Formats seconds into canonical SRT timestamp `HH:MM:SS,mmm` with exact millisecond rounding. */
export function formatSrtTime(seconds) {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    throw new Error(`Invalid SRT timestamp: ${seconds}`);
  }
  const totalMs = Math.round(seconds * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hrs = Math.floor(totalMin / 60);

  const pad2 = (n) => String(n).padStart(2, "0");
  const pad3 = (n) => String(n).padStart(3, "0");
  return `${pad2(hrs)}:${pad2(min)}:${pad2(sec)},${pad3(ms)}`;
}

/** Builds a valid UTF-8 `.srt` subtitle file from structured cues `[{ start_sec, end_sec, text }]`. */
export function buildSrt(cues) {
  if (!Array.isArray(cues) || cues.length === 0) {
    throw new Error("Provide at least one subtitle cue.");
  }
  const sorted = cues.map((cue, index) => {
    if (!cue || typeof cue !== "object") {
      throw new Error(`Subtitle cue #${index + 1} must be an object.`);
    }
    const startSec = Number(cue.start_sec);
    const endSec = Number(cue.end_sec);
    const text = String(cue.text ?? "").trim();
    if (!Number.isFinite(startSec) || startSec < 0) {
      throw new Error(`Subtitle cue #${index + 1} has invalid start_sec (${cue.start_sec}).`);
    }
    if (!Number.isFinite(endSec) || endSec <= startSec) {
      throw new Error(`Subtitle cue #${index + 1} end_sec (${cue.end_sec}) must be greater than start_sec (${cue.start_sec}).`);
    }
    if (!text) {
      throw new Error(`Subtitle cue #${index + 1} text must not be empty.`);
    }
    return { startSec, endSec, text };
  });

  sorted.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);

  return (
    sorted
      .map((cue, idx) => `${idx + 1}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${cue.text}\n`)
      .join("\n")
  );
}

/** Builds FFprobe args for JSON metadata inspection. */
export function buildProbeArgs(inputPath) {
  return ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", inputPath];
}

/** Builds FFmpeg args to extract evenly spaced or scene-change keyframes. */
export function buildExtractFramesArgs({
  inputPath,
  outputPattern,
  mode = "even",
  count = 8,
  durationSec,
  sceneThreshold = 0.3,
  width = 720,
}) {
  const filters = [];
  if (mode === "scene") {
    const threshold = Math.max(0.05, Math.min(0.9, Number(sceneThreshold) || 0.3));
    filters.push(`select='gt(scene,${threshold})'`);
  } else {
    const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 10;
    const safeCount = Math.max(1, Math.min(36, Math.round(count)));
    const fps = Math.max(0.01, safeCount / safeDuration);
    filters.push(`fps=${fps.toFixed(4)}`);
  }
  if (width && Number.isFinite(width)) {
    filters.push(`scale='min(${Math.round(width)},iw)':-2`);
  }

  const args = ["-y", "-i", inputPath, "-vf", filters.join(",")];
  if (mode === "scene") {
    args.push("-vsync", "vfr");
  }
  args.push("-frames:v", String(Math.max(1, Math.min(36, Math.round(count)))), outputPattern);
  return args;
}

/** Builds FFmpeg args to render a contact sheet grid from already-extracted PNG frames. */
export function buildContactSheetFromFramesArgs({
  framePattern,
  outputPath,
  frameCount,
  tileWidth = 360,
}) {
  const safeCount = Math.max(1, Math.round(frameCount));
  const cols = safeCount <= 2 ? safeCount : safeCount <= 4 ? 2 : safeCount <= 9 ? 3 : 4;
  const rows = Math.ceil(safeCount / cols);
  const filter = `scale=${Math.round(tileWidth)}:-2:force_original_aspect_ratio=decrease,tile=${cols}x${rows}:padding=8:margin=8:color=0x111118`;
  return ["-y", "-i", framePattern, "-vf", filter, "-frames:v", "1", outputPath];
}

/** Builds FFmpeg args for trimming to MP4 or high-quality palettegen/paletteuse GIF. */
export function buildTrimArgs({
  inputPath,
  outputPath,
  startSec = 0,
  endSec,
  durationSec,
  scaleWidth,
  fps,
  gif = false,
}) {
  const start = Math.max(0, Number(startSec) || 0);
  if (endSec !== undefined && endSec <= start) {
    throw new Error(`end_sec (${endSec}) must be greater than start_sec (${start}).`);
  }
  const effectiveDuration =
    durationSec !== undefined
      ? Number(durationSec)
      : endSec !== undefined
        ? Number((endSec - start).toFixed(3))
        : undefined;
  if (effectiveDuration !== undefined && (!Number.isFinite(effectiveDuration) || effectiveDuration <= 0)) {
    throw new Error("Trim duration must be greater than 0.");
  }

  const args = ["-y"];
  if (start > 0) args.push("-ss", String(start));
  args.push("-i", inputPath);
  if (effectiveDuration !== undefined) args.push("-t", String(effectiveDuration));

  if (gif) {
    const targetFps = Math.max(5, Math.min(30, Math.round(fps || 15)));
    const targetWidth = Math.max(120, Math.min(1280, Math.round(scaleWidth || 640)));
    const filter = `fps=${targetFps},scale=${targetWidth}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer`;
    args.push("-vf", filter, "-loop", "0", outputPath);
    return args;
  }

  const vf = [];
  if (scaleWidth) vf.push(`scale='min(${Math.round(scaleWidth)},iw)':-2`);
  if (fps) vf.push(`fps=${Math.max(5, Math.min(60, Math.round(fps)))}`);
  if (vf.length) args.push("-vf", vf.join(","));

  args.push(
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    outputPath,
  );
  return args;
}

/** Builds FFmpeg args to normalize and concatenate multiple clips into one trailer MP4. */
export function buildConcatArgs({
  inputPaths,
  outputPath,
  width = 1280,
  height = 720,
  fps = 30,
  clipHasAudio = [],
}) {
  if (!Array.isArray(inputPaths) || inputPaths.length < 2) {
    throw new Error("Concat requires at least 2 input video files.");
  }
  const w = Math.round(width);
  const h = Math.round(height);
  const f = Math.round(fps);
  const anyAudio = clipHasAudio.some(Boolean);

  const args = ["-y"];
  for (const filePath of inputPaths) {
    args.push("-i", filePath);
  }

  const filterParts = [];
  const concatInputs = [];

  for (let i = 0; i < inputPaths.length; i++) {
    filterParts.push(
      `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${f},format=yuv420p[v${i}]`,
    );
    concatInputs.push(`[v${i}]`);
    if (anyAudio) {
      if (clipHasAudio[i]) {
        filterParts.push(`[${i}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a${i}]`);
      } else {
        filterParts.push(`anullsrc=r=48000:cl=stereo,atrim=0:0.1[a${i}]`);
      }
      concatInputs.push(`[a${i}]`);
    }
  }

  const n = inputPaths.length;
  if (anyAudio) {
    filterParts.push(`${concatInputs.join("")}concat=n=${n}:v=1:a=1[vout][aout]`);
  } else {
    filterParts.push(`${concatInputs.join("")}concat=n=${n}:v=1:a=0[vout]`);
  }

  args.push("-filter_complex", filterParts.join(";"), "-map", "[vout]");
  if (anyAudio) {
    args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k");
  } else {
    args.push("-an");
  }
  args.push("-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", outputPath);
  return args;
}

/** Builds FFmpeg args to mux or mix BGM / voiceover audio onto a video clip. */
export function buildMixAudioArgs({
  videoPath,
  audioPath,
  outputPath,
  bgmVolume = 0.45,
  originalVolume = 1.0,
  keepOriginalAudio = true,
  hasVideoAudio = true,
  fadeOutSec = 1.5,
  videoDurationSec,
}) {
  const bgmVol = Math.max(0, Math.min(3, Number(bgmVolume)));
  const origVol = Math.max(0, Math.min(3, Number(originalVolume)));
  const fade = Math.max(0, Math.min(30, Number(fadeOutSec) || 0));

  const bgmFilters = [`volume=${bgmVol.toFixed(2)}`];
  if (fade > 0 && Number.isFinite(videoDurationSec) && videoDurationSec > fade) {
    const fadeStart = Math.max(0, Number((videoDurationSec - fade).toFixed(3)));
    bgmFilters.push(`afade=t=out:st=${fadeStart}:d=${fade.toFixed(2)}`);
  }

  const args = ["-y", "-i", videoPath, "-i", audioPath];

  if (keepOriginalAudio && hasVideoAudio) {
    const filter = `[0:a]volume=${origVol.toFixed(2)}[orig];[1:a]${bgmFilters.join(",")}[bgm];[orig][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]`;
    args.push("-filter_complex", filter, "-map", "0:v:0", "-map", "[aout]");
  } else {
    const filter = `[1:a]${bgmFilters.join(",")}[aout]`;
    args.push("-filter_complex", filter, "-map", "0:v:0", "-map", "[aout]");
  }

  args.push("-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", outputPath);
  return args;
}

/** Escapes a filesystem path for FFmpeg's libass `subtitles=` filtergraph argument. */
export function escapeSubtitlesFilterPath(filePath) {
  return String(filePath)
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

/** Builds FFmpeg args to burn an `.srt` file onto a video. */
export function buildBurnSubtitlesArgs({ videoPath, srtPath, outputPath, fontSize = 24 }) {
  const escaped = escapeSubtitlesFilterPath(srtPath);
  const size = Math.max(12, Math.min(72, Math.round(fontSize || 24)));
  const style = `FontSize=${size},PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,MarginV=24`;
  return [
    "-y",
    "-i",
    videoPath,
    "-vf",
    `subtitles='${escaped}':force_style='${style}'`,
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "copy",
    "-movflags",
    "+faststart",
    outputPath,
  ];
}
