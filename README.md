# DICT Horizon (DICT 远见视界)

> **From public signals to DICT project decisions.**  
> An enterprise DICT opportunity intelligence, project lifecycle tracking, and AI-assisted decision support platform.

## Overview

**DICT Horizon (DICT 远见视界)** monitors public procurement notices, policy releases, and industry news, transforms raw public signals into structured opportunity intelligence, and supports end-to-end project management, bid-share analytics, AI-assisted proposal/approval drafting, and compliance auditing.

All AI-generated outputs are clearly labeled as **AI-assisted drafts** with source citations, human review workflows, and full audit trails.

## Tech Stack

- **Frontend**: Next.js (App Router, TypeScript, Tailwind CSS) + **shadcn/ui**
- **Backend**: FastAPI (Python 3.11+, SQLAlchemy 2.0, Pydantic v2, PyJWT)
- **Database**: MySQL 5.7+ (`InnoDB` + `utf8mb4`, no Docker required)
- **LLM Adapter Layer**: Built-in **Demo Mode** by default, with an OpenAI-compatible adapter ready to switch to self-hosted open-source models such as `llama.cpp` (`llama-server`) via `LLM_PROVIDER=llama_cpp`
- **Browser Extension**: Manifest V3 companion extension (`extension/`) for passive data synchronization

## Core Capabilities

- **Workbench & Analytics**: Executive KPI dashboard, monthly/quarterly/annual revenue rollups, bid-share scoring (won / lost / ignored), high-potential account detection, and natural-language analytics criteria parsing.
- **Customer Management (1+3+N)**: Enterprise account directory with composite priority scoring, 1+3+N key stakeholder mapping, follow-up logs, star-pinning (`Focus Follow-up`), and visit cadence guidelines.
- **Project Management**: Full project table & detail view with weekly progress updates, bid outcomes, health indicators, related industry signals, and similar tender matching.
- **Opportunity Exploration (Plugin-Driven)**:
  - **Tender & Intention Radar**: Automated daily collection and detail parsing of public procurement notices with automatic matching against internal projects.
  - **Industry News & Signals**: Public news ingestion with entity extraction, opportunity clues, and DICT solution recommendations.
  - **Pluggable Collector Framework**: Drop-in Python collector plugins under `backend/app/plugins/collectors/` with auto-discovery, schema-driven configuration UI, and scheduled runs.
- **AI-Assisted Drafting & Compliance**:
  - Multi-dimensional opportunity feasibility assessment, proposal drafting, approval document drafting, knowledge & template library.
  - Sensitive-word compliance checks, full audit logs, and source traceability.
- **Security, RBAC & Account Risk Control**:
  - 6-role RBAC (`sys_admin`, `account_manager`, `solution_manager`, `level4_manager`, `level3_manager`, `system_bot`) with strict organizational data isolation.
  - Multi-factor authentication options: SMS OTP, WebAuthn Passkey, WeChat QR, Password, and one-time Activation Code with account binding management.
  - WASM Proof-of-Work human verification shield on login and configurable account risk-scoring engine.

## Default Roles & Seed Accounts

On first startup, the backend idempotently seeds the 6 standard RBAC roles, default root organization, default scoring policy, baseline compliance rules, and two core system accounts:

| Role | Default Username | Default Password | Scope |
| :--- | :--- | :--- | :--- |
| **System Admin** | `admin` | `Horizon@2026` | Full platform administration (users, roles, plugins, risk control, audit) |
| **System Engine** | `system_bot` | `Horizon@2026` | Automated scheduled collectors and nightly AI audit jobs |

Additional accounts (`account_manager`, `solution_manager`, `level4_manager`, `level3_manager`) can be created in **User Management** (`/users`) with password or one-time activation code onboarding.

> **Security Note**: Change the default `admin` password and `JWT_SECRET_KEY` immediately before deploying to production.

## Quick Start (Local Development)

### 1. Initialize MySQL 5.7+

Create the database and apply the schema and migration scripts in `sql/` in order:

```powershell
# Base schema
Get-Content -Raw -Encoding UTF8 sql\init_mysql57.sql | mysql --default-character-set=utf8mb4 -u root -p

# Incremental migrations (v2 through v8)
Get-ChildItem sql\migrate_v*.sql | Sort-Object Name | ForEach-Object {
    Get-Content -Raw -Encoding UTF8 $_.FullName | mysql --default-character-set=utf8mb4 -u root -p dict_horizon
}
```

### 2. Configure & Start Backend (FastAPI)

```powershell
cd backend
Copy-Item .env.example .env
# Edit .env to configure DATABASE_URL and JWT_SECRET_KEY

python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

Interactive API docs will be available at `http://localhost:8000/docs`.

### 3. Start Frontend (Next.js + shadcn/ui)

```powershell
cd frontend
npm install --legacy-peer-deps
npm run dev
```

Open `http://localhost:3000` in your browser.

## Production Packaging

Build a self-contained, extract-and-run production release bundle (compiled Next.js standalone frontend, clean FastAPI backend, SQL migrations, browser extension, Nginx reverse proxy template, and Linux/Windows startup scripts):

**Windows (PowerShell):**
```powershell
powershell -ExecutionPolicy Bypass -File scripts\pack_release.ps1 -Domain "https://your-domain.example.com"
```

**Linux / macOS (Bash):**
```bash
chmod +x scripts/pack_release.sh
./scripts/pack_release.sh --domain "https://your-domain.example.com"
```

The release archives (`dict-horizon-release.zip` and `dict-horizon-release.tar.gz`) are generated under `dist/`. Extract on your server and follow the included `DEPLOY.md` (`./setup_server.sh` → configure `backend/.env` → `./start_all.sh`).

## Repository Structure

```text
dict-horizon/
├── backend/          # FastAPI application, SQLAlchemy models, services, collector plugins
├── frontend/         # Next.js App Router + shadcn/ui web application
├── extension/        # Chrome/Edge Manifest V3 data synchronization helper
├── sql/              # MySQL 5.7+ base schema and incremental migrations
├── scripts/          # Release packaging scripts
└── docs/             # Architecture, data model, RBAC, LLM spec, and collector plugin spec
```

## License

This project is provided for internal enterprise evaluation and development. Ensure all configured public data collectors comply with applicable laws, website terms of service, and `robots.txt` policies.
