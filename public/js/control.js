(function () {
  const guestCount = document.getElementById("guestCount");
  const connStatus = document.getElementById("connStatus");
  const currentMode = document.getElementById("currentMode");
  const countdown = document.getElementById("countdown");
  const transitionSeconds = document.getElementById("transitionSeconds");
  const transitionValue = document.getElementById("transitionValue");
  const upbeatBpm = document.getElementById("upbeatBpm");
  const upbeatBpmValue = document.getElementById("upbeatBpmValue");
  const canonBpm = document.getElementById("canonBpm");
  const canonBpmValue = document.getElementById("canonBpmValue");
  const tapTempo = document.getElementById("tapTempo");
  const tapHint = document.getElementById("tapHint");
  const modeButtons = Array.from(document.querySelectorAll("[data-mode]"));

  const MODE_LABELS = {
    standby: "Standby",
    upbeat: "Upbeat Strobe",
    transition: "Auto Transition: Upbeat → Canon in D",
    canon: "Canon in D",
    torch: "Solid Torch",
    blackout: "Blackout",
  };

  let tapTimes = [];
  let applyingRemote = false;

  function render() {
    const state = ShowSync.getState();
    connStatus.textContent = ShowSync.isConnected()
      ? "Live sync connected"
      : "Reconnecting…";
    if (!state) return;

    guestCount.textContent = String(state.guestCount);
    currentMode.textContent = MODE_LABELS[state.mode] || state.mode;
    modeButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.mode === state.mode);
    });

    applyingRemote = true;
    transitionSeconds.value = String(state.transitionSeconds);
    transitionValue.textContent = `${state.transitionSeconds}s`;
    upbeatBpm.value = String(state.upbeatBpm);
    upbeatBpmValue.textContent = String(state.upbeatBpm);
    canonBpm.value = String(state.canonBpm);
    canonBpmValue.textContent = String(state.canonBpm);
    applyingRemote = false;

    if (state.mode === "transition" && state.transitionEndsAt) {
      const remain = Math.max(0, Math.ceil((state.transitionEndsAt - ShowSync.serverNow()) / 1000));
      countdown.textContent = `Switching to Canon in D in ${remain}s`;
      countdown.classList.remove("hidden");
    } else {
      countdown.classList.add("hidden");
    }
  }

  async function patch(body) {
    try {
      await ShowSync.sendControl(body);
    } catch (error) {
      connStatus.textContent = error.message || "Could not update the show";
    }
  }

  modeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      patch({ mode: button.dataset.mode });
    });
  });

  transitionSeconds.addEventListener("input", () => {
    transitionValue.textContent = `${transitionSeconds.value}s`;
  });
  transitionSeconds.addEventListener("change", () => {
    if (!applyingRemote) {
      patch({ transitionSeconds: Number(transitionSeconds.value) });
    }
  });

  upbeatBpm.addEventListener("input", () => {
    upbeatBpmValue.textContent = upbeatBpm.value;
  });
  upbeatBpm.addEventListener("change", () => {
    if (!applyingRemote) {
      patch({ upbeatBpm: Number(upbeatBpm.value) });
    }
  });

  canonBpm.addEventListener("input", () => {
    canonBpmValue.textContent = canonBpm.value;
  });
  canonBpm.addEventListener("change", () => {
    if (!applyingRemote) {
      patch({ canonBpm: Number(canonBpm.value) });
    }
  });

  tapTempo.addEventListener("click", () => {
    const now = performance.now();
    tapTimes = tapTimes.filter((time) => now - time < 2500);
    tapTimes.push(now);
    if (tapTimes.length < 2) {
      tapHint.textContent = "Keep tapping with the beat…";
      return;
    }
    const intervals = [];
    for (let i = 1; i < tapTimes.length; i += 1) {
      intervals.push(tapTimes[i] - tapTimes[i - 1]);
    }
    const avg = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
    const bpm = Math.min(200, Math.max(40, Math.round(60000 / avg)));
    tapHint.textContent = `Tap tempo locked at ${bpm} BPM`;
    patch({ bpm });
  });

  ShowSync.onChange(render);
  ShowSync.start("control");
  setInterval(render, 250);
})();
