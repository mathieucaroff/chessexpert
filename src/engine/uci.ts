export function parseUciInfoLine(line: string): UciInfoSnapshot | null {
  if (!line.startsWith("info ")) {
    return null;
  }

  const tokens = line.trim().split(/\s+/u);
  let depth = 0;
  let multipv = 1;
  let score: UciRawScore | null = null;
  let pv: readonly string[] = [];

  for (let index = 1; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (token === "depth" && tokens[index + 1]) {
      depth = Number.parseInt(tokens[index + 1], 10);
      index += 1;
      continue;
    }

    if (token === "multipv" && tokens[index + 1]) {
      multipv = Number.parseInt(tokens[index + 1], 10);
      index += 1;
      continue;
    }

    if (token === "score" && tokens[index + 2]) {
      const kind = tokens[index + 1];
      const value = Number.parseInt(tokens[index + 2], 10);

      if (kind === "cp") {
        score = { kind: "cp", value };
      }

      if (kind === "mate") {
        score = { kind: "mate", value };
      }

      index += 2;
      continue;
    }

    if (token === "pv") {
      pv = tokens.slice(index + 1);
      break;
    }
  }

  if (!score || pv.length === 0) {
    return null;
  }

  return {
    depth,
    multipv,
    score,
    pv,
  };
}

export function parseUciBestMoveLine(
  line: string,
): Readonly<{ bestMove: string | null }> | null {
  if (!line.startsWith("bestmove ")) {
    return null;
  }

  const tokens = line.trim().split(/\s+/u);
  const bestMove = tokens[1];

  return {
    bestMove: bestMove && bestMove !== "(none)" ? bestMove : null,
  };
}

export function buildSetOptionCommand(
  name: string,
  value: string | number,
): string {
  return `setoption name ${name} value ${value}`;
}

export function buildPositionFenCommand(fen: string): string {
  return `position fen ${fen}`;
}

export function buildGoCommand(
  budgetMs: number,
  searchMoves: readonly string[] = [],
): string {
  const searchMovesSuffix =
    searchMoves.length === 0 ? "" : ` searchmoves ${searchMoves.join(" ")}`;

  return `go movetime ${budgetMs}${searchMovesSuffix}`;
}
