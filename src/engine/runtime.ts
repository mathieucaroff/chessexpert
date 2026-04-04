class EngineCancelledError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "EngineCancelledError";
  }
}

type PendingSearch = Readonly<{
  resolve: (result: UciSearchResult) => void;
  reject: (error: unknown) => void;
  onInfo?: (result: UciSearchResult) => void;
}>;

export class WorkerBackedEngineRuntime implements EngineRuntime {
  private worker: Worker;

  private readyPromise: Promise<void> | null = null;

  private readyResolver: (() => void) | null = null;

  private pendingSearches = new Map<string, PendingSearch>();

  public constructor(
    private readonly createWorker: () => Worker = () =>
      new Worker(new URL("./runtime-worker.ts", import.meta.url), {
        type: "module",
      }),
  ) {
    this.worker = this.createWorker();
    this.worker.addEventListener(
      "message",
      (event: MessageEvent<EngineWorkerEvent>) => {
        this.handleWorkerEvent(event.data);
      },
    );
  }

  public async ensureReady(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = new Promise<void>((resolve) => {
        this.readyResolver = resolve;
      });
      this.worker.postMessage({ type: "init" } satisfies EngineWorkerRequest);
    }

    await this.readyPromise;
  }

  public async search(
    params: UciSearchParams,
    callbacks: Readonly<{
      onInfo?: (result: UciSearchResult) => void;
    }> = {},
  ): Promise<UciSearchResult> {
    await this.ensureReady();

    return new Promise<UciSearchResult>((resolve, reject) => {
      this.pendingSearches.set(params.searchId, {
        resolve,
        reject,
        onInfo: callbacks.onInfo,
      });

      this.worker.postMessage({
        type: "search",
        params,
      } satisfies EngineWorkerRequest);
    });
  }

  public async cancel(searchId?: string): Promise<void> {
    this.worker.postMessage({
      type: "cancel",
      searchId,
    } satisfies EngineWorkerRequest);
  }

  public async dispose(): Promise<void> {
    this.worker.postMessage({ type: "dispose" } satisfies EngineWorkerRequest);
    this.worker.terminate();
    this.pendingSearches.clear();
    this.readyPromise = null;
  }

  private handleWorkerEvent(event: EngineWorkerEvent): void {
    switch (event.type) {
      case "ready":
        this.readyResolver?.();
        return;
      case "info": {
        const pending = this.pendingSearches.get(event.result.searchId);
        pending?.onInfo?.(event.result);
        return;
      }
      case "bestmove": {
        const pending = this.pendingSearches.get(event.result.searchId);

        if (!pending) {
          return;
        }

        this.pendingSearches.delete(event.result.searchId);
        pending.resolve(event.result);
        return;
      }
      case "error": {
        if (event.kind === "cancelled-request" && event.searchId) {
          const pending = this.pendingSearches.get(event.searchId);

          if (pending) {
            this.pendingSearches.delete(event.searchId);
            pending.reject(new EngineCancelledError(event.message));
          }

          return;
        }

        if (event.searchId) {
          const pending = this.pendingSearches.get(event.searchId);

          if (pending) {
            this.pendingSearches.delete(event.searchId);
            pending.reject(new Error(event.message));
          }
        }

        return;
      }
    }
  }
}

export function isEngineCancelledError(error: unknown): boolean {
  return error instanceof EngineCancelledError;
}
