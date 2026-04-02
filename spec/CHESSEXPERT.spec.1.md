# Chess Expert Specification

## Graphical User Interface

The GUI consists of

- A chessboard with movable pieces on it
- Arrows of eight colors+greys and two sizes with the ability to display text on them
- A game history breadcrumbs
- A white and black evaluation bar, with the numeric evaluation displayed as
  text in the middle
- A chess color (side) selector: white pieces or black pieces

Note the evaluation of the score must be positive for the selected side, not
positive only for white.

We'll call "our side" the side selected by the selector.

### Affordance of the GUI

- Whenever the mouse hovers a piece it is highlighted by a white shadow. Pieces
  that has been clicked for movement are also highlighted.
- Arrows drawn above the board take a lighter color when hovered by the mouse

### Interactivity of the GUI

- Pieces can be moved by click and drag or by click and click.
- All arrows drawn above the board correspond to a move. Clicking on an arrow
  plays the move.
- The breadcrumbs lists all the moves that have been played from the start
  position. Clicking on a move brings the board back to that position and
  truncates the breadcrumbs, thereby allowing new continuations to be explored.
  is a "checkerboard" icon at the root of the breadcrumbs which resets the board
  to the start position when clicked.
- The evaluation bar always displays the score evaluation of the currently
  displayed position
- Changing the color using the chess color selector flips the board without
  changing the position hence without changing the breadcrumbs

### Chessboard details

- When promoting a pawn, display a vertical menu with four squares of the same
  color, and going from top to bottom, a queen, a rook, a bishop and a knight.
- Illegal piece drops cancels the move and brings the piece back to its
  position. It's a no-op.
- Selecting a piece through click or tap then clicking or tapping a square the
  piece cannot go to does nothing. The piece stays selected.
- Checkmating any king locks the board: pieces cannot be selected, no arrow
  appears when hovering a piece and no green or blak arrow shows up by default.

## Concepts

### Score

Score is a synonym for evalution. Both words are meant in the context of the
stockfish engine computations.

### Absolute delta

This is the absolute value of the difference between the best move score and
another move considered for the same position.

### Second move absolute delta

In the evaluation of a position, the best move always has an absolute delta of
0.0, it does not change the score (if we consider mate-in-X to be a score with
an infinite value). Then, the **absolute detla value of the second move** is a
positive value counting how worst the second move is compared to the first in
terms of game evaluation by the engine.

### Best trappy move

When it is the player's turn, our turn, we can compute among the move available
what the **best trappy move** is.

For a move, trapiness is defined as the signed difference between the second
move absolute delta of the result position and the absolute delta of the move
itself.

Note that the trapiness of the best move is always positive, since its absolute
delta is 0. Other moves however can have negative trapiness.

The **best trappy move** is the move of highest trapiness availble to us in a
given position.

## Engine and arrows

- Arrows display two number: at the start of the arrow, the delta score
  evaluation of the move, and at the tip of the arrow, the delta score of the
  second best move of the opponent color after the move.
- When it is the opponent's turn, display the best move with a large green
  arrow, and all the moves whose score absolute delta is inferior to 0.5
  (50 centi-pawns) are displayed as small green arrows.
- When it is our turn, we display the **best trappy move** with a large black
  (or dark) arrow, and we also display all the green arrows that would be
  visible if it was the opponent's turn had we played our best trappy move.
  Note that clicking a green arrow in this case plays two moves on the board
  and in the breadcrumps.
- Finally, at our turn, whenever we hover or select one of our pieces, all the
  moves that it can make are shown in grey with the usual two numbers visible.

## Engine computations

All the computations necessary to display a position should be done in 0.5
seconds. The computation depth should be constantly adjusted to track that
target.

## Phone GUI

The affordance effects are not available on phones, except for the pieces
being selected