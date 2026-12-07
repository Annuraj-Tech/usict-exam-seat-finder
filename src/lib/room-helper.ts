function ordinalFloor(digit: number): string {
  if (digit === 0) return "Ground Floor";
  if (digit === 1) return "1st Floor";
  if (digit === 2) return "2nd Floor";
  if (digit === 3) return "3rd Floor";
  return `${digit}th Floor`;
}

/**
 * Parses a USICT room code into a human-friendly Block & Floor badge.
 * Examples:
 * - "Room No. E-316" -> "E-Block • 3rd Floor"
 * - "NBLT-302" -> "NBLT • 3rd Floor"
 * - "Room No. D-601" -> "D-Block • 6th Floor"
 * - "Room No. DTL-317" -> "DTL • 3rd Floor"
 */
export function getRoomLocationHint(roomNumber: string): string | null {
  if (!roomNumber) return null;
  const cleaned = roomNumber
    .replace(/^ROOM\s*NO\.?\s*/i, "")
    .trim()
    .toUpperCase();

  // Match prefix + separator + room digits (e.g. E-316, NBLT-302, DTL-317, A-101)
  const match = cleaned.match(/^([A-Z]{1,6})\s*[-–\s]?\s*(\d{3,4}[A-Z]?)$/);
  if (!match) return null;

  const prefix = match[1];
  const digits = match[2];
  const firstDigit = Number(digits[0]);
  if (!Number.isFinite(firstDigit)) return null;

  const blockLabel = prefix.length === 1 ? `${prefix}-Block` : prefix;
  return `${blockLabel} • ${ordinalFloor(firstDigit)}`;
}
