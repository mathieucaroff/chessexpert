import { describe, expect, it } from "vitest";
import { StockfishWorkerSession } from "./worker-session";

class FakeEnginePort {
  public readonly messages: string[] = [];

  private readonly messageListeners: Array<(line: string) => void> = [];

  private readonly errorListeners: Array<(error: unknown) => void> = [];

  public postMessage(message: string): void {
    this.messages.push(message);
  }

  public terminate(): void {}

  public addMessageListener(listener: (line: string) => void): void {
    this.messageListeners.push(listener);
  }

  public addErrorListener(listener: (error: unknown) => void): void {
    this.errorListeners.push(listener);
  }

  public emitLine(line: string): void {
    for (const listener of this.messageListeners) {
      listener(line);
    }
  }

  public emitError(error: unknown): void {
    for (const listener of this.errorListeners) {
      listener(error);
    }
  }
}

describe("StockfishWorkerSession", () => {
  it("boots the worker lifecycle and sends UCI commands in order", async () => {
    const ports: FakeEnginePort[] = [];
    const events: EngineWorkerEvent[] = [];
    const session = new StockfishWorkerSession(
      () => {
        const port = new FakeEnginePort();
        ports.push(port);
        return port;
      },
      (event) => events.push(event),
    );

    const startPromise = session.start();

    expect(ports[0].messages).toEqual(["uci"]);

    ports[0].emitLine("uciok");

    expect(ports[0].messages).toEqual([
      "uci",
      "setoption name UCI_AnalyseMode value true",
      "setoption name Threads value 1",
      "setoption name Hash value 64",
      "isready",
    ]);

    ports[0].emitLine("readyok");
    await startPromise;

    expect(events).toContainEqual({ type: "ready", recovered: false });

    await session.search({
      searchId: "request-1",
      fen: "8/8/8/8/8/8/8/K6k w - - 0 1",
      multipv: 4,
      budgetMs: 250,
    });

    expect(ports[0].messages.slice(-4)).toEqual([
      "stop",
      "position fen 8/8/8/8/8/8/8/K6k w - - 0 1",
      "setoption name MultiPV value 4",
      "go movetime 250",
    ]);
  });

  it("recreates the engine worker and replays options after a crash", async () => {
    const ports: FakeEnginePort[] = [];
    const session = new StockfishWorkerSession(
      () => {
        const port = new FakeEnginePort();
        ports.push(port);
        return port;
      },
      () => undefined,
    );

    const startPromise = session.start({ hash: 128, threads: 1 });
    ports[0].emitLine("uciok");
    ports[0].emitLine("readyok");
    await startPromise;

    ports[0].emitError(new Error("boom"));

    expect(ports).toHaveLength(2);
    expect(ports[1].messages[0]).toBe("uci");

    ports[1].emitLine("uciok");

    expect(ports[1].messages).toEqual([
      "uci",
      "setoption name UCI_AnalyseMode value true",
      "setoption name Threads value 1",
      "setoption name Hash value 128",
      "isready",
    ]);
  });
});
