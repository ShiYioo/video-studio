// Video Studio interactive project panel (offline, zero CDN, window.omg bridge).
const isZh = Boolean(document.documentElement.lang?.toLowerCase().startsWith("zh"));

const T = isZh
  ? {
      title: "视频工坊",
      refresh: "刷新",
      ffmpegOk: "FFmpeg 就绪",
      ffmpegMissing: "缺少 FFmpeg",
      activeVideo: "当前项目视频",
      noneOption: "— 请选择 —",
      previewEmpty: "选择一个项目视频以预览并分析。",
      tabAnalyze: "玩法抽帧",
      tabTrim: "裁剪 / GIF",
      tabTrailer: "拼接 / 配乐",
      tabSubtitles: "字幕",
      samplingMode: "抽帧模式",
      modeEven: "均匀抽帧",
      modeScene: "场景变化",
      frames: "抽帧数量",
      maxWidth: "最大宽度 (px)",
      sceneSensitivity: "场景变化阈值",
      contactSheet: "同时生成网格总览图",
      runExtract: "抽取玩法关键帧",
      attachFrame: "发送到对话",
      sheetLabel: "总览网格图",
      startSec: "开始 (秒)",
      endSec: "结束 (秒)",
      usePlayhead: "取当前播放点",
      scaleWidth: "缩放宽度 (px)",
      fps: "帧率 FPS",
      outName: "输出文件名（可选）",
      exportGif: "导出高质量 GIF（palettegen/paletteuse）",
      runTrim: "导出裁剪片段",
      concatHeading: "1. 多片段拼接预告片",
      addClipLabel: "添加视频片段",
      addClipBtn: "加入队列",
      queueEmpty: "至少添加 2 个视频片段即可拼接预告片。",
      resolution: "目标分辨率",
      runConcat: "拼接生成预告片 MP4",
      mixHeading: "2. 给当前视频混入配乐 / 旁白",
      audioTrack: "项目音频文件",
      bgmVolume: "配乐音量",
      fadeOut: "结尾淡出 (秒)",
      keepOrig: "保留游戏原声",
      runMix: "混音导出视频",
      addCue: "+ 添加字幕条",
      cueAtPlayhead: "+ 在当前播放点添加",
      fontSize: "烧录字号",
      burnSubs: "将字幕烧录到当前视频",
      runSubs: "导出 SRT / 烧录字幕",
      cueTextPlaceholder: "输入字幕文案…",
      remove: "删除",
      working: "正在处理视频…",
      needVideo: "请先选择一个项目视频。",
      needTwoClips: "请至少往拼接队列中加入 2 个视频片段。",
      needAudio: "请选择一个项目音频文件。",
      needCue: "请至少填写一条有效字幕（结束时间需大于开始时间且文案非空）。",
      attached: (name) => `已将 ${name} 发送到对话框。`,
    }
  : {
      title: "Video Studio",
      refresh: "Refresh",
      ffmpegOk: "FFmpeg Ready",
      ffmpegMissing: "FFmpeg Missing",
      activeVideo: "Active Project Video",
      noneOption: "— Select —",
      previewEmpty: "Select a project video to preview and analyze.",
      tabAnalyze: "Analyze",
      tabTrim: "Trim & GIF",
      tabTrailer: "Trailer & BGM",
      tabSubtitles: "Subtitles",
      samplingMode: "Sampling Mode",
      modeEven: "Evenly Spaced",
      modeScene: "Scene Changes",
      frames: "Frames",
      maxWidth: "Max Width (px)",
      sceneSensitivity: "Scene Sensitivity",
      contactSheet: "Also render tiled contact sheet",
      runExtract: "Extract Gameplay Keyframes",
      attachFrame: "Attach to Chat",
      sheetLabel: "Contact Sheet",
      startSec: "Start (sec)",
      endSec: "End (sec)",
      usePlayhead: "Use Playhead",
      scaleWidth: "Scale Width (px)",
      fps: "FPS",
      outName: "Output Name (optional)",
      exportGif: "Export as high-quality GIF (palettegen/paletteuse)",
      runTrim: "Export Trimmed Clip",
      concatHeading: "1. Concatenate Trailer Clips",
      addClipLabel: "Add Clip to Queue",
      addClipBtn: "Add",
      queueEmpty: "Add at least 2 clips to build a trailer.",
      resolution: "Target Resolution",
      runConcat: "Concatenate Trailer MP4",
      mixHeading: "2. Mix BGM / Voiceover onto Active Video",
      audioTrack: "Project Audio Track",
      bgmVolume: "BGM Volume",
      fadeOut: "Fade Out (sec)",
      keepOrig: "Keep original gameplay audio",
      runMix: "Mix Audio Track",
      addCue: "+ Add Cue",
      cueAtPlayhead: "+ Cue at Playhead",
      fontSize: "Burn Font Size",
      burnSubs: "Burn subtitles onto active video",
      runSubs: "Generate SRT / Burn Subtitles",
      cueTextPlaceholder: "Subtitle caption text…",
      remove: "Remove",
      working: "Processing video…",
      needVideo: "Select a project video first.",
      needTwoClips: "Add at least 2 video clips to concatenate.",
      needAudio: "Select a project audio track first.",
      needCue: "Add at least one valid subtitle cue (end > start with non-empty text).",
      attached: (name) => `Attached ${name} to chat.`,
    };

const state = {
  tab: "analyze",
  ffmpegReady: true,
  videos: [],
  audios: [],
  activeVideo: "",
  previewUrl: "",
  activeMeta: null,
  extractedFrames: [],
  contactSheet: "",
  concatQueue: [],
  cues: [
    { start_sec: 0, end_sec: 3, text: isZh ? "欢迎来到实机演示" : "Welcome to the gameplay showcase" },
  ],
  busy: false,
};

const $ = (id) => document.getElementById(id);

function setSegmentedLabels(el, map) {
  for (const opt of el.querySelectorAll("option")) {
    if (map[opt.value]) opt.textContent = map[opt.value];
  }
}

function localizeStaticUI() {
  $("panel-title").textContent = T.title;
  $("btn-refresh").textContent = T.refresh;
  $("active-video").setAttribute("label", T.activeVideo);
  $("preview-empty").textContent = T.previewEmpty;
  $("tab-analyze").setAttribute("heading", T.tabAnalyze);
  $("tab-trim").setAttribute("heading", T.tabTrim);
  $("tab-trailer").setAttribute("heading", T.tabTrailer);
  $("tab-subtitles").setAttribute("heading", T.tabSubtitles);
  $("frame-mode").setAttribute("label", T.samplingMode);
  setSegmentedLabels($("frame-mode"), { even: T.modeEven, scene: T.modeScene });
  $("frame-count").setAttribute("label", T.frames);
  $("frame-width").setAttribute("label", T.maxWidth);
  $("scene-threshold").setAttribute("label", T.sceneSensitivity);
  $("contact-sheet").setAttribute("label", T.contactSheet);
  $("btn-extract").textContent = T.runExtract;

  $("trim-start").setAttribute("label", T.startSec);
  $("trim-end").setAttribute("label", T.endSec);
  $("btn-mark-start").textContent = T.usePlayhead;
  $("btn-mark-end").textContent = T.usePlayhead;
  $("trim-width").setAttribute("label", T.scaleWidth);
  $("trim-fps").setAttribute("label", T.fps);
  $("trim-out-name").setAttribute("label", T.outName);
  $("trim-gif").setAttribute("label", T.exportGif);
  $("btn-trim").textContent = T.runTrim;

  $("concat-heading").textContent = T.concatHeading;
  $("concat-picker").setAttribute("label", T.addClipLabel);
  $("btn-add-clip").textContent = T.addClipBtn;
  $("concat-res").setAttribute("label", T.resolution);
  $("concat-fps").setAttribute("label", T.fps);
  $("btn-concat").textContent = T.runConcat;

  $("mix-heading").textContent = T.mixHeading;
  $("bgm-audio").setAttribute("label", T.audioTrack);
  $("bgm-volume").setAttribute("label", T.bgmVolume);
  $("bgm-fade").setAttribute("label", T.fadeOut);
  $("keep-orig-audio").setAttribute("label", T.keepOrig);
  $("btn-mix").textContent = T.runMix;

  $("btn-add-cue").textContent = T.addCue;
  $("btn-cue-playhead").textContent = T.cueAtPlayhead;
  $("sub-font-size").setAttribute("label", T.fontSize);
  $("sub-burn").setAttribute("label", T.burnSubs);
  $("btn-subtitles").textContent = T.runSubs;
}

function showBanner(tone, message) {
  const el = $("feedback-banner");
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.setAttribute("tone", tone);
  el.textContent = message;
  el.hidden = false;
}

function setBusy(busy, label = T.working, fraction) {
  state.busy = busy;
  for (const id of ["btn-extract", "btn-trim", "btn-concat", "btn-mix", "btn-subtitles"]) {
    const btn = $(id);
    if (btn) btn.busy = busy;
  }
  const footer = $("progress-footer");
  const prog = $("job-progress");
  if (busy) {
    footer.hidden = false;
    prog.setAttribute("label", label || T.working);
    if (typeof fraction === "number" && Number.isFinite(fraction)) {
      prog.setAttribute("value", String(Math.round(fraction * 100)));
    } else {
      prog.removeAttribute("value");
    }
  } else {
    footer.hidden = true;
  }
}

function populateSelect(selectEl, items, currentValue) {
  const prev = currentValue ?? selectEl.value ?? "";
  selectEl.replaceChildren();
  selectEl.append(new Option(T.noneOption, "", !prev, !prev));
  for (const item of items) {
    selectEl.append(new Option(item, item, item === prev, item === prev));
  }
  selectEl.value = prev && items.includes(prev) ? prev : "";
}

function toProjectRelative(absOrRel) {
  const normalized = String(absOrRel || "").replace(/\\/g, "/");
  const marker = "/.ohmygame/";
  const idx = normalized.indexOf(marker);
  if (idx >= 0) return normalized.slice(idx + 1);
  return normalized.replace(/^\.\//, "");
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function attachImageFile(relPath, label) {
  try {
    const file = await omg.file(relPath);
    const dataUrl = `data:${file.type || "image/png"};base64,${arrayBufferToBase64(file.bytes)}`;
    const name = relPath.split("/").pop() || label || "frame.png";
    await omg.attach({ name, imageUrl: dataUrl, text: `Gameplay frame: ${relPath}` });
    showBanner("good", T.attached(name));
  } catch (error) {
    await omg.attach({ name: label || relPath, text: `Gameplay frame: ${relPath}` });
    showBanner("good", T.attached(relPath));
  }
}

function publishState() {
  const summary = state.activeVideo
    ? `Video Studio (${state.tab} tab, active video: ${state.activeVideo}${state.activeMeta?.durationSec ? `, ${state.activeMeta.durationSec}s` : ""})`
    : `Video Studio (${state.tab} tab, ${state.videos.length} project videos)`;
  omg.state(summary, {
    tab: state.tab,
    ffmpegReady: state.ffmpegReady,
    activeVideo: state.activeVideo || null,
    meta: state.activeMeta,
    extractedFrames: state.extractedFrames,
    contactSheet: state.contactSheet || null,
    concatQueue: state.concatQueue,
    cueCount: state.cues.length,
  });
}

async function loadActiveVideoPreview(relPath) {
  state.activeVideo = relPath || "";
  state.activeMeta = null;
  const videoEl = $("video-player");
  const gifEl = $("gif-player");
  const emptyEl = $("preview-empty");
  const metaStrip = $("meta-strip");
  metaStrip.replaceChildren();

  if (state.previewUrl) {
    URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = "";
  }

  if (!relPath) {
    videoEl.hidden = true;
    videoEl.removeAttribute("src");
    gifEl.hidden = true;
    gifEl.removeAttribute("src");
    emptyEl.hidden = false;
    publishState();
    return;
  }

  try {
    const url = await omg.fileUrl(relPath);
    state.previewUrl = url;
    emptyEl.hidden = true;
    if (/\.gif$/i.test(relPath)) {
      videoEl.hidden = true;
      gifEl.src = url;
      gifEl.hidden = false;
    } else {
      gifEl.hidden = true;
      videoEl.src = url;
      videoEl.hidden = false;
    }
  } catch (error) {
    emptyEl.hidden = false;
    showBanner("warning", error.message || String(error));
  }

  if (state.ffmpegReady) {
    try {
      const res = await omg.call("video_studio_inspect", { file: relPath });
      state.activeMeta = res?.data ?? null;
      const d = state.activeMeta;
      const badges = [];
      if (d?.video?.width && d?.video?.height) badges.push(`${d.video.width}×${d.video.height}`);
      if (d?.video?.fps) badges.push(`${d.video.fps} fps`);
      if (d?.durationSec !== undefined) badges.push(`${d.durationSec}s`);
      if (d?.video?.codec) badges.push(d.video.codec);
      if (d?.hasAudio) badges.push("audio");
      for (const text of badges) {
        const b = document.createElement("omg-badge");
        b.setAttribute("tone", "neutral");
        b.textContent = text;
        metaStrip.append(b);
      }
      if (typeof d?.durationSec === "number" && d.durationSec > 0) {
        $("trim-end").value = String(Number(Math.min(d.durationSec, 10).toFixed(1)));
      }
    } catch {
      // Optional probe failure shouldn't break preview.
    }
  }
  publishState();
}

function renderFramesGallery() {
  const gallery = $("frames-gallery");
  gallery.replaceChildren();

  const items = [];
  if (state.contactSheet) items.push({ path: state.contactSheet, label: T.sheetLabel, isSheet: true });
  for (const frame of state.extractedFrames) {
    items.push({ path: frame, label: frame.split("/").pop() || frame, isSheet: false });
  }

  for (const item of items) {
    const card = document.createElement("div");
    card.className = item.isSheet ? "frame-card sheet" : "frame-card";

    const img = document.createElement("omg-image");
    img.setAttribute("file", item.path);
    img.setAttribute("ratio", item.isSheet ? "16/9" : "16/9");
    img.setAttribute("fit", "contain");

    const caption = document.createElement("div");
    caption.className = "frame-caption";
    caption.textContent = item.label;

    const btn = document.createElement("omg-button");
    btn.setAttribute("size", "sm");
    btn.textContent = T.attachFrame;
    btn.addEventListener("click", () => void attachImageFile(item.path, item.label));

    card.append(img, caption, btn);
    gallery.append(card);
  }
}

function renderConcatQueue() {
  const box = $("concat-queue");
  box.replaceChildren();
  if (!state.concatQueue.length) {
    const note = document.createElement("div");
    note.className = "muted";
    note.textContent = T.queueEmpty;
    box.append(note);
    return;
  }

  state.concatQueue.forEach((clip, idx) => {
    const row = document.createElement("div");
    row.className = "queue-row";

    const name = document.createElement("span");
    name.className = "queue-name";
    name.textContent = `${idx + 1}. ${clip}`;

    const actions = document.createElement("div");
    actions.className = "inline-actions";

    const up = document.createElement("omg-button");
    up.setAttribute("size", "sm");
    up.setAttribute("variant", "ghost");
    up.textContent = "↑";
    up.disabled = idx === 0;
    up.addEventListener("click", () => {
      [state.concatQueue[idx - 1], state.concatQueue[idx]] = [state.concatQueue[idx], state.concatQueue[idx - 1]];
      renderConcatQueue();
      publishState();
    });

    const del = document.createElement("omg-button");
    del.setAttribute("size", "sm");
    del.setAttribute("variant", "ghost");
    del.textContent = "×";
    del.addEventListener("click", () => {
      state.concatQueue.splice(idx, 1);
      renderConcatQueue();
      publishState();
    });

    actions.append(up, del);
    row.append(name, actions);
    box.append(row);
  });
}

function renderCues() {
  const list = $("cue-list");
  list.replaceChildren();
  state.cues.forEach((cue, idx) => {
    const row = document.createElement("div");
    row.className = "cue-row";

    const times = document.createElement("div");
    times.className = "two-col";

    const startIn = document.createElement("omg-input");
    startIn.setAttribute("type", "number");
    startIn.setAttribute("size", "sm");
    startIn.setAttribute("step", "0.1");
    startIn.setAttribute("min", "0");
    startIn.setAttribute("label", T.startSec);
    startIn.value = String(cue.start_sec);
    startIn.addEventListener("input", () => {
      cue.start_sec = Number(startIn.value) || 0;
    });

    const endIn = document.createElement("omg-input");
    endIn.setAttribute("type", "number");
    endIn.setAttribute("size", "sm");
    endIn.setAttribute("step", "0.1");
    endIn.setAttribute("min", "0.1");
    endIn.setAttribute("label", T.endSec);
    endIn.value = String(cue.end_sec);
    endIn.addEventListener("input", () => {
      cue.end_sec = Number(endIn.value) || 0;
    });

    times.append(startIn, endIn);

    const textIn = document.createElement("omg-input");
    textIn.setAttribute("size", "sm");
    textIn.setAttribute("placeholder", T.cueTextPlaceholder);
    textIn.value = cue.text;
    textIn.addEventListener("input", () => {
      cue.text = textIn.value;
    });

    const delBtn = document.createElement("omg-button");
    delBtn.setAttribute("size", "sm");
    delBtn.setAttribute("variant", "ghost");
    delBtn.textContent = T.remove;
    delBtn.addEventListener("click", () => {
      state.cues.splice(idx, 1);
      renderCues();
      publishState();
    });

    row.append(times, textIn, delBtn);
    list.append(row);
  });
}

async function refreshAll() {
  try {
    const [statusRes, listRes] = await Promise.all([
      omg.call("video_studio_status", {}),
      omg.call("video_studio_list", { include_audio: true }),
    ]);

    state.ffmpegReady = Boolean(statusRes?.data?.ready);
    const statusEl = $("ffmpeg-status");
    statusEl.setAttribute("tone", state.ffmpegReady ? "good" : "warning");
    statusEl.textContent = state.ffmpegReady ? T.ffmpegOk : T.ffmpegMissing;

    const ffmpegBanner = $("ffmpeg-banner");
    if (!state.ffmpegReady) {
      ffmpegBanner.textContent = statusRes?.data?.installHints || statusRes?.text || T.ffmpegMissing;
      ffmpegBanner.hidden = false;
    } else {
      ffmpegBanner.hidden = true;
    }

    state.videos = (listRes?.data?.videos ?? []).map((v) => v.path);
    state.audios = (listRes?.data?.audios ?? []).map((a) => a.path);

    const nextActive = state.activeVideo && state.videos.includes(state.activeVideo)
      ? state.activeVideo
      : state.videos[0] || "";

    populateSelect($("active-video"), state.videos, nextActive);
    populateSelect($("concat-picker"), state.videos, state.videos[0] || "");
    populateSelect($("bgm-audio"), state.audios, $("bgm-audio").value);

    if (nextActive !== state.activeVideo || !state.previewUrl) {
      await loadActiveVideoPreview(nextActive);
    } else {
      publishState();
    }
  } catch (error) {
    showBanner("bad", error.message || String(error));
  }
}

async function runExtract() {
  if (state.busy) return;
  if (!state.activeVideo) return showBanner("warning", T.needVideo);

  const payload = {
    file: state.activeVideo,
    mode: $("frame-mode").value || "even",
    count: Math.max(1, Math.min(36, Number($("frame-count").value) || 8)),
    width: Math.max(160, Math.min(1920, Number($("frame-width").value) || 720)),
    scene_threshold: Number($("scene-threshold").value) || 0.3,
    contact_sheet: $("contact-sheet").checked,
  };

  showBanner("", "");
  setBusy(true, T.working, 0.15);
  try {
    const res = await omg.call("video_studio_extract_frames", payload, ({ message, fraction }) => {
      setBusy(true, message || T.working, fraction);
    });
    state.contactSheet = res?.data?.contactSheet ? toProjectRelative(res.data.contactSheet) : "";
    state.extractedFrames = (res?.data?.frames ?? []).map(toProjectRelative);
    renderFramesGallery();
    showBanner("good", res.text || "Done");
    publishState();
  } catch (error) {
    showBanner("bad", error.message || String(error));
  } finally {
    setBusy(false);
  }
}

async function runTrim() {
  if (state.busy) return;
  if (!state.activeVideo) return showBanner("warning", T.needVideo);

  const startSec = Number($("trim-start").value) || 0;
  const endRaw = $("trim-end").value;
  const endSec = endRaw !== "" ? Number(endRaw) : undefined;
  const widthRaw = $("trim-width").value;
  const fpsRaw = $("trim-fps").value;
  const outName = ($("trim-out-name").value || "").trim();

  const payload = {
    file: state.activeVideo,
    start_sec: startSec,
    ...(endSec !== undefined && Number.isFinite(endSec) ? { end_sec: endSec } : {}),
    ...(widthRaw !== "" && Number(widthRaw) >= 120 ? { scale_width: Math.round(Number(widthRaw)) } : {}),
    ...(fpsRaw !== "" && Number(fpsRaw) >= 5 ? { fps: Math.round(Number(fpsRaw)) } : {}),
    gif: $("trim-gif").checked,
    ...(outName ? { out_name: outName } : {}),
  };

  showBanner("", "");
  setBusy(true, T.working, 0.2);
  try {
    const res = await omg.call("video_studio_trim", payload, ({ message, fraction }) => {
      setBusy(true, message || T.working, fraction);
    });
    showBanner("good", res.text || "Done");
    await refreshAll();
  } catch (error) {
    showBanner("bad", error.message || String(error));
  } finally {
    setBusy(false);
  }
}

async function runConcat() {
  if (state.busy) return;
  if (state.concatQueue.length < 2) return showBanner("warning", T.needTwoClips);

  const [w, h] = ($("concat-res").value || "1280x720").split("x").map(Number);
  const fps = Number($("concat-fps").value) || 30;

  showBanner("", "");
  setBusy(true, T.working, 0.2);
  try {
    const res = await omg.call(
      "video_studio_concat",
      { files: [...state.concatQueue], width: w || 1280, height: h || 720, fps },
      ({ message, fraction }) => setBusy(true, message || T.working, fraction),
    );
    showBanner("good", res.text || "Done");
    await refreshAll();
  } catch (error) {
    showBanner("bad", error.message || String(error));
  } finally {
    setBusy(false);
  }
}

async function runMixAudio() {
  if (state.busy) return;
  if (!state.activeVideo) return showBanner("warning", T.needVideo);
  const audio = ($("bgm-audio").value || "").trim();
  if (!audio) return showBanner("warning", T.needAudio);

  showBanner("", "");
  setBusy(true, T.working, 0.2);
  try {
    const res = await omg.call(
      "video_studio_mix_audio",
      {
        video: state.activeVideo,
        audio,
        bgm_volume: Number($("bgm-volume").value),
        keep_original_audio: $("keep-orig-audio").checked,
        fade_out_sec: Math.max(0, Number($("bgm-fade").value) || 0),
      },
      ({ message, fraction }) => setBusy(true, message || T.working, fraction),
    );
    showBanner("good", res.text || "Done");
    await refreshAll();
  } catch (error) {
    showBanner("bad", error.message || String(error));
  } finally {
    setBusy(false);
  }
}

async function runSubtitles() {
  if (state.busy) return;
  const burn = $("sub-burn").checked;
  if (burn && !state.activeVideo) return showBanner("warning", T.needVideo);

  const validCues = state.cues.filter(
    (c) => Number.isFinite(c.start_sec) && Number.isFinite(c.end_sec) && c.end_sec > c.start_sec && String(c.text || "").trim(),
  );
  if (!validCues.length) return showBanner("warning", T.needCue);

  showBanner("", "");
  setBusy(true, T.working, 0.2);
  try {
    const res = await omg.call(
      "video_studio_subtitles",
      {
        cues: validCues,
        ...(state.activeVideo ? { video: state.activeVideo } : {}),
        burn,
        font_size: Number($("sub-font-size").value) || 24,
      },
      ({ message, fraction }) => setBusy(true, message || T.working, fraction),
    );
    showBanner("good", res.text || "Done");
    await refreshAll();
  } catch (error) {
    showBanner("bad", error.message || String(error));
  } finally {
    setBusy(false);
  }
}

localizeStaticUI();
renderConcatQueue();
renderCues();

$("main-tabs").addEventListener("omg-tab-change", (event) => {
  state.tab = event.detail?.value || $("main-tabs").value || "analyze";
  publishState();
});

$("active-video").addEventListener("change", () => {
  void loadActiveVideoPreview($("active-video").value);
});

$("frame-mode").addEventListener("change", () => {
  $("scene-threshold").hidden = $("frame-mode").value !== "scene";
});

$("btn-refresh").addEventListener("click", () => void refreshAll());
$("btn-extract").addEventListener("click", () => void runExtract());
$("btn-trim").addEventListener("click", () => void runTrim());
$("btn-concat").addEventListener("click", () => void runConcat());
$("btn-mix").addEventListener("click", () => void runMixAudio());
$("btn-subtitles").addEventListener("click", () => void runSubtitles());

$("btn-mark-start").addEventListener("click", () => {
  const t = Number($("video-player").currentTime.toFixed(1));
  $("trim-start").value = String(t);
});
$("btn-mark-end").addEventListener("click", () => {
  const t = Number($("video-player").currentTime.toFixed(1));
  $("trim-end").value = String(Math.max(0.1, t));
});

$("btn-add-clip").addEventListener("click", () => {
  const clip = ($("concat-picker").value || "").trim();
  if (!clip) return;
  state.concatQueue.push(clip);
  renderConcatQueue();
  publishState();
});

$("btn-add-cue").addEventListener("click", () => {
  const last = state.cues[state.cues.length - 1];
  const start = last ? Number(last.end_sec) : 0;
  state.cues.push({ start_sec: start, end_sec: Number((start + 3).toFixed(1)), text: "" });
  renderCues();
  publishState();
});

$("btn-cue-playhead").addEventListener("click", () => {
  const now = Number(($("video-player").currentTime || 0).toFixed(1));
  state.cues.push({ start_sec: now, end_sec: Number((now + 3).toFixed(1)), text: "" });
  renderCues();
  publishState();
});

omg.subscribe(["job.finished"], () => {
  if (!state.busy) void refreshAll();
});

void refreshAll();
