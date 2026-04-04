import { useEffect, useMemo, useState } from "react";
import { createEngineService } from "../../engine/service";
import { buildAnalysisCacheKey } from "../../engine/cache";
import {
  selectSessionBoardLockEligibility,
  selectSessionPosition,
  selectSessionSelectedSide,
} from "../session/selectors";

const POSITION_DEBOUNCE_MS = 100;

const IDLE_SNAPSHOT: AnalysisSnapshot = {
  family: "position",
  requestId: null,
  mode: null,
  cacheKey: null,
  result: null,
  loading: false,
  refreshing: false,
  fromCache: false,
  complete: false,
  error: null,
};

const IDLE_COORDINATOR_STATE: AnalysisCoordinatorState = {
  position: IDLE_SNAPSHOT,
};

export class AnalysisCoordinator {
  private state: AnalysisCoordinatorState = IDLE_COORDINATOR_STATE;

  private readonly listeners = new Set<
    (state: AnalysisCoordinatorState) => void
  >();

  private debounceHandle: unknown = null;

  private activeExecution: EngineAnalysisExecution | null = null;

  private latestContextKey: string | null = null;

  private requestSequence = 0;

  public constructor(
    private readonly engineService: EngineService,
    private readonly scheduler: AnalysisScheduler = {
      setTimeout: (callback, delayMs) =>
        globalThis.setTimeout(callback, delayMs),
      clearTimeout: (handle) => globalThis.clearTimeout(handle as number),
    },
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
    const request = buildPositionAnalysisRequest(
      sessionState,
      this.requestSequence + 1,
    );
    const contextKey = `${request.fen}|${request.ourSide}|${request.mode}`;

    if (this.latestContextKey === contextKey) {
      return;
    }

    this.latestContextKey = contextKey;
    this.requestSequence += 1;

    void this.activeExecution?.cancel();
    this.activeExecution = null;

    if (this.debounceHandle !== null) {
      this.scheduler.clearTimeout(this.debounceHandle);
      this.debounceHandle = null;
    }

    this.publish({
      position: {
        ...IDLE_SNAPSHOT,
        family: "position",
        requestId: request.id,
        mode: request.mode,
        cacheKey: buildAnalysisCacheKey(request),
        loading: true,
      },
    });

    this.debounceHandle = this.scheduler.setTimeout(() => {
      this.startPositionAnalysis(request);
    }, POSITION_DEBOUNCE_MS);
  }

  public async dispose(): Promise<void> {
    if (this.debounceHandle !== null) {
      this.scheduler.clearTimeout(this.debounceHandle);
      this.debounceHandle = null;
    }

    await this.activeExecution?.cancel();
    this.activeExecution = null;
  }

  private startPositionAnalysis(request: AnalysisRequest): void {
    this.debounceHandle = null;

    const execution = this.engineService.analyze(request, (result) => {
      if (this.state.position.requestId !== request.id) {
        return;
      }

      this.publish({
        position: {
          family: "position",
          requestId: request.id,
          mode: request.mode,
          cacheKey: result.cacheKey,
          result,
          loading: false,
          refreshing: result.fromCache || !result.complete,
          fromCache: result.fromCache,
          complete: result.complete,
          error: null,
        },
      });
    });

    this.activeExecution = execution;

    void execution.completed
      .then((result) => {
        if (this.state.position.requestId !== request.id) {
          return;
        }

        if (result === null) {
          return;
        }

        this.publish({
          position: {
            family: "position",
            requestId: request.id,
            mode: request.mode,
            cacheKey: result.cacheKey,
            result,
            loading: false,
            refreshing: false,
            fromCache: result.fromCache,
            complete: result.complete,
            error: null,
          },
        });
      })
      .catch((error: unknown) => {
        if (this.state.position.requestId !== request.id) {
          return;
        }

        this.publish({
          position: {
            ...this.state.position,
            loading: false,
            refreshing: false,
            error: error instanceof Error ? error.message : "Analysis failed.",
          },
        });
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
  const sign = pawns > 0 ? "+" : pawns < 0 ? "-" : "";

  return {
    label: `${sign}${Math.abs(pawns).toFixed(1)}`.replace(/^$/, "0.0"),
    numericScore,
  };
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

function buildPositionAnalysisRequest(
  sessionState: SessionState,
  requestSequence: number,
): AnalysisRequest {
  const position = selectSessionPosition(sessionState);
  const selectedSide = selectSessionSelectedSide(sessionState);

  return {
    id: `position-${requestSequence}`,
    fen: position.fen,
    ourSide: selectedSide,
    mode: position.turn === selectedSide ? "best-trappy" : "position-summary",
    maxLatencyMs: position.turn === selectedSide ? 400 : 250,
    allowBackgroundRefresh: true,
  };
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
