# Exam Seat Finder

A mobile-first web application for finding exact exam rooms, rows, branches, and desk numbers from multi-page university seating arrangement PDFs. Designed for **Vercel** serverless deployment so coordinators can upload seating PDFs straight from their smartphone and students can scan a QR code on a notice board to locate their exact seat.

## Features

- **Pure Node.js PDF Parser (`pdfjs-dist`)**: Extracts page-level metadata (Exam Title, Room Number, Date, Time, Course/Subject codes) and parses multi-column seating grid tables using PDF vector border coordinates + X/Y text bounding boxes.
  - Handles blank spacer columns, mixed branch sub-columns (`B.TECH-CSE`, `B.TECH-IT`, `MCA`, `M.TECH`, etc.), top/bottom-aligned cell text, and multi-line student names.
  - Zero Python or native binary dependencies — runs cleanly inside Vercel Node.js Serverless Functions.
- **Persistent Vercel Storage**:
  - **Supabase (PostgreSQL)** via `DATABASE_URL` (auto-creates tables & indexes on first write).
  - **Upstash Redis** via `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`.
  - **Local Development Fallback**: Automatically uses `.data/seating-db.json` only during `npm run dev` when no cloud database env vars are set.
- **Public Student Lookup (`/`)**:
  - Fast, thumb-friendly mobile UI for smartphone mobile data.
  - Search by **Enrollment Number** or **Student Name** (case-insensitive, exact + partial fallback).
  - Displays Room Number, Date & Time, Subject/Course & Branch, Exact Desk Location (`ROW-2 • Left Column • Desk #4 from front`), and a visual **Classroom Mini-Map** highlighting the student's desk in green.
- **Mobile Admin Dashboard (`/admin`)**:
  - Protected by `ADMIN_PASSWORD` environment variable.
  - Select and upload `.pdf` files directly from a smartphone's Downloads or WhatsApp folder.
  - Live parsing preview (rooms found, total seats, sample rows) before publishing.
  - Supports **Publish Live (Replace All)**, **Add Shift / Exam**, and **Clear All Data**.
  - Built-in **QR Code Generator** with one-tap **Download Notice Board QR Poster (PNG)**.

---

## Local Development

### 1. Install dependencies

```bash
npm install
```

### 2. Configure local environment variables (optional for dev)

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Set a password in `.env.local`:

```env
ADMIN_PASSWORD=your-secret-password
```

> If `ADMIN_PASSWORD` is omitted in local development (`npm run dev`), the dev fallback password is `admin123`. In production on Vercel, `ADMIN_PASSWORD` **must** be set.

### 3. Test the PDF parser directly on `sample-seating.pdf`

```bash
npm run test:parser
```

### 4. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the student lookup page and [http://localhost:3000/admin](http://localhost:3000/admin) for the coordinator dashboard.

---

## Deploying to Vercel (GitHub + Supabase / Upstash)

### Step 1: Push this repository to GitHub

```bash
git init
git add .
git commit -m "Initial Exam Seat Finder app"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

### Step 2: Create a Persistent Database (Choose One)

#### Option A: Supabase (PostgreSQL) — Recommended
1. Go to [https://supabase.com](https://supabase.com) and create a free project.
2. Open **Project Settings -> Database** (or click **Connect** at the top of the dashboard).
3. Copy the **Transaction Pooler** (or Session Pooler) PostgreSQL connection string:
   ```text
   postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres
   ```
4. No manual SQL migration is required — the app automatically creates `seating_datasets`, `seating_rooms`, and `seating_seats` tables on first use.

#### Option B: Upstash Redis
1. Go to [https://console.upstash.com](https://console.upstash.com) and create a free Redis database.
2. Copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.

### Step 3: Deploy on Vercel

1. Go to [https://vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. Under **Environment Variables**, add:
   - `ADMIN_PASSWORD` = a strong password you will enter on `/admin`
   - Either `DATABASE_URL` (from Supabase) **OR** both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (from Upstash).
3. Click **Deploy**.

### Step 4: Publish Seating & Print Notice Board QR

1. Open `https://<your-app>.vercel.app/admin` on your smartphone browser.
2. Sign in with `ADMIN_PASSWORD`.
3. Tap **Select PDF File** and choose your seating arrangement PDF from Downloads or WhatsApp Documents.
4. Review the **Live Parsing Preview** (rooms, student counts, sample rows) and tap **Publish Live (Replace All)**.
5. Tap **Download Notice Board QR Poster (PNG)** to save a print-ready poster for your college notice boards.
