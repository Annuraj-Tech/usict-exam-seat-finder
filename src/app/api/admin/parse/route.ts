import { NextRequest, NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/auth";
import { parseSeatingPdf } from "@/lib/pdf-parser";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const authed = await isAdminAuthenticated();
  if (!authed) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Please select a PDF file to upload." },
        { status: 400 }
      );
    }

    if (
      file.type &&
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      return NextResponse.json(
        { error: "Only PDF files (.pdf) are supported." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const parsed = await parseSeatingPdf(new Uint8Array(arrayBuffer), {
      sourceFilename: file.name || "seating-plan.pdf",
    });

    if (parsed.totalStudents === 0) {
      return NextResponse.json(
        {
          error:
            "No seating entries could be extracted from this PDF. Check that it is a text-based PDF (not a scanned image).",
          warnings: parsed.warnings,
        },
        { status: 422 }
      );
    }

    return NextResponse.json({ parsed });
  } catch (err) {
    console.error("PDF parse error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to parse seating PDF.",
      },
      { status: 500 }
    );
  }
}
