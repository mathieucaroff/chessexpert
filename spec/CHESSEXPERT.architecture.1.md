# Chess Expert technical architecture

## Plan

1. Architecture outline
1. System overview and module boundaries
1. State model and ownership
1. Data-flow scenarios, one flow at a time
1. Performance and caching strategy
1. Testing and implementation phases

## Architecture outline

This section sets the scope of the architecture document before detailed
design begins. It defines what the document must cover, what each later
section must answer, and which decisions remain open.

It keeps the architecture aligned with `CHESSEXPERT.spec.1.md` and
`CHESSEXPERT.engine-contract.1.md` without restating either document.

### Document structure

#### 1. Architecture outline

Purpose:

- establish the scope of the architecture document
- define the role of each later section
- list the decisions that must be resolved before implementation planning

This section should not lock in low-level implementation details. Its role is
to constrain the discussion so the rest of the document stays relevant.

#### 2. System overview and module boundaries

Purpose:

- identify the main subsystems of the application
- define the responsibility and public surface of each subsystem
- make explicit which subsystem owns chess rules, engine interaction, UI
  rendering, and user interaction orchestration

This section should answer where each major concern lives and which module
boundaries must remain stable.

#### 3. State model and ownership

Purpose:

- define the main state domains used by the application
- assign an owner to each state domain
- describe how state is derived, propagated, invalidated, and reset

This section should make clear which state is canonical, which state is
derived, and how transient interaction state relates to engine-driven state.

#### 4. Data-flow scenarios

Purpose:

- walk through representative end-to-end flows one at a time
- validate that module boundaries and state ownership are sufficient
- expose missing transitions, race conditions, and hidden assumptions

The initial scenarios to cover are:

- normal move
- breadcrumb jump
- side flip
- best-trappy display
- green-arrow two-ply click
- hover or piece selection

This section should focus on event flow, state transitions, cancellations, and
rendering consequences rather than on UI styling.

#### 5. Performance and caching strategy

Purpose:

- define how the application meets the latency target in the product spec
- describe request debouncing, cancellation, cache reuse, and refresh policy
- clarify which module is responsible for performance-sensitive decisions

This section should stay concrete and tied to the chosen module boundaries and
state ownership model.

#### 6. Testing and implementation phases

Purpose:

- define the test strategy that protects the chosen architecture
- sequence delivery into implementation phases with clear milestones
- make dependencies between phases explicit

This section should come last because both test shape and delivery phases
depend on the architecture being stable enough to implement.

### Architecture scope

Covers:

- the client-side application structure for Chess Expert
- the interaction between UI modules, chess rules, and engine analysis
- ownership of board state, analysis state, and transient interaction state
- end-to-end behavior for the flows that are explicitly called out in the
  product specification
- performance and cache behavior at the application level

Does not redefine:

- the product requirements already specified in `CHESSEXPERT.spec.1.md`
- the detailed engine API and UCI sequencing already specified in
  `CHESSEXPERT.engine-contract.1.md`
- visual design language, styling, or branding decisions
- future server-side or multi-user features that are outside the current spec

### Open decisions to resolve

The following decisions remain open and must be resolved in later sections
before the architecture can be considered stable.

1. What are the top-level runtime modules?

The current specs imply at least board logic, engine integration, UI
rendering, and interaction coordination, but the exact subsystem split is not
yet fixed.

2. Where is the authoritative game state stored?

The architecture must decide which module owns the canonical position,
breadcrumb history, terminal-state detection, and side-selection state.

3. How are engine-derived results separated from user-interaction state?

The design must distinguish persistent chess state from transient hover,
selection, and pending-promotion state so that engine refreshes do not corrupt
UI interaction flow.

4. What is the orchestration boundary between UI and engine service?

The specs already require that the UI does not speak raw UCI. The remaining
decision is whether request scheduling, cancellation, tie-breaking, and result
mapping live in one controller-style module or are split across several
cooperating modules.

5. How should displayed arrows be modeled?

The architecture must decide whether black, green, and grey arrows are stored
as separate result sets or derived from a unified move-annotation model with
view-specific filtering.

6. How should stale and incremental analysis be represented?

The product spec allows cached reuse, background refresh, and incremental
updates. The architecture must decide how partial results, superseded results,
and latest-wins rules are expressed in application state.

7. Where does cache ownership live?

The engine contract defines cache identity, but the application architecture
still needs to decide whether caching is fully internal to the engine service
or whether some cache metadata is exposed upward for rendering and debugging.

8. How are desktop hover interactions and phone tap interactions unified?

The product spec defines different affordances by device type. The
architecture must decide whether both paths feed a shared interaction state
machine or whether they are handled separately at the UI edge.

9. How is the atomic two-ply green-arrow action represented?

The architecture must define how a single UI action commits two moves into the
board state and breadcrumb trail while preserving cancellation and rendering
consistency.

10. Which decisions belong in architecture versus the engine contract?

The document boundary must stay explicit so that module responsibilities and
state ownership are described here, while engine protocol details remain in
the engine contract.

### Exit criteria for the rest of the document

Section 1 is complete when:

- the later sections have a clear and non-overlapping purpose
- the scope of the document is narrow enough to avoid drifting into product
  spec restatement
- the unresolved decisions are explicit enough to drive sections 2 through 6

## System overview and module boundaries

This section defines the main runtime subsystems of the Chess Expert client
and the responsibility of each one. The baseline is a client-side application
with a single authoritative game-state owner on the main thread and a worker-
backed engine service behind a typed asynchronous boundary.

This subsystem split resolves the top-level module question from section 1 and
should remain stable unless a later section shows that it cannot support one
of the required flows.

### System overview

At a high level, the application is organized into six modules:

1. App shell
2. Game session domain
3. Interaction controller
4. Analysis coordinator
5. Engine service
6. Presentation layer

The dependency direction is intentionally one-way:

- the presentation layer emits user intents upward
- the interaction controller turns those intents into domain commands or
  analysis requests
- the game session domain owns canonical chess state
- the analysis coordinator derives analysis work from canonical state and
  transient interaction state
- the engine service executes analysis requests and returns typed results
- the presentation layer renders projections derived from the other modules

No UI component may communicate with the engine directly. No engine-facing
module may mutate the canonical board state directly.

### Module 1: App shell

Responsibility:

- bootstrap the application
- create and wire the long-lived services
- detect environment-level concerns such as desktop versus phone interaction
  mode
- provide a single composition root for the rest of the system

Owns:

- application startup lifecycle
- dependency wiring
- service instantiation and teardown

Public surface:

- initialization entry point
- dependency container or equivalent composition boundary

Does not own:

- chess rules
- user interaction logic beyond environment setup
- engine request policy
- renderable board state

Rationale:

Keeps lifecycle and dependency wiring out of gameplay, analysis, and
rendering modules.

### Module 2: Game session domain

Responsibility:

- own the authoritative chess session state
- validate and apply moves, including promotions
- maintain breadcrumb history and truncation semantics
- detect terminal positions and lock the board when required
- preserve the distinction between board position and selected side in the UI

Owns:

- current canonical position
- move history from the start position
- derived breadcrumb structure
- side to move as part of the chess position
- selected side in the UI as a separate concept from side to move
- terminal-state facts derived from the canonical position

Public surface:

- commands such as apply move, apply two-ply sequence, jump to breadcrumb,
  reset to root, flip selected side
- selectors for canonical position, legal moves, terminal status, and history

Does not own:

- hover state
- arrow hover or selection affordances
- analysis scheduling
- engine cache policy

Rationale:

This is the single source of truth for position and history, which prevents
engine output or UI interaction state from mutating gameplay state.

### Module 3: Interaction controller

Responsibility:

- interpret raw UI events as domain-level user intents
- manage transient interaction flows such as piece hover, piece selection,
  drag state, pending promotion choice, and arrow hover
- decide when an interaction should issue a game-session command versus when
  it should request piece-scoped analysis
- unify desktop hover behavior and phone tap behavior behind the same intent
  model

Owns:

- ephemeral interaction state
- interaction-mode transitions
- promotion workflow until a legal promotion piece is chosen or the action is
  cancelled

Public surface:

- event handlers for board, piece, square, arrow, breadcrumb, and side-toggle
  interactions
- derived interaction selectors such as selected piece, hovered piece, pending
  destination, and promotion menu state

Does not own:

- canonical chess position
- analysis results
- engine lifecycle

Rationale:

It isolates volatile UI mechanics from both game rules and rendering, and
absorbs desktop and phone differences without forking the architecture.

### Module 4: Analysis coordinator

Responsibility:

- observe canonical game state and relevant interaction state
- decide which analysis mode is needed for the current situation
- debounce, cancel, and replace requests according to the product spec and the
  engine contract
- map engine results into a unified analysis model used by the presentation
  layer
- enforce latest-wins semantics for position-level and piece-level analysis

Owns:

- request scheduling state
- active and superseded request identities
- the current analysis snapshot associated with the current canonical position
  and transient interaction context

Public surface:

- request triggers driven by stable position changes and piece-focused
  interaction changes
- selectors for position analysis, best-trappy analysis, piece-move analysis,
  loading state, freshness state, and error state

Does not own:

- raw UCI commands
- canonical gameplay state
- low-level cache implementation details inside the engine worker

Rationale:

It is the architectural boundary between the application and the engine
contract, keeping orchestration out of the UI and application state out of the
engine service.

### Module 5: Engine service

Responsibility:

- provide the typed asynchronous analysis API defined by the engine contract
- own the Stockfish worker lifecycle and UCI session
- normalize scores, manage request-level cancellation, and apply engine-side
  cache policy
- return partial, cached, and complete results without leaking UCI details

Owns:

- worker-backed engine runtime
- UCI messaging and parsing
- engine-side cache entries and cache freshness
- crash recovery for the engine process

Public surface:

- analysis request API for `position-summary`, `best-trappy`, and
  `piece-moves`
- result stream or callback surface that carries typed partial and final
  results

Does not own:

- UI state
- canonical game session state
- rendering policy for which annotations are visible at a given moment

Rationale:

The engine service is intentionally narrow: an analysis backend, not a general
application controller.

### Module 6: Presentation layer

Responsibility:

- render the board, pieces, arrows, breadcrumb trail, evaluation bar, side
  selector, and promotion menu
- convert domain state, interaction state, and analysis state into a renderable
  view model
- emit semantic user events back to the interaction controller

Owns:

- visual composition
- render-only view projections
- local display concerns that do not change application meaning

Public surface:

- board and shell components
- presentational subcomponents for arrows, breadcrumb trail, evaluation bar,
  side selector, and promotion menu

Does not own:

- chess rules
- request scheduling
- engine integration
- canonical history state

Rationale:

The presentation layer should stay as stateless as practical. It may derive
render-only values, but it must not own gameplay or engine policy.

### Stable boundaries

The following boundaries are architectural and should remain stable through v1:

1. Presentation to interaction controller

UI components emit semantic intents such as select piece, hover piece, attempt
move, click breadcrumb, click arrow, confirm promotion, and flip side. They do
not manipulate domain state directly.

2. Interaction controller to game session domain

Validated gameplay-affecting actions are expressed as explicit commands such as
apply move, apply promotion move, apply atomic two-ply sequence, jump to
history node, and reset position.

3. Interaction controller to analysis coordinator

Transient piece-focused intent such as hover or selection is exposed so the
analysis coordinator can request or cancel piece-scoped analysis.

4. Analysis coordinator to engine service

All analysis passes through the typed engine-service API described in
`CHESSEXPERT.engine-contract.1.md`. No other module may send raw UCI commands.

5. Game session domain plus analysis coordinator to presentation layer

The UI renders from projections produced out of canonical chess state,
transient interaction state, and the latest valid analysis snapshot.

### Boundary decisions resolved in this section

This section resolves the following open decisions from section 1:

- the top-level runtime modules are the app shell, game session domain,
  interaction controller, analysis coordinator, engine service, and
  presentation layer
- the authoritative game state belongs to the game session domain
- the orchestration boundary between UI and engine belongs to the analysis
  coordinator, not to the UI and not to the engine service
- desktop hover and phone tap interactions are unified in the interaction
  controller rather than split into separate architectural paths

Two additional boundary choices are fixed here for the rest of the document:

- displayed arrows are treated as renderings of a unified analysis annotation
  model, not as unrelated feature-specific overlays
- engine-derived data may influence what the user sees, but it may never own
  or mutate the canonical game session directly

### Exit criteria for section 2

Section 2 is complete when:

- every major product concern has exactly one owning module
- the path from UI interaction to canonical state change is explicit
- the path from canonical state to engine analysis and back to rendering is
  explicit
- later sections can discuss state ownership and data flow without changing
  the subsystem split

## State model and ownership

This section defines the main state domains, assigns an owner to each one, and
describes how state moves between modules. The central rule is that only one
module owns each meaningful fact. Everything else must be derived from that
fact or kept as explicitly separate transient state.

The application state is divided into four categories:

- canonical session state
- transient interaction state
- engine-derived analysis state
- render-only derived view state

This separation resolves the main ownership question from section 1: engine
results and UI interactions may affect what is shown, but neither may become
the source of truth for the chess session itself.

### State domains

#### 1. Canonical session state

Owner:

- game session domain

Contains:

- current canonical position
- side to move inside the position
- move history from the start position
- breadcrumb truncation point implied by the current position
- selected side in the UI
- terminal-state facts derived from the current position

Why it is canonical:

This is the only state that defines what game position the application is
currently showing. If this state changes, analysis must be reconsidered and
most transient UI state must be invalidated.

Mutation rules:

- may change only through explicit domain commands
- may never be changed directly by the presentation layer
- may never be changed directly by engine results
- may accept atomic one-move and two-ply commits as first-class commands

Reset and invalidation rules:

- applying a move replaces the current position and extends history
- breadcrumb jump replaces the current position and truncates future history
- reset to root restores the start position and clears continuation history
- side flip changes selected side only and does not change the position or
  breadcrumb history

#### 2. Transient interaction state

Owner:

- interaction controller

Contains:

- hovered piece, if any
- selected piece, if any
- drag origin and drag target preview, if any
- pending destination square for click-to-move flows
- arrow hover state
- promotion menu visibility and pending promotion context
- device-mode-specific interaction flags needed to support desktop and phone
  affordances

Why it is separate:

This state is real application state, but it is not part of the chess session.
It exists to complete interaction flows. It must be free to reset aggressively
without changing the board position.

Mutation rules:

- changes only in response to user input or explicit invalidation caused by
  session changes
- may request analysis, but does not own analysis results
- may never directly commit gameplay changes without routing through a game
  session command

Reset and invalidation rules:

- any canonical position change clears drag state, stale hover state, and any
  selection that no longer refers to the current board
- entering a terminal position clears piece-focused interaction state and
  prevents new selection flows
- dismissing the promotion flow clears only promotion-related interaction state
- unhover or outside-tap events clear only the relevant local interaction
  state

#### 3. Engine-derived analysis state

Owner:

- analysis coordinator for application-visible analysis snapshot
- engine service for internal request execution state and cache contents

Contains at the coordinator level:

- current position-level analysis snapshot for the current canonical session
  context
- current piece-level analysis snapshot for the current interaction context
- request identity, freshness, completeness, and supersession metadata
- error state relevant to analysis delivery

Contains at the engine-service level:

- in-flight request execution state
- worker lifecycle state
- engine-side cache entries and freshness metadata

Why it is separate:

Analysis is derived from the board position and selected side, but it arrives
asynchronously and may be partial, stale, cached, or superseded. It therefore
cannot be folded into canonical game state.

Mutation rules:

- the analysis coordinator may replace the visible snapshot only for the latest
  valid request in a request family
- stale results are dropped rather than merged into unrelated positions
- cached results may be surfaced immediately, but remain marked as derived and
  replaceable by fresher results
- engine-service internal cache state is not directly writable by UI modules

Reset and invalidation rules:

- a canonical position change invalidates any prior position-level snapshot for
  display purposes
- a piece-hover or piece-selection change invalidates any prior piece-level
  snapshot for display purposes
- side flip invalidates display eligibility even when the board FEN is
  unchanged, because score normalization depends on the selected side
- terminal positions invalidate default arrow displays even if a cached
  analysis snapshot exists, but they may still reuse or request position-level
  evaluation data for the evaluation bar

#### 4. Render-only derived view state

Owner:

- presentation layer

Contains:

- board orientation
- projected arrow set to render at the current moment
- label visibility after overlap-priority rules are applied
- highlighted squares, highlighted piece states, and evaluation bar display
  values
- promotion menu placement and layout details

Why it is derived:

This state exists only to render the current frame. It should be recomputable
from canonical session state, transient interaction state, and analysis state.

Mutation rules:

- may be recalculated freely from upstream state
- should not be stored as authoritative application state unless needed for a
  strictly local rendering concern

### Ownership matrix

The ownership rules for the main facts are:

- board position: game session domain
- breadcrumb history: game session domain
- selected side in the UI: game session domain
- legal moves for the current position: derived by the game session domain
- terminal status: derived by the game session domain
- hovered piece and selected piece: interaction controller
- pending promotion context: interaction controller
- active analysis request identities: analysis coordinator
- latest visible analysis snapshot: analysis coordinator
- engine worker lifecycle and engine cache internals: engine service
- board orientation and rendered arrows: presentation layer as derived view
  state

### State flow

The stable state flow is:

1. A user action enters through the presentation layer.
2. The interaction controller updates transient interaction state and decides
   whether the action is only interactive or should become a domain command.
3. If gameplay changes, the game session domain mutates canonical session
   state.
4. Canonical session changes and piece-focused interaction changes are
   observed by the analysis coordinator.
5. The analysis coordinator issues or cancels engine requests through the
   engine service.
6. The engine service returns cached, partial, or complete analysis results.
7. The analysis coordinator publishes the latest valid analysis snapshot.
8. The presentation layer derives the current render model from canonical
   state, interaction state, and analysis state.

State does not move laterally between presentation components. Important
changes flow through owners and then outward through selectors or projections.

### Canonical versus derived rules

The following rules apply throughout the architecture:

1. The current position and history are canonical. They are never reconstructed
   from arrows, engine lines, or UI selection state.
2. Legal moves and terminal status are derived from the canonical position and
   belong conceptually to the game session domain.
3. Best move, best-trappy move, green-arrow candidates, grey-arrow annotations,
   and evaluation labels are derived from analysis state plus the canonical
   session context.
4. Board orientation is derived from selected side, not stored as a separate
   source of truth.
5. Displayed arrows are derived from a unified annotation model plus current
   interaction context and terminal-state gating.

### Invalidation rules across domains

The most important invalidation boundaries are:

1. Position-changing commands invalidate all visible piece-scoped interaction
   state and all analysis snapshots tied to the previous canonical position.
2. Breadcrumb jumps invalidate future-history continuations, piece focus, and
   current analysis display, then trigger fresh position analysis.
3. Side flips preserve canonical position and history, but invalidate analysis
   display because normalization and rendering orientation change.
4. Hover and selection changes do not invalidate canonical session state, but
   they may invalidate piece-level analysis.
5. Promotion completion resolves transient promotion state first, then applies
   a canonical move command, which in turn invalidates analysis and stale
   interaction context.

### Special ownership decisions

The following ownership decisions are fixed for the rest of the document:

1. The atomic two-ply green-arrow action is a single domain command owned by
   the game session domain, not two unrelated UI actions.
2. The interaction controller owns pending promotion state until a final move
   command can be issued.
3. The analysis coordinator owns latest-wins semantics and visible freshness
   state; the engine service only owns request execution and cache internals.
4. The presentation layer owns arrow overlap resolution as a render rule, but
   it does not own which analysis candidates exist.

### Boundary decisions resolved in this section

This section resolves the following open decisions from section 1:

- engine-derived results are separated from user-interaction state by making
  them distinct state domains with different owners
- stale and incremental analysis is represented as coordinator-owned analysis
  snapshots with request identity, completeness, and freshness metadata
- cache ownership is split deliberately: engine-service cache internals stay in
  the engine service, while application-visible freshness lives in the
  analysis coordinator
- the atomic two-ply green-arrow action is represented as a single canonical
  state mutation command, not an ad hoc UI-side sequence

### Exit criteria for section 3

Section 3 is complete when:

- every important fact in the application has exactly one owner
- canonical, transient, derived, and render-only state are clearly separated
- invalidation behavior is explicit for position changes, side flips, and
  piece-focused interaction changes
- section 4 can describe flows without redefining where any state lives

## Data-flow scenarios

This section validates the architecture through the required end-to-end flows.
Each scenario is written against the module and state boundaries from sections
2 and 3 to show that the design works without hidden state owners or ambiguous
cancellation rules.

Unless stated otherwise, each scenario assumes:

- the app shell has initialized the long-lived services
- the game session domain holds a valid canonical position
- the analysis coordinator enforces debounce and latest-wins semantics
- the presentation layer renders from canonical session state, interaction
  state, and the latest valid analysis snapshot

### Scenario 1: Normal move

This scenario covers a standard user move made by drag-and-drop or by
click-select followed by click-destination.

#### Trigger

The user attempts to move a piece on the board.

#### Flow

1. The presentation layer emits semantic input events such as piece selected,
   drag started, square targeted, or drag released.
2. The interaction controller updates transient interaction state for the in-
   progress gesture.
3. The interaction controller asks the game session domain whether the
   attempted move is legal in the current canonical position.
4. If the move is illegal:
   the game session domain rejects the command, the canonical session state is
   unchanged, and the interaction controller either preserves or clears the
   current selection according to the product spec.
5. If the move is legal and not a promotion:
   the interaction controller issues a single apply-move command to the game
   session domain.
6. If the move is a promotion:
   the interaction controller opens pending promotion state instead of issuing
   the final command immediately.
7. Once a promotion piece is chosen, the interaction controller issues the
   final promoted move command to the game session domain.
8. The game session domain updates the canonical position, extends history,
   recomputes terminal status, and publishes the new canonical session state.
9. The interaction controller clears stale drag, hover, selection, and
   promotion state that belonged to the prior position.
10. The analysis coordinator observes the new canonical position and cancels
    any in-flight position-level and piece-level analysis tied to the previous
    position.
11. After the 100-millisecond stable-position debounce, the analysis
    coordinator requests fresh position-level analysis from the engine service.
12. Cached results may be rendered immediately if available; fresher results
    may replace them later.
13. The presentation layer renders the new board position, breadcrumb trail,
    evaluation bar, and any newly available arrows.

#### State consequences

- canonical session state changes exactly once per committed move
- transient interaction state is cleared or reduced to the minimum needed for
  the next interaction
- visible analysis state for the previous position becomes invalid
- render-only state is recomputed from the new canonical position

#### Critical architectural checks

- engine results do not validate or commit the move
- promotion is split into transient pending state followed by a single
  canonical move command
- analysis restart is driven by canonical position change, not by raw UI input

### Scenario 2: Breadcrumb jump

This scenario covers jumping to an earlier move in history and truncating the
current continuation.

#### Trigger

The user clicks a breadcrumb entry or the root checkerboard icon.

#### Flow

1. The presentation layer emits a semantic breadcrumb-selection event.
2. The interaction controller converts the event into a domain command:
   jump-to-history-node or reset-to-root.
3. The game session domain resolves the target history node, replaces the
   current canonical position with the target position, and truncates future
   continuation history beyond that node.
4. Terminal status and legal-move facts are recomputed from the new canonical
   position.
5. The interaction controller clears transient piece-focused interaction state,
   because any prior selection or hover belonged to a different position.
6. The analysis coordinator cancels all in-flight requests associated with the
   previously displayed position.
7. The analysis coordinator checks for a cache hit using the new position,
   selected side, and relevant analysis mode.
8. If a cached snapshot exists, it is published immediately as derived,
   potentially stale analysis.
9. A background refresh may still be requested for the target position.
10. The presentation layer renders the truncated breadcrumb trail, the jumped-
    to board position, and any analysis that is valid for that position.

#### State consequences

- canonical session state changes to an existing earlier position
- future continuation history is discarded as part of the command
- interaction state is cleared because it is not portable across positions
- position-level analysis is replaced by the snapshot for the new target

#### Critical architectural checks

- breadcrumb navigation is a canonical state mutation, not a render-only jump
- truncation semantics belong to the game session domain, not the UI
- cache reuse is optional optimization layered on top of the canonical jump

### Scenario 3: Side flip

This scenario covers changing the selected side in the UI without changing the
board position.

#### Trigger

The user changes the side selector from white to black or from black to white.

#### Flow

1. The presentation layer emits a side-flip event.
2. The interaction controller forwards that intent as a flip-selected-side
   command to the game session domain.
3. The game session domain updates selected side while leaving the canonical
   position and breadcrumb history unchanged.
4. The presentation layer immediately re-derives board orientation from the
   newly selected side.
5. The interaction controller clears transient interaction state that is no
   longer meaningful after the orientation and ownership change, including
   hovered piece and piece-scoped selection state.
6. The analysis coordinator treats the currently displayed analysis as no
   longer eligible for display because score normalization and move semantics
   are defined from our side.
7. The analysis coordinator requests fresh position-level analysis keyed by the
   same position but the new selected side.
8. The engine service may return a cached result immediately if the same
   position-plus-side combination was already analysed.
9. The presentation layer rerenders the evaluation bar, arrows, and labels
   using the new perspective.

#### State consequences

- canonical chess position is unchanged
- selected side changes inside canonical session state
- render orientation changes immediately
- analysis state is invalidated for display and re-requested under a new cache
  key

#### Critical architectural checks

- side flip is not a pure presentation concern because it affects score
  normalization and cache identity
- side flip must not mutate breadcrumb history or the board position
- position-level analysis and piece-level analysis both become stale for the
  prior selected side

### Scenario 4: Best-trappy display

This scenario covers the default analysis display when it is our turn and the
application must show the best trappy move plus the green replies that would
follow it.

#### Trigger

A stable board position is displayed and it is our turn.

#### Flow

1. The game session domain publishes a canonical position whose side to move
   matches the currently selected side.
2. After the stable-position debounce, the analysis coordinator chooses the
   `best-trappy` analysis mode.
3. The analysis coordinator issues a request to the engine service using the
   current position and selected side.
4. The engine service evaluates the legal moves, computes absolute deltas,
   computes second-move absolute deltas for resulting positions, and applies
   the tie-breaking rules from the product spec.
5. The engine service returns a best-trappy move and the opponent replies that
   would be shown after that move.
6. The analysis coordinator stores the returned result as the latest valid
   position-level analysis snapshot.
7. The presentation layer derives a unified annotation model from the
   snapshot.
8. The presentation layer renders:
   the large black arrow for the selected best-trappy move and the green arrows
   for the opponent replies that satisfy the product rules.
9. If later partial or fresher results supersede the initial snapshot, the
   analysis coordinator replaces the visible snapshot and the presentation
   layer rerenders the annotations.

#### State consequences

- canonical session state does not change
- analysis state becomes the primary driver of visible arrows
- render-only state derives black and green arrows from a single annotation
  source

#### Critical architectural checks

- best-trappy selection belongs to analysis, not to the presentation layer
- green arrows on our turn are derived from the chosen best-trappy move only
- no move is committed during this scenario; it is analysis display only

### Scenario 5: Green-arrow two-ply click

This scenario covers clicking a green reply arrow while it is our turn, which
must commit the best-trappy move and the chosen opponent reply atomically.

#### Trigger

The user clicks one of the green reply arrows shown as part of the best-trappy
display.

#### Flow

1. The presentation layer emits a semantic arrow-clicked event with the
   identity of the selected green reply annotation.
2. The interaction controller resolves that event against the latest valid
   analysis snapshot and confirms that the clicked arrow belongs to the active
   best-trappy display.
3. The interaction controller rejects the action if the analysis snapshot is
   stale, superseded, or no longer matches the current canonical position.
4. If the action remains valid, the interaction controller constructs a single
   domain command containing the best-trappy move and the selected opponent
   reply.
5. The game session domain validates the command only against canonical chess
   state and command shape, not against analysis freshness.
6. If canonical validation fails because the position has changed or the moves
   are no longer legal, the command is rejected and no canonical state
   changes.
7. If canonical validation succeeds, the game session domain applies both plies as one
   atomic canonical state transition.
8. History is extended by two moves in one indivisible update.
9. Terminal status is recomputed for the resulting position.
10. The interaction controller clears transient interaction state associated
    with the previous position.
11. The analysis coordinator cancels all prior analysis for the old position
    and schedules new position-level analysis for the resulting position.
12. The presentation layer rerenders the board and breadcrumb trail reflecting
    both moves already committed.

#### State consequences

- canonical session state changes once, but history grows by two plies
- no intermediate visible state exists in which only the best-trappy move has
  been committed
- prior analysis is invalidated immediately after the atomic command succeeds

#### Critical architectural checks

- atomicity belongs to the game session domain, not to UI timing
- the interaction controller must guard against stale-arrow clicks
- the breadcrumb trail must reflect both plies as one completed action result

### Scenario 6: Hover or piece selection

This scenario covers desktop hover and phone piece selection for showing grey
piece-scoped arrows when it is our turn.

#### Trigger

The user hovers one of our pieces on desktop or selects one of our pieces on
phone.

#### Flow

1. The presentation layer emits a semantic piece-focused event.
2. The interaction controller updates transient interaction state to reflect
   the newly focused piece.
3. The interaction controller checks whether the board is terminal and whether
   the focused piece belongs to our side.
4. If the board is terminal or the piece is not eligible, the interaction
   controller clears or ignores the focus and no analysis is requested.
5. If the piece is eligible, the analysis coordinator starts a piece-level
   debounce window.
6. If the user changes hover target, clears selection, changes side, or moves
   the board before the debounce expires, the pending request is cancelled.
7. If the piece remains focused after the debounce, the analysis coordinator
   issues a `piece-moves` request keyed by the current position, selected side,
   and piece square.
8. The engine service returns move annotations for all legal moves of that
   piece, including move delta and opponent second-best delta.
9. The analysis coordinator publishes the piece-level snapshot only if it still
   matches the latest focused piece.
10. The presentation layer derives grey arrows from the piece-level snapshot
    and applies the normal label-visibility rules.
11. When the user unhovers, deselects, or changes the board position, the
    interaction controller clears the piece focus and the analysis coordinator
    invalidates the piece-level display.

#### State consequences

- canonical session state is unchanged
- transient interaction state drives whether piece-scoped analysis is eligible
- piece-level analysis is strictly subordinate to the current focus context
- grey arrows disappear as soon as the focus context becomes invalid

#### Critical architectural checks

- desktop hover and phone tap are unified as piece-focus state, not separate
  analysis architectures
- piece-scoped analysis never outlives the focus context that requested it
- grey-arrow rendering is impossible in terminal positions by state gating,
  not by ad hoc component checks alone

### Cross-scenario guarantees

The six scenarios above rely on the following guarantees across the whole
architecture:

1. The game session domain is the only owner of canonical position and history
   mutation.
2. The interaction controller is the only owner of transient selection,
   hover, drag, and promotion state.
3. The analysis coordinator is the only owner of request scheduling,
   supersession, and visible analysis freshness.
4. The engine service is the only module allowed to speak UCI and own engine
   cache internals.
5. The presentation layer renders from state projections and emits semantic
   intents, but does not decide gameplay legality or engine policy.

### Exit criteria for section 4

Section 4 is complete when:

- every required flow can be described without inventing new state owners
- cancellation and invalidation behavior is explicit in each asynchronous flow
- no scenario requires the presentation layer to own canonical business logic
- no scenario requires the engine service to mutate gameplay state directly

## Performance and caching strategy

This section defines how the architecture meets the requirement that display-
relevant engine computations should respond within 0.5 seconds or less after a
board position becomes stable. The performance strategy is based on four
principles:

- avoid unnecessary analysis work
- start analysis only when state is stable enough to matter
- reuse prior work immediately when safe
- ensure stale work never delays or overrides more relevant work

It relies on the module boundaries already established:

- the game session domain defines when canonical state changes
- the interaction controller defines when piece-focused intent changes
- the analysis coordinator owns debounce, prioritization, cancellation, and
  visible freshness
- the engine service owns worker execution, engine-side cache entries, and UCI
  request efficiency

### Performance goals

The architecture targets the following user-visible behavior:

1. Position-level analysis starts only after the board has been stable for
   100 milliseconds.
2. Piece-level analysis starts only after the relevant hover or selection has
   remained stable for 100 milliseconds.
3. Cached results for a previously analysed state are eligible for immediate
   display.
4. Fresh analysis may continue in the background and replace cached or partial
   results when newer valid output arrives.
5. Stale requests must never block or overwrite the latest display state.

The 0.5-second target is a display target, not a guarantee that every engine
request fully completes inside 0.5 seconds. The design therefore optimizes for
earliest valid display first and refinement second.

### Request families and priority

The analysis coordinator manages two request families:

- position-level analysis
- piece-level analysis

Within those families, request priority is:

1. current position-level request for the displayed canonical position
2. current piece-level request for the actively focused piece
3. background refresh for cached position-level results

This ordering reflects the product behavior:

- the default board evaluation and main arrows are always the highest-priority
  derived output
- grey-arrow detail is useful but subordinate to the current board position
- background refresh exists only to improve freshness and must yield to new
  foreground work

The architecture does not require true parallel engine searches in v1. Because
the baseline engine contract uses a single Stockfish worker, priority is
enforced by cancellation and latest-wins delivery rather than by concurrent
search execution.

### Debounce strategy

The debounce rules from the product spec are architectural, not incidental.

#### Stable-position debounce

- starts on move commit, breadcrumb jump, reset, or side flip
- runs for 100 milliseconds
- resets whenever canonical session state changes again before expiry
- triggers a position-level request only if the same canonical position and
  selected side are still current when the debounce expires

#### Piece-focus debounce

- starts when a valid piece-focus interaction becomes active
- runs for 100 milliseconds
- resets when the focused piece changes, focus is cleared, the side changes,
  or the canonical position changes
- triggers a piece-level request only if the same focus context is still valid
  when the debounce expires

Why debounce lives in the coordinator:

The debounce policy is tied to analysis request relevance, not to raw browser
events. It therefore belongs in the analysis coordinator rather than in UI
components or in the engine service.

### Cancellation strategy

Cancellation is the primary mechanism for protecting responsiveness in the
single-worker baseline.

#### Position-level cancellation

- any new canonical position invalidates the previously active position-level
  request
- any side flip invalidates the previously active position-level request even
  when the FEN is unchanged
- background refresh for an old position is cancelled as soon as a new current
  position needs foreground work

#### Piece-level cancellation

- any focus change invalidates the previous piece-level request
- any canonical position change invalidates the previous piece-level request
- any side flip invalidates the previous piece-level request
- piece-level analysis is cancelled immediately when the board becomes terminal

#### Delivery cancellation

Cancellation has two layers:

1. coordinator-side cancellation
   a result is barred from publication if its request identity is no longer
   current for that request family
2. engine-side cancellation
   the engine service sends `stop` when the superseded request is the actively
   running worker search

This split is necessary because a stale request can become irrelevant before
the worker fully stops, and the UI must not wait for physical engine shutdown
before moving on.

### Time-budget strategy

The engine contract already defines soft budgets. The architectural policy is
to use them as foreground defaults and allow modestly larger budgets only for
background refresh.

Foreground defaults:

- `position-summary`: 250 milliseconds
- `best-trappy`: 400 milliseconds
- `piece-moves`: 250 milliseconds

Background refresh:

- may extend up to 500 milliseconds when the foreground path already has a
  cached result to show

Budget rationale:

- `best-trappy` is more expensive because it may require evaluating many legal
  moves and resulting replies
- `position-summary` and `piece-moves` must stay cheaper because they are more
  frequent and more latency-sensitive
- background refresh is allowed a longer budget only because it is not on the
  critical path to first visible feedback

The analysis coordinator may lower a requested budget when the UI is already
under rapid change and may increase only within the engine-contract limits for
background refresh cases.

### Cache architecture

Caching is split across two layers with different purposes.

#### Layer 1: Engine-service cache

Owner:

- engine service

Purpose:

- store reusable analysis results keyed exactly as required by the engine
  contract
- hide engine-specific storage and freshness bookkeeping from the rest of the
  application
- return cached results immediately when available

Cache key:

- full FEN
- selected side in the UI
- analysis mode
- selected piece square for piece-scoped analysis

Stored payload:

- typed analysis result data
- completeness state
- freshness metadata
- enough request metadata to decide whether a background refresh is useful

#### Layer 2: Coordinator-visible snapshot state

Owner:

- analysis coordinator

Purpose:

- track which cached or fresh result is currently eligible for display
- expose freshness and loading status to the presentation layer
- decide whether a cache hit is sufficient or should trigger background
  refresh

Stored payload:

- latest published result per request family
- `fromCache`, `complete`, and supersession metadata
- visible loading and refreshing state

Why the cache is split:

The engine service should own reusable analysis data. The coordinator should
own display relevance. Combining both responsibilities would make the engine
service an application-state controller.

### Cache reuse policy

The reuse policy is intentionally aggressive for first paint and conservative
for correctness.

#### Reuse allowed immediately when

- the cache key exactly matches the current request context
- the cached result is structurally compatible with the requested mode
- if the board is terminal, the cached result is used only for still-valid
  outputs such as the evaluation bar, not for suppressed default arrows

#### Reuse displayed as

- immediate analysis snapshot with `fromCache = true`
- possibly `complete = false` if the cached entry is partial
- eligible for replacement by a fresher result from a later request with the
  same cache key

#### Reuse not allowed when

- selected side changed and the cache key therefore changed
- piece focus changed and the piece-scoped cache key no longer matches
- the canonical position changed in any way, including clocks and rights that
  affect FEN identity
- the visible UI mode changed so much that a different analysis mode is needed

The application does not attempt approximate cache reuse across similar
positions. Exact identity is required to prevent subtle score or legality
errors.

### Background refresh policy

Background refresh is permitted only after a cache hit or partial result has
already produced a valid visible snapshot.

It should be used when:

- a cached result exists but is incomplete
- a cached result is complete but old enough that improvement is worthwhile
- the engine service indicates that a stronger result could likely be produced
  within the longer background budget

It should not be used when:

- the user is rapidly traversing positions and the foreground request itself is
  unstable
- a new canonical position or side change has already made the current request
  low-value
- the worker is needed for a higher-priority foreground request

The coordinator may mark the UI as refreshing, but refreshing must not block
interaction or the use of the cached display.

### Partial-result strategy

The product spec allows incremental results. The architecture treats them as
first-class but constrained.

Partial results are publishable when:

- they are valid for the latest active request identity
- they contain enough data for the specific rendering mode to show something
  meaningful

Examples:

- a position-level snapshot with best move and score before all low-delta
  opponent moves are known
- a best-trappy snapshot with a current leading candidate that may still be
  replaced by deeper analysis

Piece-level exception:

- piece-level analysis for grey arrows is not publishable until all legal moves
  for the focused piece are available with consistent scores

Partial results are not publishable when:

- they would violate product semantics by showing a misleadingly incomplete set
  as if it were final
- they belong to a superseded request
- they contain only a subset of legal moves for a grey-arrow piece-level view

The coordinator must always distinguish partial from complete in visible state
so that later refinement is expected and safe.

### Mode-specific performance policy

#### Position summary when it is the opponent's turn

- use `position-summary`
- start with the engine-contract MultiPV baseline
- grow search coverage only as needed to identify all moves within the
  absolute-delta threshold
- prefer early publication of best move and score, then refine the small green
  set if needed

#### Best-trappy display when it is our turn

- use `best-trappy`
- spend the largest foreground budget here because this mode drives the core
  differentiated feature of the product
- allow one root search plus follow-up searches, as permitted by the engine
  contract
- publish the leading valid result as soon as the tie-breaking outcome is
  stable enough for display

#### Piece-focus analysis

- use `piece-moves`
- debounce aggressively to avoid engine churn from rapid hover motion
- cancel immediately on focus loss
- never let piece-focused work delay a newly required position-level request

### Rendering-performance policy

Performance is not only about engine time. The presentation layer must also
avoid unnecessary rerender churn.

The rendering policy is:

- recompute render-only projections from compact selectors, not directly from
  raw worker event streams
- update only when canonical session state, relevant interaction state, or the
  published analysis snapshot changes
- keep arrow overlap resolution and label-priority logic in the render layer,
  where it can be recalculated cheaply without re-running engine analysis

This keeps expensive computation in the engine service and cheap projection in
the presentation layer.

### Failure and degradation policy

If analysis is slow, interrupted, or temporarily unavailable, the application
should degrade by preserving interaction correctness first.

Required behavior:

- the board remains usable for legal moves even if analysis is missing
- cached results may remain visible until superseded if they still match the
  current request context
- missing or delayed analysis must never block breadcrumb navigation, side
  flips, or move entry
- engine errors are surfaced as analysis-state failures, not as corruption of
  canonical session state

This policy is important because the user-visible product still needs to work
as a chess interaction tool even if engine responsiveness drops temporarily.

### Decisions resolved in this section

This section resolves the remaining performance-heavy open decisions from
section 1:

- cache ownership is concretized as engine-service cache storage plus
  coordinator-owned visible freshness state
- stale and incremental analysis is concretized as latest-wins publication of
  cached, partial, and complete snapshots
- performance responsibility is split explicitly: the coordinator owns request
  timing and relevance, while the engine service owns worker execution
  efficiency

### Exit criteria for section 5

Section 5 is complete when:

- the path from state change to debounced request is explicit
- the path from cache hit to immediate display and optional background refresh
  is explicit
- cancellation rules are strong enough to protect responsiveness in the
  single-worker baseline
- mode-specific performance policy is concrete enough to guide implementation

## Testing and implementation phases

This section defines how the architecture should be verified and how delivery
should be staged. The test strategy is organized around architectural risks,
not framework internals. The implementation phases are ordered so that each
phase produces a stable foundation for the next one.

The governing rule is:

- implement and test canonical state and architectural boundaries before adding
  richer analysis behavior on top of them

This ordering matters because the highest-cost failures are not cosmetic. They
are state corruption, stale analysis publication, broken atomicity, and
unclear ownership between UI and engine integration.

### Test strategy overview

The test plan is divided into five layers:

1. domain tests
2. coordinator and interaction tests
3. engine-service contract tests
4. integration flow tests
5. targeted performance and regression tests

Each layer protects a different architectural boundary.

### 1. Domain tests

Target:

- game session domain

Purpose:

- verify canonical chess-session mutation rules independent of UI and engine
- prove that history, truncation, side flip, terminal detection, and atomic
  two-ply commits behave correctly

Required coverage:

- apply legal move
- reject illegal move without mutating canonical session state
- promotion command handling
- breadcrumb jump and continuation truncation
- reset to root
- side flip without board-position mutation
- terminal position detection and board-lock semantics
- atomic two-ply green-arrow commit as one canonical transition

Why this layer matters:

If these tests are weak, later integration tests can pass while the product
still has broken state ownership at its core.

### 2. Coordinator and interaction tests

Target:

- interaction controller
- analysis coordinator

Purpose:

- verify transient-state behavior, debounce rules, cancellation, and
  latest-wins semantics without depending on a real engine

Required coverage:

- piece selection, hover, drag, and promotion interaction transitions
- interaction reset on canonical position change
- stable-position debounce behavior
- piece-focus debounce behavior
- cancellation of stale position-level requests
- cancellation of stale piece-level requests
- side-flip invalidation of existing analysis snapshots
- rejection of stale green-arrow clicks
- publication of cached, partial, and complete results under latest-wins rules

Preferred test style:

- use fake timers for debounce behavior
- use a deterministic fake engine-service adapter that can emit cached,
  partial, delayed, and out-of-order results

Why this layer matters:

Most subtle architecture failures in this product are orchestration failures,
not raw move-legality failures.

### 3. Engine-service contract tests

Target:

- engine service
- worker-backed UCI adapter

Purpose:

- verify compliance with `CHESSEXPERT.engine-contract.1.md`
- protect the boundary that hides UCI details from the rest of the app

Required coverage:

- worker lifecycle startup and recovery
- request-to-UCI sequencing
- `stop` behavior on cancellation
- score normalization from our side
- mate-score mapping
- cache-key construction
- typed result shape for `position-summary`, `best-trappy`, and `piece-moves`
- handling of partial `info` lines and final `bestmove`
- exact-match cache reuse behavior

Preferred test style:

- use a mock UCI transcript harness for most cases
- reserve real Stockfish-backed tests for a small number of smoke-level checks

Why this layer matters:

This is the highest-risk integration boundary and the least desirable place to
debug only through end-to-end UI tests.

### 4. Integration flow tests

Target:

- full application flow across modules

Purpose:

- verify that the major user-facing scenarios from section 4 work end to end
  with the chosen ownership model intact

Required coverage:

- normal move
- breadcrumb jump
- side flip
- best-trappy display
- green-arrow two-ply click
- hover or piece selection

Assertions should focus on:

- resulting canonical position and history
- visible evaluation and arrow state
- invalidation of stale interaction or stale analysis
- absence of intermediate invalid board states during atomic flows

Why this layer matters:

These tests prove that the architecture works as a system rather than only as
isolated modules.

### 5. Targeted performance and regression tests

Target:

- cross-cutting behavior under timing and churn

Purpose:

- verify the architectural performance promises without overfitting to exact
  machine-dependent engine timings

Required coverage:

- debounced analysis starts only after the specified stability window
- superseded requests do not publish stale results
- cached results appear before slower refresh results when available
- piece-hover churn does not flood the engine with durable requests
- position-level requests preempt lower-priority work in the single-worker
  baseline

Recommended style:

- treat timings as bounded behavior around debounce and priority, not as exact
  wall-clock engine-performance benchmarks

Why this layer matters:

The product promise depends on perceived responsiveness, and responsiveness is
mostly a property of scheduling correctness, not only raw engine speed.

### Test data strategy

The architecture benefits from a curated set of chess positions rather than
ad hoc test setup in every file.

The shared position set should include:

- normal non-terminal middlegame positions
- promotion-ready positions
- terminal positions
- positions with multiple low-delta replies for opponent-turn green arrows
- positions where best-trappy tie-breaking matters
- positions where grey-arrow data is non-trivial for one selected piece

The goal is to make scenario tests readable and to ensure the same semantic
cases are exercised consistently across layers.

### What should not be over-tested

The test plan should avoid spending most effort on low-value duplication.

Specifically:

- do not rely only on end-to-end tests to validate domain rules that can be
  proved more cheaply in domain tests
- do not snapshot-test the entire UI for every engine state change
- do not make architecture correctness depend on brittle exact-depth or exact-
  node-count assumptions from Stockfish

This keeps the suite focused on behavioral guarantees rather than incidental
implementation details.

### Implementation phases

The implementation should proceed in six phases.

Each phase should end with working software and a stable test boundary before
the next phase begins.

#### Phase 1: Canonical session foundation

Deliver:

- game session domain
- canonical position and history model
- breadcrumb truncation and reset behavior
- side-selection state
- terminal-state derivation

Tests required before moving on:

- domain tests for move application, history mutation, side flip, reset,
  breadcrumb jump, and terminal detection

Exit condition:

- the application can represent and mutate the chess session correctly without
  any engine integration

#### Phase 2: Interaction foundation

Deliver:

- interaction controller
- piece selection, drag, tap, hover, and promotion flows
- presentation layer wiring sufficient to exercise move entry and selection

Tests required before moving on:

- interaction-controller tests for selection, illegal move no-op behavior,
  promotion flow, and transient-state clearing on canonical changes

Exit condition:

- the board is interactively usable as a chess UI without analysis

#### Phase 3: Engine-service integration

Deliver:

- worker-backed engine service
- typed request and result interface
- score normalization
- request cancellation support
- engine-service cache

Tests required before moving on:

- engine-contract tests for worker lifecycle, UCI sequencing, typed result
  mapping, normalization, and exact-key cache reuse

Exit condition:

- the engine boundary is stable and can be consumed without leaking UCI
  details upward

#### Phase 4: Analysis coordinator and default board analysis

Deliver:

- analysis coordinator
- stable-position debounce and cancellation
- position-level analysis publication
- opponent-turn green-arrow display and our-turn best-trappy display

Tests required before moving on:

- coordinator tests for debounce, latest-wins, cache-first publication,
  background refresh policy, and stale-result rejection
- integration tests for side flip, breadcrumb jump, and best-trappy display

Exit condition:

- the application shows correct board-level analysis tied to canonical state
  and selected side

#### Phase 5: Piece-scoped analysis and atomic two-ply action

Deliver:

- piece-focused grey-arrow analysis
- desktop and phone focus unification
- stale green-arrow click protection
- atomic two-ply green-arrow command path

Tests required before moving on:

- coordinator tests for piece-focus debounce and cancellation
- integration tests for hover or piece selection and green-arrow two-ply click

Exit condition:

- all primary interactive analysis features from the product spec work through
  the intended architectural boundaries

#### Phase 6: Hardening and performance refinement

Deliver:

- targeted performance tuning
- failure-state handling and degradation behavior
- regression coverage for race conditions and cache edge cases
- final cleanup of rendering efficiency and test reliability

Tests required before completion:

- targeted performance and regression tests covering churn, stale result
  suppression, and cache-refresh behavior

Exit condition:

- the product is stable enough that remaining work is refinement rather than
  architectural correction

### Milestone checkpoints

The most important go or no-go checkpoints are:

1. After phase 1, canonical session state must be trustworthy.
2. After phase 3, the engine boundary must be trustworthy.
3. After phase 4, board-level analysis publication must be trustworthy.
4. After phase 5, the product-specific interaction features must be
   trustworthy.

If one of these checkpoints fails, the boundary in that phase should be fixed
before more layers are added on top.

### Decisions resolved in this section

This section resolves the final open architecture question from section 1:

- testing and milestones are now tied to the stabilized module boundaries,
  state ownership model, and data-flow semantics rather than being listed as
  generic project tasks

It also fixes the implementation order for the rest of the project:

- canonical session state first
- interaction next
- engine boundary next
- coordinator-driven analysis next
- feature-complete interactive analysis after that
- hardening last

### Exit criteria for section 6

Section 6 is complete when:

- each major module has a corresponding test responsibility
- each critical scenario from section 4 is covered by at least one integration
  test path
- the implementation phases build upward from stable lower layers
- the architecture document now provides a defensible basis for execution
