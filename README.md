# Video Studio — OhMyGame FFmpeg Plugin

Local gameplay recording analyzer and trailer editor for [OhMyGame](https://ohmygame.ai), powered purely by local `ffmpeg` and `ffprobe` (zero cloud dependencies, zero external npm packages).

## Features

- **Gameplay Keyframe Extraction (`omg video-studio extract-frames`)**: Extract evenly spaced or scene-change PNG keyframes plus a tiled contact sheet so coding agents can study game mechanics, HUD layout, and pacing.
- **Metadata Inspection (`omg video-studio inspect`)**: Structured `ffprobe` duration, resolution, frame rate, video/audio codecs, and bitrate.
- **Clip Trimming & Palette-Optimized GIF Export (`omg video-studio trim`)**: Cut highlights to fast-start H.264 MP4 or crisp `palettegen`/`paletteuse` GIFs for devlogs and social posts.
- **Trailer Concatenation (`omg video-studio concat`)**: Normalize heterogeneous clips (scale/pad/SAR/FPS/audio) and join them into a single 720p or 1080p MP4 trailer.
- **BGM / Voiceover Mixing (`omg video-studio mix-audio`)**: Mix or replace gameplay audio with volume control and end fade-out.
- **SRT Subtitles & Burning (`omg video-studio subtitles`)**: Generate spec-compliant `.srt` files from structured cues and optionally burn them onto video via FFmpeg's `subtitles` filter.
- **Video Studio Panel**: Right-side OhMyGame project panel with inline `<video>`/`<img>` preview, frame gallery with one-click **Attach to Chat**, playhead-assisted Trim/GIF controls, Concat queue, BGM mixer, and Subtitle Cue editor.

## Requirements

Install FFmpeg (which includes `ffprobe`):

- **macOS**: `brew install ffmpeg`
- **Windows**: `winget install Gyan.FFmpeg`
- **Linux**: `sudo apt install ffmpeg`

Verify with:

```bash
omg video-studio status
```

## Development & Tests

```bash
node --test test/*.test.mjs
```

## License

MIT
