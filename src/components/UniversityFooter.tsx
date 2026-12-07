"use client";

import React from "react";

interface UniversityFooterProps {
  maxWidthClass?: string;
}

export function UniversityFooter({
  maxWidthClass = "max-w-xl",
}: UniversityFooterProps) {
  return (
    <footer className="mt-auto border-t border-slate-200/80 bg-white/70 py-4">
      <div className={`mx-auto ${maxWidthClass} px-4 text-center`}>
        <p className="text-[11px] leading-relaxed font-medium text-slate-500 sm:text-xs">
          Guru Gobind Singh Indraprastha University (GGSIPU) &bull; University
          School of Information, Communication &amp; Technology (USICT)
        </p>
      </div>
    </footer>
  );
}
