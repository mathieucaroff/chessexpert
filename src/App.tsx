import { useEffect, useState } from "react";
import { Chessboard } from "react-chessboard";
import { createInitialSessionState } from "./domain/session/model";
import {
  selectDefaultBoardArrows,
  selectEvaluationBarState,
  useAnalysisCoordinator,
} from "./domain/analysis/coordinator";
import {
  selectSessionBoardLockEligibility,
  selectSessionBoardOrientation,
  selectSessionBreadcrumbs,
  selectSessionLegalMoves,
  selectSessionPosition,
  selectSessionSelectedSide,
  selectSessionTerminalStatus,
} from "./domain/session/selectors";
import {
  applyInteractionTransition,
  createInitialInteractionState,
  handleInteractionBreadcrumbClick,
  handleInteractionPieceClick,
  handleInteractionPieceDragStart,
  handleInteractionPieceDrop,
  handleInteractionPieceHover,
  handleInteractionPieceUnhover,
  handleInteractionPromotionCancel,
  handleInteractionPromotionConfirm,
  handleInteractionReset,
  handleInteractionSideFlip,
  handleInteractionSquareClick,
  selectInteractionPieceFocusSquare,
} from "./domain/interaction/controller";

export function App() {
  const [session, setSession] = useState(() => createInitialSessionState());
  const [interaction, setInteraction] = useState(() =>
    createInitialInteractionState(),
  );

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) {
      return;
    }

    const isPhone =
      window.matchMedia("(hover: none)").matches ||
      window.matchMedia("(pointer: coarse)").matches;

    setInteraction((previous) =>
      previous.deviceMode === (isPhone ? "phone" : "desktop")
        ? previous
        : createInitialInteractionState(isPhone ? "phone" : "desktop"),
    );
  }, []);

  const position = selectSessionPosition(session);
  const legalMoves = selectSessionLegalMoves(session);
  const terminalStatus = selectSessionTerminalStatus(session);
  const breadcrumbs = selectSessionBreadcrumbs(session);
  const selectedSide = selectSessionSelectedSide(session);
  const boardOrientation =
    selectSessionBoardOrientation(session) === "w" ? "white" : "black";
  const boardLocked = selectSessionBoardLockEligibility(session);
  const focusedSquare = selectInteractionPieceFocusSquare(interaction);
  const squareStyles = createSquareStyles(interaction);
  const analysisState = useAnalysisCoordinator(session);
  const positionSnapshot = analysisState.position;
  const evaluation = selectEvaluationBarState(positionSnapshot);
  const analysisArrows = selectDefaultBoardArrows(positionSnapshot, session);

  function runInteractionTransition(transition: InteractionTransition): void {
    const applied = applyInteractionTransition(
      session,
      interaction,
      transition,
    );

    setSession(applied.sessionState);
    setInteraction(applied.interactionState);
  }

  function handleSquareActivation(square: SessionSquare): void {
    runInteractionTransition(
      handleInteractionSquareClick(interaction, session, square),
    );
  }

  function handlePieceActivation(square: SessionSquare): void {
    runInteractionTransition(
      handleInteractionPieceClick(interaction, session, square),
    );
  }

  return (
    <main className="app-shell">
      <section className="hero-card">
        <p className="eyebrow">Chess Expert</p>
        <h1>Interaction foundation</h1>
        <p className="lede">
          The board, breadcrumbs, side selector, and promotion flow now drive
          the phase-1 session domain through an explicit interaction controller,
          without any engine integration.
        </p>
      </section>

      <section className="workspace-grid">
        <article className="panel board-panel">
          <div className="board-toolbar">
            <div>
              <p className="eyebrow">Analysis</p>
              <h2>Board</h2>
            </div>
            <button
              className="ghost-button"
              type="button"
              onClick={() =>
                runInteractionTransition(handleInteractionReset(interaction))
              }
            >
              Reset to root
            </button>
          </div>

          <div className="evaluation-panel">
            <div className="evaluation-bar-shell" aria-label="Evaluation bar">
              <div
                className="evaluation-bar-fill"
                style={{
                  width: `${computeEvaluationFill(evaluation.numericScore)}%`,
                }}
              />
              <span className="evaluation-label">{evaluation.label}</span>
            </div>
            <p className="analysis-status">
              {positionSnapshot.loading
                ? "Analyzing position..."
                : positionSnapshot.refreshing
                  ? "Refreshing cached analysis..."
                  : positionSnapshot.error
                    ? positionSnapshot.error
                    : (positionSnapshot.mode ?? "idle")}
            </p>
          </div>

          <div className="board-frame">
            <Chessboard
              options={{
                position: position.fen,
                boardOrientation,
                allowDrawingArrows: false,
                arrows: analysisArrows.map((arrow) => ({
                  startSquare: arrow.startSquare,
                  endSquare: arrow.endSquare,
                  color: arrow.color,
                })),
                showNotation: true,
                squareStyles,
                canDragPiece: ({ square }) => {
                  if (!square || boardLocked) {
                    return false;
                  }

                  return legalMoves.some((move) => move.from === square);
                },
                onPieceClick: ({ square }) => {
                  if (square) {
                    handlePieceActivation(square as SessionSquare);
                  }
                },
                onSquareClick: ({ square }) => {
                  if (square) {
                    handleSquareActivation(square as SessionSquare);
                  }
                },
                onMouseOverSquare: ({ piece, square }) => {
                  if (piece && square) {
                    setInteraction((previous) =>
                      handleInteractionPieceHover(
                        previous,
                        session,
                        square as SessionSquare,
                      ),
                    );
                  }
                },
                onMouseOutSquare: ({ square }) => {
                  if (square) {
                    setInteraction((previous) =>
                      handleInteractionPieceUnhover(
                        previous,
                        square as SessionSquare,
                      ),
                    );
                  }
                },
                onPieceDrag: ({ square }) => {
                  if (square) {
                    setInteraction((previous) =>
                      handleInteractionPieceDragStart(
                        previous,
                        session,
                        square as SessionSquare,
                      ),
                    );
                  }
                },
                onPieceDrop: ({ sourceSquare, targetSquare }) => {
                  if (!sourceSquare) {
                    return false;
                  }

                  const dropResult = handleInteractionPieceDrop(
                    interaction,
                    session,
                    sourceSquare as SessionSquare,
                    targetSquare as SessionSquare | null,
                  );

                  const applied = applyInteractionTransition(
                    session,
                    interaction,
                    dropResult,
                  );

                  setSession(applied.sessionState);
                  setInteraction(applied.interactionState);

                  return dropResult.accepted;
                },
              }}
            />

            {interaction.pendingPromotion ? (
              <div className="promotion-menu">
                {interaction.pendingPromotion.availablePromotions.map(
                  (promotion) => (
                    <button
                      key={promotion}
                      className="promotion-choice"
                      type="button"
                      onClick={() =>
                        runInteractionTransition(
                          handleInteractionPromotionConfirm(
                            interaction,
                            promotion,
                          ),
                        )
                      }
                    >
                      {promotionLabel(promotion)}
                    </button>
                  ),
                )}
                <button
                  className="promotion-cancel"
                  type="button"
                  onClick={() =>
                    setInteraction(
                      handleInteractionPromotionCancel(interaction),
                    )
                  }
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </div>

          <div className="breadcrumbs">
            {breadcrumbs.map((breadcrumb) => (
              <button
                key={breadcrumb.ply}
                className={
                  breadcrumb.isCurrent ? "breadcrumb current" : "breadcrumb"
                }
                type="button"
                onClick={() =>
                  breadcrumb.ply === 0
                    ? runInteractionTransition(
                        handleInteractionReset(interaction),
                      )
                    : runInteractionTransition(
                        handleInteractionBreadcrumbClick(
                          interaction,
                          breadcrumb.ply,
                        ),
                      )
                }
              >
                {breadcrumb.label}
              </button>
            ))}
          </div>
        </article>

        <article className="panel">
          <h2>Interaction state</h2>
          <dl>
            <div>
              <dt>FEN</dt>
              <dd>{position.fen}</dd>
            </div>
            <div>
              <dt>Turn</dt>
              <dd>{position.turn}</dd>
            </div>
            <div>
              <dt>Selected side</dt>
              <dd>{selectedSide}</dd>
            </div>
            <div>
              <dt>Orientation</dt>
              <dd>{boardOrientation}</dd>
            </div>
            <div>
              <dt>Legal moves</dt>
              <dd>{legalMoves.length}</dd>
            </div>
            <div>
              <dt>Analysis mode</dt>
              <dd>{positionSnapshot.mode ?? "idle"}</dd>
            </div>
            <div>
              <dt>Terminal</dt>
              <dd>
                {terminalStatus.isTerminal
                  ? terminalStatus.reason
                  : "not terminal"}
              </dd>
            </div>
            <div>
              <dt>Board locked</dt>
              <dd>{boardLocked ? "yes" : "no"}</dd>
            </div>
            <div>
              <dt>Focused piece</dt>
              <dd>{focusedSquare ?? "none"}</dd>
            </div>
            <div>
              <dt>Pending promotion</dt>
              <dd>
                {interaction.pendingPromotion
                  ? `${interaction.pendingPromotion.sourceSquare} -> ${interaction.pendingPromotion.targetSquare}`
                  : "none"}
              </dd>
            </div>
            <div>
              <dt>Device mode</dt>
              <dd>{interaction.deviceMode}</dd>
            </div>
            <div>
              <dt>Snapshot</dt>
              <dd>
                {positionSnapshot.loading
                  ? "loading"
                  : positionSnapshot.refreshing
                    ? "refreshing"
                    : positionSnapshot.complete
                      ? "complete"
                      : "idle"}
              </dd>
            </div>
          </dl>

          <div
            className="side-selector"
            role="group"
            aria-label="Board side selector"
          >
            <button
              className={
                selectedSide === "w" ? "side-button active" : "side-button"
              }
              type="button"
              onClick={() => {
                if (selectedSide !== "w") {
                  runInteractionTransition(
                    handleInteractionSideFlip(interaction),
                  );
                }
              }}
            >
              White
            </button>
            <button
              className={
                selectedSide === "b" ? "side-button active" : "side-button"
              }
              type="button"
              onClick={() => {
                if (selectedSide !== "b") {
                  runInteractionTransition(
                    handleInteractionSideFlip(interaction),
                  );
                }
              }}
            >
              Black
            </button>
          </div>
        </article>
      </section>
    </main>
  );
}

function createSquareStyles(
  interactionState: InteractionState,
): Record<string, React.CSSProperties> {
  const styles: Record<string, React.CSSProperties> = {};

  if (interactionState.hoveredPieceSquare) {
    styles[interactionState.hoveredPieceSquare] = {
      boxShadow: "inset 0 0 0 4px rgba(248, 241, 220, 0.78)",
    };
  }

  if (interactionState.selectedPieceSquare) {
    styles[interactionState.selectedPieceSquare] = {
      ...(styles[interactionState.selectedPieceSquare] ?? {}),
      boxShadow: "inset 0 0 0 4px rgba(112, 193, 179, 0.92)",
    };
  }

  if (interactionState.pendingDestinationSquare) {
    styles[interactionState.pendingDestinationSquare] = {
      ...(styles[interactionState.pendingDestinationSquare] ?? {}),
      boxShadow: "inset 0 0 0 4px rgba(212, 186, 139, 0.92)",
    };
  }

  return styles;
}

function promotionLabel(piece: SessionPromotionPiece): string {
  switch (piece) {
    case "q":
      return "Queen";
    case "r":
      return "Rook";
    case "b":
      return "Bishop";
    case "n":
      return "Knight";
  }
}

function computeEvaluationFill(numericScore: number | null): number {
  if (numericScore === null) {
    return 50;
  }

  const clamped = Math.max(-4000, Math.min(4000, numericScore));

  return ((clamped + 4000) / 8000) * 100;
}
