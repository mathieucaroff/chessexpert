# Chess Expert Engine Integration Contract

## Purpose

This document specifies the integration contract between the Chess Expert
application and the Stockfish engine.

It defines:

- the engine runtime model
- the application-facing analysis API
- the UCI command strategy
- cancellation and cache behavior
- score normalization rules
- the exact outputs required by the GUI

This contract is intentionally stricter than a general technical architecture
document. Its goal is to remove ambiguity from the highest-risk integration in
the product.

## Baseline approach

The v1 baseline uses a single long-lived Stockfish instance running in a Web
Worker.

The UI never communicates with Stockfish directly. All engine interaction goes
through an engine service layer.

The relevant engine-side building blocks are:

- chess.js for legal move generation and position validation
- Stockfish running behind a worker-backed UCI adapter

This design is preferred because:

- the engine must not block the UI thread
- UCI message ordering and cancellation need one owner
- caching and score normalization should not leak into UI components

This is a baseline, not an irreversible constraint. A later worker pool is
allowed if it preserves the same engine-service API and the same observable UI
semantics.

## Non-goals

This contract does not define:

- visual component structure
- full application state management outside engine-related state
- persistence beyond in-memory caching
- server-side analysis

## Engine runtime model

### Worker model

- The engine runs in a dedicated Web Worker.
- In the v1 baseline, only one Stockfish process is active at a time.
- The worker owns the full UCI session lifecycle.
- The main thread must never send raw UCI commands directly.

### Engine lifecycle

The worker must support the following lifecycle:

1. Start the Stockfish worker.
2. Wait for `uciok`.
3. Apply engine options.
4. Wait for `readyok`.
5. Accept analysis requests.

The worker must recover from crashes by re-creating the Stockfish instance and
replaying the current engine options.

## Engine options

The integration must set these options when supported:

- `UCI_AnalyseMode = true`
- `Threads = 1` by default
- `Hash = 64` by default

`MultiPV` is request-specific and must be set before each analysis request.

The baseline contract assumes deterministic local analysis rather than maximum
throughput. `Threads = 1` is the default because it is predictable and reduces
contention with the UI on modest devices, but it is a tunable default rather
than a hard requirement.

## Position identity

Every analysed position must be identified by a cache key derived from:

- full FEN
- selected side in the UI
- analysis mode
- selected piece square, if the request is piece-scoped

The selected side is part of the key because score normalization and display
are defined from our side's perspective.

## Analysis modes

The engine service must expose exactly three analysis modes.

### 1. Position summary

Used when a stable board position is shown.

Required output:

- best move in the position
- normalized score of the best move
- enough principal variations to determine all opponent-turn green arrows whose
  absolute delta is less than 50
- top two moves at minimum

### 2. Best trappy move search

Used when it is our turn.

Required output:

- evaluation of all legal moves well enough to compute their absolute deltas
- for each legal move, the second move absolute delta in the resulting
  position
- the selected best trappy move after tie-breaking
- the opponent replies that would be shown after that best trappy move

### 3. Piece hover or selection analysis

Used when one of our pieces is hovered on desktop or selected on phone.

Required output:

- all legal moves for that piece
- for each such move, the move delta score
- for each such move, the opponent second-best delta score after that move

## Application-facing API

The engine service must expose a typed asynchronous API equivalent to the
following contract:

```ts
type AnalysisMode = "position-summary" | "best-trappy" | "piece-moves";

type AnalysisRequest = {
  id: string;
  fen: string;
  ourSide: "w" | "b";
  mode: AnalysisMode;
  pieceSquare?: string;
  maxLatencyMs: number;
  allowBackgroundRefresh?: boolean;
};

type NormalizedScore =
  | { kind: "cp"; value: number }
  | { kind: "mate"; ply: number; forSide: "us" | "opponent" };

type CandidateMove = {
  uci: string;
  san?: string;
  score: NormalizedScore;
  numericScore: number;
  absoluteDelta: number;
  moveDelta: number;
  pv: string[];
};

type ReplyCandidate = {
  uci: string;
  score: NormalizedScore;
  numericScore: number;
  absoluteDelta: number;
  replyDelta: number;
  pv: string[];
};

type PieceMoveAnalysis = {
  uci: string;
  moveDelta: number;
  opponentSecondBestDelta: {
    numeric: number;
    score: NormalizedScore;
  };
};

type AnalysisResult = {
  requestId: string;
  mode: AnalysisMode;
  cacheKey: string;
  fromCache: boolean;
  complete: boolean;
  supersedesRequestId?: string;
  bestMove?: CandidateMove;
  candidates?: CandidateMove[];
  bestTrappyMove?: CandidateMove;
  opponentReplies?: ReplyCandidate[];
  pieceMoves?: PieceMoveAnalysis[];
};
```

The exact TypeScript names may differ, but the service must preserve the same
semantics.

## Request scheduling

### Debounce

- Stable-position analysis starts 100 milliseconds after the board becomes
  stable.
- Piece-hover or piece-selection analysis starts 100 milliseconds after the
  last relevant interaction.

### Cancellation

- Every new position request cancels any in-flight position request.
- Every piece-scoped request cancels any previous piece-scoped request.
- Cancelling a request means both:
  - stopping downstream UI delivery of its results
  - sending `stop` to the UCI engine if that request is currently active

### Latest-wins rule

Only the latest request in a request family may update the UI.

Request families are:

- position-level analysis
- piece-level analysis

If a stale request completes after a newer one, its result must be discarded.

## UCI command strategy

For every analysis request, the worker must perform this sequence:

1. `stop`
2. `position fen <fen>`
3. `setoption name MultiPV value <n>`
4. `go movetime <budget>`
5. parse intermediate `info` lines
6. parse the final `bestmove`

`ucinewgame` is not part of the normal per-request sequence. It may be sent
when the engine process is created or when the application intentionally resets
engine search history, but ordinary navigation through breadcrumbs must not
depend on it.

`go movetime` is preferred over `go depth` because the product requirement is
latency-bound rather than depth-bound.

### MultiPV policy

- For `position-summary`, start with `MultiPV = 4`.
- For opponent-turn rendering, increase `MultiPV` as needed until all moves
  with absolute delta less than 50 are known, or until all legal moves have
  been analysed.
- For `best-trappy`, the engine service may combine one root search with
  follow-up searches on resulting positions. It is not required to compute all
  trap values from one single UCI command.
- For `piece-moves`, the engine service may either use root `MultiPV`,
  per-move follow-up searches, or a combination of both. The requirement is to
  return all legal moves of the selected piece with consistent scores; the
  contract does not require one specific UCI tactic.

## Time budgets

The default time budgets per request are:

- `position-summary`: 250 ms
- `best-trappy`: 400 ms
- `piece-moves`: 250 ms

These are soft budgets. The engine service may stop earlier if sufficient data
has been obtained.

If a request is a background refresh of cached data, it may use a larger
budget than the foreground request of the same mode, up to 500 ms.

The full UI response target remains 500 ms after debounce, as defined in the
main product spec.

## Score normalization

### Raw engine output

The UCI adapter must parse:

- `score cp <n>`
- `score mate <n>`

The adapter must also parse `multipv` and `pv` fields from `info` lines.

### Normalized score

All engine scores must be normalized from our side's perspective.

Rules:

- UCI scores are interpreted from the side to move in the analysed position
- if the side to move is not our side, the centipawn score must be sign-flipped
  during normalization
- if the engine score is mate in `n`, convert it first to the semantic form
  "mate for us in `n`" or "mate against us in `n`", then apply the numeric
  mapping from the main spec

### Numeric mapping

The numeric score used for delta computations must match the main spec exactly:

- mate in `n` for our side maps to `4000 - n`
- mate in `n` against our side maps to `-4000 + n`

### Display mapping

The engine service returns semantic mate information as well as numeric scores.
The UI must never display `3997` or similar internal values. It must display:

- `#<n>` for mate in `n` for our side
- `*<n>` for mate in `n` against our side

## Trappiness computation contract

For each legal root move on our turn:

1. compute the resulting position
2. evaluate that move's absolute delta in the current position
3. evaluate the opponent's resulting position well enough to identify the best
   and second-best replies
4. compute the second move absolute delta in that resulting position
5. compute trappiness as:

   `secondMoveAbsoluteDelta - moveAbsoluteDelta`

The selected best trappy move is then chosen using the tie-break rules already
defined in the main spec.

## Recommended best-trappy search strategy

The recommended implementation strategy for best-trappy computation is a
progressive child-position search, not a single large root `MultiPV` search.

### Rationale

For each legal move `m`, the product needs two quantities:

- the score of the position after `m` followed by the opponent's best reply
- the score gap between the opponent's best and second-best replies after `m`

Those quantities are naturally obtained by analysing the child position after
`m` with `MultiPV = 2`.

This makes child-position analysis the primary primitive for best-trappy
search.

### Recommended algorithm

For a position in which it is our turn:

1. Generate all legal root moves with `chess.js`.
2. For each legal root move `m`, play `m` on a temporary board to obtain the
   child position `P(m)`.
3. Analyse `P(m)` with the engine using `MultiPV = 2` and a short initial
   time budget.
4. From that search, extract:
   - `S1(m)`: the normalized score after the opponent's best reply
   - `S2(m)`: the normalized score after the opponent's second-best reply
5. Compute:
   - `secondMoveAbsoluteDelta(m) = |S1(m) - S2(m)|`
6. After all legal moves have provisional `S1(m)` values, compute:
   - `bestMoveScore = max_m S1(m)`
7. For each legal move, compute:
   - `moveAbsoluteDelta(m) = |bestMoveScore - S1(m)|`
   - `trappiness(m) = secondMoveAbsoluteDelta(m) - moveAbsoluteDelta(m)`
8. Rank all legal moves by trappiness.
9. Re-analyse only the most promising or ambiguous moves with a deeper budget.
10. Recompute trappiness for the refined candidates.
11. Select the best trappy move using the tie-break rules from the main spec.

### Progressive refinement policy

The engine service should not spend the same amount of time on every move if a
clear ranking emerges early.

The recommended policy is:

- perform a fast first pass over all legal root moves
- compute provisional trappiness for all of them
- retain a candidate band consisting of:
  - the current best move by trappiness
  - any move whose trappiness is within a small implementation-defined margin
    of the current best
  - any move whose `S1(m)` value is close enough to change the root best-move
    score after refinement
- spend the remaining time budget only on this candidate band

The implementation may choose the exact refinement margin, but the final output
must remain consistent with the product definition of best trappy move.

### Why this strategy is preferred

This strategy is preferred because:

- it matches the mathematical definition directly
- it avoids an unnecessarily large root `MultiPV` search
- it produces the opponent reply set needed for the green arrows after the
  chosen best trappy move
- it supports incremental updates within a fixed latency budget
- it allows selective deepening of only the moves that matter

### Acceptable alternatives

The implementation may use a different internal search plan if it preserves
the same observable semantics.

Examples of acceptable alternatives:

- a mixed strategy that combines a short root search with child-position
  searches
- a multi-worker implementation that distributes child-position searches across
  workers
- a stronger refinement phase that revisits more candidate moves

Examples of discouraged strategies:

- relying only on a large root `MultiPV` search for all best-trappy data
- evaluating only a small shortlist of root moves unless the product
  explicitly accepts approximation

### UCI implications

Under the recommended strategy, best-trappy computation usually decomposes into
many short analyses of child positions rather than one large analysis of the
root position.

That means the engine service should be designed to handle:

- frequent `position fen <child-fen>` updates
- repeated `MultiPV = 2` searches
- incremental delivery of provisional results
- cancellation of unfinished refinement work when the board position changes

## Cache contract

### What is cached

The cache stores normalized analysis results, not raw UCI text.

Each cache entry must contain:

- cache key
- request mode
- timestamp
- complete or partial flag
- normalized analysis result

### Cache behavior

- A cache hit may be rendered immediately.
- Piece-scoped cache entries and position-level cache entries are distinct.

Freshness windows are mode-specific:

- `position-summary`: 1.5 seconds
- `best-trappy`: 4.0 seconds
- `piece-moves`: 0.5 seconds

If a cache entry is younger than the freshness window for its mode, it is
considered fresh and no background refresh is required.

If a cache entry is older than the freshness window for its mode, it may still
be rendered immediately, but a background refresh should be scheduled when
`allowBackgroundRefresh` is true.

## Partial results

Partial results are allowed only when they are internally consistent.

Examples:

- it is acceptable to show a provisional best move before all small green
  arrows are known
- it is acceptable to show cached arrows and later replace them with refined
  arrows
- it is not acceptable to show mismatched labels and moves from different
  analysis generations

Every result pushed to the UI must therefore carry:

- request id
- cache key
- completeness flag

## Error contract

The engine service must distinguish these error classes:

- engine startup failure
- engine timeout
- malformed UCI output
- cancelled request

Cancellation is not an error for the UI. It must be silent.

Startup failure, timeout, or malformed output may surface as a degraded engine
state in the UI, but must not break board interaction or history navigation.

## Output requirements by UI feature

### Evaluation bar

Requires:

- current normalized best score
- completeness flag

### Opponent-turn arrows

Requires:

- best move
- all moves with absolute delta less than 50
- delta labels for each displayed move

### Our-turn black arrow

Requires:

- best trappy move
- delta label for that move

### Our-turn green reply arrows

Requires:

- opponent replies after the selected best trappy move
- same eligibility rule as opponent-turn green arrows
- atomic two-ply click target

### Grey piece arrows

Requires:

- every legal move of the selected piece
- move delta label
- opponent second-best delta label after that move

## Review checklist

Before implementation begins, a human reviewer should explicitly confirm:

- whether the single-worker baseline is sufficient for v1
- `go movetime` is preferred over depth-based search for this product
- the mode-specific cache freshness windows are acceptable
- the default time budgets are acceptable on target devices
- `Threads = 1` and `Hash = 64` are acceptable defaults
- the selected API shape is sufficient for the UI
