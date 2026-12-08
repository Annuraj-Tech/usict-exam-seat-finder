"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download, ExternalLink, QrCode } from "lucide-react";

interface QrPosterCardProps {
  examTitle?: string;
}

export function QrPosterCard({ examTitle }: QrPosterCardProps) {
  const [targetUrl, setTargetUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    setTargetUrl(window.location.origin);
  }, []);

  useEffect(() => {
    if (!targetUrl) return;
    let active = true;
    QRCode.toDataURL(targetUrl, {
      width: 560,
      margin: 2,
      color: { dark: "#0f172a", light: "#ffffff" },
      errorCorrectionLevel: "H",
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [targetUrl]);

  function loadPosterImage(src: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function handleDownloadPoster() {
    if (!targetUrl) return;
    setDownloading(true);
    try {
      const [emblemImg, textLogoImg] = await Promise.all([
        loadPosterImage("/ipu-emblem.png"),
        loadPosterImage("/ipu-text-logo.png"),
      ]);

      const canvas = document.createElement("canvas");
      const W = 1200;
      const H = 1650;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // White poster background
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);

      // Outer border
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 6;
      ctx.strokeRect(24, 24, W - 48, H - 48);

      // Top white University logo + title header strip
      const logoBandH = 185;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(24, 24, W - 48, logoBandH);

      const emblemH = 112;
      const emblemW = emblemImg
        ? (emblemImg.naturalWidth / emblemImg.naturalHeight) * emblemH
        : 0;
      const textLogoH = 96;
      const textLogoW = textLogoImg
        ? (textLogoImg.naturalWidth / textLogoImg.naturalHeight) * textLogoH
        : 0;

      const mainTitle = "GURU GOBIND SINGH INDRAPRASTHA UNIVERSITY";
      const subTitle =
        "University School of Information, Communication & Technology (USICT)";

      ctx.font = "800 28px system-ui, -apple-system, sans-serif";
      const mainTitleW = ctx.measureText(mainTitle).width;
      ctx.font = "600 20px system-ui, -apple-system, sans-serif";
      const subTitleW = ctx.measureText(subTitle).width;
      const textBlockW = Math.max(mainTitleW, subTitleW);

      const logoGap = emblemImg && textLogoImg ? 16 : 0;
      const textGap = emblemImg || textLogoImg ? 26 : 0;
      const totalHeaderW = emblemW + logoGap + textLogoW + textGap + textBlockW;
      let curX = Math.max(48, (W - totalHeaderW) / 2);

      if (emblemImg) {
        ctx.drawImage(
          emblemImg,
          curX,
          24 + (logoBandH - emblemH) / 2,
          emblemW,
          emblemH
        );
        curX += emblemW + logoGap;
      }
      if (textLogoImg) {
        ctx.drawImage(
          textLogoImg,
          curX,
          24 + (logoBandH - textLogoH) / 2,
          textLogoW,
          textLogoH
        );
        curX += textLogoW + textGap;
      }

      ctx.textAlign = "left";
      ctx.fillStyle = "#7A1C1C";
      ctx.font = "800 28px system-ui, -apple-system, sans-serif";
      ctx.fillText(mainTitle, curX, 24 + logoBandH / 2 - 10, W - 48 - curX);

      ctx.fillStyle = "#334155";
      ctx.font = "600 20px system-ui, -apple-system, sans-serif";
      ctx.fillText(subTitle, curX, 24 + logoBandH / 2 + 26, W - 48 - curX);

      const headerTop = 24 + logoBandH;

      // Dark title banner block
      const bannerH = 225;
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(24, headerTop, W - 48, bannerH);

      // Emerald accent bar
      ctx.fillStyle = "#10b981";
      ctx.fillRect(24, headerTop + bannerH, W - 48, 14);

      // Header text
      ctx.fillStyle = "#34d399";
      ctx.font = "bold 26px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        "EXAMINATION NOTICE BOARD • USICT",
        W / 2,
        headerTop + 62
      );

      ctx.fillStyle = "#ffffff";
      ctx.font = "800 44px system-ui, -apple-system, sans-serif";
      ctx.fillText(
        "EXAMINATION SEATING ALLOCATION SYSTEM",
        W / 2,
        headerTop + 132,
        W - 96
      );

      const subtitle =
        examTitle?.trim() || "Room, Row & Desk Assignment Locator";
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "600 28px system-ui, -apple-system, sans-serif";
      ctx.fillText(subtitle.slice(0, 52), W / 2, headerTop + 190, W - 96);

      // QR Code frame
      const qrSize = 620;
      const qrX = (W - qrSize) / 2;
      const qrY = headerTop + bannerH + 74;

      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#10b981";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.roundRect(qrX - 34, qrY - 34, qrSize + 68, qrSize + 68, 34);
      ctx.fill();
      ctx.stroke();

      // Render crisp QR onto temporary canvas and draw it centered
      const qrCanvas = document.createElement("canvas");
      await QRCode.toCanvas(qrCanvas, targetUrl, {
        width: qrSize,
        margin: 1,
        color: { dark: "#0f172a", light: "#ffffff" },
        errorCorrectionLevel: "H",
      });
      ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

      // CTA text below QR
      const ctaY = qrY + qrSize + 108;
      ctx.fillStyle = "#0f172a";
      ctx.font = "800 38px system-ui, -apple-system, sans-serif";
      ctx.fillText("SCAN QR CODE TO LOCATE YOUR ROOM & DESK", W / 2, ctaY);

      ctx.fillStyle = "#475569";
      ctx.font = "600 24px system-ui, -apple-system, sans-serif";
      ctx.fillText(
        "1. Scan QR Code   •   2. Enter Enrollment Number   •   3. View Desk Assignment",
        W / 2,
        ctaY + 62
      );

      // URL box at bottom
      const urlBoxY = ctaY + 115;
      ctx.fillStyle = "#f1f5f9";
      ctx.beginPath();
      ctx.roundRect(90, urlBoxY, W - 180, 112, 20);
      ctx.fill();

      ctx.fillStyle = "#64748b";
      ctx.font = "bold 22px system-ui, -apple-system, sans-serif";
      ctx.fillText("OR ACCESS DIRECTLY VIA PORTAL URL:", W / 2, urlBoxY + 42);

      ctx.fillStyle = "#0f172a";
      ctx.font = "bold 30px monospace";
      ctx.fillText(targetUrl, W / 2, urlBoxY + 88);

      // Footer note
      ctx.fillStyle = "#94a3b8";
      ctx.font = "500 20px system-ui, -apple-system, sans-serif";
      ctx.fillText(
        "Guru Gobind Singh Indraprastha University (GGSIPU) • USICT",
        W / 2,
        1595
      );

      const pngUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.download = "exam-seating-qr-poster.png";
      link.href = pngUrl;
      link.click();
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-emerald-400">
          <QrCode className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Examination Notice Board QR Poster
          </h2>
          <p className="text-xs text-slate-500">
            Download and display on examination notice boards for student access
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-col items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row">
        <div className="shrink-0 rounded-2xl border-2 border-emerald-500/40 bg-white p-2.5 shadow-xs">
          {qrDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={qrDataUrl}
              alt="Student Exam Seat Finder QR Code"
              className="h-36 w-36 rounded-lg"
            />
          ) : (
            <div className="flex h-36 w-36 items-center justify-center text-xs text-slate-400">
              Generating...
            </div>
          )}
        </div>

        <div className="w-full min-w-0 space-y-3">
          <div>
            <label
              htmlFor="qr-url-input"
              className="block text-xs font-semibold text-slate-600"
            >
              Examination Portal URL
            </label>
            <div className="mt-1 flex items-center gap-2">
              <input
                id="qr-url-input"
                type="url"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
              />
              {targetUrl && (
                <a
                  href={targetUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  title="Open lookup page"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleDownloadPoster}
            disabled={!qrDataUrl || downloading}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.99] hover:bg-slate-800 disabled:bg-slate-300"
          >
            <Download className="h-4 w-4 text-emerald-400" />
            {downloading
              ? "Generating Poster..."
              : "Download Notice Board QR Poster (PNG)"}
          </button>
        </div>
      </div>
    </section>
  );
}
