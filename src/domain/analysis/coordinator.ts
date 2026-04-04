import { useEffect, useMemo, useState } from "react";
import { createEngineService } from "../../engine/service";
import { buildAnalysisCacheKey } from "../../engine/cache";
import { selectInteractionEligiblePieceFocusSquare } from "../interaction/controller";
import {
  selectSessionBoardLockEligibility,
  selectSessionLegalMoves,
  selectSessionPosition,
  selectSessionSelectedSide,
} from "../session/selectors";

const POSITION_DEBOUNCE_MS = 100;
const PIECE_DEBOUNCE_MS = 100;
const BACKGROUND_REFRESH_BUDGET_MS = 500;
const POSITION_REFRESH_STABILITY_MS = 250;

function createIdleSnapshot(family: AnalysisRequestFamily): AnalysisSnapshot {
  return {
    family,
    requestId: null,
    mode: null,
    cacheKey: null,
    pieceSquare: null,
    result: null,
    loading: false,
    refreshing: false,
    fromCache: false,
    complete: false,
    error: null,
  };
}

const IDLE_COORDINATOR_STATE: AnalysisCoordinatorState = {
  position: createIdleSnapshot("position"),
  piece: createIdleSnapshot("piece"),
};

export class AnalysisCoordinator {
  private state: AnalysisCoordinatorState = IDLE_COORDINATOR_STATE;

  private readonly listeners = new Set<
    (state: AnalysisCoordinatorState) => void
  >();

  private positionDebounceHandle: unknown = null;

  private pieceDebounceHandle: unknown = null;

  private activePositionExecution: EngineAnalysisExecution | null = null;

  private activePieceExecution: EngineAnalysisExecution | null = null;

  private latestPositionContextKey: string | null = null;

  private latestPieceContextKey: string | null = null;

  private lastPositionContextChangeAt = 0;

  private lastPieceContextChangeAt = 0;

  private requestSequence = 0;

  public constructor(
    private readonly engineService: EngineService,
    private readonly scheduler: AnalysisScheduler = {
      setTimeout: (callback, delayMs) =>
        globalThis.setTimeout(callback, delayMs),
      clearTimeout: (handle) => globalThis.clearTimeout(handle as number),
    },
    private readonly now: () => number = () => Date.now(),
  ) {}

  public getState(): AnalysisCoordinatorState {
    return this.state;
  }

  public subscribe(
    listener: (state: AnalysisCoordinatorState) => void,
  ): () => void {
    this.listeners.add(listener);
    listener(this.state);

    return () => {
      this.listeners.delete(listener);
    };
  }

  public updateSession(sessionState: SessionState): void {
    const contextChangedAt = this.now();
    const request = buildPositionAnalysisRequest(
      sessionState,
      this.nextRequestId("position"),
      this.engineService,
      this.now,
      this.lastPositionContextChangeAt,
    );
    const contextKey = buildAnalysisCacheKey(request);

    if (this.latestPositionContextKey === contextKey) {
      return;
    }

    this.latestPositionContextKey = contextKey;
    this.lastPositionContextChangeAt = contextChangedAt;

    this.cancelPositionWork();
    this.resetPieceSnapshot();

    this.publishPosition({
      family: "position",
      requestId: request.id,
      mode: request.mode,
      cacheKey: contextKey,
      pieceSquare: null,
      result: null,
      loading: true,
      refreshing: false,
      fromCache: false,
      complete: false,
      error: null,
    });

    this.positionDebounceHandle = this.scheduler.setTimeout(() => {
      this.startPositionAnalysis(request);
    }, POSITION_DEBOUNCE_MS);
  }

  public updatePieceFocus(
    sessionState: SessionState,
    interactionState: InteractionState,
  ): void {
    const focusSquare = selectInteractionEligiblePieceFocusSquare(
      interactionState,
      sessionState,
    );

    if (!focusSquare) {
      this.resetPieceSnapshot();
      return;
    }

    const contextChangedAt = this.now();
    const request = buildPieceAnalysisRequest(
      sessionState,
      focusSquare,
      this.nextRequestId("piece"),
      this.engineService,
      this.now,
      this.lastPieceContextChangeAt,
    );
    const contextKey = buildAnalysisCacheKey(request);

    if (this.latestPieceContextKey === contextKey) {
      return;
    }

    const expectedMoveCount = selectSessionLegalMoves(sessionState).filter(
      (move) => move.from === focusSquare,
    ).length;

    this.latestPieceContextKey = contextKey;
    this.lastPieceContextChangeAt = contextChangedAt;
    this.cancelPieceWork();

    this.publishPiece({
      family: "piece",
      requestId: request.id,
      mode: request.mode,
      cacheKey: contextKey,
      pieceSquare: focusSquare,
      result: null,
      loading: true,
      refreshing: false,
      fromCache: false,
      complete: false,
      error: null,
    });

    this.pieceDebounceHandle = this.scheduler.setTimeout(() => {
      this.startPieceAnalysis(request, focusSquare, expectedMoveCount);
    }, PIECE_DEBOUNCE_MS);
  }

  public async dispose(): Promise<void> {
    this.cancelPositionWork();
    this.cancelPieceWork();

    await Promise.allSettled([
      this.activePositionExecution?.cancel(),
      this.activePieceExecution?.cancel(),
    ]);

    this.activePositionExecution = null;
    this.activePieceExecution = null;
  }

  private startPositionAnalysis(request: AnalysisRequest): void {
    this.positionDebounceHandle = null;

    const execution = this.engineService.analyze(request, (result) => {
      if (this.state.position.requestId !== request.id) {
        return;
      }

      this.publishPosition({
        family: "position",
        requestId: request.id,
        mode: request.mode,
        cacheKey: result.cacheKey,
        pieceSquare: null,
        result,
        loading: false,
        refreshing: result.fromCache || !result.complete,
        fromCache: result.fromCache,
        complete: result.complete,
        error: null,
      });
    });

    this.activePositionExecution = execution;

    void execution.completed
      .then((result) => {
        if (this.state.position.requestId !== request.id || result === null) {
          return;
        }

        this.publishPosition({
          family: "position",
          requestId: request.id,
          mode: request.mode,
          cacheKey: result.cacheKey,
          pieceSquare: null,
          result,
          loading: false,
          refreshing: false,
          fromCache: result.fromCache,
          complete: result.complete,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (this.state.position.requestId !== request.id) {
          return;
        }

        this.publishPosition({
          ...this.state.position,
          loading: false,
          refreshing: false,
          error: error instanceof Error ? error.message : "Analysis failed.",
        });
      });
  }

  private startPieceAnalysis(
    request: AnalysisRequest,
    focusSquare: SessionSquare,
    expectedMoveCount: number,
  ): void {
    this.pieceDebounceHandle = null;

    const execution = this.engineService.analyze(request, (result) => {
      if (this.state.piece.requestId !== request.id) {
        return;
      }

      if (!isPublishablePieceResult(result, expectedMoveCount)) {
        return;
      }

      this.publishPiece({
        family: "piece",
        requestId: request.id,
        mode: request.mode,
        cacheKey: result.cacheKey,
        pieceSquare: focusSquare,
        result,
        loading: false,
        refreshing: result.fromCache,
        fromCache: result.fromCache,
        complete: result.complete,
        error: null,
      });
    });

    this.activePieceExecution = execution;

    void execution.completed
      .then((result) => {
        if (this.state.piece.requestId !== request.id || result === null) {
          return;
        }

        if (!isPublishablePieceResult(result, expectedMoveCount)) {
          return;
        }

        this.publishPiece({
          family: "piece",
          requestId: request.id,
          mode: request.mode,
          cacheKey: result.cacheKey,
          pieceSquare: focusSquare,
          result,
          loading: false,
          refreshing: false,
          fromCache: result.fromCache,
          complete: result.complete,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (this.state.piece.requestId !== request.id) {
          return;
        }

        this.publishPiece({
          ...this.state.piece,
          loading: false,
          refreshing: false,
          error: error instanceof Error ? error.message : "Analysis failed.",
        });
      });
  }

  private nextRequestId(family: AnalysisRequestFamily): string {
    this.requestSequence += 1;
    return `${family}-${this.requestSequence}`;
  }

  private cancelPositionWork(): void {
    if (this.positionDebounceHandle !== null) {
      this.scheduler.clearTimeout(this.positionDebounceHandle);
      this.positionDebounceHandle = null;
    }

    void this.activePositionExecution?.cancel();
    this.activePositionExecution = null;
  }

  private cancelPieceWork(): void {
    if (this.pieceDebounceHandle !== null) {
      this.scheduler.clearTimeout(this.pieceDebounceHandle);
      this.pieceDebounceHandle = null;
    }

    void this.activePieceExecution?.cancel();
    this.activePieceExecution = null;
  }

  private resetPieceSnapshot(): void {
    const wasActive =
      this.latestPieceContextKey !== null ||
      this.state.piece.loading ||
      this.state.piece.result !== null ||
      this.state.piece.error !== null;

    this.latestPieceContextKey = null;
    this.cancelPieceWork();

    if (wasActive) {
      this.publishPiece(createIdleSnapshot("piece"));
    }
  }

  private publishPosition(snapshot: AnalysisSnapshot): void {
    this.publish({
      ...this.state,
      position: snapshot,
    });
  }

  private publishPiece(snapshot: AnalysisSnapshot): void {
    this.publish({
      ...this.state,
      piece: snapshot,
    });
  }

  private publish(state: AnalysisCoordinatorState): void {
    this.state = state;

    for (const listener of this.listeners) {
      listener(this.state);
    }
  }
}

export function useAnalysisCoordinator(
  sessionState: SessionState,
  interactionState: InteractionState,
): AnalysisCoordinatorState {
  const coordinator = useMemo(
    () => new AnalysisCoordinator(createEngineService()),
    [],
  );
  const [state, setState] = useState<AnalysisCoordinatorState>(
    coordinator.getState(),
  );

  useEffect(() => coordinator.subscribe(setState), [coordinator]);
  useEffect(() => {
    coordinator.updateSession(sessionState);
  }, [coordinator, sessionState]);
  useEffect(() => {
    coordinator.updatePieceFocus(sessionState, interactionState);
  }, [coordinator, interactionState, sessionState]);
  useEffect(
    () => () => {
      void coordinator.dispose();
    },
    [coordinator],
  );

  return state;
}

export function selectPositionAnalysisSnapshot(
  state: AnalysisCoordinatorState,
): AnalysisSnapshot {
  return state.position;
}

export function selectPieceAnalysisSnapshot(
  state: AnalysisCoordinatorState,
): AnalysisSnapshot {
  return state.piece;
}

export function selectEvaluationBarState(
  snapshot: AnalysisSnapshot,
): Readonly<{ label: string; numericScore: number | null }> {
  const bestScore =
    snapshot.result?.bestMove?.score ??
    snapshot.result?.bestTrappyMove?.score ??
    null;
  const numericScore =
    snapshot.result?.bestMove?.numericScore ??
    snapshot.result?.bestTrappyMove?.numericScore ??
    null;

  if (!bestScore || numericScore === null) {
    return {
      label: "--",
      numericScore: null,
    };
  }

  if (bestScore.kind === "mate") {
    return {
      label:
        bestScore.forSide === "us" ? `#${bestScore.ply}` : `*${bestScore.ply}`,
      numericScore,
    };
  }

  const pawns = bestScore.value / 100;

  return {
    label: `${pawns >= 0 ? "+" : "-"}${Math.abs(pawns).toFixed(1)}`,
    numericScore,
  };
}

export function selectSnapshotStatusLabel(
  snapshot: AnalysisSnapshot,
  idleLabel: string,
): string {
  if (snapshot.loading) {
    return "loading";
  }

  if (snapshot.refreshing) {
    return "refreshing";
  }

  if (snapshot.error) {
    return snapshot.result ? "degraded" : "error";
  }

  if (snapshot.complete) {
    return "complete";
  }

  return idleLabel;
}

export function selectPositionStatusText(snapshot: AnalysisSnapshot): string {
  if (snapshot.loading) {
    return "Analyzing position...";
  }

  if (snapshot.refreshing) {
    return snapshot.fromCache
      ? "Refreshing cached analysis..."
      : "Refining analysis...";
  }

  if (snapshot.error) {
    return snapshot.result
      ? `Analysis degraded: ${snapshot.error}`
      : `Analysis unavailable: ${snapshot.error}`;
  }

  return snapshot.mode ?? "idle";
}

export function selectPieceStatusText(snapshot: AnalysisSnapshot): string {
  if (snapshot.loading) {
    return `Inspecting ${snapshot.pieceSquare ?? "piece"}...`;
  }

  if (snapshot.refreshing) {
    return snapshot.fromCache
      ? `Refreshing ${snapshot.pieceSquare ?? "piece"}...`
      : `Refining ${snapshot.pieceSquare ?? "piece"}...`;
  }

  if (snapshot.error) {
    return snapshot.result
      ? `Piece analysis degraded: ${snapshot.error}`
      : `Piece analysis unavailable: ${snapshot.error}`;
  }

  return snapshot.pieceSquare
    ? `Focus: ${snapshot.pieceSquare}`
    : "No focused piece analysis";
}

export function selectDefaultBoardArrows(
  snapshot: AnalysisSnapshot,
  sessionState: SessionState,
): readonly Readonly<{
  startSquare: string;
  endSquare: string;
  color: string;
}>[] {
  if (selectSessionBoardLockEligibility(sessionState) || !snapshot.result) {
    return [];
  }

  const position = selectSessionPosition(sessionState);
  const ourTurn = position.turn === selectSessionSelectedSide(sessionState);

  if (!ourTurn) {
    return [
      ...(snapshot.result.bestMove
        ? [toArrow(snapshot.result.bestMove.uci, "rgba(114, 221, 135, 0.96)")]
        : []),
      ...(snapshot.result.candidates ?? [])
        .filter((candidate, index) => index > 0 && candidate.absoluteDelta < 50)
        .map((candidate) =>
          toArrow(candidate.uci, "rgba(135, 220, 161, 0.72)"),
        ),
    ];
  }

  return [
    ...(snapshot.result.bestTrappyMove
      ? [toArrow(snapshot.result.bestTrappyMove.uci, "rgba(49, 56, 52, 0.96)")]
      : []),
    ...(snapshot.result.opponentReplies ?? []).map((reply) =>
      toArrow(reply.uci, "rgba(114, 221, 135, 0.82)"),
    ),
  ];
}

export function selectPieceBoardArrows(
  snapshot: AnalysisSnapshot,
): readonly Readonly<{
  startSquare: string;
  endSquare: string;
  color: string;
}>[] {
  return (snapshot.result?.pieceMoves ?? []).map((pieceMove) =>
    toArrow(pieceMove.uci, "rgba(162, 170, 180, 0.84)"),
  );
}

export function selectBoardAnalysisArrows(
  state: AnalysisCoordinatorState,
  sessionState: SessionState,
): readonly Readonly<{
  startSquare: string;
  endSquare: string;
  color: string;
}>[] {
  return [
    ...selectDefaultBoardArrows(state.position, sessionState),
    ...selectPieceBoardArrows(state.piece),
  ];
}

export function selectActionableGreenReplyArrows(
  snapshot: AnalysisSnapshot,
  sessionState: SessionState,
): readonly Readonly<{
  uci: string;
  startSquare: string;
  endSquare: string;
  color: string;
}>[] {
  if (
    selectSessionBoardLockEligibility(sessionState) ||
    snapshot.mode !== "best-trappy"
  ) {
    return [];
  }

  const position = selectSessionPosition(sessionState);
  const selectedSide = selectSessionSelectedSide(sessionState);

  if (position.turn !== selectedSide) {
    return [];
  }

  return (snapshot.result?.opponentReplies ?? []).map((reply) => ({
    uci: reply.uci,
    ...toArrow(reply.uci, "rgba(114, 221, 135, 0.82)"),
  }));
}

function buildPositionAnalysisRequest(
  sessionState: SessionState,
  requestId: string,
  engineService: EngineService,
  now: () => number,
  lastPositionContextChangeAt: number,
): AnalysisRequest {
  const position = selectSessionPosition(sessionState);
  const selectedSide = selectSessionSelectedSide(sessionState);
  const baseMode =
    position.turn === selectedSide ? "best-trappy" : "position-summary";
  const baseBudget = baseMode === "best-trappy" ? 400 : 250;
  const probeRequest = {
    id: requestId,
    fen: position.fen,
    ourSide: selectedSide,
    mode: baseMode,
    maxLatencyMs: baseBudget,
  } satisfies AnalysisRequest;
  const hasCachedResult = engineService.getCachedResult(probeRequest) !== null;
  const allowBackgroundRefresh =
    hasCachedResult &&
    lastPositionContextChangeAt > 0 &&
    now() - lastPositionContextChangeAt >= POSITION_REFRESH_STABILITY_MS;

  return {
    id: requestId,
    fen: position.fen,
    ourSide: selectedSide,
    mode: baseMode,
    maxLatencyMs: allowBackgroundRefresh
      ? BACKGROUND_REFRESH_BUDGET_MS
      : baseBudget,
    allowBackgroundRefresh,
  };
}

function buildPieceAnalysisRequest(
  sessionState: SessionState,
  pieceSquare: SessionSquare,
  requestId: string,
  engineService: EngineService,
  now: () => number,
  lastPieceContextChangeAt: number,
): AnalysisRequest {
  const position = selectSessionPosition(sessionState);
  const selectedSide = selectSessionSelectedSide(sessionState);
  const probeRequest = {
    id: requestId,
    fen: position.fen,
    ourSide: selectedSide,
    mode: "piece-moves",
    pieceSquare,
    maxLatencyMs: 250,
  } satisfies AnalysisRequest;
  const hasCachedResult = engineService.getCachedResult(probeRequest) !== null;
  const allowBackgroundRefresh =
    hasCachedResult &&
    lastPieceContextChangeAt > 0 &&
    now() - lastPieceContextChangeAt >= POSITION_REFRESH_STABILITY_MS;

  return {
    id: requestId,
    fen: position.fen,
    ourSide: selectedSide,
    mode: "piece-moves",
    pieceSquare,
    maxLatencyMs: allowBackgroundRefresh ? BACKGROUND_REFRESH_BUDGET_MS : 250,
    allowBackgroundRefresh,
  };
}

function isPublishablePieceResult(
  result: AnalysisResult,
  expectedMoveCount: number,
): boolean {
  return (
    result.complete && (result.pieceMoves?.length ?? 0) === expectedMoveCount
  );
}

function toArrow(
  uci: string,
  color: string,
): Readonly<{ startSquare: string; endSquare: string; color: string }> {
  return {
    startSquare: uci.slice(0, 2),
    endSquare: uci.slice(2, 4),
    color,
  };
}
