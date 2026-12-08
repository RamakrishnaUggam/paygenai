# PayGen AI — Intelligent Receipt & Financial Management System

PayGen AI is an enterprise full-stack financial receipt, AI OCR bill intake, adaptive ReportLab PDF designer, reconciliation analytics, and Gmail SMTP audit platform built with the **Corporate AI (AI SAMRAT)** design system.

## Architecture & The 3 Golden Rules

1. **Python Validates All Math:** Google Gemini extracts raw fields or recommends design layouts, but Python (`app/services/math_validator.py`) independently recalculates every line item, subtotal, tax, discount, and grand total using `Decimal` arithmetic and flags discrepancies before saving.
2. **Strict Separation of Financial Records:** Unified `transactions` schema strictly separates `INCOME` (Money Received / Customer Receipts) and `EXPENSE` (Money Spent / Uploaded Bills).
3. **Verified PDF & Email Trigger:** ReportLab PDFs and automated Gmail SMTP emails are ONLY generated and sent for transactions with verified `SUCCESS` status.

## Technology Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS (`#091E53`, `#174EA6`, `#2476D2`, `#00C2E8`, `#F5F8FC`, `#FFFFFF`, `#D5DFEA`), Recharts, Lucide Icons
- **Backend:** Python 3.11+, FastAPI, SQLAlchemy 2.0, Pydantic v2, ReportLab, `smtplib` (Gmail STARTTLS port 587)
- **Database:** PostgreSQL-compatible SQLAlchemy schema (automatically defaults to local SQLite `backend/paygen.db` when `DATABASE_URL` is unset)
- **AI Engine:** Official `google-genai` SDK using `gemini-4-hydrogen` (upgraded from legacy `gemini-2.5-flash`) with strict JSON Schema structured outputs for Vision OCR (PNG, JPG, WEBP, PDF) and category-aware receipt layout design

---

## Setup & Configuration

### 1. Backend Environment (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and configure your real credentials:

```env
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-4-hydrogen

# Optional PostgreSQL URL; leave blank to use local SQLite paygen.db
DATABASE_URL=

# Gmail SMTP (Use a 16-character Google App Password)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_16_char_gmail_app_password
SMTP_FROM=PayGen AI <your_email@gmail.com>
```

### 2. Install & Run Backend (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8000
```

Backend API & Swagger docs:
- Health Check: `http://127.0.0.1:8000/api/health`
- Interactive Docs: `http://127.0.0.1:8000/docs`

### 3. Install & Run Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Frontend UI: `http://localhost:5173`

### 4. Run Automated Tests

```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
```
