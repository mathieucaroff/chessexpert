import { Chess } from "chess.js";

export function createInitialSessionState(
  options: CreateInitialSessionOptions = {},
): SessionState {
  const initialFen = options.fen ?? new Chess().fen();

  validateFen(initialFen);

  const selectedSide = options.selectedSide ?? parseFen(initialFen).turn;

  return {
    initialFen,
    history: [],
    selectedSide,
  };
}

export function validateFen(fen: string): void {
  new Chess(fen);
}

export function createChessFromSession(state: SessionState): Chess {
  const chess = new Chess(state.initialFen);

  for (const entry of state.history) {
    const result = chess.move({
      from: entry.move.from,
      to: entry.move.to,
      promotion: entry.move.promotion,
    });

    if (result === null) {
      throw new Error(
        `Session history contains an illegal move at ply ${entry.ply}.`,
      );
    }
  }

  return chess;
}

export function getCurrentFen(state: SessionState): string {
  return state.history.at(-1)?.fen ?? state.initialFen;
}

export function toUci(move: SessionMove): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

export function parseUci(uci: string): SessionMove | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(uci)) {
    return null;
  }

  const normalized = uci.toLowerCase();
  const promotion = normalized[4];

  return {
    from: normalized.slice(0, 2) as SessionSquare,
    to: normalized.slice(2, 4) as SessionSquare,
    promotion:
      promotion === "q" ||
      promotion === "r" ||
      promotion === "b" ||
      promotion === "n"
        ? promotion
        : undefined,
  };
}

export function parseFen(fen: string): SessionPosition {
  const [
    piecePlacement,
    turn,
    castlingRights,
    enPassantSquare,
    halfmoveClock,
    fullmoveNumber,
  ] = fen.split(" ");

  const chess = new Chess(fen);

  return {
    fen,
    piecePlacement,
    turn: turn as SessionSide,
    castlingRights,
    enPassantSquare:
      enPassantSquare === "-" ? null : (enPassantSquare as SessionSquare),
    halfmoveClock: Number.parseInt(halfmoveClock, 10),
    fullmoveNumber: Number.parseInt(fullmoveNumber, 10),
    isCheck: chess.isCheck(),
  };
}
