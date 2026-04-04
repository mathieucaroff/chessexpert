import { describe, expect, it } from "vitest";
import { createEngineService } from "./service";
import { normalizeUciScore, toNumericScore } from "./score";

type FakeResponse = Readonly<{
  partials?: readonly UciSearchResult[];
  final?: UciSearchResult;
  deferred?: {
    promise: Promise<UciSearchResult>;
    reject: (error: unknown) => void;
  };
}>;

class FakeRuntime implements EngineRuntime {
  public readonly searches: UciSearchParams[] = [];

  public readonly cancelCalls: Array<string | undefined> = [];

  private readonly responses = new Map<string, FakeResponse>();

  public setResponse(key: string, response: FakeResponse): void {
    this.responses.set(key, response);
  }

  public async ensureReady(): Promise<void> {}

  public async search(
    params: UciSearchParams,
    callbacks: Readonly<{
      onInfo?: (result: UciSearchResult) => void;
    }> = {},
  ): Promise<UciSearchResult> {
    this.searches.push(params);

    const response =
      this.responses.get(params.searchId) ?? this.responses.get(params.fen);

    if (!response) {
      throw new Error(`No fake response registered for ${params.searchId}`);
    }

    for (const partial of response.partials ?? []) {
      callbacks.onInfo?.(partial);
    }

    if (response.deferred) {
      return response.deferred.promise;
    }

    if (!response.final) {
      throw new Error(
        `No final fake response registered for ${params.searchId}`,
      );
    }

    return response.final;
  }

  public async cancel(searchId?: string): Promise<void> {
    this.cancelCalls.push(searchId);

    for (const response of this.responses.values()) {
      response.deferred?.reject(new Error("Search cancelled."));
    }
  }

  public async dispose(): Promise<void> {}
}

describe("engine service", () => {
  it("normalizes centipawn and mate scores from our side", () => {
    const cpScore = normalizeUciScore(
      { kind: "cp", value: 48 },
      "8/8/8/8/8/8/8/K6k b - - 0 1",
      "w",
    );
    const mateScore = normalizeUciScore(
      { kind: "mate", value: 3 },
      "8/8/8/8/8/8/8/K6k b - - 0 1",
      "w",
    );

    expect(cpScore).toEqual({ kind: "cp", value: -48 });
    expect(mateScore).toEqual({ kind: "mate", ply: 3, forSide: "opponent" });
    expect(toNumericScore(mateScore)).toBe(-3997);
  });

  it("maps position-summary info and final results into typed analysis payloads", async () => {
    const runtime = new FakeRuntime();
    const service = createEngineService(runtime, () => 1000);
    const updates: AnalysisResult[] = [];

    runtime.setResponse("summary-1:root", {
      partials: [
        {
          searchId: "summary-1:root",
          bestMove: null,
          complete: false,
          lines: [
            {
              depth: 10,
              multipv: 1,
              score: { kind: "cp", value: 30 },
              pv: ["e2e4", "e7e5"],
            },
          ],
        },
      ],
      final: {
        searchId: "summary-1:root",
        bestMove: "e2e4",
        complete: true,
        lines: [
          {
            depth: 12,
            multipv: 1,
            score: { kind: "cp", value: 30 },
            pv: ["e2e4", "e7e5"],
          },
          {
            depth: 12,
            multipv: 2,
            score: { kind: "cp", value: 10 },
            pv: ["d2d4", "d7d5"],
          },
        ],
      },
    });

    const execution = service.analyze(
      {
        id: "summary-1",
        fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        ourSide: "w",
        mode: "position-summary",
        maxLatencyMs: 250,
      },
      (result) => updates.push(result),
    );

    const finalResult = await execution.completed;

    expect(updates[0]?.complete).toBe(false);
    expect(updates.at(-1)?.complete).toBe(true);
    expect(finalResult?.bestMove).toMatchObject({ uci: "e2e4", san: "e4" });
    expect(finalResult?.candidates).toHaveLength(2);
  });

  it("cancels the previous position-family request and keeps latest-wins semantics", async () => {
    const runtime = new FakeRuntime();
    const service = createEngineService(runtime, () => 1000);

    let rejectDeferred: (error: unknown) => void = () => undefined;

    runtime.setResponse("slow:root", {
      deferred: {
        promise: new Promise<UciSearchResult>((_resolve, reject) => {
          rejectDeferred = reject;
        }),
        reject: rejectDeferred,
      },
    });
    runtime.setResponse("fast:root", {
      final: {
        searchId: "fast:root",
        bestMove: "e2e4",
        complete: true,
        lines: [
          {
            depth: 12,
            multipv: 1,
            score: { kind: "cp", value: 30 },
            pv: ["e2e4", "e7e5"],
          },
        ],
      },
    });

    const slowExecution = service.analyze({
      id: "slow",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      ourSide: "w",
      mode: "position-summary",
      maxLatencyMs: 250,
    });
    const fastExecution = service.analyze({
      id: "fast",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      ourSide: "w",
      mode: "position-summary",
      maxLatencyMs: 250,
    });

    rejectDeferred(new Error("Search cancelled."));

    const [slowResult, fastResult] = await Promise.all([
      slowExecution.completed,
      fastExecution.completed,
    ]);

    expect(slowResult).toBeNull();
    expect(fastResult?.mode).toBe("position-summary");
    expect(runtime.cancelCalls.length).toBeGreaterThan(0);
  });

  it("reuses exact-key cache entries immediately when they are fresh", async () => {
    const runtime = new FakeRuntime();
    let currentTime = 1000;
    const service = createEngineService(runtime, () => currentTime);

    runtime.setResponse("cached:root", {
      final: {
        searchId: "cached:root",
        bestMove: "e2e4",
        complete: true,
        lines: [
          {
            depth: 12,
            multipv: 1,
            score: { kind: "cp", value: 30 },
            pv: ["e2e4", "e7e5"],
          },
        ],
      },
    });

    await service.analyze({
      id: "cached",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      ourSide: "w",
      mode: "position-summary",
      maxLatencyMs: 250,
    }).completed;

    currentTime += 100;

    const cachedExecution = service.analyze({
      id: "cached-reuse",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      ourSide: "w",
      mode: "position-summary",
      maxLatencyMs: 250,
    });

    const cachedResult = await cachedExecution.completed;

    expect(cachedResult?.fromCache).toBe(true);
    expect(runtime.searches).toHaveLength(1);
  });
});
