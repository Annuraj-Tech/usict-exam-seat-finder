"use client";

import React from "react";
import type { AdjacentSeatInfo, RoomLayout, SeatEntry } from "@/lib/types";

interface ClassroomMiniMapProps {
  room: RoomLayout;
  seat: SeatEntry;
  adjacentSeats?: AdjacentSeatInfo[];
}

export function ClassroomMiniMap({
  room,
  seat,
  adjacentSeats = [],
}: ClassroomMiniMapProps) {
  const deskNumbers = Array.from({ length: room.maxDesks }, (_, i) => i + 1);
  const totalCols = room.rows.reduce((sum, r) => sum + r.subColumns.length, 0);
  const compactMode = totalCols >= 6;
  const hasPartnerInGrid = adjacentSeats.some((a) => !a.vacant);

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3 sm:p-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
          Examination Hall Layout
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500 ring-2 ring-emerald-200" />
            Your Seat
          </span>
          {hasPartnerInGrid && (
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-sky-200 ring-2 ring-sky-400" />
              Bench Partner
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-300" />
            Occupied
          </span>
        </div>
      </div>

      {/* Blackboard / Front of room */}
      <div className="mb-3 rounded-lg bg-slate-900 px-3 py-1.5 text-center text-[11px] font-semibold uppercase tracking-widest text-slate-100 shadow-xs">
        Front of Hall • Invigilator / Board
      </div>

      {/* Scrollable grid container on narrow phones */}
      <div className="overflow-x-auto pb-1">
        <div
          className="inline-flex min-w-full items-stretch gap-2"
          style={{
            minWidth: compactMode ? `${totalCols * 54 + 34}px` : undefined,
          }}
        >
          {/* Desk # axis on left */}
          <div className="flex shrink-0 flex-col justify-end pt-[46px]">
            <div className="flex flex-col gap-1.5">
              {deskNumbers.map((d) => (
                <div
                  key={d}
                  className={`flex h-7 w-7 items-center justify-center rounded-md text-[10px] font-semibold ${
                    d === seat.deskNumber
                      ? "bg-emerald-100 text-emerald-800"
                      : "text-slate-400"
                  }`}
                  title={`Desk #${d} from front`}
                >
                  #{d}
                </div>
              ))}
            </div>
          </div>

          {/* Rows side-by-side */}
          <div className="grid flex-1 gap-2" style={{ gridTemplateColumns: `repeat(${room.rows.length}, minmax(0, 1fr))` }}>
            {room.rows.map((row) => {
              const isTargetRow = row.rowIndex === seat.rowIndex;
              return (
                <div
                  key={row.rowIndex}
                  className={`flex flex-col rounded-xl border p-1.5 transition-colors ${
                    isTargetRow
                      ? "border-emerald-300 bg-emerald-50/40"
                      : "border-slate-200 bg-white"
                  }`}
                >
                  {/* Row label */}
                  <div
                    className={`mb-1 rounded-md px-1.5 py-0.5 text-center text-[11px] font-bold tracking-wide ${
                      isTargetRow
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {row.rowLabel}
                  </div>

                  {/* Sub-columns inside this Row */}
                  <div
                    className="grid flex-1 gap-1.5"
                    style={{
                      gridTemplateColumns: `repeat(${row.subColumns.length}, minmax(0, 1fr))`,
                    }}
                  >
                    {row.subColumns.map((subCol) => {
                      const isTargetCol =
                        isTargetRow &&
                        subCol.subColumnIndex === seat.subColumnIndex;
                      const occupiedSet = new Set(subCol.occupiedDesks);

                      return (
                        <div key={subCol.subColumnIndex} className="flex flex-col gap-1.5">
                          <div
                            className={`truncate rounded px-1 py-0.5 text-center text-[9px] font-semibold ${
                              isTargetCol
                                ? "bg-emerald-100 text-emerald-900"
                                : "bg-slate-50 text-slate-500"
                            }`}
                            title={subCol.branch}
                          >
                            {subCol.branch}
                          </div>

                          {deskNumbers.map((d) => {
                            const isTargetSeat =
                              isTargetCol && d === seat.deskNumber;
                            const isOccupied = occupiedSet.has(d);
                            const isAdjacentBench =
                              isTargetRow &&
                              !isTargetCol &&
                              d === seat.deskNumber &&
                              Math.abs(subCol.subColumnIndex - seat.subColumnIndex) === 1;
                            const adjSide: "Left" | "Right" =
                              subCol.subColumnIndex < seat.subColumnIndex
                                ? "Left"
                                : "Right";
                            const adjInfo = isAdjacentBench
                              ? adjacentSeats.find((a) => a.side === adjSide)
                              : undefined;

                            if (isTargetSeat) {
                              return (
                                <div
                                  key={d}
                                  className="relative flex h-7 items-center justify-center rounded-md bg-emerald-500 px-1 text-[10px] font-extrabold text-white shadow-sm ring-2 ring-emerald-300"
                                  title={`YOUR SEAT: ${row.rowLabel} • ${subCol.columnPosition} • Desk #${d}`}
                                >
                                  <span className="animate-pulse">YOU</span>
                                </div>
                              );
                            }

                            if (isAdjacentBench && adjInfo) {
                              if (!adjInfo.vacant) {
                                return (
                                  <div
                                    key={d}
                                    className="flex h-7 items-center justify-center rounded-md bg-sky-100 px-1 text-[9px] font-extrabold text-sky-900 ring-2 ring-sky-400"
                                    title={`Bench Partner (${adjInfo.side}): ${[adjInfo.branch, adjInfo.displayValue].filter(Boolean).join(" • ")}`}
                                  >
                                    ADJ
                                  </div>
                                );
                              }
                              return (
                                <div
                                  key={d}
                                  className="flex h-7 items-center justify-center rounded-md border border-dashed border-sky-400 bg-sky-50/60 px-1 text-[8px] font-bold text-sky-700"
                                  title={`Adjacent Seat (${adjInfo.side}): Vacant / Single Seat`}
                                >
                                  OPEN
                                </div>
                              );
                            }

                            return (
                              <div
                                key={d}
                                className={`flex h-7 items-center justify-center rounded-md text-[10px] ${
                                  isOccupied
                                    ? "bg-slate-200/80 text-slate-400"
                                    : "border border-dashed border-slate-200 bg-transparent text-slate-300"
                                }`}
                              >
                                {isOccupied ? "•" : ""}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <p className="mt-2 text-center text-[11px] text-slate-500">
        Desk #1 is closest to the front of the hall &bull; Desk #{room.maxDesks} is at the rear
      </p>
    </div>
  );
}
