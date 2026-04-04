# Chess Expert Backlog

This backlog turns the implementation phases from
`CHESSEXPERT.architecture.1.md` into ordered work items.

The backlog is organized by phase because the architecture depends on stable
boundaries being built in sequence. Work inside a phase may be parallelized
when dependencies allow, but later phases should not start in earnest until
the prior phase exit condition is met.

## Conventions

- backlog items are ordered, not prioritized independently
- each item should produce code, tests, or both
- an item is done only when its acceptance checks pass
- if a phase reveals a boundary flaw, fix that phase rather than building over
  it

## Phase 1: Canonical session foundation

Goal:

- establish the game session domain as the single source of truth for position,
  history, selected side, and terminal state

Exit condition:

- the application can represent and mutate the chess session correctly without
  engine integration

### P1.1 Define session-domain types and command surface

Deliver:

- canonical session model
- command types for move application, breadcrumb jump, reset, side flip, and
  atomic two-ply commit
- selectors for position, legal moves, terminal status, selected side, and
  breadcrumb data

Acceptance:

- all canonical session operations can be expressed without UI-specific state
- command and selector names are stable enough for later modules to depend on

### P1.2 Implement canonical position and history mutation

Deliver:

- apply legal move
- reject illegal move as a no-op
- append history on successful move
- reset to root
- breadcrumb jump with continuation truncation

Acceptance:

- position and history mutate only through explicit commands
- continuation history is removed correctly after a breadcrumb jump

### P1.3 Implement selected-side state and board-orientation source data

Deliver:

- selected-side state separate from side to move
- flip-selected-side command

Acceptance:

- side flip changes selected side without mutating position or breadcrumb
  history
- downstream code can derive board orientation from selected side only

### P1.4 Implement terminal-state derivation

Deliver:

- terminal-state detection for checkmate, stalemate, repetition, fifty-move
  rule, and insufficient material
- board-lock eligibility flag

Acceptance:

- terminal status is derived from canonical position, not tracked separately
- terminal-state selectors update correctly after every canonical mutation

### P1.5 Implement atomic two-ply commit in the domain

Deliver:

- domain command for atomic best-trappy move plus reply commit
- single-state-transition update for position and history

Acceptance:

- no intermediate state exists in which only the first ply is committed
- history grows by two plies in one indivisible command

### P1.6 Add domain test suite

Deliver:

- tests for legal move, illegal move, promotion-ready paths, reset, side flip,
  breadcrumb jump, terminal detection, and atomic two-ply commit

Acceptance:

- all phase-1 domain rules are covered without involving UI or engine code

## Phase 2: Interaction foundation

Goal:

- build transient interaction handling on top of the canonical session domain

Exit condition:

- the board is usable as a chess UI without analysis

### P2.1 Define interaction-state model

Deliver:

- transient state for hovered piece, selected piece, drag state, pending
  destination, arrow hover, and promotion context
- device-aware piece-focus model that can support desktop hover and phone tap

Acceptance:

- no interaction state duplicates canonical session state
- invalidation rules on position change are expressible in one place

### P2.2 Implement piece selection and move-intent flows

Deliver:

- click-to-select and click-to-destination flow
- drag-and-drop flow for desktop
- tap-based move flow for phone

Acceptance:

- illegal targets preserve or clear selection exactly as required by the spec
- successful move intents route through domain commands only

### P2.3 Implement promotion interaction flow

Deliver:

- pending-promotion interaction state
- promotion menu open, confirm, and cancel behavior

Acceptance:

- promotion choice is transient until the final domain command is issued
- promotion interaction clears correctly on cancellation or position change

### P2.4 Implement breadcrumb and side-toggle interaction handlers

Deliver:

- breadcrumb click handling
- root reset handling
- side-toggle handling

Acceptance:

- handlers emit domain commands rather than mutating state directly

### P2.5 Build minimal presentation wiring for board interaction

Deliver:

- board rendering sufficient to exercise move entry
- breadcrumb trail rendering
- side selector rendering
- promotion menu rendering

Acceptance:

- the UI can drive domain and interaction behavior end to end without engine
  analysis

### P2.6 Add interaction-controller tests

Deliver:

- tests for selection flow, illegal move no-op behavior, promotion flow,
  breadcrumb interaction, side flip, and interaction-state clearing on
  canonical change

Acceptance:

- transient interaction behavior is covered without requiring a real engine

## Phase 3: Engine-service integration

Goal:

- establish a stable engine boundary behind a typed service interface

Exit condition:

- the engine boundary is stable and consumable without leaking UCI details

### P3.1 Implement worker lifecycle and UCI adapter

Deliver:

- worker-backed Stockfish runtime
- startup, ready, and recovery behavior
- UCI send and parse utilities

Acceptance:

- the main thread never sends raw UCI commands directly
- worker restart behavior preserves configured options

### P3.2 Implement typed analysis API

Deliver:

- request types for `position-summary`, `best-trappy`, and `piece-moves`
- typed result mapping for cached, partial, and complete responses

Acceptance:

- the public API matches the engine contract semantically

### P3.3 Implement score normalization and mate mapping

Deliver:

- normalization from our side
- mate-to-numeric conversion and semantic mate output

Acceptance:

- normalized scores match the product spec for both centipawn and mate cases

### P3.4 Implement request cancellation and latest-request execution support

Deliver:

- request identifiers
- `stop` signaling for active searches
- safe handling of stale worker output

Acceptance:

- cancelled requests cannot produce authoritative downstream results

### P3.5 Implement exact-key engine cache

Deliver:

- cache key construction using FEN, selected side, mode, and piece square when
  needed
- storage for typed analysis payloads with freshness metadata

Acceptance:

- exact-key cache hits are reusable immediately
- approximate or fuzzy cache matching is not used

### P3.6 Add engine-contract tests

Deliver:

- tests for worker lifecycle, UCI sequencing, cancellation, normalization,
  typed result mapping, and exact-key cache reuse

Acceptance:

- the engine service can be trusted independently of the rest of the app

## Phase 4: Analysis coordinator and default board analysis

Goal:

- connect canonical state to engine analysis through the coordinator

Exit condition:

- board-level analysis is published correctly for the displayed position and
  selected side

### P4.1 Define coordinator-visible analysis snapshot model

Deliver:

- position-level snapshot state
- request-family tracking
- visible freshness, loading, refreshing, and error state

Acceptance:

- the UI can render from coordinator snapshots without inspecting raw worker
  state

### P4.2 Implement stable-position debounce and cancellation

Deliver:

- 100-millisecond stable-position debounce
- position-level cancellation on move, breadcrumb jump, reset, and side flip

Acceptance:

- only the latest valid position request is publishable

### P4.3 Implement cache-first publication and background refresh

Deliver:

- immediate publication of exact-key cache hits
- optional background refresh for cached or partial results

Acceptance:

- cached results appear before slower refresh results when available
- background refresh yields to higher-priority foreground work

### P4.4 Implement opponent-turn position summary flow

Deliver:

- `position-summary` request path
- evaluation-bar publication
- best move plus low-delta opponent-turn green-arrow projection

Acceptance:

- displayed results respect selected-side normalization and cache identity

### P4.5 Implement our-turn best-trappy display flow

Deliver:

- `best-trappy` request path
- black-arrow projection for selected best-trappy move
- green-reply projection derived from that move only

Acceptance:

- tie-breaking follows the product spec
- no move is committed during display-only analysis

### P4.6 Add coordinator and integration tests for default board analysis

Deliver:

- debounce and latest-wins tests
- cache-first and background-refresh tests
- integration tests for side flip, breadcrumb jump, and best-trappy display

Acceptance:

- board-level analysis behavior is correct under stale, cached, and refreshed
  result paths

## Phase 5: Piece-scoped analysis and atomic two-ply action

Goal:

- add the product-specific interactive analysis features that depend on the
  prior layers

Exit condition:

- piece-focused analysis and atomic two-ply commits work through the intended
  boundaries

### P5.1 Implement piece-focus eligibility and debounce

Deliver:

- shared piece-focus handling for desktop hover and phone tap
- 100-millisecond piece-focus debounce
- invalidation on focus loss, side flip, terminal state, or position change

Acceptance:

- piece-focused requests are never allowed to outlive their focus context

### P5.2 Implement `piece-moves` coordinator flow

Deliver:

- piece-level request path
- latest-wins publication for piece-focused analysis
- grey-arrow projection from published piece-level snapshots

Acceptance:

- grey-arrow display is published only when all legal moves for the focused
  piece are available with consistent scores

### P5.3 Implement stale green-arrow click rejection

Deliver:

- interaction-layer validation that the clicked reply belongs to the active,
  current best-trappy snapshot

Acceptance:

- stale, superseded, or mismatched reply clicks are rejected before any domain
  command is sent

### P5.4 Wire atomic two-ply command from interaction to domain

Deliver:

- interaction-layer construction of atomic two-ply command
- canonical validation and application in the domain

Acceptance:

- freshness checks stay outside the game session domain
- canonical legality checks stay inside the game session domain

### P5.5 Complete UI integration for piece-focused and two-ply flows

Deliver:

- grey-arrow rendering on desktop and phone focus paths
- green-arrow click handling for atomic two-ply commits

Acceptance:

- terminal positions suppress default arrows while still allowing valid
  evaluation display behavior

### P5.6 Add coordinator and integration tests for advanced interaction flows

Deliver:

- tests for piece-focus debounce and cancellation
- tests for grey-arrow completeness rules
- integration tests for hover or piece selection and green-arrow two-ply click

Acceptance:

- advanced interaction features are covered under both valid and stale-result
  paths

## Phase 6: Hardening and performance refinement

Goal:

- turn a correct implementation into a resilient and responsive one

Exit condition:

- remaining work is refinement rather than architectural correction

### P6.1 Harden failure and degradation behavior

Deliver:

- analysis failure states
- safe UI behavior when analysis is missing, delayed, or interrupted

Acceptance:

- chess interaction remains usable when analysis is unavailable
- analysis errors do not corrupt canonical session state

### P6.2 Tune scheduling and cache-refresh behavior

Deliver:

- refinement of time budgets
- refresh heuristics for cached and partial results
- priority enforcement under rapid position churn

Acceptance:

- position-level work reliably preempts lower-priority work in the single-
  worker baseline

### P6.3 Optimize render efficiency

Deliver:

- compact selectors for render-only projections
- reduced unnecessary rerender churn for arrows, evaluation, and highlights

Acceptance:

- render updates are driven by published snapshots and relevant state changes,
  not raw worker chatter

### P6.4 Expand regression coverage for race conditions and edge cases

Deliver:

- regression tests for stale publication, cache edge cases, terminal-state
  behavior, and rapid interaction churn

Acceptance:

- known race-prone flows remain stable under repeated automated exercise

### P6.5 Final verification pass against the architecture document

Deliver:

- implementation review against architecture boundaries
- check that module ownership and phase assumptions still hold

Acceptance:

- no major production path requires a boundary change that should have been
  solved in earlier phases

## Milestones

### M1: Session foundation trusted

Requires:

- completion of phase 1

Meaning:

- canonical session state can be treated as dependable input for all later work

### M2: Engine boundary trusted

Requires:

- completion of phase 3

Meaning:

- later work can consume analysis through the service contract without UCI
  leakage

### M3: Board analysis trusted

Requires:

- completion of phase 4

Meaning:

- board-level analysis publication is stable enough for advanced interaction
  features

### M4: Product interaction features trusted

Requires:

- completion of phase 5

Meaning:

- the product-defining interactive analysis features are complete and stable

## Suggested execution order

1. Finish all phase-1 items before starting phase 2.
2. Allow phase-2 presentation work to overlap only after the phase-1 command
   surface is stable.
3. Finish the engine service in phase 3 before building coordinator-dependent
   board analysis in phase 4.
4. Do not start phase-5 feature completion until stale-result handling in
   phase 4 is already trustworthy.
5. Reserve phase 6 for hardening, not for unresolved architecture decisions.
