# LearnFlow AR — AI Study Studio

**LearnFlow AR** is an AI-powered study platform built for **Hack2Skill Prompt Wars** by **Mr. Sanket Bhende** (`@mrsankya`). It transforms multi-format educational content—**YouTube video links**, **documents (PDF, PPT/PPTX, DOCX, TXT, MD, CSV)**, and **pasted study notes**—into structured, easy-to-understand study guides, active-recall flashcards, MCQ quizzes with explanations, and an interactive AI chat grounded strictly in your material, alongside an interactive 3D/AR STEM textbook explorer.

---

## Key Features

### Core AI Study Studio (Prompt Wars Transformer)
- **Multi-Source Ingestion**:
  - **YouTube Video Links**: Extracts video metadata (oEmbed) and captions/transcripts with SSRF-safe host validation and fallback context.
  - **Document Upload (`PDF`, `PPT`, `PPTX`, `DOCX`, `TXT`, `MD`, `CSV`)**: Extracts selectable text, PowerPoint slides + speaker notes, and automatically routes image-only/scanned PDFs to Gemini multimodal vision.
  - **Pasted Study Content**: Supports lecture notes, articles, or textbook excerpts with built-in sample content.
- **Structured Easy-to-Understand Notes**: Generates an executive overview, key takeaways, concept breakdowns with analogies/examples, glossary, formulas/core rules, 2-minute quick revision cheat sheet, Markdown copy, voice narration (TTS), and CSP-safe printable PDF export.
- **AI Revision Flashcards**: 3D flip active-recall deck with spaced-repetition mastery tracking, memory tricks, single/grid views, keyboard flipping, TTS audio narration, and sync to the main Revision Cards deck.
- **Interactive MCQ Quizzes**: Timed interactive quiz mode and "Show All Answers & Explanations" mode with live accuracy tracking, explanations, and score history.
- **Material-Grounded AI Study Chat**: Answers doubts strictly from your uploaded documents, YouTube transcripts, or pasted notes with suggested follow-up prompts and voice dictation (STT).

### Interactive 3D/AR & STEM Workspace
- **Interactive 3D Viewer & WebXR AR Mode**: Real-world camera AR overlay, Exploded View assembly slider, X-Ray wireframe mode, keyboard-accessible interactive hotspots, and PNG snapshot download.
- **NCERT Digital Bookshelf & 2D Reader**: Class 11 & 12 Biology, Physics, Chemistry, and Mathematics chapter library with custom chapter/topic management and PDF summary export.
- **Gamification & Admin Console**: XP points, leveling, badges, leaderboard, task planner with Pomodoro study timer, and server-authenticated Admin Console.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, Lucide Icons |
| **Backend** | Node.js 22, Express 4, TypeScript (`tsx` in dev, `esbuild` bundle in prod), Multer |
| **AI Engine** | Google Gemini API (`@google/genai`, `gemini-2.5-flash` / `gemini-2.0-flash`) + offline content-aware parser fallback |
| **Document Parsers** | `pdf-parse`, `mammoth` (DOCX), `adm-zip` (PPTX XML + speaker notes) |
| **Database** | MongoDB Atlas via Mongoose (`sanitizeFilter` enabled) with automatic local/in-memory fallback |
| **Security** | Helmet (strict CSP without `'unsafe-inline'` scripts, HSTS, `Permissions-Policy`), scoped CORS, express-rate-limit, HMAC-SHA256 admin tokens with revocation, magic-byte & ZIP-bomb validation |
| **Testing & QA** | Vitest 5, Testing Library (React + jest-dom + jsdom), Supertest, V8 coverage, GitHub Actions CI |
| **Deployment** | Multi-stage non-root Docker (`dist/` frontend + isolated `dist-server/server.cjs` backend), Google Cloud Run, Cloudflare Pages |

---

## Getting Started

### Prerequisites
- **Node.js 22+** and **npm 10+**
- Optional: **Google Gemini API Key** ([Google AI Studio](https://aistudio.google.com/apikey)) — the app also runs completely offline via its local content-aware parser when unset.
- Optional: **MongoDB Atlas URI** — falls back gracefully to in-memory / `localStorage` mode when unset.

### 1. Install Dependencies
```bash
npm ci
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your values:
```bash
cp .env.example .env
```

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Recommended | Google Gemini API key for live AI study kit generation and chat |
| `MONGODB_URI` | Optional | MongoDB Atlas connection string |
| `ADMIN_PIN` | For Admin Console | Server-side Admin PIN (minimum 8 chars in production) |
| `ADMIN_SESSION_SECRET` | Recommended in Prod | 64-char random hex secret for signing admin HMAC tokens |
| `APP_URL` | For Production | Public origin URL added to the CORS allowlist |
| `PORT` | Optional | Listen port (default `3000` locally, `8080` in Docker/Cloud Run) |
| `TRUST_PROXY` | Optional | Reverse-proxy hop count (default `1` for Cloud Run) |

### 3. Run Locally
```bash
npm run dev
```
Open `http://localhost:3000` (or launch via `start.bat` on Windows).

---

## Testing, Security & Build Commands

```bash
# TypeScript type-check (with unused symbol enforcement)
npm run lint

# Run full unit, API, component, accessibility, and OWASP security test suite
npm test

# Run tests with V8 code coverage report
npm run test:coverage

# Run dedicated OWASP penetration & security verification suite
npm run security:test

# Build production frontend (dist/) and isolated backend (dist-server/server.cjs)
npm run build

# Start production server
npm start
```

---

## Core API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Service health check (Gemini & MongoDB connectivity) |
| `POST` | `/api/study/extract-youtube` | Extracts YouTube video metadata and captions/transcript |
| `POST` | `/api/study/extract-document` | Parses uploaded PDF, PPT, PPTX, DOCX, TXT, MD, or CSV files |
| `POST` | `/api/study/generate` | Generates structured notes, flashcards, MCQ quiz, and suggested chat questions |
| `POST` | `/api/study/chat` | Material-grounded AI study Q&A strictly scoped to the provided study kit |
| `POST` | `/api/flashcards/generate` | Generates standalone active-recall revision flashcards |
| `POST` | `/api/quiz/generate` | Generates standalone conceptual MCQ quizzes |
| `POST` | `/api/tutor/chat` | Interactive NCERT STEM AI Tutor chat |
| `POST` | `/api/scan/analyze` | Analyzes textbook photos/PDFs into a structured study workspace & 3D nodes |
| `POST` | `/api/planner/generate` | Generates chapter-specific CBSE study plans |
| `POST` | `/api/admin/verify` | Verifies server-side `ADMIN_PIN` (rate-limited, timing-safe) and issues HMAC token |
| `GET` / `POST` | `/api/admin/session`, `/api/admin/logout` | Validates or revokes active admin session tokens |

---

## Deploy to Google Cloud Run

The repository includes a hardened multi-stage [Dockerfile](Dockerfile) (`node:22.14-slim`, non-root `USER node`, `HEALTHCHECK`, isolated `dist-server/server.cjs`):

```bash
gcloud run deploy learnflow-ar \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --port 8080 \
  --set-env-vars "NODE_ENV=production,GEMINI_API_KEY=YOUR_KEY,ADMIN_PIN=YOUR_STRONG_PIN,ADMIN_SESSION_SECRET=YOUR_64_HEX_SECRET"
```

Or use the built-in npm script after configuring `gcloud`:
```bash
npm run deploy:gcp
```

---

## Security & Accessibility Highlights
- **OWASP Hardening**: Strict CSP (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`), HSTS, `Permissions-Policy`, timing-safe HMAC comparisons, brute-force rate limiting, prototype-pollution filtering, NoSQL `sanitizeFilter`, magic-byte file verification, unified DOCX/PPTX ZIP-bomb protection, SSRF redirect blocking, and zero backend files exposed under `dist/`.
- **WCAG 2.1 AA Accessibility**: Skip-to-content links, semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`), strict heading hierarchy, full keyboard navigation (tabs, modals with Escape & focus management, flashcards, 3D hotspots, interactive SVG diagrams), `aria-live` status regions, `role="progressbar"` meters, high-contrast `:focus-visible` rings, and `prefers-reduced-motion` support.

---

## Screenshots

### Landing Page
![Landing](screenshots/landingpage.jpeg)

### Dashboard
![Dashboard](screenshots/dashboard.jpeg)

### 3D Learning Interface
![3D Learning](screenshots/interface.jpeg)

---

## Author & License

**Mr. Sanket Bhende** ([@mrsankya](https://github.com/mrsankya)) — Built for **Hack2Skill Prompt Wars**.  
Licensed under the **MIT License**.
