import { describe, expect, it, vi } from "vitest";
import { applySessionCommand } from "../session/mutation";
import { createInitialSessionState } from "../session/model";
import {
  createApplyMoveCommand,
  createFlipSelectedSideCommand,
  createJumpToBreadcrumbCommand,
} from "../session/commands";
import {
  createInitialInteractionState,
  handleInteractionPieceClick,
  handleInteractionPieceHover,
} from "../interaction/controller";
import {
  AnalysisCoordinator,
  selectActionableGreenReplyArrows,
  selectBoardAnalysisArrows,
  selectDefaultBoardArrows,
  selectEvaluationBarState,
  selectPieceBoardArrows,
  selectPieceStatusText,
  selectPositionStatusText,
} from "./coordinator";

class FakeEngineService implements EngineService {
  public readonly requests: AnalysisRequest[] = [];

  public readonly cache = new Map<string, AnalysisResult>();

  public readonly callbacks = new Map<
    string,
    (result: AnalysisResult) => void
  >();

  public readonly executions = new Map<
    string,
    {
      cancelled: boolean;
      resolve: (result: AnalysisResult | null) => void;
      reject: (error: unknown) => void;
    }
  >();

  public analyze(
    request: AnalysisRequest,
    onResult?: (result: AnalysisResult) => void,
  ): EngineAnalysisExecution {
    this.requests.push(request);
    if (onResult) {
      this.callbacks.set(request.id, onResult);
    }

    let resolve!: (result: AnalysisResult | null) => void;
    let reject!: (error: unknown) => void;
    const completed = new Promise<AnalysisResult | null>((res, rej) => {
      resolve = res;
      reject = rej;
    });

    this.executions.set(request.id, { cancelled: false, resolve, reject });

    return {
      completed,
      cancel: async () => {
        const execution = this.executions.get(request.id);
        if (!execution) {
          return;
        }

        execution.cancelled = true;
        execution.resolve(null);
      },
    };
  }

  public getCachedResult(request: AnalysisRequest): AnalysisResult | null {
    const key = `${request.fen}|our:${request.ourSide}|mode:${request.mode}${request.pieceSquare ? `|piece:${request.pieceSquare}` : ""}`;
    return this.cache.get(key) ?? null;
  }

  public async dispose(): Promise<void> {}

  public emitResult(requestId: string, result: AnalysisResult): void {
    this.callbacks.get(requestId)?.(result);
  }

  public resolve(requestId: string, result: AnalysisResult | null): void {
    this.executions.get(requestId)?.resolve(result);
  }
}

function createScheduler(): AnalysisScheduler {
  return {
    setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
    clearTimeout: (handle) =>
      clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
}

describe("analysis coordinator", () => {
  it("debounces position-level analysis and only starts the latest valid request", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState();
    const moved = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );

    coordinator.updateSession(session);
    coordinator.updateSession(moved);

    expect(engine.requests).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(99);
    expect(engine.requests).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    expect(engine.requests).toHaveLength(1);
    expect(engine.requests[0]?.fen).toBe(selectFen(moved));
    vi.useRealTimers();
  });

  it("publishes cache-first snapshots and then refreshes them with latest results", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState({ selectedSide: "b" });
    const states: AnalysisCoordinatorState[] = [];
    const unsubscribe = coordinator.subscribe((state) => states.push(state));

    engine.cache.set(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1|our:b|mode:position-summary",
      {
        requestId: "cached-position",
        mode: "position-summary",
        cacheKey:
          "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1|our:b|mode:position-summary",
        fromCache: false,
        complete: true,
        bestMove: {
          uci: "e7e5",
          score: { kind: "cp", value: 30 },
          numericScore: 30,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["e7e5"],
        },
        candidates: [
          {
            uci: "e7e5",
            score: { kind: "cp", value: 30 },
            numericScore: 30,
            absoluteDelta: 0,
            moveDelta: 0,
            pv: ["e7e5"],
          },
        ],
      },
    );

    coordinator.updateSession(session);
    await vi.advanceTimersByTimeAsync(100);

    const request = engine.requests[0]!;
    expect(request.allowBackgroundRefresh).toBe(false);
    expect(request.maxLatencyMs).toBe(250);
    engine.emitResult(request.id, {
      requestId: request.id,
      mode: request.mode,
      cacheKey: `${request.fen}|our:${request.ourSide}|mode:${request.mode}`,
      fromCache: true,
      complete: true,
      bestMove: {
        uci: "e7e5",
        score: { kind: "cp", value: 35 },
        numericScore: 35,
        absoluteDelta: 0,
        moveDelta: 0,
        pv: ["e7e5"],
      },
      candidates: [
        {
          uci: "e7e5",
          score: { kind: "cp", value: 35 },
          numericScore: 35,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["e7e5"],
        },
      ],
    });

    expect(states.at(-1)?.position.fromCache).toBe(true);
    expect(states.at(-1)?.position.refreshing).toBe(true);

    const refreshed = {
      requestId: request.id,
      mode: request.mode,
      cacheKey: `${request.fen}|our:${request.ourSide}|mode:${request.mode}`,
      fromCache: false,
      complete: true,
      bestMove: {
        uci: "e7e5",
        score: { kind: "cp", value: 42 },
        numericScore: 42,
        absoluteDelta: 0,
        moveDelta: 0,
        pv: ["e7e5"],
      },
      candidates: [
        {
          uci: "e7e5",
          score: { kind: "cp", value: 42 },
          numericScore: 42,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["e7e5"],
        },
      ],
    } satisfies AnalysisResult;

    engine.resolve(request.id, refreshed);
    await Promise.resolve();

    expect(states.at(-1)?.position.fromCache).toBe(false);
    expect(states.at(-1)?.position.refreshing).toBe(false);
    unsubscribe();
    vi.useRealTimers();
  });

  it("marks partial position-summary publications as refreshing until completion", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState({ selectedSide: "b" });

    coordinator.updateSession(session);
    await vi.advanceTimersByTimeAsync(100);

    const request = engine.requests[0]!;
    engine.emitResult(request.id, {
      requestId: request.id,
      mode: request.mode,
      cacheKey: `${request.fen}|our:${request.ourSide}|mode:${request.mode}`,
      fromCache: false,
      complete: false,
      bestMove: {
        uci: "e7e5",
        score: { kind: "cp", value: 18 },
        numericScore: 18,
        absoluteDelta: 0,
        moveDelta: 0,
        pv: ["e7e5"],
      },
      candidates: [
        {
          uci: "e7e5",
          score: { kind: "cp", value: 18 },
          numericScore: 18,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["e7e5"],
        },
      ],
    });

    expect(coordinator.getState().position.complete).toBe(false);
    expect(coordinator.getState().position.refreshing).toBe(true);

    engine.resolve(request.id, {
      requestId: request.id,
      mode: request.mode,
      cacheKey: `${request.fen}|our:${request.ourSide}|mode:${request.mode}`,
      fromCache: false,
      complete: true,
      bestMove: {
        uci: "e7e5",
        score: { kind: "cp", value: 28 },
        numericScore: 28,
        absoluteDelta: 0,
        moveDelta: 0,
        pv: ["e7e5"],
      },
      candidates: [
        {
          uci: "e7e5",
          score: { kind: "cp", value: 28 },
          numericScore: 28,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["e7e5"],
        },
      ],
    });
    await Promise.resolve();

    expect(coordinator.getState().position.complete).toBe(true);
    expect(coordinator.getState().position.refreshing).toBe(false);
    vi.useRealTimers();
  });

  it("restarts analysis correctly for side flip and breadcrumb jump and derives board arrows", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState();
    const afterE4 = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
    const afterE5 = applySessionCommand(
      afterE4,
      createApplyMoveCommand({ from: "e7", to: "e5" }),
    );

    coordinator.updateSession(afterE5);
    await vi.advanceTimersByTimeAsync(100);
    const firstRequest = engine.requests[0]!;

    engine.resolve(firstRequest.id, {
      requestId: firstRequest.id,
      mode: "best-trappy",
      cacheKey: `${firstRequest.fen}|our:${firstRequest.ourSide}|mode:best-trappy`,
      fromCache: false,
      complete: true,
      bestTrappyMove: {
        uci: "g1f3",
        san: "Nf3",
        score: { kind: "cp", value: 20 },
        numericScore: 20,
        absoluteDelta: 0,
        moveDelta: 0,
        pv: ["g1f3"],
      },
      opponentReplies: [
        {
          uci: "b8c6",
          score: { kind: "cp", value: 5 },
          numericScore: 5,
          absoluteDelta: 0,
          replyDelta: 0,
          pv: ["b8c6"],
        },
      ],
    });
    await Promise.resolve();

    expect(
      selectDefaultBoardArrows(coordinator.getState().position, afterE5),
    ).toHaveLength(2);
    expect(
      selectActionableGreenReplyArrows(
        coordinator.getState().position,
        afterE5,
      ),
    ).toHaveLength(1);
    expect(
      selectEvaluationBarState(coordinator.getState().position).label,
    ).toBe("+0.2");

    const flipped = applySessionCommand(
      afterE5,
      createFlipSelectedSideCommand(),
    );
    coordinator.updateSession(flipped);
    await vi.advanceTimersByTimeAsync(100);

    expect(engine.requests.at(-1)?.mode).toBe("position-summary");

    const jumped = applySessionCommand(
      afterE5,
      createJumpToBreadcrumbCommand(1),
    );
    coordinator.updateSession(jumped);
    await vi.advanceTimersByTimeAsync(100);

    expect(engine.requests.at(-1)?.fen).toBe(selectFen(jumped));
    vi.useRealTimers();
  });

  it("debounces piece focus and cancels superseded focus requests", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState();
    const interaction = handleInteractionPieceHover(
      createInitialInteractionState(),
      session,
      "e2",
    );

    coordinator.updateSession(session);
    coordinator.updatePieceFocus(session, interaction);

    await vi.advanceTimersByTimeAsync(100);

    expect(
      engine.requests.some((request) => request.mode === "piece-moves"),
    ).toBe(true);

    const otherFocus = handleInteractionPieceHover(interaction, session, "g1");
    coordinator.updatePieceFocus(session, otherFocus);
    await vi.advanceTimersByTimeAsync(100);

    const pieceRequests = engine.requests.filter(
      (request) => request.mode === "piece-moves",
    );
    expect(pieceRequests).toHaveLength(2);
    expect(pieceRequests.at(-1)?.pieceSquare).toBe("g1");
    vi.useRealTimers();
  });

  it("publishes grey arrows only when the focused piece result covers every legal move", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState();
    const interaction = handleInteractionPieceHover(
      createInitialInteractionState(),
      session,
      "e2",
    );

    coordinator.updateSession(session);
    coordinator.updatePieceFocus(session, interaction);
    await vi.advanceTimersByTimeAsync(100);

    const pieceRequest = engine.requests.find(
      (request) => request.mode === "piece-moves",
    )!;

    engine.emitResult(pieceRequest.id, {
      requestId: pieceRequest.id,
      mode: "piece-moves",
      cacheKey: `${pieceRequest.fen}|our:${pieceRequest.ourSide}|mode:piece-moves|piece:e2`,
      fromCache: false,
      complete: false,
      pieceMoves: [
        {
          uci: "e2e3",
          moveDelta: 0,
          opponentSecondBestDelta: {
            numeric: 18,
            score: { kind: "cp", value: 18 },
          },
        },
      ],
    });

    expect(selectPieceBoardArrows(coordinator.getState().piece)).toHaveLength(
      0,
    );

    engine.resolve(pieceRequest.id, {
      requestId: pieceRequest.id,
      mode: "piece-moves",
      cacheKey: `${pieceRequest.fen}|our:${pieceRequest.ourSide}|mode:piece-moves|piece:e2`,
      fromCache: false,
      complete: true,
      pieceMoves: [
        {
          uci: "e2e3",
          moveDelta: 0,
          opponentSecondBestDelta: {
            numeric: 18,
            score: { kind: "cp", value: 18 },
          },
        },
        {
          uci: "e2e4",
          moveDelta: 12,
          opponentSecondBestDelta: {
            numeric: 25,
            score: { kind: "cp", value: 25 },
          },
        },
      ],
    });
    await Promise.resolve();

    expect(coordinator.getState().piece.complete).toBe(true);
    expect(selectPieceBoardArrows(coordinator.getState().piece)).toHaveLength(
      2,
    );
    vi.useRealTimers();
  });

  it("supports desktop hover and phone selection as piece-focus entry points", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState();

    const desktopFocus = handleInteractionPieceHover(
      createInitialInteractionState("desktop"),
      session,
      "g1",
    );
    coordinator.updateSession(session);
    coordinator.updatePieceFocus(session, desktopFocus);
    await vi.advanceTimersByTimeAsync(100);

    const phoneSelection = handleInteractionPieceClick(
      createInitialInteractionState("phone"),
      session,
      "e2",
    );
    coordinator.updatePieceFocus(session, phoneSelection.interactionState);
    await vi.advanceTimersByTimeAsync(100);

    const pieceRequests = engine.requests.filter(
      (request) => request.mode === "piece-moves",
    );
    expect(pieceRequests.map((request) => request.pieceSquare)).toEqual([
      "g1",
      "e2",
    ]);
    vi.useRealTimers();
  });

  it("keeps the last visible result and surfaces degraded status when a refresh fails", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const session = createInitialSessionState({ selectedSide: "b" });
    const seedSession = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );
    let currentTime = 600;
    const coordinator = new AnalysisCoordinator(
      engine,
      createScheduler(),
      () => currentTime,
    );

    engine.cache.set(
      "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1|our:b|mode:position-summary",
      {
        requestId: "cached-position",
        mode: "position-summary",
        cacheKey:
          "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1|our:b|mode:position-summary",
        fromCache: false,
        complete: true,
        bestMove: {
          uci: "e7e5",
          score: { kind: "cp", value: 30 },
          numericScore: 30,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["e7e5"],
        },
        candidates: [
          {
            uci: "e7e5",
            score: { kind: "cp", value: 30 },
            numericScore: 30,
            absoluteDelta: 0,
            moveDelta: 0,
            pv: ["e7e5"],
          },
        ],
      },
    );

    coordinator.updateSession(seedSession);
    await vi.advanceTimersByTimeAsync(100);

    currentTime = 1_000;
    coordinator.updateSession(session);
    await vi.advanceTimersByTimeAsync(100);

    const request = engine.requests.at(-1)!;
    expect(request.allowBackgroundRefresh).toBe(true);
    expect(request.maxLatencyMs).toBe(500);

    engine.emitResult(request.id, {
      requestId: request.id,
      mode: request.mode,
      cacheKey: `${request.fen}|our:${request.ourSide}|mode:${request.mode}`,
      fromCache: true,
      complete: true,
      bestMove: {
        uci: "e7e5",
        score: { kind: "cp", value: 30 },
        numericScore: 30,
        absoluteDelta: 0,
        moveDelta: 0,
        pv: ["e7e5"],
      },
      candidates: [
        {
          uci: "e7e5",
          score: { kind: "cp", value: 30 },
          numericScore: 30,
          absoluteDelta: 0,
          moveDelta: 0,
          pv: ["e7e5"],
        },
      ],
    });
    engine.executions.get(request.id)?.reject(new Error("worker failed"));
    await Promise.resolve();
    await Promise.resolve();

    expect(coordinator.getState().position.result?.bestMove?.uci).toBe("e7e5");
    expect(coordinator.getState().position.error).toBe("worker failed");
    expect(selectPositionStatusText(coordinator.getState().position)).toContain(
      "degraded",
    );
    vi.useRealTimers();
  });

  it("preempts piece work when a new canonical position becomes current", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState();
    const interaction = handleInteractionPieceHover(
      createInitialInteractionState(),
      session,
      "e2",
    );

    coordinator.updateSession(session);
    coordinator.updatePieceFocus(session, interaction);
    await vi.advanceTimersByTimeAsync(100);

    const activePieceRequest = engine.requests.find(
      (request) => request.mode === "piece-moves",
    )!;
    const moved = applySessionCommand(
      session,
      createApplyMoveCommand({ from: "e2", to: "e4" }),
    );

    coordinator.updateSession(moved);

    expect(engine.executions.get(activePieceRequest.id)?.cancelled).toBe(true);
    expect(coordinator.getState().piece.result).toBeNull();
    expect(selectBoardAnalysisArrows(coordinator.getState(), moved)).toEqual(
      [],
    );
    vi.useRealTimers();
  });

  it("does not flood piece requests during rapid hover churn before debounce expires", async () => {
    vi.useFakeTimers();
    const engine = new FakeEngineService();
    const coordinator = new AnalysisCoordinator(engine, createScheduler());
    const session = createInitialSessionState();

    coordinator.updateSession(session);
    coordinator.updatePieceFocus(
      session,
      handleInteractionPieceHover(
        createInitialInteractionState(),
        session,
        "b1",
      ),
    );
    coordinator.updatePieceFocus(
      session,
      handleInteractionPieceHover(
        createInitialInteractionState(),
        session,
        "g1",
      ),
    );
    coordinator.updatePieceFocus(
      session,
      handleInteractionPieceHover(
        createInitialInteractionState(),
        session,
        "e2",
      ),
    );

    await vi.advanceTimersByTimeAsync(99);
    expect(
      engine.requests.filter((request) => request.mode === "piece-moves"),
    ).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1);
    const pieceRequests = engine.requests.filter(
      (request) => request.mode === "piece-moves",
    );
    expect(pieceRequests).toHaveLength(1);
    expect(pieceRequests[0]?.pieceSquare).toBe("e2");
    vi.useRealTimers();
  });

  it("keeps piece render selectors valid when the snapshot is degraded", () => {
    const degradedState: AnalysisSnapshot = {
      family: "piece",
      requestId: "piece-9",
      mode: "piece-moves",
      cacheKey: "fen|our:w|mode:piece-moves|piece:e2",
      pieceSquare: "e2",
      result: {
        requestId: "piece-9",
        mode: "piece-moves",
        cacheKey: "fen|our:w|mode:piece-moves|piece:e2",
        fromCache: true,
        complete: true,
        pieceMoves: [
          {
            uci: "e2e4",
            moveDelta: 0,
            opponentSecondBestDelta: {
              numeric: 12,
              score: { kind: "cp", value: 12 },
            },
          },
        ],
      },
      loading: false,
      refreshing: false,
      fromCache: true,
      complete: true,
      error: "timed out",
    };

    expect(selectPieceStatusText(degradedState)).toContain("degraded");
    expect(selectPieceBoardArrows(degradedState)).toHaveLength(1);
  });
});

function selectFen(sessionState: SessionState): string {
  return sessionState.history.at(-1)?.fen ?? sessionState.initialFen;
}
