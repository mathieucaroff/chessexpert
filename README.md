# ChessExpert

A web app for learning trappy lines at chess.

## Scripts

- `bun install` installs dependencies
- `bun run dev` starts the Vite development server
- `bun run build` creates a production build
- `bun run test` runs the Vitest suite once
- `bun run typecheck` runs TypeScript without emitting files

## Implemented so far

- project bootstrap for TypeScript, Vite, React, and Vitest
- phase `P1.1` session-domain types
- explicit session command union for move application, breadcrumb jump, reset,
  side flip, and atomic two-ply commit
- selectors for canonical position, legal moves, terminal status, selected
  side, and breadcrumb data
