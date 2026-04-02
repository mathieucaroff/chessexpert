# Chess Expert Specification

## Graphical User Interface

The GUI consists of:

- A chessboard with movable pieces on it
- Arrows in eight colors plus greys, in two sizes, with the ability to display
  text on them
- A game history breadcrumb trail
- A white and black evaluation bar, with the numeric evaluation displayed as
  text in the middle
- A chess color (side) selector: white pieces or black pieces

The evaluation score must be positive for the selected side, not only for
white.

We'll call "our side" the side selected by the selector.

### Affordance of the GUI

- Whenever the mouse hovers over a piece, it is highlighted with a white
  shadow. Pieces that have been clicked for movement are also highlighted.
- Arrows drawn above the board become lighter when hovered by the mouse.

### Interactivity of the GUI

- Pieces can be moved by click and drag or by click and click.
- All arrows drawn above the board correspond to a move. Clicking on an arrow
  plays the move.
- The breadcrumb trail lists all the moves that have been played from the start
  position. Clicking on a move brings the board back to that position and
  truncates the breadcrumb trail, thereby allowing new continuations to be
  explored. A "checkerboard" icon appears at the root of the breadcrumb trail;
  clicking it resets the board to the start position.
- The evaluation bar always displays the score evaluation of the currently
  displayed position.
- Changing the color using the chess color selector flips the board without
  changing the position, and therefore without changing the breadcrumb trail.

### Chessboard details

- When promoting a pawn, display a vertical menu with four squares of the same
  color, and going from top to bottom, a queen, a rook, a bishop and a knight.
- An illegal piece drop cancels the move and returns the piece to its original
  position. It is a no-op.
- Selecting a piece through click or tap, then clicking or tapping a square the
  piece cannot move to, does nothing. The piece stays selected.
- Any terminal position locks the board.
- Terminal positions include checkmate, stalemate, threefold repetition, the
  fifty-move rule, and insufficient material.
- In a terminal position, pieces cannot be selected, no arrow appears when
  hovering a piece, and no green, black, or grey arrow appears by default.

## Concepts

### Score

Score is a synonym for evaluation. Both words are meant in the context of the
Stockfish engine computations.

For all computations in this specification, engine evaluations must be
converted into a single numeric score expressed from our side.

For non-mating lines, the score is the centipawn evaluation.

For mating lines, the score is defined directly as follows:

- mate in $n$ for our side has score $4000 - n$
- mate in $n$ against our side has score $-4000 + n$

This makes every position score numeric and comparable. In particular, any
forced mate for our side has a positive score greater than any non-mating
score, and any forced mate against our side has a negative score smaller than
any non-mating score.

### Absolute delta

For a move in a given position, the **absolute delta** is the absolute value of
the difference between the score of the best move and the score of that move.

The best move therefore always has an absolute delta of 0.0.

### Second move absolute delta

In a given position, the **second move absolute delta** is the absolute delta
of the second-best move.

It measures how much worse the second-best move is, compared to the best move,
according to the engine evaluation.

### Best trappy move

When it is our turn, we evaluate every legal move to determine the
**best trappy move**.

For a legal move, its **trappiness** is defined as:

the second move absolute delta of the resulting position minus the absolute
delta of the move itself.

In other words, a move is trappy if it gives up little compared to the best
move in the current position, while leading to a position in which the
second-best reply is much worse than their best reply.

The best move always has a positive trappiness, since its absolute delta is 0.
Other moves can have negative trappiness.

The **best trappy move** is the legal move with the highest trappiness in the
current position.

## Engine and arrows

- Arrows display two numbers: at the start of the arrow, the delta score of
  the move, and at the tip of the arrow, the delta score of the opponent
  side's
  second-best move after that move.
- All arrow labels are expressed from our side's perspective, using the score
  definition above.
- Delta score labels are displayed in pawns, rounded to a single decimal digit,
  which must always be present. Positive values must always display a leading
  plus sign, and negative values must display a leading minus sign.
- If a displayed score is exactly zero, it is shown as `0.0`.
- When a delta corresponds to a mating line, it must be displayed as a mate
  label rather than as its converted numeric score. Use `#<n>` for mate in `n`
  for our side and `*<n>` for mate in `n` against our side.
- If two arrow labels overlap, the label belonging to the higher-priority
  arrow remains visible and the other label is hidden. Priority is, from
  highest to lowest: hovered arrow, large black arrow, large green arrow,
  small green arrows, grey arrows. If both arrows have the same priority, both
  labels are hidden.
- When it is the opponent's turn, display the best move with a large green
  arrow, and all the moves whose absolute delta is less than 50 are
  displayed as small green arrows.
- When it is our turn, we display the **best trappy move** with a large black
  (or dark) arrow, and we also display all the green arrows that would be
  visible if it was the opponent's turn had we played our best trappy move.
- The green arrows shown on our turn are computed only from the single
  selected best trappy move.
- If several legal moves tie for the highest trappiness, the selected best
  trappy move is the one with the smallest absolute delta. If a tie still
  remains, choose the move with the best resulting score. If a tie still
  remains, choose the move with lexicographically smallest UCI notation.
- Clicking a green arrow shown on our turn commits the full two-ply sequence
  atomically: first the best trappy move, then the selected opponent reply.
  Both moves must be added to the board state and the breadcrumb trail as one
  indivisible action.
  Note that clicking a green arrow in this case plays two moves on the board
  and in the breadcrumb trail.
- Finally, at our turn, whenever we hover or select one of our pieces, all the
  moves that it can make are shown in grey with the usual two numbers visible.

## Engine computations

All the computations necessary to display a position should target a response
time of 0.5 seconds or less after the board position becomes stable. The
computation depth should be adjusted continuously to track that target.

- A board position is considered stable 100 milliseconds after the last move,
  board reset, breadcrumb click, or side-selector change.
- Engine analysis for a stable board position must start only after that
  100-millisecond debounce interval.
- Hover-triggered analysis for grey arrows must also use a 100-millisecond
  debounce interval.
- Any running hover-triggered analysis must be cancelled immediately when the
  hovered piece changes, when the piece is unhovered, or when the board
  position changes.
- Any running position analysis must be cancelled immediately when the board
  position changes.
- Results may appear incrementally. As soon as a valid partial result is
  available, the board may render it, and later results from the same analysis
  may refine the displayed arrows and scores.
- Previously analysed positions must be cached by full position state,
  including side to move, castling rights, en passant rights, and move clocks.
  Re-visiting a cached position must reuse the cached result immediately while
  a fresher analysis may run in the background.
- The engine must analyse at least the top two moves in every displayed
  position.
- When it is the opponent's turn, the engine must analyse enough moves to
  determine the best move and all moves whose absolute delta is less than 50.
- When it is our turn, the engine must analyse enough moves to determine the
  best trappy move among all legal moves.
- When a piece is hovered or selected on our turn, the engine must analyse all
  legal moves of that piece well enough to provide the two displayed numbers
  for each grey arrow.

## Phone GUI

The affordance effects are not available on phones, except for pieces being
selected.

- On phones, piece movement is performed only through tap-to-select and
  tap-to-destination. Drag-and-drop is not required.
- On phones, tapping one of our pieces reveals the grey arrows for that piece,
  if any are available.
- On phones, tapping a displayed arrow plays the move corresponding to that
  arrow.
- On phones, green arrows shown after the best trappy move are revealed in the
  same way as on desktop, but they are selected by tap rather than by hover.
- On phones, the promotion menu must remain a vertical menu with four squares,
  but it must be fully visible on screen and selectable by tap.
- Tapping anywhere outside the selected piece, the visible arrows, or the
  promotion menu clears the current selection.
