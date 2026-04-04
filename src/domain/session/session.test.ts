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
import { applySessionCommand } from "./mutation";
import {
  selectSessionBoardLockEligibility,
  selectSessionBoardOrientation,
  selectSessionBreadcrumbs,
  selectSessionHistory,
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

  it("applies a legal move command by updating position and appending history", () => {
    const session = createInitialSessionState();

    const nextSession = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );

    expect(nextSession).not.toBe(session);
    expect(selectSessionPosition(nextSession).fen).toBe(
      "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
    );
    expect(selectSessionHistory(nextSession)).toEqual([
      {
        ply: 1,
        move: { from: "e2", to: "e4", promotion: undefined },
        uci: "e2e4",
        san: "e4",
        fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
      },
    ]);
  });

  it("rejects an illegal move command as a no-op", () => {
    const session = createInitialSessionState();

    const nextSession = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e5" }),
    );

    expect(nextSession).toBe(session);
    expect(selectSessionPosition(nextSession).fen).toBe(session.initialFen);
    expect(selectSessionHistory(nextSession)).toEqual([]);
  });

  it("applies a promotion-ready move and records the promoted piece in history", () => {
    const session = createInitialSessionState({
      fen: "7k/P7/8/8/8/8/8/4K3 w - - 0 1",
      selectedSide: "w",
    });

    const nextSession = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "a7", to: "a8", promotion: "q" }),
    );

    expect(selectSessionPosition(nextSession).fen).toBe(
      "Q6k/8/8/8/8/8/8/4K3 b - - 0 1",
    );
    expect(selectSessionHistory(nextSession)).toEqual([
      {
        ply: 1,
        move: { from: "a7", to: "a8", promotion: "q" },
        uci: "a7a8q",
        san: "a8=Q+",
        fen: "Q6k/8/8/8/8/8/8/4K3 b - - 0 1",
      },
    ]);
  });

  it("resets to root by clearing move history", () => {
    const session = createInitialSessionState();
    const afterE4 = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
    const afterE5 = applySessionCommand(
      afterE4,
      createApplyMoveCommand({ from: "e7", to: "e5" }),
    );

    const resetSession = applySessionCommand(
      afterE5,
      createResetToRootCommand(),
    );

    expect(selectSessionHistory(resetSession)).toEqual([]);
    expect(selectSessionPosition(resetSession).fen).toBe(session.initialFen);
    expect(selectSessionBreadcrumbs(resetSession)).toEqual([
      {
        ply: 0,
        label: "root",
        san: null,
        fen: session.initialFen,
        isCurrent: true,
      },
    ]);
  });

  it("jumps to a breadcrumb and truncates continuation history before new moves", () => {
    const session = createInitialSessionState();
    const afterE4 = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
    const afterE5 = applySessionCommand(
      afterE4,
      createApplyMoveCommand({ from: "e7", to: "e5" }),
    );
    const afterNf3 = applySessionCommand(
      afterE5,
      createApplyMoveCommand({ from: "g1", to: "f3" }),
    );
    const afterNc6 = applySessionCommand(
      afterNf3,
      createApplyMoveCommand({ from: "b8", to: "c6" }),
    );

    const jumpedSession = applySessionCommand(
      afterNc6,
      createJumpToBreadcrumbCommand(2),
    );

    expect(
      selectSessionHistory(jumpedSession).map((entry) => entry.san),
    ).toEqual(["e4", "e5"]);
    expect(selectSessionPosition(jumpedSession).fen).toBe(
      "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    );

    const continuedSession = applySessionCommand(
      jumpedSession,
      createApplyMoveCommand({ from: "b1", to: "c3" }),
    );

    expect(
      selectSessionHistory(continuedSession).map((entry) => entry.san),
    ).toEqual(["e4", "e5", "Nc3"]);
    expect(
      selectSessionBreadcrumbs(continuedSession).map((entry) => entry.label),
    ).toEqual(["root", "e4", "e5", "Nc3"]);
  });

  it("flips selected side without mutating canonical position or breadcrumb history", () => {
    const session = createInitialSessionState();
    const afterE4 = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );

    const flippedSession = applySessionCommand(
      afterE4,
      createFlipSelectedSideCommand(),
    );

    expect(selectSessionSelectedSide(flippedSession)).toBe("b");
    expect(selectSessionBoardOrientation(flippedSession)).toBe("b");
    expect(selectSessionPosition(flippedSession).fen).toBe(
      selectSessionPosition(afterE4).fen,
    );
    expect(selectSessionHistory(flippedSession)).toEqual(
      selectSessionHistory(afterE4),
    );
    expect(selectSessionBreadcrumbs(flippedSession)).toEqual(
      selectSessionBreadcrumbs(afterE4),
    );
  });

  it("derives checkmate and board lock after a canonical move sequence", () => {
    const session = createInitialSessionState();
    const afterF3 = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "f2", to: "f3" }),
    );
    const afterE5 = applySessionCommand(
      afterF3,
      createApplyMoveCommand({ from: "e7", to: "e5" }),
    );
    const afterG4 = applySessionCommand(
      afterE5,
      createApplyMoveCommand({ from: "g2", to: "g4" }),
    );
    const checkmatedSession = applySessionCommand(
      afterG4,
      createApplyMoveCommand({ from: "d8", to: "h4" }),
    );

    expect(selectSessionTerminalStatus(checkmatedSession)).toEqual({
      isTerminal: true,
      reason: "checkmate",
      boardLocked: true,
    });
    expect(selectSessionBoardLockEligibility(checkmatedSession)).toBe(true);
    expect(selectSessionLegalMoves(checkmatedSession)).toEqual([]);
  });

  it("derives stalemate, fifty-move, and insufficient-material terminal states from canonical position", () => {
    const stalemateSession = createInitialSessionState({
      fen: "7k/5Q2/6K1/8/8/8/8/8 b - - 0 1",
      selectedSide: "b",
    });
    const fiftyMoveSession = createInitialSessionState({
      fen: "7k/8/8/8/8/8/8/K6Q b - - 100 75",
      selectedSide: "b",
    });
    const insufficientMaterialSession = createInitialSessionState({
      fen: "8/8/8/8/8/8/4k3/4K3 w - - 0 1",
      selectedSide: "w",
    });

    expect(selectSessionTerminalStatus(stalemateSession)).toEqual({
      isTerminal: true,
      reason: "stalemate",
      boardLocked: true,
    });
    expect(selectSessionBoardLockEligibility(stalemateSession)).toBe(true);

    expect(selectSessionTerminalStatus(fiftyMoveSession)).toEqual({
      isTerminal: true,
      reason: "fifty-move-rule",
      boardLocked: true,
    });

    expect(selectSessionTerminalStatus(insufficientMaterialSession)).toEqual({
      isTerminal: true,
      reason: "insufficient-material",
      boardLocked: true,
    });
  });

  it("commits a two-ply sequence atomically as one canonical transition", () => {
    const session = createInitialSessionState();

    const nextSession = applySessionCommand(
      session,
      createCommitTwoPlyCommand(
        { from: "e2", to: "e4" },
        { from: "e7", to: "e5" },
      ),
    );

    expect(nextSession).not.toBe(session);
    expect(selectSessionHistory(nextSession).map((entry) => entry.san)).toEqual(
      ["e4", "e5"],
    );
    expect(selectSessionPosition(nextSession).fen).toBe(
      "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    );
  });

  it("does not expose an intermediate state when a two-ply command has an illegal reply", () => {
    const session = createInitialSessionState();

    const nextSession = applySessionCommand(
      session,
      createCommitTwoPlyCommand(
        { from: "e2", to: "e4" },
        { from: "e7", to: "e6" },
      ),
    );

    expect(nextSession).not.toBe(session);

    const revertedSession = applySessionCommand(
      session,
      createCommitTwoPlyCommand(
        { from: "e2", to: "e4" },
        { from: "e7", to: "e4" },
      ),
    );

    expect(revertedSession).toBe(session);
    expect(selectSessionHistory(revertedSession)).toEqual([]);
    expect(selectSessionPosition(revertedSession).fen).toBe(session.initialFen);
  });
});
