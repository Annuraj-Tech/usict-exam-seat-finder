import { getRoomLocationHint } from "./room-helper";
import type { SeatEntry } from "./types";

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

export async function downloadSeatPassPng(seat: SeatEntry): Promise<void> {
  const [emblemImg, textLogoImg] = await Promise.all([
    loadImage("/ipu-emblem.png"),
    loadImage("/ipu-text-logo.png"),
  ]);

  const canvas = document.createElement("canvas");
  const W = 960;
  const H = 1220;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  // Background
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(24, 24, W - 48, H - 48, 28);
  ctx.fill();
  ctx.stroke();

  // University Header Band
  const logoBandH = 148;
  const emblemH = 88;
  const emblemW = emblemImg
    ? (emblemImg.naturalWidth / emblemImg.naturalHeight) * emblemH
    : 0;
  const textLogoH = 76;
  const textLogoW = textLogoImg
    ? (textLogoImg.naturalWidth / textLogoImg.naturalHeight) * textLogoH
    : 0;

  const mainTitle = "GURU GOBIND SINGH INDRAPRASTHA UNIVERSITY";
  const subTitle =
    "University School of Information, Communication & Technology (USICT)";
  const textXStart =
    48 +
    emblemW +
    (emblemImg && textLogoImg ? 12 : 0) +
    textLogoW +
    (emblemImg || textLogoImg ? 20 : 0);
  const availTextW = W - 48 - textXStart;

  let curX = 48;
  if (emblemImg) {
    ctx.drawImage(
      emblemImg,
      curX,
      24 + (logoBandH - emblemH) / 2,
      emblemW,
      emblemH
    );
    curX += emblemW + 12;
  }
  if (textLogoImg) {
    ctx.drawImage(
      textLogoImg,
      curX,
      24 + (logoBandH - textLogoH) / 2,
      textLogoW,
      textLogoH
    );
  }

  ctx.textAlign = "left";
  ctx.fillStyle = "#7A1C1C";
  ctx.font = "800 22px system-ui, -apple-system, sans-serif";
  ctx.fillText(mainTitle, textXStart, 24 + logoBandH / 2 - 8, availTextW);

  ctx.fillStyle = "#475569";
  ctx.font = "600 16px system-ui, -apple-system, sans-serif";
  ctx.fillText(subTitle, textXStart, 24 + logoBandH / 2 + 22, availTextW);

  // Dark Banner
  const bannerY = 24 + logoBandH;
  const bannerH = 220;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(24, bannerY, W - 48, bannerH);

  ctx.fillStyle = "#10b981";
  ctx.fillRect(24, bannerY + bannerH, W - 48, 10);

  ctx.fillStyle = "#34d399";
  ctx.font = "bold 20px system-ui, -apple-system, sans-serif";
  ctx.fillText("EXAM SEAT PASS", 56, bannerY + 46);

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 58px system-ui, -apple-system, sans-serif";
  ctx.fillText(seat.roomNumber, 56, bannerY + 112, W - 120);

  const locationHint = getRoomLocationHint(seat.roomNumber);
  if (locationHint) {
    ctx.fillStyle = "#10b981";
    ctx.beginPath();
    ctx.roundRect(56, bannerY + 130, 310, 42, 12);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px system-ui, -apple-system, sans-serif";
    ctx.fillText(locationHint, 74, bannerY + 158, 275);
  }

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "600 20px system-ui, -apple-system, sans-serif";
  ctx.fillText(seat.examTitle, 56, bannerY + 198, W - 112);

  // Exact Desk Callout Card
  const deskY = bannerY + bannerH + 34;
  ctx.fillStyle = "#ecfdf5";
  ctx.strokeStyle = "#6ee7b7";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(48, deskY, W - 96, 130, 20);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#047857";
  ctx.font = "bold 18px system-ui, -apple-system, sans-serif";
  ctx.fillText("EXACT DESK LOCATION", 76, deskY + 40);

  ctx.fillStyle = "#064e3b";
  ctx.font = "800 32px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    `${seat.rowLabel}  •  ${seat.columnPosition}  •  Desk #${seat.deskNumber} from front`,
    76,
    deskY + 92,
    W - 152
  );

  // Student & Exam Info Grid
  const infoY = deskY + 156;
  const drawField = (
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    value: string,
    mono = false
  ) => {
    ctx.fillStyle = "#f8fafc";
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#64748b";
    ctx.font = "bold 16px system-ui, -apple-system, sans-serif";
    ctx.fillText(label.toUpperCase(), x + 22, y + 32);

    ctx.fillStyle = "#0f172a";
    ctx.font = mono
      ? "bold 26px monospace"
      : "bold 24px system-ui, -apple-system, sans-serif";
    const lines = wrapTextLines(ctx, value || "—", w - 44, 2);
    lines.forEach((line, idx) => {
      ctx.fillText(line, x + 22, y + 68 + idx * 30, w - 44);
    });
  };

  const colW = (W - 96 - 20) / 2;
  drawField(
    48,
    infoY,
    colW,
    110,
    seat.isName ? "Student Name" : "Enrollment Number",
    seat.displayValue,
    !seat.isName
  );
  drawField(48 + colW + 20, infoY, colW, 110, "Branch / Column", seat.branch);

  drawField(48, infoY + 128, colW, 110, "Exam Date", seat.date || "See Notice");
  drawField(
    48 + colW + 20,
    infoY + 128,
    colW,
    110,
    "Exam Time",
    seat.time || "See Notice"
  );

  drawField(
    48,
    infoY + 256,
    W - 96,
    120,
    "Subject / Course",
    seat.courseSummary || "Refer to Room Header"
  );

  // Mandatory Hall Reminder Banner
  const warnY = H - 142;
  ctx.fillStyle = "#fef2f2";
  ctx.strokeStyle = "#fca5a5";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(48, warnY, W - 96, 84, 18);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.fillStyle = "#991b1b";
  ctx.font = "800 22px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    "MOBILE PHONES ARE STRICTLY PROHIBITED IN EXAMINATION HALL.",
    W / 2,
    warnY + 50,
    W - 128
  );

  const safeName = seat.displayValue.replace(/[^a-zA-Z0-9_-]+/g, "_");
  const pngUrl = canvas.toDataURL("image/png");
  const link = document.createElement("a");
  link.download = `seat-pass-${safeName}.png`;
  link.href = pngUrl;
  link.click();
}
