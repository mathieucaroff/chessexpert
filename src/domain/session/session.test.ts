import { describe, expect, it } from "vitest";
import {
  SESSION_COMMAND_KINDS,
  createApplyMoveCommand,
  createCommitTwoPlyCommand,
  createFlipSelectedSideCommand,
  createJumpToBreadcrumbCommand,
  createResetToRootCommand,
} from "./commands";
import { createInitialSessionState } from "./model";
import {
  selectSessionBreadcrumbs,
  selectSessionLegalMoves,
  selectSessionPosition,
  selectSessionSelectedSide,
  selectSessionTerminalStatus,
} from "./selectors";

describe("session domain surface", () => {
  it("creates the canonical initial session state without UI-specific fields", () => {
    const session = createInitialSessionState();

    expect(session).toEqual({
      initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      history: [],
      selectedSide: "w",
    });
  });

  it("exposes stable command kinds and creators for all canonical session commands", () => {
    expect(SESSION_COMMAND_KINDS).toEqual([
      "apply-move",
      "jump-to-breadcrumb",
      "reset-to-root",
      "flip-selected-side",
      "commit-two-ply",
    ]);

    expect(createApplyMoveCommand({ from: "e2", to: "e4" })).toEqual({
      kind: "apply-move",
      move: { from: "e2", to: "e4" },
    });

    expect(createJumpToBreadcrumbCommand(6)).toEqual({
      kind: "jump-to-breadcrumb",
      ply: 6,
    });

    expect(createResetToRootCommand()).toEqual({
      kind: "reset-to-root",
    });

    expect(createFlipSelectedSideCommand()).toEqual({
      kind: "flip-selected-side",
    });

    expect(
      createCommitTwoPlyCommand(
        { from: "e2", to: "e4" },
        { from: "e7", to: "e5" },
      ),
    ).toEqual({
      kind: "commit-two-ply",
      moves: [
        { from: "e2", to: "e4" },
        { from: "e7", to: "e5" },
      ],
    });
  });

  it("derives position, legal moves, selected side, and breadcrumbs from canonical state", () => {
    const session = createInitialSessionState({
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      selectedSide: "b",
    });

    const position = selectSessionPosition(session);
    const legalMoves = selectSessionLegalMoves(session);
    const breadcrumbs = selectSessionBreadcrumbs(session);

    expect(position.fen).toBe(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    );
    expect(position.turn).toBe("w");
    expect(selectSessionSelectedSide(session)).toBe("b");
    expect(legalMoves).toHaveLength(20);
    expect(legalMoves[0]).toMatchObject({
      color: "w",
      from: expect.any(String),
      to: expect.any(String),
      uci: expect.any(String),
    });
    expect(breadcrumbs).toEqual([
      {
        ply: 0,
        label: "root",
        san: null,
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        isCurrent: true,
      },
    ]);
  });

  it("derives terminal status from canonical history replay, including repetition-sensitive states", () => {
    const repetitionHistory: SessionHistoryEntry[] = [
      {
        ply: 1,
        move: { from: "g1", to: "f3" },
        uci: "g1f3",
        san: "Nf3",
        fen: "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 1 1",
      },
      {
        ply: 2,
        move: { from: "g8", to: "f6" },
        uci: "g8f6",
        san: "Nf6",
        fen: "rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 2 2",
      },
      {
        ply: 3,
        move: { from: "f3", to: "g1" },
        uci: "f3g1",
        san: "Ng1",
        fen: "rnbqkb1r/pppppppp/5n2/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 3 2",
      },
      {
        ply: 4,
        move: { from: "f6", to: "g8" },
        uci: "f6g8",
        san: "Ng8",
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 4 3",
      },
      {
        ply: 5,
        move: { from: "g1", to: "f3" },
        uci: "g1f3",
        san: "Nf3",
        fen: "rnbqkbnr/pppppppp/8/8/8/5N2/PPPPPPPP/RNBQKB1R b KQkq - 5 3",
      },
      {
        ply: 6,
        move: { from: "g8", to: "f6" },
        uci: "g8f6",
        san: "Nf6",
        fen: "rnbqkb1r/pppppppp/5n2/8/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 6 4",
      },
      {
        ply: 7,
        move: { from: "f3", to: "g1" },
        uci: "f3g1",
        san: "Ng1",
        fen: "rnbqkb1r/pppppppp/5n2/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 7 4",
      },
      {
        ply: 8,
        move: { from: "f6", to: "g8" },
        uci: "f6g8",
        san: "Ng8",
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 8 5",
      },
    ];

    const repetitionSession: SessionState = {
      initialFen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      history: repetitionHistory,
      selectedSide: "w",
    };

    expect(selectSessionTerminalStatus(repetitionSession)).toEqual({
      isTerminal: true,
      reason: "threefold-repetition",
      boardLocked: true,
    });
  });
});
