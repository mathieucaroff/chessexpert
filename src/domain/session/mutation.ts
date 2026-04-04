import type { Move, PieceSymbol } from "chess.js";
import { createChessFromSession, toUci } from "./model";

export function applySessionCommand(
  state: SessionState,
  command: SessionCommand,
): SessionState {
  switch (command.kind) {
    case "apply-move":
      return applyMoveToSession(state, command.move);
    case "jump-to-breadcrumb":
      return jumpToSessionBreadcrumb(state, command.ply);
    case "reset-to-root":
      return resetSessionToRoot(state);
    case "flip-selected-side":
      return flipSessionSelectedSide(state);
    case "commit-two-ply":
      return commitTwoPlyToSession(state, command.moves);
  }
}

function applyMoveToSession(
  state: SessionState,
  move: SessionMove,
): SessionState {
  const chess = createChessFromSession(state);
  const result = tryMove(chess, move);

  if (result === null) {
    return state;
  }

  return {
    ...state,
    history: [
      ...state.history,
      createSessionHistoryEntry(result, state.history.length + 1),
    ],
  };
}

function jumpToSessionBreadcrumb(
  state: SessionState,
  ply: number,
): SessionState {
  if (!Number.isInteger(ply) || ply < 0 || ply > state.history.length) {
    return state;
  }

  if (ply === state.history.length) {
    return state;
  }

  return {
    ...state,
    history: state.history.slice(0, ply),
  };
}

function resetSessionToRoot(state: SessionState): SessionState {
  if (state.history.length === 0) {
    return state;
  }

  return {
    ...state,
    history: [],
  };
}

function flipSessionSelectedSide(state: SessionState): SessionState {
  return {
    ...state,
    selectedSide: state.selectedSide === "w" ? "b" : "w",
  };
}

function commitTwoPlyToSession(
  state: SessionState,
  moves: readonly [SessionMove, SessionMove],
): SessionState {
  const chess = createChessFromSession(state);
  const firstResult = tryMove(chess, moves[0]);

  if (firstResult === null) {
    return state;
  }

  const secondResult = tryMove(chess, moves[1]);

  if (secondResult === null) {
    return state;
  }

  const firstPly = state.history.length + 1;

  return {
    ...state,
    history: [
      ...state.history,
      createSessionHistoryEntry(firstResult, firstPly),
      createSessionHistoryEntry(secondResult, firstPly + 1),
    ],
  };
}

function createSessionHistoryEntry(
  move: Move,
  ply: number,
): SessionHistoryEntry {
  const sessionMove = {
    from: move.from,
    to: move.to,
    promotion: normalizePromotionPiece(move.promotion),
  } satisfies SessionMove;

  return {
    ply,
    move: sessionMove,
    uci: toUci(sessionMove),
    san: move.san,
    fen: move.after,
  };
}

function normalizePromotionPiece(
  piece: PieceSymbol | undefined,
): SessionPromotionPiece | undefined {
  if (piece === "q" || piece === "r" || piece === "b" || piece === "n") {
    return piece;
  }

  return undefined;
}

function tryMove(
  chess: ReturnType<typeof createChessFromSession>,
  move: SessionMove,
): Move | null {
  try {
    return chess.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });
  } catch {
    return null;
  }
}
