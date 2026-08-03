# Movie Clash

A Next.js 15 application for comparing and battling movies head-to-head.

## Tech Stack

- **Framework:** Next.js 15 (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS v4
- **Database:** Supabase
- **Linting:** ESLint

## Getting Started

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy the environment variables:
   ```bash
   cp .env.local.example .env.local
   ```

3. Fill in your Supabase credentials in `.env.local`

4. Run the development server:
   ```bash
   npm run dev
   ```

5. Open [http://localhost:3000](http://localhost:3000)

## Project Structure

```
src/
├── app/              # Next.js App Router pages
│   ├── compare/      # Movie comparison page
│   ├── movies/       # Movie browsing page
│   ├── globals.css   # Global styles + Tailwind
│   ├── layout.tsx    # Root layout
│   └── page.tsx      # Home page
├── components/       # Reusable UI components
│   └── ui/           # Base component library
├── lib/              # Utilities and configurations
│   └── supabase/     # Supabase client setup
└── types/            # TypeScript type definitions
```

## Scripts

- `npm run dev` — Start development server
- `npm run build` — Production build
- `npm start` — Start production server
- `npm run lint` — Run ESLint
