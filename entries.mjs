// OhMyGame catalog entries for Video Studio (local FFmpeg & FFprobe).
// Zero external runtime dependencies.
import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  AUDIO_EXTENSIONS,
  VIDEO_EXTENSIONS,
  buildBurnSubtitlesArgs,
  buildConcatArgs,
  buildContactSheetFromFramesArgs,
  buildExtractFramesArgs,
  buildMixAudioArgs,
  buildProbeArgs,
  buildSrt,
  buildTrimArgs,
  inProject,
  installHints,
  parseFfprobeOutput,
  sanitizeBaseName,
} from "./lib/ffmpeg.mjs";

const SKIP_DIRS = new Set([".git", "node_modules", ".next", "dist", "build", "target"]);

async function requireProgram(host, program) {
  const bin = await host.which(program);
  if (!bin) {
    throw new Error(`${program} is required.\n${installHints()}`);
  }
  return bin;
}

async function createWorkDir(host, prefix = "work") {
  const base = typeof host.data === "string" && host.data ? host.data : os.tmpdir();
  const dir = path.join(base, `${prefix}-${Date.now()}-${randomBytes(4).toString("hex")}`);
  await mkdir(dir, { recursive: true });
  return dir;
}

async function probeFile(host, projectRelativePath) {
  await requireProgram(host, "ffprobe");
  const { exitCode, stdout, stderr, output } = await host.run("ffprobe", buildProbeArgs(projectRelativePath), {
    timeoutMs: 30_000,
    progress: false,
  });
  if (exitCode !== 0) {
    throw new Error(`ffprobe failed on ${projectRelativePath} (exit ${exitCode}): ${(stderr || output || "").trim().slice(-600)}`);
  }
  return parseFfprobeOutput(stdout || output);
}

async function scanMediaFiles(host, includeAudio = false) {
  const videos = [];
  const audios = [];

  async function walk(folder, depth = 0) {
    if (depth > 5) return;
    let items;
    try {
      items = await host.list(folder);
    } catch {
      return;
    }
    for (const item of items) {
      const isDir = item.endsWith("/");
      const name = isDir ? item.slice(0, -1) : item;
      const rel = folder === "." ? name : `${folder}/${name}`;
      if (isDir) {
        if (SKIP_DIRS.has(name)) continue;
        if (rel === ".ohmygame/chats" || rel === ".ohmygame/build") continue;
        if (name.startsWith(".") && name !== ".ohmygame") continue;
        await walk(rel, depth + 1);
      } else {
        const ext = path.posix.extname(name).toLowerCase();
        if (VIDEO_EXTENSIONS.has(ext)) {
          let sizeBytes;
          if (host.project) {
            sizeBytes = await stat(path.join(host.project, rel)).then((s) => s.size, () => undefined);
          }
          videos.push({ path: rel, ext: ext.slice(1), ...(sizeBytes !== undefined ? { sizeBytes } : {}) });
        } else if (includeAudio && AUDIO_EXTENSIONS.has(ext)) {
          let sizeBytes;
          if (host.project) {
            sizeBytes = await stat(path.join(host.project, rel)).then((s) => s.size, () => undefined);
          }
          audios.push({ path: rel, ext: ext.slice(1), ...(sizeBytes !== undefined ? { sizeBytes } : {}) });
        }
      }
    }
  }

  await walk(".");
  videos.sort((a, b) => a.path.localeCompare(b.path));
  audios.sort((a, b) => a.path.localeCompare(b.path));
  return { videos, audios };
}

async function ensureProjectFileExists(host, file) {
  const rel = inProject(file, "File");
  await host.read(rel).catch(() => {
    throw new Error(`File "${rel}" was not found in the active project.`);
  });
  return rel;
}

export default [
  {
    name: "status",
    command: ["status"],
    summary: "Check whether local FFmpeg and FFprobe binaries are available",
    risk: "read",
    scope: "global",
    input: { type: "object", properties: {} },
    examples: [
      {
        input: {},
        about: "Check FFmpeg and FFprobe installation status",
      },
    ],
    async run(_input, host) {
      const [ffmpegPath, ffprobePath] = await Promise.all([host.which("ffmpeg"), host.which("ffprobe")]);
      let ffmpegVersion;
      let ffprobeVersion;

      // Probe binary versions when host.run is allowed (skip cleanly during unlinked `omg plugin check`).
      if (ffmpegPath) {
        try {
          const res = await host.run("ffmpeg", ["-version"], { timeoutMs: 10_000, progress: false });
          if (res.exitCode === 0) ffmpegVersion = (res.stdout || res.output || "").split("\n")[0]?.trim();
        } catch {}
      }
      if (ffprobePath) {
        try {
          const res = await host.run("ffprobe", ["-version"], { timeoutMs: 10_000, progress: false });
          if (res.exitCode === 0) ffprobeVersion = (res.stdout || res.output || "").split("\n")[0]?.trim();
        } catch {}
      }

      const ready = Boolean(ffmpegPath && ffprobePath);
      const lines = ready
        ? [
            `FFmpeg ready: ${ffmpegVersion || ffmpegPath}`,
            `FFprobe ready: ${ffprobeVersion || ffprobePath}`,
          ]
        : [
            `ffmpeg: ${ffmpegPath || "missing"}`,
            `ffprobe: ${ffprobePath || "missing"}`,
            "",
            installHints(),
          ];

      return {
        text: lines.join("\n"),
        data: {
          ready,
          ffmpeg: { found: Boolean(ffmpegPath), path: ffmpegPath, ...(ffmpegVersion ? { version: ffmpegVersion } : {}) },
          ffprobe: { found: Boolean(ffprobePath), path: ffprobePath, ...(ffprobeVersion ? { version: ffprobeVersion } : {}) },
          ...(!ready ? { installHints: installHints() } : {}),
        },
      };
    },
  },

  {
    name: "list",
    command: ["list"],
    summary: "List video (and optional audio) files inside the active project",
    risk: "read",
    scope: "project",
    input: {
      type: "object",
      properties: {
        include_audio: {
          type: "boolean",
          default: false,
          description: "Also list audio tracks (.mp3, .wav, .ogg, .m4a, .aac, .flac)",
        },
      },
    },
    async run(input, host) {
      const includeAudio = Boolean(input.include_audio);
      const { videos, audios } = await scanMediaFiles(host, includeAudio);
      const lines = videos.map((v) => v.path);
      if (includeAudio && audios.length) {
        lines.push("", "Audio:", ...audios.map((a) => a.path));
      }
      return {
        text: lines.length ? lines.join("\n") : "No video files found in this project.",
        data: { videos, ...(includeAudio ? { audios } : {}) },
      };
    },
  },

  {
    name: "inspect",
    command: ["inspect"],
    summary: "Inspect a video file's duration, resolution, frame rate, codecs, and audio streams with FFprobe",
    risk: "read",
    scope: "project",
    positional: ["file"],
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: {
          type: "string",
          minLength: 1,
          description: "Project-relative video file path",
        },
      },
    },
    async run(input, host) {
      const file = await ensureProjectFileExists(host, input.file);
      const meta = await probeFile(host, file);
      const parts = [file];
      if (meta.video?.width && meta.video?.height) parts.push(`${meta.video.width}x${meta.video.height}`);
      if (meta.video?.fps) parts.push(`${meta.video.fps} fps`);
      if (meta.durationSec !== undefined) parts.push(`${meta.durationSec}s`);
      if (meta.video?.codec) parts.push(`video:${meta.video.codec}`);
      if (meta.audio.length) parts.push(`audio:${meta.audio.map((a) => a.codec).join(",")}`);
      return {
        text: parts.join(" · "),
        data: { file, ...meta },
      };
    },
  },

  {
    name: "extract_frames",
    command: ["extract-frames"],
    summary: "Extract evenly spaced or scene-change keyframes (plus optional contact sheet) from a gameplay video",
    description:
      "Extracts representative PNG frames from a gameplay recording so developers and coding agents can inspect HUD layout, art direction, and gameplay loops visually.",
    risk: "write",
    scope: "project",
    tool: {
      media: ["video"],
      title: { en: "Extract Keyframes (Video Studio)", "zh-CN": "抽帧分析玩法 (Video Studio)" },
    },
    positional: ["file"],
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: {
          type: "string",
          minLength: 1,
          description: "Project-relative video file path",
        },
        mode: {
          enum: ["even", "scene"],
          default: "even",
          description: "Extraction mode: evenly spaced across duration or scene-change keyframes",
        },
        count: {
          type: "integer",
          minimum: 1,
          maximum: 36,
          default: 8,
          description: "Maximum number of keyframes to extract",
        },
        scene_threshold: {
          type: "number",
          minimum: 0.05,
          maximum: 0.9,
          default: 0.3,
          description: "Scene-change detection threshold (0.05–0.9, used when mode=scene)",
        },
        width: {
          type: "integer",
          minimum: 160,
          maximum: 1920,
          default: 720,
          description: "Maximum frame width in pixels (aspect ratio preserved)",
        },
        contact_sheet: {
          type: "boolean",
          default: true,
          description: "Also render a single tiled contact sheet image combining all extracted frames",
        },
        out_dir: {
          type: "string",
          minLength: 1,
          description: "Optional project-relative folder to write frames into (defaults to plugin media storage)",
        },
      },
    },
    examples: [
      {
        input: {
          file: "recordings/gameplay.mp4",
          mode: "even",
          count: 8,
          contact_sheet: true,
        },
        about: "Extract 8 evenly spaced gameplay frames and a contact sheet",
      },
    ],
    async run(input, host) {
      const file = await ensureProjectFileExists(host, input.file);
      await requireProgram(host, "ffmpeg");
      const mode = input.mode ?? "even";
      const count = input.count ?? 8;
      const width = input.width ?? 720;
      const wantSheet = input.contact_sheet ?? true;
      const outDir = input.out_dir ? inProject(input.out_dir, "out_dir") : undefined;

      let durationSec;
      if (mode === "even") {
        try {
          const meta = await probeFile(host, file);
          durationSec = meta.durationSec;
        } catch {
          durationSec = undefined;
        }
      }

      const workDir = await createWorkDir(host, "frames");
      const base = sanitizeBaseName(path.posix.basename(file), "video");
      const stamp = Date.now();
      try {
        host.progress?.(`Extracting ${mode} frames from ${file}`, 0.2);
        const framePattern = path.join(workDir, "frame-%03d.png");
        const extractArgs = buildExtractFramesArgs({
          inputPath: file,
          outputPattern: framePattern,
          mode,
          count,
          durationSec,
          sceneThreshold: input.scene_threshold ?? 0.3,
          width,
        });
        const res = await host.run("ffmpeg", extractArgs, { timeoutMs: 300_000 });
        if (res.exitCode !== 0) {
          throw new Error(`ffmpeg frame extraction failed (exit ${res.exitCode}): ${(res.stderr || res.output || "").trim().slice(-800)}`);
        }

        const extractedNames = (await readdir(workDir))
          .filter((f) => /^frame-\d+\.png$/.test(f))
          .sort();

        if (extractedNames.length === 0) {
          throw new Error(`No frames were extracted from ${file}${mode === "scene" ? " (try lowering scene_threshold or using mode=even)" : ""}.`);
        }

        let sheetTempPath;
        if (wantSheet) {
          host.progress?.("Rendering contact sheet grid", 0.75);
          sheetTempPath = path.join(workDir, "contact-sheet.png");
          const sheetArgs = buildContactSheetFromFramesArgs({
            framePattern,
            outputPath: sheetTempPath,
            frameCount: extractedNames.length,
            tileWidth: Math.min(480, width),
          });
          const sheetRes = await host.run("ffmpeg", sheetArgs, { timeoutMs: 120_000 });
          if (sheetRes.exitCode !== 0) {
            sheetTempPath = undefined;
          }
        }

        const savedFiles = [];
        let contactSheetFile;
        const folderPrefix = outDir ? outDir : `frames-${base}-${stamp}`;

        if (sheetTempPath) {
          const bytes = await readFile(sheetTempPath).catch(() => undefined);
          if (bytes) {
            contactSheetFile = outDir
              ? await host.write(`${folderPrefix}/${base}-contact-sheet.png`, bytes)
              : await host.save(`${folderPrefix}/${base}-contact-sheet.png`, bytes);
            savedFiles.push(contactSheetFile);
          }
        }

        const frameFiles = [];
        for (const name of extractedNames) {
          const bytes = await readFile(path.join(workDir, name));
          const targetRel = `${folderPrefix}/${base}-${name}`;
          const saved = outDir ? await host.write(targetRel, bytes) : await host.save(targetRel, bytes);
          frameFiles.push(saved);
          savedFiles.push(saved);
        }

        host.progress?.("Keyframe extraction complete", 1);
        return {
          text: `Extracted ${frameFiles.length} ${mode} frames from ${file}${contactSheetFile ? " plus contact sheet" : ""}.`,
          data: {
            source: file,
            mode,
            frameCount: frameFiles.length,
            frames: frameFiles,
            ...(contactSheetFile ? { contactSheet: contactSheetFile } : {}),
          },
          files: savedFiles,
        };
      } finally {
        await rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  },

  {
    name: "trim",
    command: ["trim"],
    summary: "Trim a video clip to MP4 or a palette-optimized GIF",
    risk: "write",
    scope: "project",
    tool: {
      media: ["video"],
      title: { en: "Trim Clip (Video Studio)", "zh-CN": "裁剪视频片段 (Video Studio)" },
    },
    positional: ["file"],
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: {
          type: "string",
          minLength: 1,
          description: "Project-relative source video path",
        },
        start_sec: {
          type: "number",
          minimum: 0,
          default: 0,
          description: "Start offset in seconds",
        },
        end_sec: {
          type: "number",
          exclusiveMinimum: 0,
          description: "End timestamp in seconds (must be greater than start_sec)",
        },
        duration_sec: {
          type: "number",
          exclusiveMinimum: 0,
          description: "Clip duration in seconds (alternative to end_sec)",
        },
        scale_width: {
          type: "integer",
          minimum: 120,
          maximum: 3840,
          description: "Optional output width in pixels (aspect ratio preserved)",
        },
        fps: {
          type: "integer",
          minimum: 5,
          maximum: 60,
          description: "Optional output frame rate (defaults to 15 fps when gif=true)",
        },
        gif: {
          type: "boolean",
          default: false,
          description: "Export as a high-quality palettegen/paletteuse animated GIF",
        },
        out_name: {
          type: "string",
          minLength: 1,
          description: "Optional base name for the exported file",
        },
      },
    },
    examples: [
      {
        input: {
          file: "recordings/gameplay.mp4",
          start_sec: 2,
          end_sec: 8,
          scale_width: 640,
          gif: true,
        },
        about: "Export a 6-second 640px animated GIF clip",
      },
    ],
    async run(input, host) {
      const file = await ensureProjectFileExists(host, input.file);
      await requireProgram(host, "ffmpeg");
      const gif = Boolean(input.gif);
      const ext = gif ? "gif" : "mp4";
      const base = sanitizeBaseName(input.out_name || path.posix.basename(file), "clip");
      const workDir = await createWorkDir(host, "trim");
      const tempOut = path.join(workDir, `${base}.${ext}`);

      try {
        const args = buildTrimArgs({
          inputPath: file,
          outputPath: tempOut,
          startSec: input.start_sec ?? 0,
          endSec: input.end_sec,
          durationSec: input.duration_sec,
          scaleWidth: input.scale_width,
          fps: input.fps,
          gif,
        });
        host.progress?.(`Exporting trimmed ${ext.toUpperCase()} from ${file}`, 0.25);
        const res = await host.run("ffmpeg", args, { timeoutMs: 600_000 });
        if (res.exitCode !== 0) {
          throw new Error(`ffmpeg trim failed (exit ${res.exitCode}): ${(res.stderr || res.output || "").trim().slice(-800)}`);
        }
        const bytes = await readFile(tempOut);
        const saved = await host.save(`${base}-trim-${Date.now()}.${ext}`, bytes);
        host.progress?.("Trim complete", 1);
        return {
          text: `Exported trimmed ${ext.toUpperCase()} (${Math.max(1, Math.round(bytes.byteLength / 1024))} KB) from ${file}.`,
          data: {
            source: file,
            format: ext,
            startSec: input.start_sec ?? 0,
            ...(input.end_sec !== undefined ? { endSec: input.end_sec } : {}),
            ...(input.duration_sec !== undefined ? { durationSec: input.duration_sec } : {}),
            bytes: bytes.byteLength,
          },
          files: [saved],
        };
      } finally {
        await rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  },

  {
    name: "concat",
    command: ["concat"],
    summary: "Concatenate multiple video clips into a normalized game trailer MP4",
    risk: "write",
    scope: "project",
    input: {
      type: "object",
      required: ["files"],
      properties: {
        files: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 2,
          maxItems: 30,
          description: "Ordered list of project-relative video files to concatenate",
        },
        width: {
          type: "integer",
          minimum: 320,
          maximum: 3840,
          default: 1280,
          description: "Target trailer width in pixels",
        },
        height: {
          type: "integer",
          minimum: 240,
          maximum: 2160,
          default: 720,
          description: "Target trailer height in pixels",
        },
        fps: {
          type: "integer",
          minimum: 15,
          maximum: 60,
          default: 30,
          description: "Target trailer frame rate",
        },
        out_name: {
          type: "string",
          minLength: 1,
          description: "Optional output trailer base name",
        },
      },
    },
    async run(input, host) {
      await requireProgram(host, "ffmpeg");
      const files = [];
      for (const f of input.files) {
        files.push(await ensureProjectFileExists(host, f));
      }

      const clipHasAudio = [];
      for (const f of files) {
        try {
          const meta = await probeFile(host, f);
          clipHasAudio.push(meta.hasAudio);
        } catch {
          clipHasAudio.push(false);
        }
      }

      const base = sanitizeBaseName(input.out_name || "trailer", "trailer");
      const workDir = await createWorkDir(host, "concat");
      const tempOut = path.join(workDir, `${base}.mp4`);

      try {
        const args = buildConcatArgs({
          inputPaths: files,
          outputPath: tempOut,
          width: input.width ?? 1280,
          height: input.height ?? 720,
          fps: input.fps ?? 30,
          clipHasAudio,
        });
        host.progress?.(`Concatenating ${files.length} clips into ${input.width ?? 1280}x${input.height ?? 720} MP4`, 0.25);
        const res = await host.run("ffmpeg", args, { timeoutMs: 900_000 });
        if (res.exitCode !== 0) {
          throw new Error(`ffmpeg concat failed (exit ${res.exitCode}): ${(res.stderr || res.output || "").trim().slice(-800)}`);
        }
        const bytes = await readFile(tempOut);
        const saved = await host.save(`${base}-${Date.now()}.mp4`, bytes);
        host.progress?.("Trailer concatenation complete", 1);
        return {
          text: `Concatenated ${files.length} clips into trailer MP4 (${Math.max(1, Math.round(bytes.byteLength / 1024))} KB).`,
          data: {
            clips: files,
            width: input.width ?? 1280,
            height: input.height ?? 720,
            fps: input.fps ?? 30,
            bytes: bytes.byteLength,
          },
          files: [saved],
        };
      } finally {
        await rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  },

  {
    name: "mix_audio",
    command: ["mix-audio"],
    summary: "Mux or mix BGM / voiceover audio onto a game video with volume and fade-out control",
    risk: "write",
    scope: "project",
    input: {
      type: "object",
      required: ["video", "audio"],
      properties: {
        video: {
          type: "string",
          minLength: 1,
          description: "Project-relative source video file",
        },
        audio: {
          type: "string",
          minLength: 1,
          description: "Project-relative BGM or voiceover audio file",
        },
        bgm_volume: {
          type: "number",
          minimum: 0,
          maximum: 3,
          default: 0.45,
          description: "Volume multiplier for the added audio track (0–3)",
        },
        original_volume: {
          type: "number",
          minimum: 0,
          maximum: 3,
          default: 1,
          description: "Volume multiplier for the video's original audio (when kept)",
        },
        keep_original_audio: {
          type: "boolean",
          default: true,
          description: "Mix with original gameplay audio (true) or replace it (false)",
        },
        fade_out_sec: {
          type: "number",
          minimum: 0,
          maximum: 30,
          default: 1.5,
          description: "Fade-out duration in seconds at the end of the video",
        },
        out_name: {
          type: "string",
          minLength: 1,
          description: "Optional output base name",
        },
      },
    },
    async run(input, host) {
      const video = await ensureProjectFileExists(host, input.video);
      const audio = await ensureProjectFileExists(host, input.audio);
      await requireProgram(host, "ffmpeg");

      let hasVideoAudio = false;
      let videoDurationSec;
      try {
        const meta = await probeFile(host, video);
        hasVideoAudio = meta.hasAudio;
        videoDurationSec = meta.durationSec;
      } catch {
        hasVideoAudio = false;
      }

      const base = sanitizeBaseName(input.out_name || path.posix.basename(video), "mixed");
      const workDir = await createWorkDir(host, "mix");
      const tempOut = path.join(workDir, `${base}.mp4`);

      try {
        const args = buildMixAudioArgs({
          videoPath: video,
          audioPath: audio,
          outputPath: tempOut,
          bgmVolume: input.bgm_volume ?? 0.45,
          originalVolume: input.original_volume ?? 1,
          keepOriginalAudio: input.keep_original_audio ?? true,
          hasVideoAudio,
          fadeOutSec: input.fade_out_sec ?? 1.5,
          videoDurationSec,
        });
        host.progress?.(`Mixing ${audio} onto ${video}`, 0.3);
        const res = await host.run("ffmpeg", args, { timeoutMs: 600_000 });
        if (res.exitCode !== 0) {
          throw new Error(`ffmpeg audio mix failed (exit ${res.exitCode}): ${(res.stderr || res.output || "").trim().slice(-800)}`);
        }
        const bytes = await readFile(tempOut);
        const saved = await host.save(`${base}-mixed-${Date.now()}.mp4`, bytes);
        host.progress?.("Audio mix complete", 1);
        return {
          text: `Mixed ${audio} onto ${video} (${Math.max(1, Math.round(bytes.byteLength / 1024))} KB).`,
          data: {
            video,
            audio,
            keepOriginalAudio: input.keep_original_audio ?? true,
            bgmVolume: input.bgm_volume ?? 0.45,
            fadeOutSec: input.fade_out_sec ?? 1.5,
            bytes: bytes.byteLength,
          },
          files: [saved],
        };
      } finally {
        await rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  },

  {
    name: "subtitles",
    command: ["subtitles"],
    summary: "Generate a valid .srt subtitle file from structured cues and optionally burn it into a video",
    risk: "write",
    scope: "project",
    input: {
      type: "object",
      required: ["cues"],
      properties: {
        cues: {
          type: "array",
          minItems: 1,
          maxItems: 500,
          items: {
            type: "object",
            required: ["start_sec", "end_sec", "text"],
            properties: {
              start_sec: { type: "number", minimum: 0, description: "Cue start time in seconds" },
              end_sec: { type: "number", exclusiveMinimum: 0, description: "Cue end time in seconds" },
              text: { type: "string", minLength: 1, description: "Subtitle text (supports line breaks)" },
            },
          },
          description: "Ordered list of subtitle cues",
        },
        video: {
          type: "string",
          minLength: 1,
          description: "Optional project-relative video to burn subtitles onto (required when burn=true)",
        },
        burn: {
          type: "boolean",
          default: false,
          description: "Burn the generated SRT subtitles onto the video using FFmpeg",
        },
        font_size: {
          type: "integer",
          minimum: 12,
          maximum: 72,
          default: 24,
          description: "Subtitle font size when burning into video",
        },
        out_name: {
          type: "string",
          minLength: 1,
          description: "Optional base filename for the generated .srt and burned .mp4",
        },
      },
    },
    async run(input, host) {
      const srtText = buildSrt(input.cues);
      const base = sanitizeBaseName(
        input.out_name || (input.video ? path.posix.basename(input.video) : "subtitles"),
        "subtitles",
      );
      const stamp = Date.now();
      const srtSaved = await host.save(`${base}-${stamp}.srt`, Buffer.from(srtText, "utf8"));
      const files = [srtSaved];

      if (!input.burn) {
        return {
          text: `Generated SRT subtitle file with ${input.cues.length} cues.`,
          data: { cueCount: input.cues.length, srtFile: srtSaved, burned: false },
          files,
        };
      }

      if (!input.video) {
        throw new Error("Provide `video` when `burn` is true.");
      }
      const video = await ensureProjectFileExists(host, input.video);
      await requireProgram(host, "ffmpeg");

      const workDir = await createWorkDir(host, "subs");
      const tempSrt = path.join(workDir, "captions.srt");
      const tempOut = path.join(workDir, `${base}-subbed.mp4`);
      try {
        await writeFile(tempSrt, srtText, "utf8");
        const args = buildBurnSubtitlesArgs({
          videoPath: video,
          srtPath: tempSrt,
          outputPath: tempOut,
          fontSize: input.font_size ?? 24,
        });
        host.progress?.(`Burning ${input.cues.length} subtitle cues onto ${video}`, 0.3);
        const res = await host.run("ffmpeg", args, { timeoutMs: 600_000 });
        if (res.exitCode !== 0) {
          throw new Error(`ffmpeg subtitle burn failed (exit ${res.exitCode}): ${(res.stderr || res.output || "").trim().slice(-800)}`);
        }
        const bytes = await readFile(tempOut);
        const videoSaved = await host.save(`${base}-subbed-${stamp}.mp4`, bytes);
        files.unshift(videoSaved);
        host.progress?.("Subtitle burn complete", 1);
        return {
          text: `Generated SRT (${input.cues.length} cues) and burned subtitles onto ${video}.`,
          data: { cueCount: input.cues.length, srtFile: srtSaved, videoFile: videoSaved, burned: true },
          files,
        };
      } finally {
        await rm(workDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  },
];
