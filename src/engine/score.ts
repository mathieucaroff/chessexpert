import { Chess } from "chess.js";

export function normalizeUciScore(
  rawScore: UciRawScore,
  fen: string,
  ourSide: SessionSide,
): NormalizedScore {
  const chess = new Chess(fen);
  const sideToMove = chess.turn();

  if (rawScore.kind === "cp") {
    return {
      kind: "cp",
      value: sideToMove === ourSide ? rawScore.value : rawScore.value * -1,
    };
  }

  const matePly = Math.abs(rawScore.value);
  const winningSide =
    rawScore.value > 0 ? sideToMove : sideToMove === "w" ? "b" : "w";

  return {
    kind: "mate",
    ply: matePly,
    forSide: winningSide === ourSide ? "us" : "opponent",
  };
}

export function toNumericScore(score: NormalizedScore): number {
  if (score.kind === "cp") {
    return score.value;
  }

  return score.forSide === "us" ? 4000 - score.ply : -4000 + score.ply;
}

export function createDeltaScore(numericDelta: number): Readonly<{
  numeric: number;
  score: NormalizedScore;
}> {
  return {
    numeric: numericDelta,
    score: {
      kind: "cp",
      value: numericDelta,
    },
  };
}

export function evaluateTerminalFen(
  fen: string,
  ourSide: SessionSide,
): Readonly<{
  score: NormalizedScore;
  numericScore: number;
}> {
  const chess = new Chess(fen);

  if (chess.isCheckmate()) {
    const winner = chess.turn() === "w" ? "b" : "w";
    const score: NormalizedScore = {
      kind: "mate",
      ply: 0,
      forSide: winner === ourSide ? "us" : "opponent",
    };

    return {
      score,
      numericScore: toNumericScore(score),
    };
  }

  const score: NormalizedScore = {
    kind: "cp",
    value: 0,
  };

  return {
    score,
    numericScore: 0,
  };
}
