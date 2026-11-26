# AidLedger

**Project Status:** Initial setup and configuration

AidLedger is a humanitarian aid distribution management application built using Next.js, React, TypeScript, and Supabase.

This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## About the Project

AidLedger helps NGOs manage humanitarian aid distribution through beneficiary registration, duplicate detection, distribution round management, QR-code pickup verification, and reporting.

The system supports two primary user roles:

- **NGO Coordinators:** Manage distribution rounds, review possible duplicates, and access reports.
- **NGO Volunteers:** Register beneficiaries and verify aid pickups.

### MVP Features

| ID | Feature | Description |
|---|---|---|
| R1 | Beneficiary Registration | Register beneficiaries and validate required information |
| R2 | Duplicate Detection | Identify and review possible duplicate beneficiary records |
| R3 | Distribution Round Management | Create distribution rounds and assign beneficiaries |
| R4 | QR Pickup Verification | Verify aid collection and prevent repeated pickups |
| R5 | Distribution Reporting | Generate reports about distribution activities |

These features are planned and have not yet been implemented.

## Technology Stack

| Category | Technology |
|---|---|
| Frontend | Next.js 16, React, TypeScript |
| Styling | Tailwind CSS |
| Backend | Supabase Edge Functions |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Database Client | Supabase JavaScript Client |
| Unit Testing | Vitest, React Testing Library |
| End-to-End Testing | Playwright (planned, setup postponed) |
| Code Quality | ESLint, Prettier |
| Deployment | Vercel (planned) |
| CI/CD | GitHub Actions (planned) |
| Version Control | Git and GitHub |
| Project Management | Jira |

The project was initialized using Node.js 24.13.0 and Next.js 16.4.6.

## Getting Started

### Prerequisites

Before running AidLedger locally, install:

- Node.js 24
- npm
- Git
- Visual Studio Code (recommended)

### 1. Clone the Repository

```bash
git clone https://github.com/rawanb8/techtalks-aid-ledger.git
cd techtalks-aid-ledger
```

Replace `<REPOSITORY-CLONE-URL>` with the private GitHub repository's clone URL.

### 2. Install Dependencies

```bash
npm ci
```

This installs the dependencies defined in `package-lock.json`.

### 3. Configure Environment Variables

Copy `.env.example` to `.env.local`.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env.local
```

**macOS/Linux:**

```bash
cp .env.example .env.local
```

The `.env.example` file should contain:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
```

When the team's Supabase development project is configured, add its URL and public client key to `.env.local`.

**Important:** Never commit `.env.local`, service-role keys, database passwords, or other secrets.

### 4. Run the Development Server

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

The AidLedger team uses **npm** as its standard package manager. Teammates should use npm to remain consistent with `package-lock.json`.

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `src/app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a font family for Vercel.

### 5. Verify the Setup

```bash
npm run build
npm run lint
npm run typecheck
npm run test
```

These commands require the corresponding scripts and testing configuration to be present.

## Authentication and protected routes

`/login` is public. Next.js Proxy requires a verified Supabase user for
`/dashboard`, `/beneficiaries`, `/duplicates`, `/distributions`, `/verify`, and
`/reports` and their subroutes, including `/beneficiaries/register`. Staff pages
using the dashboard shell provide logout in the user menu.

The shared browser client and request-scoped server client use `@supabase/ssr`
with the same cookies and existing public Supabase configuration. Next.js Proxy
verifies the user with `auth.getUser()` and propagates refreshed or cleared cookies
to the browser. Users with sessions from the earlier browser local storage setup
sign in once to start a cookie-backed session. [Supabase SSR guidance](https://supabase.com/docs/guides/auth/server-side/creating-a-client?framework=nextjs)

The dashboard layout and page guards verify `auth.getUser()` and read the matching
`public.users` profile using the staff member's cookie-backed Supabase client.
Only `coordinator` and `volunteer` profiles are accepted; missing, invalid, or
unreadable profiles redirect to the public `/login` page without granting access.
The shell displays the profile's `full_name`, verified role, and Auth email.

Every protected page calls the shared `requireRouteAccess` server helper before
rendering. Permissions come from the existing navigation config: volunteers can
access the dashboard, beneficiaries (including registration), and verification;
coordinator-only pages redirect volunteers to `/dashboard`. Registration shares
the dashboard shell at the unchanged `/beneficiaries/register` URL. Login has no
role selector; staff permissions come only from the database profile.

When adding protected data access or mutations, call the server authorization
helper at the point of access as well. These page guards complement the existing
Supabase RLS and Edge Function checks.

## Available Commands

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Create a production build |
| `npm run start` | Start the production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Check TypeScript |
| `npm run test` | Run Vitest tests |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run format` | Format code using Prettier |
| `npm run format:check` | Check code formatting |

### Playwright

Playwright is planned for end-to-end testing, but browser installation has been postponed.

When the team is ready, install the browser using:

```bash
npx playwright install chromium
```

For the registration browser tests, set `PLAYWRIGHT_STAFF_EMAIL` and
`PLAYWRIGHT_STAFF_PASSWORD` in the shell for a staff account in the configured
development project, then run `npx playwright test beneficiary-registration`.

## Project Folder Structure

The following structure represents the planned AidLedger architecture.

**Note:** Some directories are currently empty and may not appear on GitHub until files such as `.gitkeep` are added and committed. Some configuration and test files may also still be pending.

```text
techtalks-aid-ledger/
│
├── public/                         # Public static assets
│
├── src/
│   ├── app/                        # Next.js App Router
│   │   ├── layout.tsx              # Root layout
│   │   ├── page.tsx                # Homepage
│   │   └── globals.css             # Global styles
│   │
│   ├── components/
│   │   ├── ui/                     # Reusable UI components
│   │   └── layout/                 # Navbar, sidebar, layouts
│   │
│   ├── features/
│   │   ├── auth/                   # Authentication
│   │   ├── beneficiaries/          # R1: Beneficiary registration
│   │   ├── duplicates/             # R2: Duplicate detection
│   │   ├── distributions/          # R3: Distribution rounds
│   │   ├── pickups/                # R4: QR pickup verification
│   │   └── reports/                # R5: Reporting
│   │
│   ├── lib/
│   │   └── supabase/               # Supabase client configuration
│   │
│   ├── hooks/                      # Shared React hooks
│   └── types/                      # Shared TypeScript types
│
├── supabase/
│   ├── functions/                   # Supabase Edge Functions
        ├── deno.json  
        └── register-beneficiary/
            └── index.ts              
│   ├── migrations/                 # SQL database migrations
│   └── tests/                      # Backend/database tests
│
├── tests/
│   ├── unit/                       # Vitest unit tests
│   │   └── example.test.ts
│   ├── e2e/                        # Playwright tests
│   │   └── home.spec.ts
│   └── setup.ts                    # Test setup
│
├── docs/                           # Project documentation
│
├── .github/
│   └── workflows/                  # GitHub Actions (planned)
│
├── .env.example                    # Environment variable template
├── .env.local                      # Local environment (not committed)
├── .gitignore
├── .prettierignore
├── .prettierrc.json
├── eslint.config.mjs
├── next.config.ts
├── vitest.config.ts
├── playwright.config.ts            # If created
├── package.json
├── package-lock.json
├── tsconfig.json
└── README.md
```
### Supabase Edge Functions — Local Development

AidLedger uses Supabase Edge Functions, written in TypeScript and executed using Deno, for protected backend operations.

**Prerequisites**
- Install Deno 2.x.
- Install the official Deno VS Code extension.
- Enable Deno support for `supabase/functions` in `.vscode/settings.json`.

**Project structure**

```text
supabase/
├── functions/
│   ├── deno.json
│   └── register-beneficiary/
│       └── index.ts
└── migrations/
```

**Type checking and linting**

From the project root:

```bash
deno check supabase/functions/register-beneficiary/index.ts
deno lint supabase/functions/register-beneficiary/index.ts
```

**Configuration**

Edge Functions use Supabase-provided environment variables such as `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

Never commit secret keys or expose service-role credentials to frontend code.

**Implementation status**

The `register-beneficiary` Edge Function is under development. Its authentication, role authorization, database integration, duplicate detection, and API responses must be tested before it is considered complete.

### Folder Responsibilities

- **`src/app/`** — Next.js pages, routes, and layouts.
- **`src/components/`** — Shared UI components.
- **`src/features/`** — Feature-specific code organized by MVP requirement.
- **`src/lib/supabase/`** — Supabase client configuration and shared utilities.
- **`src/hooks/`** — Shared React hooks.
- **`src/types/`** — Shared TypeScript types and interfaces.
- **`supabase/functions/`** — Server-side business operations.
- **`supabase/migrations/`** — Database schema migrations.
- **`supabase/tests/`** — Backend and database tests.
- **`tests/unit/`** — Unit and React component tests.
- **`tests/e2e/`** — End-to-end browser tests.
- **`docs/`** — Supporting project documentation.
- **`.github/workflows/`** — Automated CI/CD workflows.

## Database Design

The technical design defines seven planned database tables:

1. `users`
2. `beneficiaries`
3. `duplicate_reviews`
4. `distribution_rounds`
5. `round_beneficiaries`
6. `round_items`
7. `pickups`

Database migrations and access policies will be implemented during backend development.

## GitHub Collaboration Workflow

AidLedger uses a private GitHub repository.

Each team member should follow this workflow:

1. Pull the latest changes from `main`.
2. Create a branch for the assigned Jira task.
3. Work within the appropriate feature or shared folder.
4. Run applicable tests and code-quality checks.
5. Commit changes with a descriptive message.
6. Push the branch to GitHub.
7. Open a pull request.
8. Request teammate review before merging.

### Branch Naming Examples

```text
chore/project-architecture
feature/beneficiary-registration
feature/duplicate-detection
feature/distribution-rounds
feature/qr-pickup
feature/reporting
```

## Current Project Progress

### Initial Setup

- [x] Create private GitHub repository
- [x] Initialize Next.js, React, and TypeScript
- [x] Install Supabase JavaScript client
- [x] Install QR-code dependencies
- [x] Install Vitest and React Testing Library
- [x] Verify Next.js production build
- [x] Confirm Vitest tests pass
- [x] Confirm Prettier installation and formatting checks
- [ ] Configure Supabase development project
- [ ] Configure GitHub Actions
- [ ] Complete Playwright browser installation
- [ ] Implement MVP features R1–R5

Update this checklist as the team completes and verifies tasks.

## Project Documentation

The team maintains the following documents:

- **PRD (Product Requirements Document):** Product goals, scope, user journeys, requirements, and acceptance criteria.
- **TDD (Technical Design Document):** Architecture, database design, API design, security, testing, and deployment.
- **Jira:** Sprint planning, task assignments, and progress tracking.

Feature implementation must follow the reviewed requirements and the internship's required documentation approval process.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) — Learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) — An interactive Next.js tutorial.

You can check out the [Next.js GitHub repository](https://github.com/vercel/next.js) — your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out the [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

**AidLedger deployment status:** Vercel deployment is planned but has not yet been configured.
