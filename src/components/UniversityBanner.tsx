"use client";

import React from "react";

interface UniversityBannerProps {
  maxWidthClass?: string;
  rightSlot?: React.ReactNode;
}

export function UniversityBanner({
  maxWidthClass = "max-w-xl",
  rightSlot,
}: UniversityBannerProps) {
  return (
    <div className="border-b border-slate-200 bg-white">
      <div
        className={`mx-auto flex ${maxWidthClass} items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-4`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
          <div className="flex shrink-0 items-center gap-1.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/ipu-emblem.png"
              alt="GGSIPU Emblem"
              className="h-8 w-auto object-contain sm:h-11"
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/ipu-text-logo.png"
              alt="IPU Logo"
              className="h-7 w-auto object-contain sm:h-10"
            />
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[10px] leading-tight font-extrabold tracking-tight text-[#7A1C1C] sm:text-xs">
              GURU GOBIND SINGH INDRAPRASTHA UNIVERSITY
            </p>
            <p className="mt-0.5 text-[9px] leading-tight font-semibold text-slate-600 sm:text-[11px]">
              University School of Information, Communication &amp; Technology (USICT)
            </p>
          </div>
        </div>

        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>
    </div>
  );
}
