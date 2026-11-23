# AidLedger Design System

Owner: Yasmine (S1-03). Read this before adding UI.

The app shell follows the **team prototype** (left sidebar with Operations and
Quick actions, top bar with breadcrumb, search, notifications and user menu,
uppercase label + serif page titles). On top of it sit a few signature touches:
handwritten labels with scribble underlines, highlighter marks on key words and
figures, curved photo frames, a hand-placed sticker, and notched cards.
Pills are for actions only, never decoration.

## 1. Palette: "06. Sand & Teal"

| Role  | Base      | Share | Used for                                                       |
| ----- | --------- | ----- | -------------------------------------------------------------- |
| Sand  | `#FAF5EB` | 60%   | Page canvas, sidebar, cards                                    |
| Teal  | `#285B60` | 30%   | Logo, active nav, hero card, headings, primary buttons         |
| Coral | `#F2755C` | 10%   | Sticker, highlight marks, one card, the one key action, badges |

Neutral values (`ink #17373a`, `surface #fcf7f1`, `line #eadfd5`,
`primary-soft #e5f1ee`) match the prototype and the registration page (S1-04).
Every text/background pair meets WCAG AA (4.5:1) in light and dark.

## 2. How colors work

`src/styles/tokens.css` has two layers:

1. **Primitives** (`--sand-100`, `--teal-600`, `--coral-400`...): raw ramps. Never used in components.
2. **Semantic tokens** (`--canvas`, `--ink`, `--primary`...): what components use.

`app/globals.css` maps the semantic tokens to Tailwind and **removes Tailwind's
default palette**, so `bg-white` or `text-gray-500` don't exist.

| Need                  | Class                                                           |
| --------------------- | --------------------------------------------------------------- |
| Page background       | `bg-canvas`                                                     |
| Sidebar, quiet panels | `bg-surface`, `bg-surface-muted`                                |
| Card                  | `<Card>` (or `bg-surface-raised border-line shadow-card`)       |
| Teal block (hero)     | `bg-inverse` with `text-on-inverse` / `text-on-inverse-muted`   |
| Text                  | `text-ink` / `text-ink-muted` / `text-ink-subtle`               |
| Borders               | `border-line`, `border-line-strong`                             |
| Primary action        | `bg-primary text-on-primary` (or `<Button>`)                    |
| Accent                | `bg-accent text-on-accent`, `bg-accent-soft text-accent-strong` |
| Status                | `bg-{success,warning,danger,info}-soft text-{...}-strong`       |

Rules: no hex values in components (add a token instead); on a `-soft`
background use the matching `-strong` text; coral for **one** key action per
screen; never use opacity on text.

## 3. Dark theme (ready, not switched on)

Dark values exist under `[data-theme="dark"]` in `tokens.css`. Set
`data-theme="dark"` on `<html>` (in `app/layout.tsx`) to switch. Components
need no changes.

## 4. Typography

| Font                 | Class                 | Use                                                     |
| -------------------- | --------------------- | ------------------------------------------------------- |
| Fraunces (serif)     | `font-display`        | Page titles, section titles, logo (as in the prototype) |
| Plus Jakarta Sans    | `font-sans` (default) | All interface and body text                             |
| Caveat (handwritten) | `font-hand`           | Only `<Kicker>` labels and one short note per page      |
| Geist Mono           | `font-mono`           | Codes, e.g. QR references                               |

All four load in `app/layout.tsx` through `next/font`.

## 5. Icons

Library: **[Lucide](https://lucide.dev/icons)** (`lucide-react`).

- Import only from `src/components/icons`: `<Icon name="pickup" size="md" />`. Never from `lucide-react` directly.
- Sizes: `xs` 14 · `sm` 16 · `md` 20 · `lg` 24 · `xl` 32. Stroke fixed at 1.75.
- To add one: import it in `src/components/icons/index.tsx` with a meaning-based name.

## 6. Photos and calm areas

Photos live in `public/images/` (WebP, about 200 KB each):

| File                  | Used in                                                 |
| --------------------- | ------------------------------------------------------- |
| `aid-handover.webp`   | Dashboard hero (with the sticker), QR Verification page |
| `family-pickup.webp`  | "How it works" collage, Beneficiaries page              |
| `packing-parcel.webp` | "How it works" collage, Distributions page              |

Dashboard photo paths and alt texts are set once in
`src/features/dashboard/content.ts` (`DASHBOARD_IMAGES`).

```tsx
<MediaSlot
  kind="image"
  src="/images/aid-handover.webp"
  alt="A volunteer hands a parcel to a woman at a distribution point."
  shape="curve" // rounded | arch | curve
  fade="left" // none | left | bottom
  overlay={<Sticker icon="pickup" title="One pickup per round" />}
/>
```

Without `src`, a MediaSlot shows a calm line pattern (used on Duplicate Reviews
and Reports). Use only photos the NGO may use, with consent from the people shown.

## 7. Components

`src/components/layout`: `AppShell`, `Sidebar`, `Topbar`, `UserMenu`, `Brand`, `ModulePlaceholder`.

`src/components/ui`:

| Component                                       | Use                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `PageHeader`                                    | Uppercase label, serif title, description, one meta line, actions. One per page |
| `Button`, `ActionLink`                          | Pill actions; `arrow` adds the round arrow badge. `ActionLink` for navigation   |
| `Card`                                          | Content container. Tones: default, muted, inverse                               |
| `NotchedCard`                                   | Feature card with the cut-out corner link. Coral (`accent`) once per group      |
| `Kicker`, `Scribble`                            | Handwritten section label with scribble underline                               |
| `Marker`                                        | Highlighter bar behind a key word or number                                     |
| `Sticker`                                       | Tilted outlined note over a photo, one per page                                 |
| `MediaSlot`, `CalmPattern`                      | Photos and calm decoration                                                      |
| `Badge`                                         | Short status labels (Active, Needs review...)                                   |
| `Alert`                                         | Inline feedback (TDD 7.1 messages)                                              |
| `EmptyState`                                    | Nothing to show yet. Never fill with invented data                              |
| `FormCard`, `FormField`, `Input`, `FormActions` | Forms                                                                           |

Form example (S1-04):

```tsx
<FormCard title="Household details" onSubmit={handleSubmit} noValidate>
  <FormField id="family_name" label="Family name" required error={errors.family_name}>
    <Input
      id="family_name"
      invalid={Boolean(errors.family_name)}
      aria-describedby={fieldDescribedBy("family_name", { error: errors.family_name })}
    />
  </FormField>
  <FormActions>
    <Button type="submit" variant="primary" arrow>
      Register household
    </Button>
  </FormActions>
</FormCard>
```

## 8. Folder structure

```text
app/                              Pages (Next.js App Router, repo root)
├── globals.css                   Tailwind + token mapping
├── layout.tsx                    Fonts, data-theme, metadata
├── page.tsx                      Redirects to /dashboard
├── (dashboard)/                  Pages inside the app shell (URL has no "(dashboard)")
│   ├── layout.tsx                Wraps pages in AppShell
│   ├── dashboard/  beneficiaries/  duplicates/  distributions/  verify/  reports/
└── beneficiaries/register/       Registration page (Aya, S1-04)
src/
├── components/
│   ├── icons/                    Icon registry (only icon import point)
│   ├── layout/                   App shell
│   └── ui/                       Shared building blocks (+ form/)
├── config/
│   ├── navigation.ts             Sidebar items, quick actions, roles, PRD details
│   ├── routes.ts                 Every URL
│   └── site.ts                   App name, organization, tagline
├── features/<feature>/           Feature components and content
├── lib/                          cn(), navigation helpers
├── providers/                    RoleProvider (UI-only role awareness)
├── styles/tokens.css             All colors and shadows, light + dark
└── types/                        Shared types (UserRole, SessionUser)
public/images/                    Photos
```

Imports: inside `src/`, use relative paths. In `app/`, use `@/src/...` (the repo
alias `@/*` points to the repo root).

Where new code goes:

- Shared by several features → `src/components/ui` (generic) or `src/components/layout` (app frame).
- One feature → `src/features/<feature>/components`, its text in `src/features/<feature>/content.ts`.
- A new page → its route in `src/config/routes.ts`, and a sidebar entry in `src/config/navigation.ts` if needed.

## 9. Roles and session

`AppShell` takes `role`, `user` (`{ name, email }`), `sessionActions` (e.g. the
logout button, shown in the user menu) and `navCounts` (real badge numbers,
e.g. `{ duplicates: 5 }`). The sidebar and dashboard hide what a role can't use
(TDD 6.2; volunteers see Dashboard, Beneficiaries, QR Verification). This is
interface only: real permissions are enforced by Supabase RLS and Edge Functions.

Search and notifications in the top bar are visual placeholders until their
features exist (search: Sprint 2).
