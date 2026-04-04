import { useEffect, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import { createInitialSessionState } from "./domain/session/model";
import {
  buildSessionHistoryHash,
  replaySessionHistoryHash,
} from "./domain/session/hash";
import {
  selectActionableGreenReplyArrows,
  selectBoardAnalysisArrows,
  selectEvaluationBarState,
  selectPieceStatusText,
  selectPositionStatusText,
  selectSnapshotStatusLabel,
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
  const sessionRef = useRef(session);
  const hashSyncReadyRef = useRef(false);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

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

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    function applyHashToSession(): void {
      const nextSessionState = replaySessionHistoryHash(
        window.location.hash,
        sessionRef.current,
      );
      const currentHash = buildSessionHistoryHash(sessionRef.current.history);
      const nextHash = buildSessionHistoryHash(nextSessionState.history);

      if (currentHash === nextHash) {
        return;
      }

      sessionRef.current = nextSessionState;
      setSession(nextSessionState);
      setInteraction((previous) =>
        createInitialInteractionState(previous.deviceMode),
      );
    }

    applyHashToSession();
    hashSyncReadyRef.current = true;
    window.addEventListener("hashchange", applyHashToSession);

    return () => {
      window.removeEventListener("hashchange", applyHashToSession);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !hashSyncReadyRef.current) {
      return;
    }

    const nextHash = buildSessionHistoryHash(session.history);

    if (window.location.hash === nextHash) {
      return;
    }

    window.location.hash = nextHash.slice(1);
  }, [session.history]);

  const position = selectSessionPosition(session);
  const legalMoves = selectSessionLegalMoves(session);
  const terminalStatus = selectSessionTerminalStatus(session);
  const breadcrumbs = selectSessionBreadcrumbs(session);
  const groupedBreadcrumbs = groupBreadcrumbs(breadcrumbs);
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
  const analysisArrows = selectBoardAnalysisArrows(analysisState, session);
  const greenReplyArrows = selectActionableGreenReplyArrows(
    positionSnapshot,
    session,
  );
  const positionStatusText = selectPositionStatusText(positionSnapshot);
  const pieceStatusText = selectPieceStatusText(pieceSnapshot);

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

  function handleBreadcrumbNavigation(ply: number): void {
    if (ply === 0) {
      runInteractionTransition(handleInteractionReset(interaction));
      return;
    }

    runInteractionTransition(
      handleInteractionBreadcrumbClick(interaction, ply),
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

          <div className="breadcrumbs" aria-label="Move breadcrumbs">
            <button
              className={
                groupedBreadcrumbs.root.isCurrent
                  ? "breadcrumb breadcrumb-root current"
                  : "breadcrumb breadcrumb-root"
              }
              type="button"
              onClick={() => handleBreadcrumbNavigation(0)}
            >
              {groupedBreadcrumbs.root.label}
            </button>

            {groupedBreadcrumbs.pairs.map((pair) => (
              <div key={pair.moveNumber} className="breadcrumb-pair">
                <span className="breadcrumb-pair-label">
                  {pair.moveNumber}.
                </span>
                <button
                  className={
                    pair.white.isCurrent ? "breadcrumb current" : "breadcrumb"
                  }
                  type="button"
                  onClick={() => handleBreadcrumbNavigation(pair.white.ply)}
                >
                  {pair.white.label}
                </button>
                {pair.black
                  ? (() => {
                      const blackBreadcrumb = pair.black;

                      return (
                        <button
                          className={
                            blackBreadcrumb.isCurrent
                              ? "breadcrumb current"
                              : "breadcrumb"
                          }
                          type="button"
                          onClick={() =>
                            handleBreadcrumbNavigation(blackBreadcrumb.ply)
                          }
                        >
                          {blackBreadcrumb.label}
                        </button>
                      );
                    })()
                  : null}
              </div>
            ))}
          </div>

          <div className="board-analysis-layout">
            <div className="evaluation-panel">
              <div className="evaluation-bar-shell" aria-label="Evaluation bar">
                <div className="evaluation-bar-track evaluation-bar-track-black" />
                <div
                  className="evaluation-bar-fill evaluation-bar-fill-white"
                  style={
                    boardOrientation === "white"
                      ? {
                          height: `${computeEvaluationFill(evaluation.numericScore)}%`,
                          inset: "auto 0 0 0",
                        }
                      : {
                          height: `${computeEvaluationFill(evaluation.numericScore)}%`,
                          inset: "0 0 auto 0",
                        }
                  }
                />
                <span className="evaluation-side-label evaluation-side-label-top">
                  <span
                    className={
                      boardOrientation === "white"
                        ? "evaluation-side-label-text evaluation-side-label-text-white"
                        : "evaluation-side-label-text evaluation-side-label-text-black"
                    }
                  >
                    {boardOrientation === "white" ? "Black" : "White"}
                  </span>
                </span>
                <span className="evaluation-label">{evaluation.label}</span>
                <span className="evaluation-side-label evaluation-side-label-bottom">
                  <span
                    className={
                      boardOrientation === "white"
                        ? "evaluation-side-label-text evaluation-side-label-text-black"
                        : "evaluation-side-label-text evaluation-side-label-text-white"
                    }
                  >
                    {boardOrientation === "white" ? "White" : "Black"}
                  </span>
                </span>
              </div>
            </div>

            <div className="board-frame">
              <Chessboard
                options={{
                  position: position.fen,
                  boardOrientation,
                  boardStyle: {
                    gap: 0,
                    rowGap: 0,
                    columnGap: 0,
                    gridAutoRows: "1fr",
                    alignContent: "stretch",
                  },
                  alphaNotationStyle: {
                    bottom: 4,
                    right: 4,
                  },
                  numericNotationStyle: {
                    top: 4,
                    left: 2,
                  },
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
          </div>

          <div className="analysis-status-panel">
            <p className="analysis-status">{positionStatusText}</p>
            <p className="analysis-status secondary">{pieceStatusText}</p>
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
              <dd>{selectSnapshotStatusLabel(positionSnapshot, "idle")}</dd>
            </div>
            <div>
              <dt>Piece snapshot</dt>
              <dd>{selectSnapshotStatusLabel(pieceSnapshot, "idle")}</dd>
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

function groupBreadcrumbs(breadcrumbs: readonly SessionBreadcrumb[]): Readonly<{
  root: SessionBreadcrumb;
  pairs: readonly Readonly<{
    moveNumber: number;
    white: SessionBreadcrumb;
    black: SessionBreadcrumb | null;
  }>[];
}> {
  const [root, ...moves] = breadcrumbs;

  if (!root) {
    throw new Error("Breadcrumb list must include a root entry.");
  }

  const pairs: Array<{
    moveNumber: number;
    white: SessionBreadcrumb;
    black: SessionBreadcrumb | null;
  }> = [];

  for (let index = 0; index < moves.length; index += 2) {
    const white = moves[index];

    if (!white) {
      break;
    }

    pairs.push({
      moveNumber: Math.floor(white.ply / 2) + 1,
      white,
      black: moves[index + 1] ?? null,
    });
  }

  return {
    root,
    pairs,
  };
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
