import fs from "node:fs";
import path from "node:path";
import { parseSeatingPdf } from "../src/lib/pdf-parser";

async function main() {
  const pdfPath = path.resolve(process.cwd(), "sample-seating.pdf");
  const buffer = fs.readFileSync(pdfPath);
  const parsed = await parseSeatingPdf(new Uint8Array(buffer), {
    sourceFilename: "sample-seating.pdf",
    examId: "sample-test",
  });

  console.log("=== SUMMARY ===");
  console.log("Exam Title:", parsed.examTitle);
  console.log("Total Pages:", parsed.totalPages);
  console.log("Total Rooms:", parsed.rooms.length);
  console.log("Total Students Parsed:", parsed.totalStudents);
  console.log("Warnings:", parsed.warnings);

  console.log("\n=== PER-PAGE ROOM COUNTS ===");
  for (const room of parsed.rooms) {
    const courseTotal = room.courses.reduce((acc, c) => {
      const m = c.raw.match(/[-–]\s*(\d+)\s*$/);
      return acc + (m ? Number(m[1]) : 0);
    }, 0);
    const matchFlag = courseTotal === room.studentCount ? "OK" : `DIFF(header=${courseTotal})`;
    console.log(
      `Page ${String(room.pageNumber).padStart(2)}: ${room.roomNumber.padEnd(18)} | students=${String(room.studentCount).padStart(2)} | ${matchFlag} | date=${room.date} | time=${room.time}`
    );
  }

  for (const pageNum of [1, 4, 6, 16, 19]) {
    const room = parsed.rooms.find((r) => r.pageNumber === pageNum);
    const pageSeats = parsed.seats.filter((s) => s.pageNumber === pageNum);
    console.log(`\n=== PAGE ${pageNum} (${room?.roomNumber}) DETAIL ===`);
    console.log("Courses:", room?.courses.map((c) => c.raw));
    console.log(
      "Rows:",
      room?.rows.map((r) => `${r.rowLabel}: [${r.subColumns.map((sc) => sc.branch).join(", ")}]`)
    );
    console.log("Sample seats (first 10):");
    for (const s of pageSeats.slice(0, 10)) {
      console.log(
        `  ${s.displayValue.padEnd(24)} | ${s.rowLabel} | ${s.columnPosition.padEnd(16)} | ${s.branch.padEnd(16)} | Desk #${s.deskNumber} | ${s.courseSummary}`
      );
    }
    if (pageNum === 4) {
      console.log("Name-based seats on Page 4:");
      for (const s of pageSeats.filter((x) => x.isName)) {
        console.log(
          `  NAME: "${s.studentName}" | ${s.rowLabel} | ${s.columnPosition} | ${s.branch} | Desk #${s.deskNumber}`
        );
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
