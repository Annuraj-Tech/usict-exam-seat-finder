import type {
  CourseInfo,
  ParsedSeatingData,
  RoomLayout,
  RoomRowLayout,
  SeatEntry,
} from "./types";

interface TextItemBox {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface LineSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface RowGroupSpan {
  rowLabel: string;
  rowIndex: number;
  xMin: number;
  xMax: number;
}

type Matrix6 = [number, number, number, number, number, number];

function multiplyMatrix(m1: Matrix6, m2: Matrix6): Matrix6 {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrix(m: Matrix6, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function clusterValues(values: number[], tolerance: number): number[] {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const current = clusters[clusters.length - 1];
    const avg = current.reduce((sum, v) => sum + v, 0) / current.length;
    if (sorted[i] - avg <= tolerance) {
      current.push(sorted[i]);
    } else {
      clusters.push([sorted[i]]);
    }
  }
  return clusters.map((c) => c.reduce((sum, v) => sum + v, 0) / c.length);
}

function joinLineItems(items: TextItemBox[]): string {
  if (items.length === 0) return "";
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let out = sorted[0].str;
  let prevEnd = sorted[0].x + sorted[0].width;

  for (let i = 1; i < sorted.length; i++) {
    const item = sorted[i];
    const gap = item.x - prevEnd;
    if (gap < 2.2) {
      out += item.str;
    } else {
      out += " " + item.str;
    }
    prevEnd = Math.max(prevEnd, item.x + item.width);
  }
  return out.replace(/\s+/g, " ").trim();
}

function groupIntoTextLines(items: TextItemBox[], yTolerance = 3.2): Array<{ y: number; text: string; items: TextItemBox[] }> {
  if (items.length === 0) return [];
  // Sort top-to-bottom (descending y in PDF coordinates)
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: Array<{ ySum: number; items: TextItemBox[] }> = [];

  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.ySum / last.items.length - item.y) <= yTolerance) {
      last.items.push(item);
      last.ySum += item.y;
    } else {
      groups.push({ ySum: item.y, items: [item] });
    }
  }

  return groups
    .map((g) => ({
      y: g.ySum / g.items.length,
      text: joinLineItems(g.items),
      items: g.items.sort((a, b) => a.x - b.x),
    }))
    .filter((l) => l.text.length > 0);
}

function extractVectorSegments(
  opList: { fnArray: number[]; argsArray: unknown[] },
  OPS: Record<string, number>
): { horizontals: LineSegment[]; verticals: LineSegment[] } {
  const horizontals: LineSegment[] = [];
  const verticals: LineSegment[] = [];

  let ctm: Matrix6 = [1, 0, 0, 1, 0, 0];
  const stack: Matrix6[] = [];

  const addRectAsSegments = (x1: number, y1: number, x2: number, y2: number, isStroked: boolean) => {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const w = maxX - minX;
    const h = maxY - minY;

    // Thin horizontal border bar
    if (h <= 3.5 && w >= 10) {
      const midY = (minY + maxY) / 2;
      horizontals.push({ x1: minX, y1: midY, x2: maxX, y2: midY });
    }
    // Thin vertical border bar
    if (w <= 3.5 && h >= 10) {
      const midX = (minX + maxX) / 2;
      verticals.push({ x1: midX, y1: minY, x2: midX, y2: maxY });
    }
    // Larger stroked rectangle outline (ignore filled shading/clip boxes)
    if (isStroked && w >= 20 && h >= 10) {
      horizontals.push({ x1: minX, y1: minY, x2: maxX, y2: minY });
      horizontals.push({ x1: minX, y1: maxY, x2: maxX, y2: maxY });
      verticals.push({ x1: minX, y1: minY, x2: minX, y2: maxY });
      verticals.push({ x1: maxX, y1: minY, x2: maxX, y2: maxY });
    }
  };

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === OPS.save) {
      stack.push([...ctm] as Matrix6);
    } else if (fn === OPS.restore) {
      ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
      ctm = multiplyMatrix(ctm, [
        Number(args[0]),
        Number(args[1]),
        Number(args[2]),
        Number(args[3]),
        Number(args[4]),
        Number(args[5]),
      ]);
    } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
      // Skip clipping paths (eoClip / clip) — they are not visible borders
      const nextFn = opList.fnArray[i + 1];
      if (nextFn === OPS.clip || nextFn === OPS.eoClip) {
        continue;
      }
      const isStroked =
        nextFn === OPS.stroke ||
        nextFn === OPS.closeStroke ||
        nextFn === OPS.fillStroke ||
        nextFn === OPS.eoFillStroke;

      const subOps = args[0] as number[];
      const coords = args[1] as number[];
      if (!subOps || !coords) continue;

      let cIdx = 0;
      let curX = 0;
      let curY = 0;
      let subPathPoints: Array<[number, number]> = [];

      const flushSubPath = () => {
        if (subPathPoints.length >= 4) {
          const xs = subPathPoints.map((p) => p[0]);
          const ys = subPathPoints.map((p) => p[1]);
          addRectAsSegments(
            Math.min(...xs),
            Math.min(...ys),
            Math.max(...xs),
            Math.max(...ys),
            isStroked
          );
        } else if (subPathPoints.length === 2) {
          const [p1, p2] = subPathPoints;
          if (Math.abs(p1[1] - p2[1]) <= 2 && Math.abs(p1[0] - p2[0]) >= 10) {
            horizontals.push({
              x1: Math.min(p1[0], p2[0]),
              y1: (p1[1] + p2[1]) / 2,
              x2: Math.max(p1[0], p2[0]),
              y2: (p1[1] + p2[1]) / 2,
            });
          } else if (Math.abs(p1[0] - p2[0]) <= 2 && Math.abs(p1[1] - p2[1]) >= 10) {
            verticals.push({
              x1: (p1[0] + p2[0]) / 2,
              y1: Math.min(p1[1], p2[1]),
              x2: (p1[0] + p2[0]) / 2,
              y2: Math.max(p1[1], p2[1]),
            });
          }
        }
        subPathPoints = [];
      };

      for (const sop of subOps) {
        if (sop === OPS.moveTo) {
          flushSubPath();
          const px = coords[cIdx++];
          const py = coords[cIdx++];
          const [tx, ty] = applyMatrix(ctm, px, py);
          curX = tx;
          curY = ty;
          subPathPoints.push([tx, ty]);
        } else if (sop === OPS.lineTo) {
          const px = coords[cIdx++];
          const py = coords[cIdx++];
          const [tx, ty] = applyMatrix(ctm, px, py);
          if (Math.abs(curY - ty) <= 2 && Math.abs(curX - tx) >= 10) {
            horizontals.push({
              x1: Math.min(curX, tx),
              y1: (curY + ty) / 2,
              x2: Math.max(curX, tx),
              y2: (curY + ty) / 2,
            });
          } else if (Math.abs(curX - tx) <= 2 && Math.abs(curY - ty) >= 10) {
            verticals.push({
              x1: (curX + tx) / 2,
              y1: Math.min(curY, ty),
              x2: (curX + tx) / 2,
              y2: Math.max(curY, ty),
            });
          }
          curX = tx;
          curY = ty;
          subPathPoints.push([tx, ty]);
        } else if (sop === OPS.curveTo) {
          cIdx += 6;
        } else if (sop === OPS.curveTo2 || sop === OPS.curveTo3) {
          cIdx += 4;
        } else if (sop === OPS.rectangle) {
          flushSubPath();
          const rx = coords[cIdx++];
          const ry = coords[cIdx++];
          const rw = coords[cIdx++];
          const rh = coords[cIdx++];
          const [tx1, ty1] = applyMatrix(ctm, rx, ry);
          const [tx2, ty2] = applyMatrix(ctm, rx + rw, ry + rh);
          addRectAsSegments(tx1, ty1, tx2, ty2, isStroked);
        } else if (sop === OPS.closePath) {
          flushSubPath();
        }
      }
      flushSubPath();
    }
  }

  return { horizontals, verticals };
}

function normalizeRoomName(rawRoom: string): string {
  let cleaned = rawRoom.replace(/\s+/g, " ").trim();
  // Collapse single or duplicated "ROOM NO. ROOM NO." prefixes
  cleaned = cleaned.replace(/(?:\bROOM\s*NO\.?\s*)+/gi, "Room No. ");
  return cleaned.trim();
}

function parseCourseLine(raw: string): CourseInfo {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  // Match patterns like: "EAE-355T (STATISTICS & STATISTICAL MODELLING) B-TECH CSE (SECTION 1)- 69"
  // or "IT – 713 (E-COMMERCE) MCA (SECTION 1)-24"
  const match = cleaned.match(
    /^([A-Z]{2,6}\s*[-–]?\s*\d{2,4}[A-Z]?)\s*\(([^)]+)\)\s*(.*)$/i
  );
  if (match) {
    return {
      code: match[1].replace(/\s*([–-])\s*/g, "-").replace(/\s+/g, "-").toUpperCase(),
      title: match[2].trim(),
      branchSection: match[3].trim(),
      raw: cleaned,
    };
  }
  return {
    code: "",
    title: cleaned,
    branchSection: "",
    raw: cleaned,
  };
}

function matchCourseForBranch(branch: string, courses: CourseInfo[]): string {
  if (courses.length === 0) return "";
  if (courses.length === 1) {
    const c = courses[0];
    return c.code ? `${c.code} (${c.title})` : c.raw;
  }

  const norm = branch.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const matched = courses.filter((c) => {
    const bs = c.branchSection.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (norm.includes("MCA")) return bs.includes("MCA");
    if (norm.includes("MTECH")) {
      if (!bs.includes("MTECH")) return false;
      if (norm.includes("CSE")) return bs.includes("CSE");
      if (norm.includes("IT") && norm.includes("ECE")) return bs.includes("IT") || bs.includes("ECE");
      if (norm.includes("ECE") && norm.includes("RA")) return bs.includes("ECE") || bs.includes("RA");
      if (norm.includes("IT")) return bs.includes("IT");
      if (norm.includes("ECE")) return bs.includes("ECE");
      if (norm.includes("RA")) return bs.includes("RA");
      return true;
    }
    if (norm.includes("CSEAI") && norm.includes("DS")) {
      return bs.includes("CSAI") || bs.includes("CSEAI") || bs.includes("CSDS") || bs.includes("CSEDS");
    }
    if (norm.includes("CSEAI")) return bs.includes("CSAI") || bs.includes("CSEAI");
    if (norm.includes("CSEDS")) return bs.includes("CSDS") || bs.includes("CSEDS");
    if (norm.includes("CSE")) return bs.includes("CSE") && !bs.includes("CSAI") && !bs.includes("CSDS");
    if (norm.includes("ECE")) return bs.includes("ECE") && !bs.includes("MTECH");
    if (norm.includes("IT")) return bs.includes("IT") && !bs.includes("MTECH");
    return false;
  });

  const target = matched.length > 0 ? matched : courses;
  // Deduplicate identical course code+title
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const c of target) {
    const label = c.code ? `${c.code} (${c.title})` : c.raw;
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels.join(" / ");
}

function formatColumnPosition(subColIdx: number, totalSubCols: number): string {
  if (totalSubCols <= 1) return "Single Column";
  if (totalSubCols === 2) {
    return subColIdx === 1 ? "Left Column" : "Right Column";
  }
  if (subColIdx === 1) return "Column 1 (Left)";
  if (subColIdx === totalSubCols) return `Column ${subColIdx} (Right)`;
  return `Column ${subColIdx}`;
}

function classifyCellText(rawText: string): {
  displayValue: string;
  isName: boolean;
  enrollmentNumber: string | null;
  studentName: string | null;
} | null {
  const cleaned = rawText.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  // Ignore stray header/footer text if accidentally caught
  if (/^(ROW-\d+|SIGNATURE|MOBILE PHONES|Page \d+ of \d+)$/i.test(cleaned)) {
    return null;
  }

  const compactDigits = cleaned.replace(/\s+/g, "");
  if (/^\d{5,20}$/.test(compactDigits)) {
    return {
      displayValue: compactDigits,
      isName: false,
      enrollmentNumber: compactDigits,
      studentName: null,
    };
  }

  return {
    displayValue: cleaned,
    isName: true,
    enrollmentNumber: null,
    studentName: cleaned,
  };
}

export async function parseSeatingPdf(
  pdfBuffer: Uint8Array | ArrayBuffer,
  options: {
    sourceFilename?: string;
    examId?: string;
  } = {}
): Promise<ParsedSeatingData> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  (globalThis as typeof globalThis & { pdfjsWorker?: unknown }).pdfjsWorker =
    pdfjsWorker;
  const data = pdfBuffer instanceof Uint8Array ? pdfBuffer : new Uint8Array(pdfBuffer);

  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    verbosity: 0,
  });
  const doc = await loadingTask.promise;

  const examId =
    options.examId ||
    `exam_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const uploadedAt = new Date().toISOString();
  const sourceFilename = options.sourceFilename || "seating-plan.pdf";

  const rooms: RoomLayout[] = [];
  const seats: SeatEntry[] = [];
  const warnings: string[] = [];
  let globalExamTitle = "";

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const opList = await page.getOperatorList();

    const textItems: TextItemBox[] = [];
    for (const raw of textContent.items) {
      if ("str" in raw && raw.str && raw.str.trim().length > 0) {
        textItems.push({
          str: raw.str,
          x: raw.transform[4],
          y: raw.transform[5],
          width: raw.width ?? 0,
          height: raw.height ?? Math.abs(raw.transform[3]) ?? 10,
        });
      }
    }

    const { horizontals, verticals } = extractVectorSegments(
      opList,
      pdfjs.OPS as unknown as Record<string, number>
    );

    // Merge horizontal border segments at the same Y-level (Word often splits bottom/row borders per cell)
    const mergedHoriz: LineSegment[] = [];
    const sortedHoriz = [...horizontals].sort((a, b) => b.y1 - a.y1 || a.x1 - b.x1);
    for (const seg of sortedHoriz) {
      const yMatches = mergedHoriz.filter((m) => Math.abs(m.y1 - seg.y1) <= 2.5);
      const touch = yMatches.find(
        (m) => seg.x1 <= m.x2 + 6 && seg.x2 >= m.x1 - 6
      );
      if (touch) {
        touch.x1 = Math.min(touch.x1, seg.x1);
        touch.x2 = Math.max(touch.x2, seg.x2);
      } else {
        mergedHoriz.push({ ...seg });
      }
    }

    // Find table horizontal grid boundaries by clustering merged lines that share the table's full [x1, x2] width
    // (this cleanly ignores title underlines above the table)
    const maxHWidth = mergedHoriz.reduce((m, h) => Math.max(m, h.x2 - h.x1), 0);
    const wideHoriz = mergedHoriz.filter((h) => h.x2 - h.x1 >= Math.max(150, maxHWidth * 0.55));
    const spanGroups: LineSegment[][] = [];
    for (const seg of wideHoriz) {
      const match = spanGroups.find(
        (g) => Math.abs(g[0].x1 - seg.x1) <= 10 && Math.abs(g[0].x2 - seg.x2) <= 10
      );
      if (match) {
        match.push(seg);
      } else {
        spanGroups.push([seg]);
      }
    }
    spanGroups.sort((a, b) => b.length - a.length || (b[0].x2 - b[0].x1) - (a[0].x2 - a[0].x1));
    const tableHoriz = spanGroups[0] ?? wideHoriz;

    const tableYClustersDesc = clusterValues(
      tableHoriz.map((h) => h.y1),
      2.5
    ).sort((a, b) => b - a); // Top to bottom

    // Determine table X span from horizontal lines
    const tableXMin = tableHoriz.length > 0 ? Math.min(...tableHoriz.map((h) => h.x1)) : 20;
    const tableXMax = tableHoriz.length > 0 ? Math.max(...tableHoriz.map((h) => h.x2)) : 770;
    const tableYTop = tableYClustersDesc.length > 0 ? tableYClustersDesc[0] : 450;
    const tableYBottom =
      tableYClustersDesc.length > 0 ? tableYClustersDesc[tableYClustersDesc.length - 1] : 80;

    // Header text: everything above tableYTop (with 2pt tolerance)
    const headerItems = textItems.filter((t) => t.y > tableYTop + 2);
    const headerLines = groupIntoTextLines(headerItems);

    let pageExamTitle = "";
    let roomNumber = `Page-${pageNum}`;
    let date = "";
    let time = "";
    const courses: CourseInfo[] = [];

    let roomLineIdx = -1;
    let dateTimeLineIdx = headerLines.length;

    for (let idx = 0; idx < headerLines.length; idx++) {
      const txt = headerLines[idx].text;
      if (/SEATING\s+ARRANGEMENT\s+FOR\s+/i.test(txt)) {
        roomLineIdx = idx;
        const m = txt.match(/SEATING\s+ARRANGEMENT\s+FOR\s+(.+)/i);
        if (m) {
          roomNumber = normalizeRoomName(m[1]);
        }
      } else if (/\bDATE\s*:/i.test(txt) || /\bTIME\s*:/i.test(txt)) {
        dateTimeLineIdx = Math.min(dateTimeLineIdx, idx);
        const dm = txt.match(/DATE\s*:\s*([0-9./-]+)/i);
        if (dm) date = dm[1].trim();
        const tm = txt.match(/TIME\s*:\s*(.+)$/i);
        if (tm) {
          time = tm[1]
            .replace(/(\d)(P\.?M\.?|A\.?M\.?)/gi, "$1 $2")
            .replace(/\s*[–-]\s*/g, " – ")
            .replace(/\s+/g, " ")
            .trim();
        }
      }
    }

    if (roomLineIdx > 0) {
      const titleCandidate = headerLines
        .slice(0, roomLineIdx)
        .map((l) => l.text)
        .filter((t) => !/^Page \d+ of \d+$/i.test(t))
        .join(" ")
        .trim();
      if (titleCandidate) pageExamTitle = titleCandidate;
    } else if (headerLines.length > 0 && !/SEATING\s+ARRANGEMENT/i.test(headerLines[0].text)) {
      pageExamTitle = headerLines[0].text;
    }

    if (!globalExamTitle && pageExamTitle) {
      globalExamTitle = pageExamTitle;
    }
    const effectiveExamTitle = pageExamTitle || globalExamTitle || "Exam Seating Arrangement";

    // Course lines sit between roomLineIdx and dateTimeLineIdx
    const courseStart = roomLineIdx >= 0 ? roomLineIdx + 1 : 1;
    for (let idx = courseStart; idx < dateTimeLineIdx; idx++) {
      const lineTxt = headerLines[idx].text;
      if (
        !lineTxt ||
        /SIGNATURE\s+OF\s+INVIGILATOR/i.test(lineTxt) ||
        /MOBILE\s+PHONES/i.test(lineTxt) ||
        /^Page\s+\d+\s+of\s+\d+$/i.test(lineTxt)
      ) {
        continue;
      }
      courses.push(parseCourseLine(lineTxt));
    }

    // Parse table grid using vector lines
    if (tableYClustersDesc.length < 3) {
      warnings.push(`Page ${pageNum} (${roomNumber}): Table border lines not detected cleanly.`);
      continue;
    }

    const rowHeaderTopY = tableYClustersDesc[0];
    const rowHeaderBottomY = tableYClustersDesc[1];
    const branchHeaderBottomY = tableYClustersDesc[2];

    // Vertical lines spanning inside table Y range
    const tableVerts = verticals.filter(
      (v) => v.x1 >= tableXMin - 5 && v.x1 <= tableXMax + 5 && v.y2 >= tableYBottom - 5 && v.y1 <= tableYTop + 5
    );

    // Vertical lines that divide the top ROW-N header band
    const topBandVerts = tableVerts.filter(
      (v) => v.y2 >= rowHeaderTopY - 4 && v.y1 <= rowHeaderBottomY + 4
    );
    const rowBoundaryXs = clusterValues(
      [tableXMin, tableXMax, ...topBandVerts.map((v) => v.x1)],
      3.0
    ).sort((a, b) => a - b);

    // All sub-column vertical lines across the branch + desk bands
    const dataBandVerts = tableVerts.filter(
      (v) => v.y1 <= branchHeaderBottomY + 5 && v.y2 >= tableYBottom - 5
    );
    const colBoundaryXs = clusterValues(
      [tableXMin, tableXMax, ...dataBandVerts.map((v) => v.x1)],
      3.0
    ).sort((a, b) => a - b);

    // Identify ROW-1, ROW-2, ... groups from Band 0 ([rowHeaderBottomY, rowHeaderTopY])
    const rowHeaderItems = textItems.filter(
      (t) =>
        t.y >= rowHeaderBottomY - 2 &&
        t.y <= rowHeaderTopY + 2 &&
        t.x >= tableXMin - 5 &&
        t.x <= tableXMax + 5
    );

    const rowGroups: RowGroupSpan[] = [];
    for (let r = 0; r < rowBoundaryXs.length - 1; r++) {
      const xMin = rowBoundaryXs[r];
      const xMax = rowBoundaryXs[r + 1];
      if (xMax - xMin < 15) continue;
      const itemsInBox = rowHeaderItems.filter((t) => {
        const cx = t.x + t.width / 2;
        return cx >= xMin - 2 && cx <= xMax + 2;
      });
      const label = groupIntoTextLines(itemsInBox)
        .map((l) => l.text)
        .join(" ")
        .trim();
      if (label) {
        const idxMatch = label.match(/(\d+)/);
        rowGroups.push({
          rowLabel: label.replace(/\s+/g, ""),
          rowIndex: idxMatch ? Number(idxMatch[1]) : rowGroups.length + 1,
          xMin,
          xMax,
        });
      }
    }

    // Build cell text helper for any [xMin, xMax] x [yBottom, yTop]
    const getCellText = (xMin: number, xMax: number, yBottom: number, yTop: number): string => {
      const cellItems = textItems.filter((t) => {
        const cx = t.x + Math.min(t.width, 12) / 2;
        const cy = t.y + t.height * 0.35;
        return cx >= xMin - 1.5 && cx <= xMax + 1.5 && cy >= yBottom - 1.5 && cy <= yTop + 1.5;
      });
      const lines = groupIntoTextLines(cellItems, 3.0);
      return lines.map((l) => l.text).join(" ").replace(/\s+/g, " ").trim();
    };

    const deskRowBands = tableYClustersDesc.slice(2); // [yTop, yBottom] pairs: deskRowBands[d] -> deskRowBands[d+1]
    const numDeskRows = Math.max(0, deskRowBands.length - 1);

    // Map each sub-column [colBoundaryXs[c], colBoundaryXs[c+1]] to its parent ROW-k
    interface SubColDraft {
      xMin: number;
      xMax: number;
      rowGroup: RowGroupSpan;
      branch: string;
      cells: Array<{ deskNumber: number; parsed: NonNullable<ReturnType<typeof classifyCellText>> }>;
    }

    const rowSubColsMap = new Map<number, SubColDraft[]>();
    for (const rg of rowGroups) {
      rowSubColsMap.set(rg.rowIndex, []);
    }

    for (let c = 0; c < colBoundaryXs.length - 1; c++) {
      const xMin = colBoundaryXs[c];
      const xMax = colBoundaryXs[c + 1];
      if (xMax - xMin < 15) continue;

      const colCenter = (xMin + xMax) / 2;
      const parentRow = rowGroups.find((rg) => colCenter >= rg.xMin - 2 && colCenter <= rg.xMax + 2);
      if (!parentRow) continue;

      const rawBranch = getCellText(xMin, xMax, branchHeaderBottomY, rowHeaderBottomY);
      const branch = rawBranch.replace(/[-–]+$/g, "").trim();
      const cells: SubColDraft["cells"] = [];

      for (let d = 0; d < numDeskRows; d++) {
        const yTop = deskRowBands[d];
        const yBottom = deskRowBands[d + 1];
        const rawCell = getCellText(xMin, xMax, yBottom, yTop);
        const classified = classifyCellText(rawCell);
        if (classified) {
          cells.push({ deskNumber: d + 1, parsed: classified });
        }
      }

      // Skip blank spacer columns & completely empty unused columns
      if (!branch && cells.length === 0) continue;
      if (cells.length === 0) continue;

      rowSubColsMap.get(parentRow.rowIndex)?.push({
        xMin,
        xMax,
        rowGroup: parentRow,
        branch: branch || "General",
        cells,
      });
    }

    // Assign final subColumnIndex, gridColIndex, and create SeatEntry + RoomLayout
    const roomRows: RoomRowLayout[] = [];
    let globalGridColIndex = 0;
    let roomStudentCount = 0;

    for (const rg of rowGroups) {
      const activeCols = rowSubColsMap.get(rg.rowIndex) ?? [];
      if (activeCols.length === 0) continue;

      const subColsLayout: RoomRowLayout["subColumns"] = [];
      const totalSubCols = activeCols.length;

      activeCols.forEach((col, idx) => {
        const subColumnIndex = idx + 1;
        const columnPosition = formatColumnPosition(subColumnIndex, totalSubCols);
        const gridColIndex = globalGridColIndex++;
        const courseSummary = matchCourseForBranch(col.branch, courses);

        subColsLayout.push({
          subColumnIndex,
          branch: col.branch,
          columnPosition,
          gridColIndex,
          occupiedDesks: col.cells.map((c) => c.deskNumber),
        });

        for (const cell of col.cells) {
          roomStudentCount++;
          const seatId = `${examId}_p${pageNum}_r${rg.rowIndex}_c${subColumnIndex}_d${cell.deskNumber}`;
          seats.push({
            id: seatId,
            displayValue: cell.parsed.displayValue,
            enrollmentNumber: cell.parsed.enrollmentNumber,
            studentName: cell.parsed.studentName,
            isName: cell.parsed.isName,
            searchKey: cell.parsed.displayValue.toLowerCase(),
            examId,
            examTitle: effectiveExamTitle,
            roomNumber,
            pageNumber: pageNum,
            date,
            time,
            rowLabel: rg.rowLabel,
            rowIndex: rg.rowIndex,
            subColumnIndex,
            subColumnTotal: totalSubCols,
            columnPosition,
            branch: col.branch,
            deskNumber: cell.deskNumber,
            totalDesksInRow: numDeskRows,
            gridColIndex,
            courseSummary,
            courses,
          });
        }
      });

      roomRows.push({
        rowLabel: rg.rowLabel,
        rowIndex: rg.rowIndex,
        subColumns: subColsLayout,
      });
    }

    rooms.push({
      pageNumber: pageNum,
      examId,
      examTitle: effectiveExamTitle,
      roomNumber,
      date,
      time,
      courses,
      rows: roomRows,
      maxDesks: numDeskRows,
      studentCount: roomStudentCount,
    });
  }

  return {
    examId,
    examTitle: globalExamTitle || "Exam Seating Arrangement",
    uploadedAt,
    sourceFilename,
    totalPages: doc.numPages,
    totalStudents: seats.length,
    rooms,
    seats,
    warnings,
  };
}
