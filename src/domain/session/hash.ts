import { createApplyMoveCommand } from "./commands";
import { createInitialSessionState, parseUci } from "./model";
import { applySessionCommand } from "./mutation";

const SESSION_HISTORY_HASH_PREFIX = "#moves=";

export function buildSessionHistoryHash(
  history: readonly SessionHistoryEntry[],
): string {
  if (history.length === 0) {
    return SESSION_HISTORY_HASH_PREFIX;
  }

  return `${SESSION_HISTORY_HASH_PREFIX}${history
    .map((entry) => entry.uci)
    .join(",")}`;
}

export function replaySessionHistoryHash(
  hash: string,
  baseState: SessionState,
): SessionState {
  let nextState = createInitialSessionState({
    fen: baseState.initialFen,
    selectedSide: baseState.selectedSide,
  });

  for (const token of parseSessionHistoryHash(hash)) {
    const move = parseUci(token);

    if (move === null) {
      break;
    }

    const applied = applySessionCommand(
      nextState,
      createApplyMoveCommand(move),
    );

    if (applied.history.length === nextState.history.length) {
      break;
    }

    nextState = applied;
  }

  return nextState;
}

function parseSessionHistoryHash(hash: string): readonly string[] {
  const normalizedHash = hash.trim();

  if (normalizedHash === "" || normalizedHash === "#") {
    return [];
  }

  const withoutHash = normalizedHash.startsWith("#")
    ? normalizedHash.slice(1)
    : normalizedHash;
  const movesSegment = withoutHash.startsWith("moves=")
    ? withoutHash.slice("moves=".length)
    : withoutHash;

  if (movesSegment === "") {
    return [];
  }

  return movesSegment
    .split(",")
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}
