(function (global) {
  const listeners = new Set();
  let state = null;
  let offsetMs = 0;
  let socket = null;
  let role = "guest";
  let reconnectTimer = null;
  let pollTimer = null;
  let pingTimer = null;
  let connected = false;
  let clockReady = false;

  function serverNow() {
    return Date.now() + offsetMs;
  }

  function emit() {
    for (const listener of listeners) {
      listener({ state, connected, offsetMs, serverNow: serverNow() });
    }
  }

  function applyClockSample(offset, weight) {
    if (!clockReady) {
      offsetMs = offset;
      clockReady = true;
      return;
    }
    offsetMs = offsetMs * (1 - weight) + offset * weight;
  }

  function applyState(next) {
    if (!next) return;
    if (state && next.version < state.version && next.guestCount === state.guestCount) {
      return;
    }
    const previousGuests = state ? state.guestCount : next.guestCount;
    state = next;
    if (role === "control" && typeof previousGuests === "number" && next.guestCount == null) {
      state.guestCount = previousGuests;
    }
    if (typeof next.serverTime === "number") {
      const rttGuess = 40;
      const sample = next.serverTime - Date.now() + rttGuess / 2;
      applyClockSample(sample, clockReady ? 0.2 : 1);
    }
    emit();
  }

  function applyGuestCount(count) {
    if (!state || typeof count !== "number") {
      return;
    }
    if (state.guestCount === count) {
      return;
    }
    state = Object.assign({}, state, { guestCount: count });
    emit();
  }

  async function sampleClock(rounds) {
    const samples = [];
    const total = Math.max(1, rounds || 2);
    for (let i = 0; i < total; i += 1) {
      const t0 = Date.now();
      const res = await fetch("/api/time", { cache: "no-store" });
      const body = await res.json();
      const t3 = Date.now();
      const rtt = t3 - t0;
      const serverTime = body.serverTime || body.now;
      samples.push({ rtt, offset: serverTime - (t0 + t3) / 2 });
    }
    samples.sort((a, b) => a.rtt - b.rtt);
    applyClockSample(samples[0].offset, clockReady ? 0.35 : 1);
    emit();
  }

  async function fetchState() {
    const res = await fetch("/api/state", { cache: "no-store" });
    applyState(await res.json());
  }

  function wsUrl() {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${location.host}/ws`;
  }

  function connect() {
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    socket = new WebSocket(wsUrl());

    socket.addEventListener("open", () => {
      connected = true;
      socket.send(JSON.stringify({ type: "hello", role }));
      emit();
    });

    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === "welcome" || message.type === "state") {
        applyState(message.state);
      }
      if (message.type === "guests") {
        applyGuestCount(message.guestCount);
      }
      if (message.type === "pong" && typeof message.serverTime === "number" && typeof message.t === "number") {
        const t3 = Date.now();
        const offset = message.serverTime - (message.t + t3) / 2;
        applyClockSample(offset, 0.3);
      }
    });

    socket.addEventListener("close", () => {
      connected = false;
      emit();
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 700 + Math.random() * 1400);
    });

    socket.addEventListener("error", () => {
      socket.close();
    });
  }

  function start(nextRole) {
    role = nextRole || "guest";
    sampleClock(2).catch(() => {});
    fetchState().catch(() => {});
    connect();
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!connected) {
        fetchState().catch(() => {});
        sampleClock(1).catch(() => {});
      }
    }, 8000);
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "ping", t: Date.now() }));
      }
    }, 5000);
  }

  async function sendControl(patch) {
    const res = await fetch("/api/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || "Control update failed");
    }
    applyState(body);
    return body;
  }

  global.ShowSync = {
    start,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState() {
      return state;
    },
    serverNow,
    sendControl,
    isConnected() {
      return connected;
    },
  };
})(window);
