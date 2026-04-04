import { describe, expect, it } from "vitest";
import {
  createApplyMoveCommand,
  createCommitTwoPlyCommand,
} from "../session/commands";
import { createInitialSessionState } from "../session/model";
import {
  applyInteractionTransition,
  createInitialInteractionState,
  handleInteractionBreadcrumbClick,
  handleInteractionGreenReplyClick,
  handleInteractionPieceClick,
  handleInteractionPieceDragStart,
  handleInteractionPieceDrop,
  handleInteractionPromotionCancel,
  handleInteractionPromotionConfirm,
  handleInteractionSideFlip,
  handleInteractionSquareClick,
  selectInteractionEligiblePieceFocusSquare,
  reconcileInteractionState,
  selectInteractionPieceFocusSquare,
} from "./controller";

describe("interaction controller", () => {
  it("supports click-to-select and click-to-destination move flow", () => {
    const sessionState = createInitialSessionState();
    const interactionState = createInitialInteractionState();

    const selection = handleInteractionPieceClick(
      interactionState,
      sessionState,
      "e2",
    );

    expect(selection.sessionCommand).toBeNull();
    expect(selection.interactionState.selectedPieceSquare).toBe("e2");

    const move = handleInteractionSquareClick(
      selection.interactionState,
      sessionState,
      "e4",
    );

    expect(move.sessionCommand).toEqual(
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
  });

  it("keeps the piece selected after an illegal click destination", () => {
    const sessionState = createInitialSessionState();
    const interactionState = createInitialInteractionState();

    const selection = handleInteractionPieceClick(
      interactionState,
      sessionState,
      "e2",
    );
    const rejected = handleInteractionSquareClick(
      selection.interactionState,
      sessionState,
      "e5",
    );

    expect(rejected.sessionCommand).toBeNull();
    expect(rejected.interactionState.selectedPieceSquare).toBe("e2");
    expect(rejected.interactionState.pendingPromotion).toBeNull();
  });

  it("supports desktop drag-and-drop move flow", () => {
    const sessionState = createInitialSessionState();
    const interactionState = createInitialInteractionState("desktop");

    const dragging = handleInteractionPieceDragStart(
      interactionState,
      sessionState,
      "e2",
    );
    const drop = handleInteractionPieceDrop(dragging, sessionState, "e2", "e4");

    expect(drop.accepted).toBe(true);
    expect(drop.sessionCommand).toEqual(
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
  });

  it("supports phone tap flow and uses selected piece as focus", () => {
    const sessionState = createInitialSessionState();
    const interactionState = createInitialInteractionState("phone");

    const selection = handleInteractionPieceClick(
      interactionState,
      sessionState,
      "e2",
    );

    expect(selectInteractionPieceFocusSquare(selection.interactionState)).toBe(
      "e2",
    );

    const move = handleInteractionSquareClick(
      selection.interactionState,
      sessionState,
      "e4",
    );

    expect(move.sessionCommand).toEqual(
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
  });

  it("clears phone piece focus when the selected piece is tapped again", () => {
    const sessionState = createInitialSessionState();
    const interactionState = createInitialInteractionState("phone");

    const selection = handleInteractionPieceClick(
      interactionState,
      sessionState,
      "e2",
    );
    const cleared = handleInteractionPieceClick(
      selection.interactionState,
      sessionState,
      "e2",
    );

    expect(cleared.sessionCommand).toBeNull();
    expect(cleared.interactionState.selectedPieceSquare).toBeNull();
  });

  it("opens, confirms, and cancels promotion interaction", () => {
    const sessionState = createInitialSessionState({
      fen: "7k/P7/8/8/8/8/8/4K3 w - - 0 1",
      selectedSide: "w",
    });
    const interactionState = createInitialInteractionState();

    const selection = handleInteractionPieceClick(
      interactionState,
      sessionState,
      "a7",
    );
    const pendingPromotion = handleInteractionSquareClick(
      selection.interactionState,
      sessionState,
      "a8",
    );

    expect(pendingPromotion.sessionCommand).toBeNull();
    expect(pendingPromotion.interactionState.pendingPromotion).toEqual({
      sourceSquare: "a7",
      targetSquare: "a8",
      availablePromotions: ["q", "r", "b", "n"],
    });

    const cancelled = handleInteractionPromotionCancel(
      pendingPromotion.interactionState,
    );

    expect(cancelled.pendingPromotion).toBeNull();
    expect(cancelled.selectedPieceSquare).toBe("a7");

    const confirmed = handleInteractionPromotionConfirm(
      pendingPromotion.interactionState,
      "q",
    );

    expect(confirmed.sessionCommand).toEqual(
      createApplyMoveCommand({ from: "a7", to: "a8", promotion: "q" }),
    );
  });

  it("emits breadcrumb and side-flip commands and clears transient interaction", () => {
    const interactionState = {
      ...createInitialInteractionState(),
      selectedPieceSquare: "e2" as SessionSquare,
      hoveredPieceSquare: "e2" as SessionSquare,
    };

    const breadcrumb = handleInteractionBreadcrumbClick(interactionState, 2);
    const sideFlip = handleInteractionSideFlip(interactionState);

    expect(breadcrumb.sessionCommand).toEqual({
      kind: "jump-to-breadcrumb",
      ply: 2,
    });
    expect(breadcrumb.interactionState.selectedPieceSquare).toBeNull();
    expect(sideFlip.sessionCommand).toEqual({ kind: "flip-selected-side" });
    expect(sideFlip.interactionState.hoveredPieceSquare).toBeNull();
  });

  it("clears interaction state after canonical session change in one place", () => {
    const sessionState = createInitialSessionState();
    const interactionState = {
      ...createInitialInteractionState(),
      selectedPieceSquare: "e2" as SessionSquare,
      pendingDestinationSquare: "e4" as SessionSquare,
    };

    const transition = handleInteractionSquareClick(
      interactionState,
      sessionState,
      "e4",
    );
    const applied = applyInteractionTransition(
      sessionState,
      interactionState,
      transition,
    );

    expect(applied.sessionState).not.toBe(sessionState);
    expect(applied.interactionState).toEqual(createInitialInteractionState());

    const unchanged = reconcileInteractionState(
      interactionState,
      sessionState,
      sessionState,
    );

    expect(unchanged).toBe(interactionState);
  });

  it("exposes eligible piece focus only for our-turn, our-side pieces", () => {
    const sessionState = createInitialSessionState();
    const hovered = {
      ...createInitialInteractionState(),
      hoveredPieceSquare: "e2" as SessionSquare,
    };

    expect(
      selectInteractionEligiblePieceFocusSquare(hovered, sessionState),
    ).toBe("e2");

    const flippedSession = {
      ...sessionState,
      selectedSide: "b" as SessionSide,
    };

    expect(
      selectInteractionEligiblePieceFocusSquare(hovered, flippedSession),
    ).toBeNull();
  });

  it("commits green-arrow two-ply only when the active best-trappy snapshot matches the current position", () => {
    const sessionState = createInitialSessionState({
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 2 2",
      selectedSide: "w",
    });
    const interactionState = createInitialInteractionState();
    const activeSnapshot: AnalysisSnapshot = {
      family: "position",
      requestId: "position-3",
      mode: "best-trappy",
      cacheKey:
        "r1bqkbnr/pppp1ppp/2n5/4p3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 2 2|our:w|mode:best-trappy",
      pieceSquare: null,
      result: {
        requestId: "position-3",
        mode: "best-trappy",
        cacheKey:
          "r1bqkbnr/pppp1ppp/2n5/4p3/8/5N2/PPPPPPPP/RNBQKB1R w KQkq - 2 2|our:w|mode:best-trappy",
        fromCache: false,
        complete: true,
        bestTrappyMove: {
          uci: "f3e5",
          san: "Nxe5",
          score: { kind: "cp", value: 42 },
          numericScore: 42,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["f3e5"],
        },
        opponentReplies: [
          {
            uci: "c6e5",
            score: { kind: "cp", value: 5 },
            numericScore: 5,
            absoluteDelta: 0,
            replyDelta: 0,
            pv: ["c6e5"],
          },
        ],
      },
      loading: false,
      refreshing: false,
      fromCache: false,
      complete: true,
      error: null,
    };

    const accepted = handleInteractionGreenReplyClick(
      interactionState,
      sessionState,
      activeSnapshot,
      "c6e5",
    );

    expect(accepted.sessionCommand).toEqual(
      createCommitTwoPlyCommand(
        { from: "f3", to: "e5" },
        { from: "c6", to: "e5" },
      ),
    );

    const rejected = handleInteractionGreenReplyClick(
      interactionState,
      sessionState,
      {
        ...activeSnapshot,
        cacheKey: `${activeSnapshot.cacheKey}-stale`,
      },
      "c6e5",
    );

    expect(rejected.sessionCommand).toBeNull();
  });
});
