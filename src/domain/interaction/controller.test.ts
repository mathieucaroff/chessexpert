import { describe, expect, it } from "vitest";
import { createApplyMoveCommand } from "../session/commands";
import { createInitialSessionState } from "../session/model";
import {
  applyInteractionTransition,
  createInitialInteractionState,
  handleInteractionBreadcrumbClick,
  handleInteractionPieceClick,
  handleInteractionPieceDragStart,
  handleInteractionPieceDrop,
  handleInteractionPromotionCancel,
  handleInteractionPromotionConfirm,
  handleInteractionSideFlip,
  handleInteractionSquareClick,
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
});
