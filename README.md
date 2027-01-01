# Joshuva & Anmariya — Grand Entrance Light Show

Synced phone light show for the wedding on **January 9, 2027**. Guests open one link, tap to join, and every phone follows the MC from a single Node server.

No guest login. No external database. Show state stays in memory on one Render Free web service.

## Routes

- `/` — Guest light show. Tap to join, then the rear flashlight blinks when the browser allows it. iPhone and other unsupported browsers use a full-screen champagne flash instead. If the phone falls back to screen flash, guests can tap **Try Back Flashlight** to request the rear LED again.
- `/control` — MC / DJ controller with live guest count, the 1 → 2 → 3 → 4 Bittersweet Symphony entrance sequence, BPM, tap tempo, and the auto transition from Beat Drop into Canon in D.
- `/qr` — Printable table card. The QR code is built from `window.location.origin` and points at `/`.

## Local run

```bash
npm install && npm run build
npm start
```

The server binds to `0.0.0.0` on `process.env.PORT || 3000`.

## Render Free

This repo includes a `render.yaml` Blueprint for a Free Node web service.

- Build: `npm install && npm run build`
- Start: `npm start`
- Health check: `/health`

WebSockets use `/ws`. While a socket is live, clocks sync through ping/pong. `/api/time` is only used as a startup sample and as a fallback if the socket drops. If a socket drops, guests fall back to `/api/state`. Guest-count updates are debounced and sent to the control panel so a QR scan rush does not fan out to every phone.

## Show modes

- **Standby** — warm subtle glow
- **1. Full On** — steady full brightness (rear flashlight on supported Android phones; warm-white screen on iPhone)
- **2. Dancing Lights** — playful independent firefly rhythms, default 55 BPM
- **3. Blackout (1s cue)** — instant pitch-black before the drop
- **4. Beat Drop** — beat-synced strobe, default 85 BPM (under 3 flashes per second)
- **Auto Transition** — Beat Drop, then Canon in D after the countdown
- **Canon in D** — slow warm gold breathe, default 64 BPM
- **Blackout** — lights off
