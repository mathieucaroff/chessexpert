import {
  createFlipSelectedSideCommand,
  createJumpToBreadcrumbCommand,
  createResetToRootCommand,
  createApplyMoveCommand,
  createCommitTwoPlyCommand,
} from "../session/commands";
import { applySessionCommand } from "../session/mutation";
import { createChessFromSession, parseUci } from "../session/model";
import {
  selectSessionBoardOrientation,
  selectSessionBoardLockEligibility,
  selectSessionLegalMoves,
  selectSessionPosition,
  selectSessionSelectedSide,
} from "../session/selectors";

const PROMOTION_PIECES: readonly SessionPromotionPiece[] = ["q", "r", "b", "n"];

export function createInitialInteractionState(
  deviceMode: InteractionDeviceMode = "desktop",
): InteractionState {
  return {
    deviceMode,
    hoveredPieceSquare: null,
    selectedPieceSquare: null,
    dragState: null,
    pendingDestinationSquare: null,
    hoveredArrowMoveUci: null,
    pendingPromotion: null,
  };
}

export function selectInteractionPieceFocusSquare(
  interactionState: InteractionState,
): SessionSquare | null {
  if (interactionState.deviceMode === "phone") {
    return interactionState.selectedPieceSquare;
  }

  return (
    interactionState.hoveredPieceSquare ?? interactionState.selectedPieceSquare
  );
}

export function selectInteractionEligiblePieceFocusSquare(
  interactionState: InteractionState,
  sessionState: SessionState,
): SessionSquare | null {
  if (selectSessionBoardLockEligibility(sessionState)) {
    return null;
  }

  const selectedSide = selectSessionSelectedSide(sessionState);
  const position = selectSessionPosition(sessionState);

  if (position.turn !== selectedSide) {
    return null;
  }

  const focusSquare = selectInteractionPieceFocusSquare(interactionState);

  if (!focusSquare) {
    return null;
  }

  const chess = createChessFromSession(sessionState);
  const piece = chess.get(focusSquare);

  if (piece?.color !== selectedSide) {
    return null;
  }

  return focusSquare;
}

export function handleInteractionPieceHover(
  interactionState: InteractionState,
  sessionState: SessionState,
  square: SessionSquare,
): InteractionState {
  if (
    interactionState.deviceMode === "phone" ||
    selectSessionBoardLockEligibility(sessionState)
  ) {
    return interactionState;
  }

  const chess = createChessFromSession(sessionState);

  if (!chess.get(square)) {
    return clearHoveredPiece(interactionState);
  }

  return {
    ...interactionState,
    hoveredPieceSquare: square,
    dragState: interactionState.dragState
      ? { ...interactionState.dragState, overSquare: square }
      : interactionState.dragState,
  };
}

export function handleInteractionPieceUnhover(
  interactionState: InteractionState,
  square: SessionSquare,
): InteractionState {
  if (interactionState.hoveredPieceSquare !== square) {
    return interactionState;
  }

  return clearHoveredPiece(interactionState);
}

export function handleInteractionPieceClick(
  interactionState: InteractionState,
  sessionState: SessionState,
  square: SessionSquare,
): InteractionTransition {
  return handleInteractionSquareClick(interactionState, sessionState, square);
}

export function handleInteractionSquareClick(
  interactionState: InteractionState,
  sessionState: SessionState,
  square: SessionSquare,
): InteractionTransition {
  if (selectSessionBoardLockEligibility(sessionState)) {
    return {
      interactionState: clearInteractionState(interactionState),
      sessionCommand: null,
    };
  }

  const chess = createChessFromSession(sessionState);
  const piece = chess.get(square);
  const turn = chess.turn();
  const selectedSquare = interactionState.selectedPieceSquare;

  if (selectedSquare === null) {
    if (piece?.color === turn) {
      return {
        interactionState: {
          ...interactionState,
          selectedPieceSquare: square,
          pendingDestinationSquare: null,
          pendingPromotion: null,
        },
        sessionCommand: null,
      };
    }

    if (interactionState.deviceMode === "phone") {
      return {
        interactionState: clearInteractionState(interactionState),
        sessionCommand: null,
      };
    }

    return {
      interactionState,
      sessionCommand: null,
    };
  }

  if (
    interactionState.deviceMode === "phone" &&
    selectedSquare === square &&
    piece?.color === turn
  ) {
    return {
      interactionState: clearInteractionState(interactionState),
      sessionCommand: null,
    };
  }

  if (piece?.color === turn) {
    return {
      interactionState: {
        ...interactionState,
        selectedPieceSquare: square,
        pendingDestinationSquare: null,
        pendingPromotion: null,
      },
      sessionCommand: null,
    };
  }

  return attemptInteractionMove(
    interactionState,
    sessionState,
    selectedSquare,
    square,
  );
}

export function handleInteractionPieceDragStart(
  interactionState: InteractionState,
  sessionState: SessionState,
  square: SessionSquare,
): InteractionState {
  if (
    interactionState.deviceMode === "phone" ||
    selectSessionBoardLockEligibility(sessionState)
  ) {
    return interactionState;
  }

  const chess = createChessFromSession(sessionState);
  const piece = chess.get(square);

  if (piece?.color !== chess.turn()) {
    return interactionState;
  }

  return {
    ...interactionState,
    dragState: {
      sourceSquare: square,
      overSquare: null,
    },
    selectedPieceSquare: square,
    pendingDestinationSquare: null,
    pendingPromotion: null,
  };
}

export function handleInteractionPieceDrop(
  interactionState: InteractionState,
  sessionState: SessionState,
  sourceSquare: SessionSquare,
  targetSquare: SessionSquare | null,
): InteractionDropResult {
  if (
    targetSquare === null ||
    selectSessionBoardLockEligibility(sessionState)
  ) {
    return {
      interactionState: {
        ...interactionState,
        dragState: null,
      },
      sessionCommand: null,
      accepted: false,
    };
  }

  const transition = attemptInteractionMove(
    {
      ...interactionState,
      dragState: null,
    },
    sessionState,
    sourceSquare,
    targetSquare,
  );

  return {
    ...transition,
    accepted:
      transition.sessionCommand?.kind === "apply-move" &&
      transition.interactionState.pendingPromotion === null,
  };
}

export function handleInteractionPromotionConfirm(
  interactionState: InteractionState,
  promotion: SessionPromotionPiece,
): InteractionTransition {
  if (!interactionState.pendingPromotion) {
    return {
      interactionState,
      sessionCommand: null,
    };
  }

  return {
    interactionState: clearInteractionState(interactionState),
    sessionCommand: createApplyMoveCommand({
      from: interactionState.pendingPromotion.sourceSquare,
      to: interactionState.pendingPromotion.targetSquare,
      promotion,
    }),
  };
}

export function handleInteractionPromotionCancel(
  interactionState: InteractionState,
): InteractionState {
  if (!interactionState.pendingPromotion) {
    return interactionState;
  }

  return {
    ...interactionState,
    pendingDestinationSquare: null,
    pendingPromotion: null,
  };
}

export function handleInteractionBreadcrumbClick(
  interactionState: InteractionState,
  ply: number,
): InteractionTransition {
  return {
    interactionState: clearInteractionState(interactionState),
    sessionCommand: createJumpToBreadcrumbCommand(ply),
  };
}

export function handleInteractionReset(
  interactionState: InteractionState,
): InteractionTransition {
  return {
    interactionState: clearInteractionState(interactionState),
    sessionCommand: createResetToRootCommand(),
  };
}

export function handleInteractionSideFlip(
  interactionState: InteractionState,
): InteractionTransition {
  return {
    interactionState: clearInteractionState(interactionState),
    sessionCommand: createFlipSelectedSideCommand(),
  };
}

export function handleInteractionGreenReplyClick(
  interactionState: InteractionState,
  sessionState: SessionState,
  snapshot: AnalysisSnapshot,
  replyUci: string,
): InteractionTransition {
  const selectedSide = selectSessionSelectedSide(sessionState);
  const position = selectSessionPosition(sessionState);

  if (
    snapshot.family !== "position" ||
    snapshot.mode !== "best-trappy" ||
    snapshot.cacheKey !==
      `${position.fen}|our:${selectedSide}|mode:best-trappy` ||
    position.turn !== selectedSide ||
    !snapshot.result?.bestTrappyMove
  ) {
    return {
      interactionState,
      sessionCommand: null,
    };
  }

  const replyCandidate = snapshot.result.opponentReplies?.find(
    (reply) => reply.uci === replyUci,
  );
  const firstMove = parseUci(snapshot.result.bestTrappyMove.uci);
  const secondMove = replyCandidate ? parseUci(replyCandidate.uci) : null;

  if (!replyCandidate || !firstMove || !secondMove) {
    return {
      interactionState,
      sessionCommand: null,
    };
  }

  return {
    interactionState: clearInteractionState(interactionState),
    sessionCommand: createCommitTwoPlyCommand(firstMove, secondMove),
  };
}

export function reconcileInteractionState(
  interactionState: InteractionState,
  previousSessionState: SessionState,
  nextSessionState: SessionState,
): InteractionState {
  const previousFen =
    previousSessionState.history.at(-1)?.fen ?? previousSessionState.initialFen;
  const nextFen =
    nextSessionState.history.at(-1)?.fen ?? nextSessionState.initialFen;

  if (
    previousFen === nextFen &&
    previousSessionState.selectedSide === nextSessionState.selectedSide
  ) {
    return interactionState;
  }

  return clearInteractionState(interactionState);
}

export function applyInteractionTransition(
  sessionState: SessionState,
  interactionState: InteractionState,
  transition: InteractionTransition,
): { sessionState: SessionState; interactionState: InteractionState } {
  if (transition.sessionCommand === null) {
    return {
      sessionState,
      interactionState: transition.interactionState,
    };
  }

  const nextSessionState = applySessionCommand(
    sessionState,
    transition.sessionCommand,
  );

  return {
    sessionState: nextSessionState,
    interactionState: reconcileInteractionState(
      transition.interactionState,
      sessionState,
      nextSessionState,
    ),
  };
}

function attemptInteractionMove(
  interactionState: InteractionState,
  sessionState: SessionState,
  sourceSquare: SessionSquare,
  targetSquare: SessionSquare,
): InteractionTransition {
  const matchingMoves = selectSessionLegalMoves(sessionState).filter(
    (move) => move.from === sourceSquare && move.to === targetSquare,
  );

  if (matchingMoves.length === 0) {
    return {
      interactionState: {
        ...interactionState,
        selectedPieceSquare: sourceSquare,
        pendingDestinationSquare: null,
        pendingPromotion: null,
      },
      sessionCommand: null,
    };
  }

  if (matchingMoves.some((move) => move.promotion)) {
    return {
      interactionState: {
        ...interactionState,
        selectedPieceSquare: sourceSquare,
        pendingDestinationSquare: targetSquare,
        pendingPromotion: {
          sourceSquare,
          targetSquare,
          availablePromotions: PROMOTION_PIECES,
        },
      },
      sessionCommand: null,
    };
  }

  return {
    interactionState: clearInteractionState(interactionState),
    sessionCommand: createApplyMoveCommand({
      from: sourceSquare,
      to: targetSquare,
    }),
  };
}

function clearInteractionState(
  interactionState: InteractionState,
): InteractionState {
  return {
    ...createInitialInteractionState(interactionState.deviceMode),
    hoveredArrowMoveUci: null,
  };
}

function clearHoveredPiece(
  interactionState: InteractionState,
): InteractionState {
  return {
    ...interactionState,
    hoveredPieceSquare: null,
    dragState: interactionState.dragState
      ? { ...interactionState.dragState, overSquare: null }
      : interactionState.dragState,
  };
}
