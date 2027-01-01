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

  function serverNow() {
    return Date.now() + offsetMs;
  }

  function emit() {
    for (const listener of listeners) {
      listener({ state, connected, offsetMs, serverNow: serverNow() });
    }
  }

  function applyState(next) {
    if (!next) return;
    if (state && next.version < state.version && next.guestCount === state.guestCount) {
      return;
    }
    state = next;
    if (typeof next.serverTime === "number") {
      const rttGuess = 40;
      const sample = next.serverTime - Date.now() + rttGuess / 2;
      offsetMs = offsetMs === 0 ? sample : offsetMs * 0.8 + sample * 0.2;
    }
    emit();
  }

  async function sampleClock() {
    const samples = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = Date.now();
      const res = await fetch("/api/time", { cache: "no-store" });
      const body = await res.json();
      const t3 = Date.now();
      const rtt = t3 - t0;
      const serverTime = body.serverTime || body.now;
      samples.push({ rtt, offset: serverTime - (t0 + t3) / 2 });
    }
    samples.sort((a, b) => a.rtt - b.rtt);
    offsetMs = samples[0].offset;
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
      if (message.type === "pong" && typeof message.serverTime === "number" && typeof message.t === "number") {
        const t3 = Date.now();
        const offset = message.serverTime - (message.t + t3) / 2;
        offsetMs = offsetMs * 0.7 + offset * 0.3;
      }
    });

    socket.addEventListener("close", () => {
      connected = false;
      emit();
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 800);
    });

    socket.addEventListener("error", () => {
      socket.close();
    });
  }

  function start(nextRole) {
    role = nextRole || "guest";
    sampleClock().catch(() => {});
    fetchState().catch(() => {});
    connect();
    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (!connected) {
        fetchState().catch(() => {});
      }
      sampleClock().catch(() => {});
    }, 8000);
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "ping", t: Date.now() }));
      }
    }, 4000);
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
