import { useEffect, useState } from "react";
import { Chessboard } from "react-chessboard";
import { createInitialSessionState } from "./domain/session/model";
import {
  selectActionableGreenReplyArrows,
  selectDefaultBoardArrows,
  selectEvaluationBarState,
  selectPieceBoardArrows,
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
  handleInteractionGreenReplyClick,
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
  const analysisState = useAnalysisCoordinator(session, interaction);
  const positionSnapshot = analysisState.position;
  const pieceSnapshot = analysisState.piece;
  const evaluation = selectEvaluationBarState(positionSnapshot);
  const analysisArrows = [
    ...selectDefaultBoardArrows(positionSnapshot, session),
    ...selectPieceBoardArrows(pieceSnapshot),
  ];
  const greenReplyArrows = selectActionableGreenReplyArrows(
    positionSnapshot,
    session,
  );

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
        <h1>Piece-scoped analysis</h1>
        <p className="lede">
          Default board analysis now coexists with piece-scoped grey arrows and
          guarded green-reply commits, so hover or phone selection can inspect a
          piece without bypassing canonical two-ply validation.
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
            <p className="analysis-status secondary">
              {pieceSnapshot.loading
                ? `Inspecting ${pieceSnapshot.pieceSquare ?? "piece"}...`
                : pieceSnapshot.refreshing
                  ? `Refreshing ${pieceSnapshot.pieceSquare ?? "piece"}...`
                  : pieceSnapshot.error
                    ? pieceSnapshot.error
                    : pieceSnapshot.pieceSquare
                      ? `Focus: ${pieceSnapshot.pieceSquare}`
                      : "No focused piece analysis"}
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

            {greenReplyArrows.length > 0 ? (
              <ActionableReplyOverlay
                arrows={greenReplyArrows}
                boardOrientation={boardOrientation}
                onArrowClick={(replyUci) =>
                  runInteractionTransition(
                    handleInteractionGreenReplyClick(
                      interaction,
                      session,
                      positionSnapshot,
                      replyUci,
                    ),
                  )
                }
              />
            ) : null}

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
              <dt>Piece analysis</dt>
              <dd>
                {pieceSnapshot.pieceSquare
                  ? `${pieceSnapshot.pieceSquare} (${pieceSnapshot.complete ? "complete" : pieceSnapshot.loading ? "loading" : "idle"})`
                  : "none"}
              </dd>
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

function ActionableReplyOverlay({
  arrows,
  boardOrientation,
  onArrowClick,
}: Readonly<{
  arrows: readonly Readonly<{
    uci: string;
    startSquare: string;
    endSquare: string;
    color: string;
  }>[];
  boardOrientation: "white" | "black";
  onArrowClick: (replyUci: string) => void;
}>): React.JSX.Element {
  const markerId = `reply-arrowhead-${boardOrientation}`;

  return (
    <svg
      className="reply-overlay"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-label="Green reply actions"
    >
      <defs>
        <marker
          id={markerId}
          markerWidth="5"
          markerHeight="5"
          refX="4"
          refY="2.5"
          orient="auto"
        >
          <path d="M0,0 L5,2.5 L0,5 z" fill="rgba(114, 221, 135, 0.92)" />
        </marker>
      </defs>
      {arrows.map((arrow) => {
        const start = getSquareCenter(
          arrow.startSquare as SessionSquare,
          boardOrientation,
        );
        const end = getSquareCenter(
          arrow.endSquare as SessionSquare,
          boardOrientation,
        );

        return (
          <g key={arrow.uci}>
            <line
              x1={start.x}
              y1={start.y}
              x2={end.x}
              y2={end.y}
              stroke="rgba(114, 221, 135, 0.16)"
              strokeWidth="1.2"
              markerEnd={`url(#${markerId})`}
              pointerEvents="none"
            />
            <line
              x1={start.x}
              y1={start.y}
              x2={end.x}
              y2={end.y}
              stroke="transparent"
              strokeWidth="7"
              style={{ cursor: "pointer", pointerEvents: "stroke" }}
              onClick={() => onArrowClick(arrow.uci)}
            />
            <circle
              cx={end.x}
              cy={end.y}
              r="1.5"
              fill={arrow.color}
              pointerEvents="none"
            />
          </g>
        );
      })}
    </svg>
  );
}

function getSquareCenter(
  square: SessionSquare,
  boardOrientation: "white" | "black",
): Readonly<{ x: number; y: number }> {
  const fileIndex = square.charCodeAt(0) - 97;
  const rankIndex = Number.parseInt(square[1], 10) - 1;
  const boardX = boardOrientation === "white" ? fileIndex : 7 - fileIndex;
  const boardY = boardOrientation === "white" ? 7 - rankIndex : rankIndex;

  return {
    x: (boardX + 0.5) * 12.5,
    y: (boardY + 0.5) * 12.5,
  };
}
