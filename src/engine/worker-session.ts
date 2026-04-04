import {
  buildGoCommand,
  buildPositionFenCommand,
  buildSetOptionCommand,
  parseUciBestMoveLine,
  parseUciInfoLine,
} from "./uci";

type SessionEnginePort = Readonly<{
  postMessage: (message: string) => void;
  terminate: () => void;
  addMessageListener: (listener: (line: string) => void) => void;
  addErrorListener: (listener: (error: unknown) => void) => void;
}>;

const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  analyseMode: true,
  threads: 1,
  hash: 64,
};

export class StockfishWorkerSession {
  private port: SessionEnginePort | null = null;

  private readyPromise: Promise<void> | null = null;

  private resolveReady: (() => void) | null = null;

  private rejectReady: ((error: unknown) => void) | null = null;

  private options: EngineOptions = DEFAULT_ENGINE_OPTIONS;

  private currentSearchId: string | null = null;

  private currentLines = new Map<number, UciInfoSnapshot>();

  private recovered = false;

  public constructor(
    private readonly createPort: () => SessionEnginePort,
    private readonly emit: (event: EngineWorkerEvent) => void,
  ) {}

  public async start(options: Partial<EngineOptions> = {}): Promise<void> {
    this.options = {
      ...DEFAULT_ENGINE_OPTIONS,
      ...options,
    };

    await this.ensureReady(true);
  }

  public async search(params: UciSearchParams): Promise<void> {
    await this.ensureReady(false);

    this.currentSearchId = params.searchId;
    this.currentLines.clear();

    this.send("stop");
    this.send(buildPositionFenCommand(params.fen));
    this.send(buildSetOptionCommand("MultiPV", params.multipv));
    this.send(buildGoCommand(params.budgetMs, params.searchMoves));
  }

  public async cancel(searchId?: string): Promise<void> {
    if (
      !this.currentSearchId ||
      (searchId && searchId !== this.currentSearchId)
    ) {
      return;
    }

    const cancelledSearchId = this.currentSearchId;

    this.currentSearchId = null;
    this.currentLines.clear();
    this.send("stop");
    this.emit({
      type: "error",
      kind: "cancelled-request",
      message: "Search cancelled.",
      searchId: cancelledSearchId,
    });
  }

  public async dispose(): Promise<void> {
    this.port?.terminate();
    this.port = null;
    this.readyPromise = null;
    this.currentSearchId = null;
    this.currentLines.clear();
  }

  private async ensureReady(forceRestart: boolean): Promise<void> {
    if (forceRestart || !this.port || !this.readyPromise) {
      this.createAndBootstrapPort();
    }

    await this.readyPromise;
  }

  private createAndBootstrapPort(): void {
    this.port?.terminate();

    this.port = this.createPort();
    this.port.addMessageListener((line) => this.handleEngineLine(line));
    this.port.addErrorListener((error) => this.handleEngineError(error));

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });

    this.send("uci");
  }

  private handleEngineLine(line: string): void {
    if (line === "uciok") {
      this.send(
        buildSetOptionCommand(
          "UCI_AnalyseMode",
          this.options.analyseMode ? "true" : "false",
        ),
      );
      this.send(buildSetOptionCommand("Threads", this.options.threads));
      this.send(buildSetOptionCommand("Hash", this.options.hash));
      this.send("isready");
      return;
    }

    if (line === "readyok") {
      this.resolveReady?.();
      this.emit({
        type: "ready",
        recovered: this.recovered,
      });
      this.recovered = false;
      return;
    }

    if (!this.currentSearchId) {
      return;
    }

    const info = parseUciInfoLine(line);

    if (info) {
      this.currentLines.set(info.multipv, info);
      this.emit({
        type: "info",
        result: {
          searchId: this.currentSearchId,
          bestMove: null,
          lines: Array.from(this.currentLines.values()).sort(
            (left, right) => left.multipv - right.multipv,
          ),
          complete: false,
        },
      });
      return;
    }

    const bestMove = parseUciBestMoveLine(line);

    if (bestMove) {
      const finishedSearchId = this.currentSearchId;

      this.currentSearchId = null;
      this.emit({
        type: "bestmove",
        result: {
          searchId: finishedSearchId,
          bestMove: bestMove.bestMove,
          lines: Array.from(this.currentLines.values()).sort(
            (left, right) => left.multipv - right.multipv,
          ),
          complete: true,
        },
      });
    }
  }

  private handleEngineError(error: unknown): void {
    this.rejectReady?.(error);
    this.emit({
      type: "error",
      kind: "engine-startup-failure",
      message: error instanceof Error ? error.message : "Engine crashed.",
      searchId: this.currentSearchId ?? undefined,
    });
    this.currentSearchId = null;
    this.currentLines.clear();
    this.recovered = true;
    this.createAndBootstrapPort();
  }

  private send(command: string): void {
    this.port?.postMessage(command);
  }
}
