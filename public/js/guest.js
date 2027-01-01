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

  const MODE_LABELS = {
    standby: "Standby",
    upbeat: "Upbeat Strobe",
    transition: "Upbeat → Canon in D",
    canon: "Canon in D",
    torch: "Solid Torch",
    blackout: "Blackout",
  };

  let joined = false;
  let torchTrack = null;
  let torchReady = false;
  let torchOn = false;
  let torchBusy = false;
  let wakeLock = null;
  let usingScreenFlash = true;

  function setTorch(on) {
    if (!torchReady || !torchTrack || torchBusy || torchOn === on) {
      return;
    }
    torchBusy = true;
    torchTrack
      .applyConstraints({ advanced: [{ torch: on }] })
      .then(() => {
        torchOn = on;
      })
      .catch(() => {
        torchReady = false;
        usingScreenFlash = true;
      })
      .finally(() => {
        torchBusy = false;
      });
  }

  async function enableTorch() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      const track = stream.getVideoTracks()[0];
      const capabilities = track.getCapabilities ? track.getCapabilities() : {};
      if (!capabilities.torch) {
        track.stop();
        stream.getTracks().forEach((item) => item.stop());
        return false;
      }
      torchTrack = track;
      torchReady = true;
      usingScreenFlash = false;
      return true;
    } catch {
      return false;
    }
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
    const pulseMs = beatMs / 4;
    const elapsed = Math.max(0, now - epoch);
    const phase = elapsed % pulseMs;
    return phase < pulseMs * 0.42;
  }

  function breatheLevel(now, epoch, bpm) {
    const cycleMs = (60000 / bpm) * 2;
    const elapsed = Math.max(0, now - epoch);
    const phase = (elapsed % cycleMs) / cycleMs;
    return 0.28 + 0.72 * (0.5 - 0.5 * Math.cos(phase * Math.PI * 2));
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

    if (mode === "standby") {
      intensity = 0.16 + 0.08 * (0.5 - 0.5 * Math.cos(((now - state.beatEpoch) / 4000) * Math.PI * 2));
      color = "#f3d7a1";
    } else if (mode === "upbeat" || mode === "transition") {
      intensity = strobeOn(now, state.beatEpoch, state.upbeatBpm) ? 1 : 0;
      color = "#fffdf6";
    } else if (mode === "canon") {
      intensity = breatheLevel(now, state.beatEpoch, state.canonBpm);
      color = "#f6d48a";
    } else if (mode === "torch") {
      intensity = 1;
      color = "#fff8ea";
    } else {
      intensity = 0;
    }

    const torchShouldBeOn = intensity >= 0.55;
    setTorch(torchShouldBeOn);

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

  ShowSync.onChange(updateHud);
  ShowSync.start("guest");
  requestAnimationFrame(renderLights);
  setInterval(updateHud, 250);
})();
