(function () {
  const guestCount = document.getElementById("guestCount");
  const connStatus = document.getElementById("connStatus");
  const currentMode = document.getElementById("currentMode");
  const countdown = document.getElementById("countdown");
  const transitionSeconds = document.getElementById("transitionSeconds");
  const transitionValue = document.getElementById("transitionValue");
  const upbeatBpm = document.getElementById("upbeatBpm");
  const upbeatBpmValue = document.getElementById("upbeatBpmValue");
  const danceBpm = document.getElementById("danceBpm");
  const danceBpmValue = document.getElementById("danceBpmValue");
  const canonBpm = document.getElementById("canonBpm");
  const canonBpmValue = document.getElementById("canonBpmValue");
  const beatDropLabel = document.getElementById("beatDropLabel");
  const tapTempo = document.getElementById("tapTempo");
  const tapHint = document.getElementById("tapHint");
  const modeButtons = Array.from(document.querySelectorAll("[data-mode]"));

  const MODE_LABELS = {
    standby: "Standby",
    torch: "1. Full On",
    dance: "2. Dancing Lights",
    blackout: "3. Blackout (1s cue)",
    upbeat: "4. Beat Drop",
    transition: "Auto Transition: Beat Drop → Canon in D",
    canon: "Canon in D",
  };

  let tapTimes = [];
  let applyingRemote = false;
  const dragging = {
    transition: false,
    upbeat: false,
    dance: false,
    canon: false,
  };

  function bindDrag(input, key) {
    const start = () => {
      dragging[key] = true;
    };
    const stop = () => {
      dragging[key] = false;
    };
    input.addEventListener("pointerdown", start);
    input.addEventListener("pointerup", stop);
    input.addEventListener("pointercancel", stop);
    input.addEventListener("keydown", start);
    input.addEventListener("keyup", stop);
    input.addEventListener("blur", stop);
  }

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
    if (!dragging.transition) {
      transitionSeconds.value = String(state.transitionSeconds);
      transitionValue.textContent = `${state.transitionSeconds}s`;
    }
    if (!dragging.upbeat) {
      upbeatBpm.value = String(state.upbeatBpm);
      upbeatBpmValue.textContent = String(state.upbeatBpm);
    }
    if (!dragging.dance) {
      danceBpm.value = String(state.danceBpm);
      danceBpmValue.textContent = String(state.danceBpm);
    }
    if (!dragging.canon) {
      canonBpm.value = String(state.canonBpm);
      canonBpmValue.textContent = String(state.canonBpm);
    }
    if (beatDropLabel) {
      const shownBpm = dragging.upbeat ? upbeatBpm.value : state.upbeatBpm;
      beatDropLabel.textContent = `Beat Drop (${shownBpm} BPM)`;
    }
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

  bindDrag(transitionSeconds, "transition");
  bindDrag(upbeatBpm, "upbeat");
  bindDrag(danceBpm, "dance");
  bindDrag(canonBpm, "canon");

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
    if (beatDropLabel) {
      beatDropLabel.textContent = `Beat Drop (${upbeatBpm.value} BPM)`;
    }
  });
  upbeatBpm.addEventListener("change", () => {
    if (!applyingRemote) {
      patch({ upbeatBpm: Number(upbeatBpm.value) });
    }
  });

  danceBpm.addEventListener("input", () => {
    danceBpmValue.textContent = danceBpm.value;
  });
  danceBpm.addEventListener("change", () => {
    if (!applyingRemote) {
      patch({ danceBpm: Number(danceBpm.value) });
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
