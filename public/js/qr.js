(function () {
  const qrImage = document.getElementById("qrImage");
  const joinUrlEl = document.getElementById("joinUrl");
  const printBtn = document.getElementById("printBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const joinUrl = `${window.location.origin}/`;
  const qrSrc = `/api/qr.svg?data=${encodeURIComponent(joinUrl)}`;

  joinUrlEl.textContent = joinUrl;
  qrImage.src = qrSrc;

  printBtn.addEventListener("click", () => {
    window.print();
  });

  downloadBtn.addEventListener("click", async () => {
    const qrBitmap = await loadImage(qrSrc);
    const card = document.createElement("canvas");
    card.width = 1200;
    card.height = 1800;
    const ctx = card.getContext("2d");
    ctx.fillStyle = "#fffaf2";
    ctx.fillRect(0, 0, card.width, card.height);
    ctx.strokeStyle = "#d4af77";
    ctx.lineWidth = 18;
    ctx.strokeRect(36, 36, card.width - 72, card.height - 72);

    ctx.fillStyle = "#8a6738";
    ctx.font = "28px Georgia, serif";
    ctx.textAlign = "center";
    ctx.fillText("JANUARY 9, 2027", card.width / 2, 180);

    ctx.fillStyle = "#5b4124";
    ctx.font = "italic 64px Georgia, serif";
    ctx.fillText("Light Up the Grand Entrance", card.width / 2, 280);

    ctx.font = "28px Georgia, serif";
    ctx.fillText("JOSHUVA  ·  ANMARIYA", card.width / 2, 350);

    const qrSize = 720;
    const qrX = (card.width - qrSize) / 2;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(qrX, 460, qrSize, qrSize);
    ctx.drawImage(qrBitmap, qrX, 460, qrSize, qrSize);

    ctx.fillStyle = "#5d4a36";
    ctx.font = "26px Georgia, serif";
    wrapText(ctx, joinUrl, card.width / 2, 1260, 980, 34);
    ctx.font = "24px Georgia, serif";
    wrapText(
      ctx,
      "Scan to join the synced phone light show. Tap Join, then raise your light.",
      card.width / 2,
      1400,
      900,
      34,
    );

    const link = document.createElement("a");
    link.download = "joshuva-anmariya-grand-entrance-qr.png";
    link.href = card.toDataURL("image/png");
    link.click();
  });

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = text.split(" ");
    let line = "";
    let cursor = y;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth) {
        ctx.fillText(line, x, cursor);
        line = word;
        cursor += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, cursor);
    }
  }
})();
