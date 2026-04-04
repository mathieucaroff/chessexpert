import { describe, expect, it } from "vitest";
import { createApplyMoveCommand } from "./commands";
import { buildSessionHistoryHash, replaySessionHistoryHash } from "./hash";
import { createInitialSessionState } from "./model";
import { applySessionCommand } from "./mutation";
import { selectSessionHistory, selectSessionPosition } from "./selectors";

describe("session hash sync", () => {
  it("serializes canonical session history into a hash", () => {
    const session = createInitialSessionState();
    const afterE4 = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
    const afterE5 = applySessionCommand(
      afterE4,
      createApplyMoveCommand({ from: "e7", to: "e5" }),
    );

    expect(buildSessionHistoryHash(selectSessionHistory(afterE5))).toBe(
      "#moves=e2e4,e7e5",
    );
  });

  it("replays a valid move-history hash into the matching canonical position", () => {
    const session = replaySessionHistoryHash(
      "#moves=e2e4,e7e5,g1f3",
      createInitialSessionState(),
    );

    expect(selectSessionHistory(session).map((entry) => entry.uci)).toEqual([
      "e2e4",
      "e7e5",
      "g1f3",
    ]);
    expect(selectSessionPosition(session).fen).toBe(
      "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2",
    );
  });

  it("preserves selected side while replaying from a hash", () => {
    const session = replaySessionHistoryHash("#moves=e2e4", {
      ...createInitialSessionState(),
      selectedSide: "b",
    });

    expect(session.selectedSide).toBe("b");
  });

  it("truncates invalid or illegal moves to the longest valid prefix", () => {
    const session = replaySessionHistoryHash(
      "#moves=e2e4,e7e5,e2e5,bad",
      createInitialSessionState(),
    );

    expect(selectSessionHistory(session).map((entry) => entry.uci)).toEqual([
      "e2e4",
      "e7e5",
    ]);
  });
});
