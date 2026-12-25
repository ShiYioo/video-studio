import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  buildBurnSubtitlesArgs,
  buildConcatArgs,
  buildContactSheetFromFramesArgs,
  buildExtractFramesArgs,
  buildMixAudioArgs,
  buildSrt,
  buildTrimArgs,
  escapeSubtitlesFilterPath,
  formatSrtTime,
  parseFfprobeOutput,
  parseFrameRate,
} from "../lib/ffmpeg.mjs";
import entries from "../entries.mjs";

const RESERVED_CLI_FLAGS = new Set(["json", "yes", "wait", "no-start", "start", "help", "version", "input"]);

function toKebab(key) {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/_/g, "-").toLowerCase();
}

const byName = Object.fromEntries(entries.map((e) => [e.name, e]));

async function createFakeVideoHost({ hasFfmpeg = true, hasFfprobe = true, failRun = false, untrustedCheck = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "video-studio-test-"));
  const projectDir = path.join(root, "project");
  const dataDir = path.join(root, "data");
  await mkdir(path.join(projectDir, "recordings"), { recursive: true });
  await mkdir(path.join(projectDir, "audio"), { recursive: true });
  await mkdir(dataDir, { recursive: true });

  await writeFile(path.join(projectDir, "recordings", "gameplay.mp4"), Buffer.from("fake-mp4-1"));
  await writeFile(path.join(projectDir, "recordings", "boss.mov"), Buffer.from("fake-mov-2"));
  await writeFile(path.join(projectDir, "recordings", "preview.gif"), Buffer.from("GIF89a"));
  await writeFile(path.join(projectDir, "audio", "theme.mp3"), Buffer.from("ID3fake"));

  const calls = [];
  const savedFiles = [];

  const host = {
    project: projectDir,
    data: dataDir,
    signal: new AbortController().signal,
    progress() {},
    async which(program) {
      if (program === "ffmpeg") return hasFfmpeg ? "/opt/homebrew/bin/ffmpeg" : null;
      if (program === "ffprobe") return hasFfprobe ? "/opt/homebrew/bin/ffprobe" : null;
      return null;
    },
    async read(rel) {
      return readFile(path.join(projectDir, rel));
    },
    async list(folder) {
      const { readdir } = await import("node:fs/promises");
      const target = folder === "." ? projectDir : path.join(projectDir, folder);
      const list = await readdir(target, { withFileTypes: true });
      return list.map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    },
    async save(file, bytes) {
      const target = path.join(projectDir, ".ohmygame", "media", "plugins", "video-studio", file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes);
      savedFiles.push(target);
      return target;
    },
    async write(file, bytes) {
      const target = path.join(projectDir, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, bytes);
      savedFiles.push(target);
      return target;
    },
    async run(program, args) {
      calls.push({ program, args });
      if (untrustedCheck) {
        throw new Error("host.run is disabled during omg plugin check for an uninstalled folder");
      }
      if (failRun) {
        return { exitCode: 1, stdout: "", stderr: "Simulated ffmpeg failure", output: "Simulated ffmpeg failure" };
      }

      if (args.includes("-version")) {
        return { exitCode: 0, stdout: `${program} version 7.1 Copyright (c) FFmpeg`, stderr: "", output: `${program} version 7.1` };
      }

      if (program === "ffprobe") {
        const target = args[args.length - 1];
        const hasAudio = !target.endsWith(".gif");
        const payload = {
          format: { format_name: "mov,mp4,m4a", duration: "18.500000", size: "4194304", bit_rate: "1813000" },
          streams: [
            { codec_type: "video", codec_name: "h264", width: 1280, height: 720, avg_frame_rate: "60000/1001", pix_fmt: "yuv420p" },
            ...(hasAudio ? [{ codec_type: "audio", codec_name: "aac", sample_rate: "48000", channels: 2, bit_rate: "128000" }] : []),
          ],
        };
        const out = JSON.stringify(payload);
        return { exitCode: 0, stdout: out, stderr: "", output: out };
      }

      if (program === "ffmpeg") {
        const outArg = args[args.length - 1];
        if (outArg.includes("%03d.png")) {
          // Simulate extracting 3 PNG frames
          const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
          await writeFile(outArg.replace("%03d", "001"), png);
          await writeFile(outArg.replace("%03d", "002"), png);
          await writeFile(outArg.replace("%03d", "003"), png);
        } else {
          await mkdir(path.dirname(outArg), { recursive: true });
          await writeFile(outArg, Buffer.from(`fake-output:${path.basename(outArg)}`));
        }
        return { exitCode: 0, stdout: "", stderr: "", output: "" };
      }

      return { exitCode: 1, stdout: "", stderr: "Unknown program", output: "Unknown program" };
    },
  };

  return {
    host,
    calls,
    savedFiles,
    async cleanup() {
      await rm(root, { recursive: true, force: true });
    },
  };
}

test("manifest, entries schemas, and offline UI satisfy OhMyGame rules", async () => {
  const manifest = JSON.parse(await readFile(new URL("../omg-plugin.json", import.meta.url), "utf8"));
  assert.equal(manifest.name, "video-studio");
  assert.equal(manifest.version, "0.1.0");
  assert.deepEqual(manifest.categories, ["video"]);
  assert.ok(manifest.programs.ffmpeg && manifest.programs.ffprobe);
  assert.ok(manifest.displayName.en && manifest.displayName["zh-CN"]);
  assert.ok(manifest.description.en && manifest.description["zh-CN"]);

  for (const entry of entries) {
    const props = entry.input?.properties ?? {};
    const seenKebab = new Set();
    for (const key of Object.keys(props)) {
      const kebab = toKebab(key);
      assert.ok(!RESERVED_CLI_FLAGS.has(kebab), `Entry ${entry.name} uses reserved CLI flag "${key}"`);
      assert.ok(!seenKebab.has(kebab), `Entry ${entry.name} has colliding kebab flag "${kebab}"`);
      seenKebab.add(kebab);
    }
    if (entry.tool) {
      assert.equal(props.file?.type, "string", `Tool entry ${entry.name} must define string "file"`);
      const req = entry.input?.required ?? [];
      assert.ok(req.every((r) => r === "file"), `Tool entry ${entry.name} may only require "file"`);
    }
  }

  const html = await readFile(new URL("../ui/studio.html", import.meta.url), "utf8");
  assert.ok(html.includes("/_ohmygame/plugin-ui.css"));
  assert.ok(html.includes("/_ohmygame/ui/1/index.js"));
  assert.ok(!new RegExp("<" + "select(?=\\s|>|/)", "i").test(html), "UI must not contain native select elements");
  assert.ok(!/https?:\/\//i.test(html), "UI HTML must not contain external CDN links");
});

test("SRT timestamp formatting, rounding rollover, sorting, and validation", () => {
  assert.equal(formatSrtTime(0), "00:00:00,000");
  assert.equal(formatSrtTime(3.25), "00:00:03,250");
  assert.equal(formatSrtTime(59.9999), "00:01:00,000");
  assert.equal(formatSrtTime(3661.005), "01:01:01,005");
  assert.throws(() => formatSrtTime(-1), /Invalid SRT/);

  const srt = buildSrt([
    { start_sec: 4.5, end_sec: 7.2, text: "Boss phase 2" },
    { start_sec: 0, end_sec: 2.5, text: "Press START" },
  ]);
  assert.equal(
    srt,
    "1\n00:00:00,000 --> 00:00:02,500\nPress START\n\n2\n00:00:04,500 --> 00:00:07,200\nBoss phase 2\n",
  );

  assert.throws(() => buildSrt([]), /at least one/);
  assert.throws(() => buildSrt([{ start_sec: 5, end_sec: 4, text: "bad" }]), /greater than start_sec/);
  assert.throws(() => buildSrt([{ start_sec: 0, end_sec: 2, text: "   " }]), /must not be empty/);
});

test("FFprobe parsing and FFmpeg argument builders", () => {
  assert.equal(parseFrameRate("60000/1001"), 59.94);
  assert.equal(parseFrameRate("30/1"), 30);
  assert.equal(parseFrameRate("0/0"), undefined);

  const meta = parseFfprobeOutput(
    JSON.stringify({
      format: { format_name: "mp4", duration: "12.3456", size: "204800", bit_rate: "500000" },
      streams: [
        { codec_type: "video", codec_name: "h264", width: 1920, height: 1080, avg_frame_rate: "30/1" },
        { codec_type: "audio", codec_name: "aac", sample_rate: "44100", channels: 2 },
      ],
    }),
  );
  assert.equal(meta.durationSec, 12.346);
  assert.equal(meta.video.width, 1920);
  assert.equal(meta.video.fps, 30);
  assert.equal(meta.hasAudio, true);

  // Extract frames: even vs scene
  const evenArgs = buildExtractFramesArgs({
    inputPath: "recordings/gameplay.mp4",
    outputPattern: "/tmp/f-%03d.png",
    mode: "even",
    count: 8,
    durationSec: 16,
    width: 640,
  });
  assert.ok(evenArgs.includes("fps=0.5000,scale='min(640,iw)':-2"));
  assert.ok(evenArgs.includes("8"));

  const sceneArgs = buildExtractFramesArgs({
    inputPath: "recordings/gameplay.mp4",
    outputPattern: "/tmp/f-%03d.png",
    mode: "scene",
    count: 10,
    sceneThreshold: 0.25,
    width: 720,
  });
  assert.ok(sceneArgs.includes("select='gt(scene,0.25)',scale='min(720,iw)':-2"));
  assert.ok(sceneArgs.includes("-vsync"));

  // Contact sheet grid
  const sheetArgs = buildContactSheetFromFramesArgs({
    framePattern: "/tmp/f-%03d.png",
    outputPath: "/tmp/sheet.png",
    frameCount: 8,
    tileWidth: 320,
  });
  assert.ok(sheetArgs.some((a) => a.includes("tile=3x3")));

  // Trim MP4 vs palettegen/paletteuse GIF
  const gifArgs = buildTrimArgs({
    inputPath: "in.mp4",
    outputPath: "out.gif",
    startSec: 2,
    endSec: 7,
    scaleWidth: 480,
    fps: 12,
    gif: true,
  });
  assert.ok(gifArgs.includes("-ss") && gifArgs.includes("2"));
  assert.ok(gifArgs.includes("-t") && gifArgs.includes("5"));
  assert.ok(gifArgs.some((a) => a.includes("palettegen=stats_mode=diff") && a.includes("paletteuse=dither=bayer")));

  assert.throws(() => buildTrimArgs({ inputPath: "in.mp4", outputPath: "out.mp4", startSec: 10, endSec: 5 }), /greater than start_sec/);

  // Concat filtergraph (mixed audio + silent clip)
  const concatArgs = buildConcatArgs({
    inputPaths: ["a.mp4", "b.mp4"],
    outputPath: "trailer.mp4",
    width: 1280,
    height: 720,
    fps: 30,
    clipHasAudio: [true, false],
  });
  const fc = concatArgs[concatArgs.indexOf("-filter_complex") + 1];
  assert.ok(fc.includes("anullsrc=r=48000:cl=stereo"));
  assert.ok(fc.includes("concat=n=2:v=1:a=1[vout][aout]"));

  // Mix audio (keep original vs replace)
  const mixKeep = buildMixAudioArgs({
    videoPath: "v.mp4",
    audioPath: "bgm.mp3",
    outputPath: "out.mp4",
    bgmVolume: 0.4,
    keepOriginalAudio: true,
    hasVideoAudio: true,
    fadeOutSec: 2,
    videoDurationSec: 20,
  });
  const mixKeepFc = mixKeep[mixKeep.indexOf("-filter_complex") + 1];
  assert.ok(mixKeepFc.includes("amix=inputs=2:duration=first"));
  assert.ok(mixKeepFc.includes("afade=t=out:st=18:d=2.00"));

  const mixReplace = buildMixAudioArgs({
    videoPath: "v.mp4",
    audioPath: "bgm.mp3",
    outputPath: "out.mp4",
    bgmVolume: 0.8,
    keepOriginalAudio: false,
    hasVideoAudio: true,
    fadeOutSec: 0,
  });
  const mixReplaceFc = mixReplace[mixReplace.indexOf("-filter_complex") + 1];
  assert.ok(!mixReplaceFc.includes("amix"));
  assert.ok(mixReplaceFc.includes("[1:a]volume=0.80[aout]"));

  // Subtitle path escaping & burn args
  assert.equal(escapeSubtitlesFilterPath("C:\\sub's\\a:b.srt"), "C\\:/sub\\'s/a\\:b.srt");
  const burnArgs = buildBurnSubtitlesArgs({
    videoPath: "v.mp4",
    srtPath: "/tmp/sub's.srt",
    outputPath: "out.mp4",
    fontSize: 28,
  });
  assert.ok(burnArgs.some((a) => a.includes("subtitles='/tmp/sub\\'s.srt'") && a.includes("FontSize=28")));
});

test("Video Studio entries execute end-to-end with fake ffmpeg/ffprobe host", async () => {
  const fake = await createFakeVideoHost();
  try {
    // 1. status
    const status = await byName.status.run({}, fake.host);
    assert.equal(status.data.ready, true);
    assert.ok(status.text.includes("FFmpeg ready"));

    // 2. list
    const listed = await byName.list.run({ include_audio: true }, fake.host);
    assert.equal(listed.data.videos.length, 3);
    assert.equal(listed.data.audios.length, 1);

    // 3. inspect
    const info = await byName.inspect.run({ file: "recordings/gameplay.mp4" }, fake.host);
    assert.equal(info.data.video.width, 1280);
    assert.equal(info.data.video.fps, 59.94);
    assert.equal(info.data.hasAudio, true);

    // 4. extract_frames + contact_sheet
    const frames = await byName.extract_frames.run(
      { file: "recordings/gameplay.mp4", mode: "even", count: 3, contact_sheet: true },
      fake.host,
    );
    assert.equal(frames.data.frameCount, 3);
    assert.ok(frames.data.contactSheet.endsWith("-contact-sheet.png"));
    assert.equal(frames.files.length, 4);

    // 5. trim -> GIF
    const trimmed = await byName.trim.run(
      { file: "recordings/gameplay.mp4", start_sec: 1, end_sec: 5, scale_width: 480, fps: 15, gif: true, out_name: "combo" },
      fake.host,
    );
    assert.equal(trimmed.data.format, "gif");
    assert.ok(trimmed.files[0].endsWith(".gif"));

    // 6. concat
    const trailer = await byName.concat.run(
      { files: ["recordings/gameplay.mp4", "recordings/boss.mov"], width: 1280, height: 720, fps: 30 },
      fake.host,
    );
    assert.equal(trailer.data.clips.length, 2);
    assert.ok(trailer.files[0].endsWith(".mp4"));

    // 7. mix_audio
    const mixed = await byName.mix_audio.run(
      { video: "recordings/gameplay.mp4", audio: "audio/theme.mp3", bgm_volume: 0.4, keep_original_audio: true, fade_out_sec: 2 },
      fake.host,
    );
    assert.equal(mixed.data.bgmVolume, 0.4);
    assert.ok(mixed.files[0].endsWith(".mp4"));

    // 8. subtitles (SRT only & burned MP4)
    const srtOnly = await byName.subtitles.run(
      { cues: [{ start_sec: 0, end_sec: 2.5, text: "Line one" }], burn: false },
      fake.host,
    );
    assert.equal(srtOnly.data.burned, false);
    assert.ok(srtOnly.files[0].endsWith(".srt"));
    const srtBody = await readFile(srtOnly.files[0], "utf8");
    assert.ok(srtBody.includes("00:00:00,000 --> 00:00:02,500"));

    const burned = await byName.subtitles.run(
      { video: "recordings/gameplay.mp4", cues: [{ start_sec: 0, end_sec: 3, text: "Trailer Title" }], burn: true, font_size: 32 },
      fake.host,
    );
    assert.equal(burned.data.burned, true);
    assert.equal(burned.files.length, 2);
    assert.ok(burned.files[0].endsWith(".mp4"));
    assert.ok(burned.files[1].endsWith(".srt"));
  } finally {
    await fake.cleanup();
  }
});

test("Video Studio diagnoses missing binaries and degrades gracefully during unlinked plugin check", async () => {
  const missing = await createFakeVideoHost({ hasFfmpeg: false, hasFfprobe: false });
  try {
    const status = await byName.status.run({}, missing.host);
    assert.equal(status.data.ready, false);
    assert.ok(status.text.includes("brew install ffmpeg"));
    await assert.rejects(() => byName.inspect.run({ file: "recordings/gameplay.mp4" }, missing.host), /ffprobe is required/);
    await assert.rejects(() => byName.trim.run({ file: "recordings/gameplay.mp4" }, missing.host), /ffmpeg is required/);
  } finally {
    await missing.cleanup();
  }

  const untrusted = await createFakeVideoHost({ hasFfmpeg: true, hasFfprobe: true, untrustedCheck: true });
  try {
    const status = await byName.status.run({}, untrusted.host);
    assert.equal(status.data.ready, true, "status must succeed even when host.run is blocked during omg plugin check");
  } finally {
    await untrusted.cleanup();
  }
});
