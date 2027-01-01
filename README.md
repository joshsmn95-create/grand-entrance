# Joshuva & Anmariya — Grand Entrance Light Show

Synced phone light show for the wedding on **January 9, 2027**. Guests open one link, tap to join, and every phone blinks together from a single Node server.

No guest login. No external database. Show state stays in memory on one Render Free web service.

## Routes

- `/` — Guest light show. Tap to join, then the rear flashlight blinks when the browser allows it. iPhone and other unsupported browsers use a full-screen champagne flash instead. If the phone falls back to screen flash, guests can tap **Try Back Flashlight** to request the rear LED again.
- `/control` — MC / DJ controller with live guest count, show modes, BPM, tap tempo, and the auto transition from Upbeat Strobe into Canon in D.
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

WebSockets use `/ws`. Clocks sync through `/api/time`. If a socket drops, guests fall back to `/api/state`.

## Show modes

- **Standby** — warm subtle glow
- **Upbeat Strobe** — beat-synced `tuk-tuk-tuk-tuk` flash, default 124 BPM
- **Auto Transition** — Upbeat Strobe, then Canon in D after the countdown
- **Canon in D** — slow warm gold breathe, default 64 BPM
- **Solid Torch** — steady light
- **Blackout** — lights off
