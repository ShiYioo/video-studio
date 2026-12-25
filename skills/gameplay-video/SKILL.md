---
name: gameplay-video
description: Analyze gameplay recordings with keyframe extraction and assemble game trailers, GIFs, BGM mixes, and subtitles locally using Video Studio (FFmpeg). Use when studying a game video or cutting a game trailer.
metadata:
  ohmygame-title: Gameplay Video & Trailer Pipeline
  ohmygame-title-zh-CN: 游戏录屏分析与预告片剪辑
  ohmygame-description-zh-CN: 使用本地 FFmpeg 抽帧分析游戏录屏中的玩法、HUD 与节奏，并剪辑高质量 GIF、多片段预告片、配乐混音与字幕。
  ohmygame-categories: video
---

# Gameplay Video Analysis & Trailer Workflow

Use the `video-studio` plugin whenever you need to study a gameplay recording or cut promotional clips locally with FFmpeg.

## 1. Verify local FFmpeg availability

Run `omg video-studio status` first. If `ffmpeg` or `ffprobe` is missing, present the exact install command from the output and stop before attempting media commands.

## 2. Study a gameplay recording (reverse-engineering mechanics & UI)

1. List project videos: `omg video-studio list`
2. Inspect duration, FPS, and resolution: `omg video-studio inspect recordings/gameplay.mp4`
3. Extract keyframes + a single overview contact sheet:
   - General loop overview: `omg video-studio extract-frames recordings/gameplay.mp4 --mode even --count 8 --contact-sheet`
   - Fast UI / level transitions: `omg video-studio extract-frames recordings/gameplay.mp4 --mode scene --scene-threshold 0.28 --count 12`
4. Read the contact sheet and key individual frames to document core mechanics, HUD layout, color palette, camera framing, and game feel before implementing code.

## 3. Cut shareable GIFs & trailers

- **Highlight GIF** (uses two-stage `palettegen` / `paletteuse` for crisp pixel art and gradients):
  `omg video-studio trim recordings/boss.mp4 --start-sec 12 --end-sec 20 --scale-width 640 --fps 15 --gif`
- **Multi-clip trailer** (normalizes resolution & FPS across heterogeneous recordings):
  `omg video-studio concat --files clip1.mp4 clip2.mp4 clip3.mp4 --width 1920 --height 1080 --fps 60`
- **Add BGM with fade-out**:
  `omg video-studio mix-audio --video trailer.mp4 --audio audio/theme.mp3 --bgm-volume 0.45 --fade-out-sec 2`
- **Generate and burn captions**:
  `omg video-studio subtitles --video trailer.mp4 --burn --cues '[{"start_sec":0,"end_sec":3,"text":"Forge your deck"}]'`
