(function () {
  const joinBtn = document.getElementById("joinBtn");
  const livePanel = document.getElementById("livePanel");
  const modeLabel = document.getElementById("modeLabel");
  const statusLine = document.getElementById("statusLine");
  const syncLine = document.getElementById("syncLine");
  const flash = document.getElementById("flash");
  const hudOverlay = document.getElementById("hudOverlay");
  const overlayMode = document.getElementById("overlayMode");
  const overlayStatus = document.getElementById("overlayStatus");
  const torchFallbackReasonEl = document.getElementById("torchFallbackReason");
  const tryTorchBtn = document.getElementById("tryTorchBtn");
  const torchVideo = document.getElementById("torchVideo");

  const MODE_LABELS = {
    standby: "Standby",
    torch: "Full On",
    dance: "Dancing Lights",
    upbeat: "Beat Drop",
    transition: "Beat Drop → Canon in D",
    canon: "Canon in D",
    blackout: "Blackout",
  };

  const TORCH_TOGGLE_COOLDOWN_MS = 90;
  const DANCE_TORCH_COOLDOWN_MS = 160;
  const TORCH_FAIL_LIMIT = 5;
  const TORCH_CAPABILITY_WAIT_MS = 150;
  const MAX_STROBE_HZ = 2.9;

  let joined = false;
  let torchTrack = null;
  let torchStream = null;
  let torchReady = false;
  let torchOn = false;
  let torchBusy = false;
  let torchFailCount = 0;
  let lastTorchToggleAt = 0;
  let torchFallbackReason = "";
  let torchRetrying = false;
  let wakeLock = null;
  let usingScreenFlash = true;
  const danceSeed = loadDanceSeed();

  function wait(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  function loadDanceSeed() {
    const key = "grand-entrance-dance-seed";
    try {
      const existing = sessionStorage.getItem(key);
      if (existing) {
        return Number(existing) >>> 0;
      }
      const seed = (Math.random() * 0x100000000) >>> 0;
      sessionStorage.setItem(key, String(seed));
      return seed;
    } catch {
      return (Math.random() * 0x100000000) >>> 0;
    }
  }

  function hash01(seed, salt) {
    let x = (seed ^ Math.imul(salt | 0, 0x9e3779b9)) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    x = (x ^ (x >>> 16)) >>> 0;
    return x / 4294967296;
  }

  function isAppleMobileBrowser() {
    const ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod/i.test(ua)) {
      return true;
    }
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  }

  function stopStream(stream) {
    if (!stream) {
      return;
    }
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore already-ended tracks.
      }
    });
  }

  function releaseTorch() {
    torchReady = false;
    torchOn = false;
    torchBusy = false;
    torchTrack = null;
    if (torchVideo) {
      torchVideo.srcObject = null;
    }
    stopStream(torchStream);
    torchStream = null;
  }

  function fallbackReasonForFailure(error) {
    const name = error && error.name ? error.name : "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return "Camera permission needed";
    }
    if (isAppleMobileBrowser()) {
      return "Screen flash mode — iPhone browsers don't allow web flashlight";
    }
    if (name === "NotFoundError" || name === "OverconstrainedError") {
      return "Back flashlight unavailable on this camera";
    }
    return "Camera permission needed";
  }

  function cameraLabel(device) {
    return String((device && device.label) || "").toLowerCase();
  }

  function isFrontCameraLabel(label) {
    return (
      label.includes("front") ||
      label.includes("user") ||
      label.includes("facing front")
    );
  }

  function isPreferredRearLabel(label) {
    return (
      label.includes("back") ||
      label.includes("rear") ||
      label.includes("environment") ||
      /(^|[^0-9])0([^0-9]|$)/.test(label)
    );
  }

  function rearCameraScore(label) {
    let score = 0;
    if (label.includes("back")) score += 8;
    if (label.includes("rear")) score += 8;
    if (label.includes("environment")) score += 8;
    if (/(^|[^0-9])0([^0-9]|$)/.test(label)) score += 3;
    if (label.includes("ultra")) score -= 2;
    if (label.includes("tele")) score -= 2;
    return score;
  }

  async function keepTorchVideoPlaying() {
    if (!torchVideo) {
      return;
    }
    torchVideo.muted = true;
    torchVideo.playsInline = true;
    torchVideo.setAttribute("playsinline", "");
    torchVideo.setAttribute("muted", "");
    try {
      await torchVideo.play();
    } catch {
      // Android may reject the first play() until the stream is attached.
    }
  }

  async function attachStreamToHiddenVideo(stream) {
    if (!torchVideo) {
      return;
    }
    torchVideo.srcObject = stream;
    await keepTorchVideoPlaying();
    await wait(TORCH_CAPABILITY_WAIT_MS);
  }

  async function probeTorch(track) {
    const capabilities =
      track.getCapabilities && typeof track.getCapabilities === "function"
        ? track.getCapabilities()
        : {};
    const reportsTorch = Boolean(capabilities && capabilities.torch);

    try {
      await track.applyConstraints({ advanced: [{ torch: true }] });
      try {
        await track.applyConstraints({ advanced: [{ torch: false }] });
      } catch {
        // Turning the LED back off can fail on some devices after a successful on.
      }
      return true;
    } catch {
      return reportsTorch;
    }
  }

  async function testStreamForTorch(stream) {
    const track = stream.getVideoTracks()[0];
    const settings = track && track.getSettings ? track.getSettings() : {};
    const deviceId = settings.deviceId || "";

    if (!track) {
      stopStream(stream);
      return { ok: false, deviceId };
    }

    await attachStreamToHiddenVideo(stream);
    const works = await probeTorch(track);
    if (!works) {
      if (torchVideo && torchVideo.srcObject === stream) {
        torchVideo.srcObject = null;
      }
      stopStream(stream);
      return { ok: false, deviceId };
    }

    return { ok: true, stream, track, deviceId };
  }

  function adoptTorch(result) {
    torchStream = result.stream;
    torchTrack = result.track;
    torchReady = true;
    torchOn = false;
    torchBusy = false;
    torchFailCount = 0;
    lastTorchToggleAt = 0;
    usingScreenFlash = false;
    torchFallbackReason = "";
    keepTorchVideoPlaying();
  }

  async function listRearCameras(triedIds) {
    if (!navigator.mediaDevices.enumerateDevices) {
      return [];
    }
    let devices = [];
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      return [];
    }

    return devices
      .filter((device) => device.kind === "videoinput" && device.deviceId)
      .filter((device) => !triedIds.has(device.deviceId))
      .filter((device) => !isFrontCameraLabel(cameraLabel(device)))
      .sort((left, right) => {
        const leftLabel = cameraLabel(left);
        const rightLabel = cameraLabel(right);
        const leftPreferred = isPreferredRearLabel(leftLabel) ? 1 : 0;
        const rightPreferred = isPreferredRearLabel(rightLabel) ? 1 : 0;
        if (leftPreferred !== rightPreferred) {
          return rightPreferred - leftPreferred;
        }
        return rearCameraScore(rightLabel) - rearCameraScore(leftLabel);
      });
  }

  async function enableTorch() {
    torchFallbackReason = "";
    releaseTorch();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      torchFallbackReason = isAppleMobileBrowser()
        ? "Screen flash mode — iPhone browsers don't allow web flashlight"
        : "This browser cannot use the back flashlight";
      return false;
    }

    const triedIds = new Set();
    let permissionError = null;

    try {
      const firstStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      const firstResult = await testStreamForTorch(firstStream);
      if (firstResult.deviceId) {
        triedIds.add(firstResult.deviceId);
      }
      if (firstResult.ok) {
        adoptTorch(firstResult);
        return true;
      }
    } catch (error) {
      permissionError = error;
      torchFallbackReason = fallbackReasonForFailure(error);
      return false;
    }

    const rearCameras = await listRearCameras(triedIds);
    for (const device of rearCameras) {
      triedIds.add(device.deviceId);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { deviceId: { exact: device.deviceId } },
        });
        const result = await testStreamForTorch(stream);
        if (result.ok) {
          adoptTorch(result);
          return true;
        }
      } catch {
        // Try the next rear camera on multi-lens Android phones.
      }
    }

    if (torchVideo) {
      torchVideo.srcObject = null;
    }

    if (permissionError) {
      torchFallbackReason = fallbackReasonForFailure(permissionError);
    } else if (isAppleMobileBrowser()) {
      torchFallbackReason = "Screen flash mode — iPhone browsers don't allow web flashlight";
    } else {
      torchFallbackReason = "Back flashlight unavailable on this camera";
    }
    return false;
  }

  function fallBackToScreenFlash(reason) {
    releaseTorch();
    usingScreenFlash = true;
    torchFallbackReason = reason;
    if (joined) {
      updateHud();
    }
  }

  function setTorch(on, cooldownMs) {
    if (!torchReady || !torchTrack || torchBusy || torchOn === on) {
      return;
    }

    const now = performance.now();
    const waitMs = cooldownMs || TORCH_TOGGLE_COOLDOWN_MS;
    if (now - lastTorchToggleAt < waitMs) {
      return;
    }

    torchBusy = true;
    lastTorchToggleAt = now;
    torchTrack
      .applyConstraints({ advanced: [{ torch: on }] })
      .then(() => {
        torchOn = on;
        torchFailCount = 0;
      })
      .catch(() => {
        torchFailCount += 1;
        if (torchFailCount >= TORCH_FAIL_LIMIT) {
          fallBackToScreenFlash(
            isAppleMobileBrowser()
              ? "Screen flash mode — iPhone browsers don't allow web flashlight"
              : "Back flashlight stopped responding",
          );
        }
      })
      .finally(() => {
        torchBusy = false;
      });
  }

  async function enableWakeLock() {
    if (!("wakeLock" in navigator)) {
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request("screen");
    } catch {
      wakeLock = null;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && joined) {
      enableWakeLock();
      if (torchReady) {
        keepTorchVideoPlaying();
      }
    }
  });

  function activeMode(state, now) {
    if (
      state.mode === "transition" &&
      state.transitionEndsAt &&
      now >= state.transitionEndsAt
    ) {
      return "canon";
    }
    return state.mode;
  }

  function strobeOn(now, epoch, bpm) {
    const beatMs = 60000 / bpm;
    let pulseMs = beatMs / 2;
    if (1000 / pulseMs > MAX_STROBE_HZ) {
      pulseMs = beatMs;
    }
    if (1000 / pulseMs > MAX_STROBE_HZ) {
      pulseMs = 1000 / MAX_STROBE_HZ;
    }
    const elapsed = Math.max(0, now - epoch);
    const phase = elapsed % pulseMs;
    return phase < pulseMs * 0.48;
  }

  function breatheLevel(now, epoch, bpm) {
    const cycleMs = (60000 / bpm) * 2;
    const elapsed = Math.max(0, now - epoch);
    const phase = (elapsed % cycleMs) / cycleMs;
    return 0.28 + 0.72 * (0.5 - 0.5 * Math.cos(phase * Math.PI * 2));
  }

  function danceTorchOn(now, epoch, bpm, seed) {
    const beatMs = 60000 / Math.max(40, bpm);
    const elapsed = Math.max(0, now - epoch);
    const cycleMs = Math.max(680, beatMs * (0.88 + hash01(seed, 2) * 0.62));
    const phaseOffset = hash01(seed, 1) * cycleMs;
    const local = elapsed + phaseOffset;
    const cycle = Math.floor(local / cycleMs);
    const t = local % cycleMs;
    const restChance = 0.26 + hash01(seed, 3) * 0.16;
    const cycleStart = elapsed - t;
    const ripple = 0.5 - 0.5 * Math.cos((cycleStart / (beatMs * 4) + hash01(seed, 6)) * Math.PI * 2);
    if (hash01(seed, 20 + cycle) < restChance) {
      return false;
    }
    if (ripple < 0.2 && hash01(seed, 40 + cycle) > 0.58) {
      return false;
    }

    const offTailMs = 190;
    const onMs = Math.max(
      230,
      Math.min(cycleMs - offTailMs - 40, cycleMs * (0.34 + hash01(seed, 5) * 0.24)),
    );
    const maxStart = Math.max(0, cycleMs - offTailMs - onMs);
    const startMs = hash01(seed, 4) * maxStart;
    return t >= startMs && t < startMs + onMs;
  }

  function danceScreenLevel(now, epoch, bpm, seed) {
    const beatMs = 60000 / Math.max(40, bpm);
    const elapsed = Math.max(0, now - epoch);
    const t = elapsed / 1000;
    const phase = ((elapsed + hash01(seed, 1) * beatMs) % beatMs) / beatMs;
    const swell = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
    const shimmer = 0.5 + 0.5 * Math.sin(t * (0.55 + hash01(seed, 7) * 0.7) * Math.PI * 2 + hash01(seed, 8) * Math.PI * 2);
    const twinkle = Math.pow(
      0.5 + 0.5 * Math.sin(t * (1.05 + hash01(seed, 9) * 1.15) * Math.PI * 2 + hash01(seed, 10) * Math.PI * 2),
      2.4,
    );
    const ripple = 0.5 - 0.5 * Math.cos((elapsed / (beatMs * 3.4) + hash01(seed, 11)) * Math.PI * 2);
    const spark = hash01(seed, 50 + Math.floor(elapsed / 180)) > 0.82 ? 0.18 : 0;
    const level = 0.16 + 0.34 * swell + 0.22 * shimmer + 0.2 * twinkle + 0.16 * ripple + spark;
    return Math.max(0.12, Math.min(1, level));
  }

  function renderLights() {
    const state = ShowSync.getState();
    if (!joined || !state) {
      requestAnimationFrame(renderLights);
      return;
    }

    const now = ShowSync.serverNow();
    const mode = activeMode(state, now);
    let intensity = 0;
    let color = "#fff8ea";
    let torchShouldBeOn = false;
    let torchCooldown = TORCH_TOGGLE_COOLDOWN_MS;

    if (mode === "standby") {
      intensity = 0.16 + 0.08 * (0.5 - 0.5 * Math.cos(((now - state.beatEpoch) / 4000) * Math.PI * 2));
      color = "#f3d7a1";
      torchShouldBeOn = false;
    } else if (mode === "upbeat" || mode === "transition") {
      intensity = strobeOn(now, state.beatEpoch, state.upbeatBpm) ? 1 : 0;
      color = "#fffdf6";
      torchShouldBeOn = intensity >= 0.55;
    } else if (mode === "dance") {
      const danceBpm = state.danceBpm || 55;
      if (usingScreenFlash) {
        intensity = danceScreenLevel(now, state.beatEpoch, danceBpm, danceSeed);
      } else {
        torchShouldBeOn = danceTorchOn(now, state.beatEpoch, danceBpm, danceSeed);
        intensity = torchShouldBeOn ? 1 : 0.08;
        torchCooldown = DANCE_TORCH_COOLDOWN_MS;
      }
      color = "#ffe7b8";
    } else if (mode === "canon") {
      intensity = breatheLevel(now, state.beatEpoch, state.canonBpm);
      color = "#f6d48a";
      torchShouldBeOn = intensity >= 0.55;
    } else if (mode === "torch") {
      intensity = 1;
      color = "#fff8ea";
      torchShouldBeOn = true;
    } else {
      intensity = 0;
      torchShouldBeOn = false;
    }

    setTorch(torchShouldBeOn, torchCooldown);

    if (usingScreenFlash) {
      document.body.classList.add("screen-flash");
      flash.style.background = color;
      flash.style.opacity = String(intensity);
    } else {
      document.body.classList.remove("screen-flash");
      flash.style.opacity = String(Math.min(0.18, intensity * 0.18));
      flash.style.background = color;
    }

    requestAnimationFrame(renderLights);
  }

  function updateHud() {
    const state = ShowSync.getState();
    if (!state) return;
    const now = ShowSync.serverNow();
    const mode = activeMode(state, now);
    const modeText = MODE_LABELS[mode] || mode;
    let statusText = usingScreenFlash
      ? "Screen flash is on. Raise your phone."
      : "Flashlight is synced. Raise your phone.";
    if (state.mode === "transition" && state.transitionEndsAt) {
      const remain = Math.max(0, Math.ceil((state.transitionEndsAt - now) / 1000));
      statusText = `Canon in D in ${remain}s`;
    }
    const syncText = ShowSync.isConnected()
      ? "Synced with the ballroom"
      : "Reconnecting… holding the last cue";

    modeLabel.textContent = modeText;
    statusLine.textContent = statusText;
    syncLine.textContent = syncText;
    overlayMode.textContent = modeText;
    overlayStatus.textContent = `${statusText} · ${syncText}`;

    const showRetry = joined && usingScreenFlash;
    if (torchFallbackReasonEl) {
      torchFallbackReasonEl.textContent = torchFallbackReason;
      torchFallbackReasonEl.classList.toggle("hidden", !showRetry || !torchFallbackReason);
    }
    if (tryTorchBtn) {
      tryTorchBtn.classList.toggle("hidden", !showRetry);
      tryTorchBtn.disabled = torchRetrying;
      tryTorchBtn.textContent = torchRetrying
        ? "Trying back flashlight…"
        : "Try Back Flashlight";
    }
  }

  async function retryBackFlashlight() {
    if (torchRetrying) {
      return;
    }
    torchRetrying = true;
    updateHud();
    const torchOk = await enableTorch();
    usingScreenFlash = !torchOk;
    torchRetrying = false;
    updateHud();
  }

  joinBtn.addEventListener("click", async () => {
    joinBtn.disabled = true;
    joinBtn.textContent = "Joining…";
    const torchOk = await enableTorch();
    usingScreenFlash = !torchOk;
    await enableWakeLock();
    joined = true;
    document.body.classList.add("joined");
    livePanel.classList.remove("hidden");
    hudOverlay.classList.remove("hidden");
    updateHud();
  });

  if (tryTorchBtn) {
    tryTorchBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      retryBackFlashlight();
    });
  }

  window.addEventListener("pagehide", () => {
    releaseTorch();
  });

  ShowSync.onChange(updateHud);
  ShowSync.start("guest");
  requestAnimationFrame(renderLights);
  setInterval(updateHud, 250);
})();
