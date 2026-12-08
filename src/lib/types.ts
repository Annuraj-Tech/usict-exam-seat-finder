export interface CourseInfo {
  code: string;
  title: string;
  branchSection: string;
  raw: string;
}

export interface SeatEntry {
  id: string;
  displayValue: string;
  enrollmentNumber: string | null;
  studentName: string | null;
  isName: boolean;
  searchKey: string;
  examId: string;
  examTitle: string;
  roomNumber: string;
  pageNumber: number;
  date: string;
  time: string;
  rowLabel: string;
  rowIndex: number;
  subColumnIndex: number;
  subColumnTotal: number;
  columnPosition: string;
  branch: string;
  deskNumber: number;
  totalDesksInRow: number;
  gridColIndex: number;
  courseSummary: string;
  courses: CourseInfo[];
}

export interface RoomSubColumnLayout {
  subColumnIndex: number;
  branch: string;
  columnPosition: string;
  gridColIndex: number;
  occupiedDesks: number[];
}

export interface RoomRowLayout {
  rowLabel: string;
  rowIndex: number;
  subColumns: RoomSubColumnLayout[];
}

export interface RoomLayout {
  pageNumber: number;
  examId: string;
  examTitle: string;
  roomNumber: string;
  date: string;
  time: string;
  courses: CourseInfo[];
  rows: RoomRowLayout[];
  maxDesks: number;
  studentCount: number;
}

export interface ParsedSeatingData {
  examId: string;
  examTitle: string;
  uploadedAt: string;
  sourceFilename: string;
  totalPages: number;
  totalStudents: number;
  rooms: RoomLayout[];
  seats: SeatEntry[];
  warnings: string[];
}

export type ReleaseWindowMode = "30m" | "90m" | "always";

export interface AdjacentSeatInfo {
  side: "Left" | "Right";
  columnPosition: string;
  branch: string;
  enrollmentNumber: string | null;
  displayValue: string;
  vacant: boolean;
}

export interface UnlockedExamMatch {
  status: "unlocked";
  seat: SeatEntry;
  room: RoomLayout | null;
  adjacentSeats?: AdjacentSeatInfo[];
  startTimestampMs: number | null;
  endTimestampMs: number | null;
  unlockTimestampMs: number | null;
}

export interface LockedExamMatch {
  status: "locked";
  examId: string;
  examTitle: string;
  displayValue: string;
  isName: boolean;
  courseSummary: string;
  date: string;
  time: string;
  startTimestampMs: number;
  endTimestampMs: number;
  unlockTimestampMs: number;
  unlockBeforeMinutes: number;
}

export type StudentExamResult = UnlockedExamMatch | LockedExamMatch;

export type LookupStatus = "Unlocked" | "Pre-Exam Locked" | "Not Found";

export interface LookupLogEntry {
  id: string;
  dateKey: string;
  timestampMs: number;
  istTimeLabel: string;
  enrollmentNumber: string;
  roomNumber: string;
  courseSummary: string;
  status: LookupStatus;
}

export interface LookupAnalyticsReport {
  dailyBreakdown: Array<{
    dateKey: string;
    label: string;
    count: number;
  }>;
  topRoomsToday: Array<{ name: string; count: number }>;
  topCoursesToday: Array<{ name: string; count: number }>;
  recentLogs: LookupLogEntry[];
}

export interface PortalAvailability {
  disabled: boolean;
  message: string;
}

export interface ExamNotice {
  active: boolean;
  message: string;
  updatedAt: string | null;
}

export interface SeatingDatabaseState {
  updatedAt: string;
  datasets: Array<{
    examId: string;
    examTitle: string;
    date: string;
    time: string;
    uploadedAt: string;
    sourceFilename: string;
    totalPages: number;
    totalStudents: number;
  }>;
  rooms: RoomLayout[];
  seats: SeatEntry[];
}
