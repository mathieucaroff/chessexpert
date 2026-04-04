import type { Move, PieceSymbol } from "chess.js";
import {
  createChessFromSession,
  getCurrentFen,
  parseFen,
  toUci,
} from "./model";

export function selectSessionHistory(
  state: SessionState,
): readonly SessionHistoryEntry[] {
  return state.history;
}

export function selectSessionPosition(state: SessionState): SessionPosition {
  return parseFen(getCurrentFen(state));
}

export function selectSessionSelectedSide(state: SessionState): SessionSide {
  return state.selectedSide;
}

export function selectSessionBoardOrientation(
  state: SessionState,
): SessionSide {
  return selectSessionSelectedSide(state);
}

export function selectSessionLegalMoves(
  state: SessionState,
): readonly SessionLegalMove[] {
  const chess = createChessFromSession(state);

  return chess.moves({ verbose: true }).map(normalizeLegalMove);
}

export function selectSessionTerminalStatus(
  state: SessionState,
): SessionTerminalStatus {
  const chess = createChessFromSession(state);

  if (chess.isCheckmate()) {
    return {
      isTerminal: true,
      reason: "checkmate",
      boardLocked: true,
    };
  }

  if (chess.isStalemate()) {
    return {
      isTerminal: true,
      reason: "stalemate",
      boardLocked: true,
    };
  }

  if (chess.isThreefoldRepetition()) {
    return {
      isTerminal: true,
      reason: "threefold-repetition",
      boardLocked: true,
    };
  }

  if (chess.isDrawByFiftyMoves()) {
    return {
      isTerminal: true,
      reason: "fifty-move-rule",
      boardLocked: true,
    };
  }

  if (chess.isInsufficientMaterial()) {
    return {
      isTerminal: true,
      reason: "insufficient-material",
      boardLocked: true,
    };
  }

  return {
    isTerminal: false,
    reason: null,
    boardLocked: false,
  };
}

export function selectSessionBoardLockEligibility(
  state: SessionState,
): boolean {
  return selectSessionTerminalStatus(state).boardLocked;
}

export function selectSessionBreadcrumbs(
  state: SessionState,
): readonly SessionBreadcrumb[] {
  const history = selectSessionHistory(state);
  const currentPly = history.length;

  return [
    {
      ply: 0,
      label: "root",
      san: null,
      fen: state.initialFen,
      isCurrent: currentPly === 0,
    },
    ...history.map((entry) => ({
      ply: entry.ply,
      label: entry.san,
      san: entry.san,
      fen: entry.fen,
      isCurrent: entry.ply === currentPly,
    })),
  ];
}

function normalizeLegalMove(move: Move): SessionLegalMove {
  const promotion = normalizePromotionPiece(move.promotion);

  return {
    color: move.color,
    from: move.from,
    to: move.to,
    san: move.san,
    lan: move.lan,
    before: move.before,
    after: move.after,
    piece: move.piece,
    captured: move.captured as PieceSymbol | undefined,
    promotion,
    flags: move.flags,
    uci: toUci({
      from: move.from,
      to: move.to,
      promotion,
    }),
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
