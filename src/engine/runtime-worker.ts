/// <reference lib="webworker" />

import stockfishAsmUrl from "stockfish/bin/stockfish-18-asm.js?url";
import { StockfishWorkerSession } from "./worker-session";

type BrowserWorkerPort = Readonly<{
  postMessage: (message: string) => void;
  terminate: () => void;
  addMessageListener: (listener: (line: string) => void) => void;
  addErrorListener: (listener: (error: unknown) => void) => void;
}>;

function createBrowserWorkerPort(): BrowserWorkerPort {
  const stockfishWorker = new Worker(stockfishAsmUrl, { type: "classic" });

  return {
    postMessage: (message) => stockfishWorker.postMessage(message),
    terminate: () => stockfishWorker.terminate(),
    addMessageListener: (listener) => {
      stockfishWorker.addEventListener("message", (event) => {
        listener(String(event.data));
      });
    },
    addErrorListener: (listener) => {
      stockfishWorker.addEventListener("error", listener as EventListener);
    },
  };
}

const session = new StockfishWorkerSession(createBrowserWorkerPort, (event) => {
  self.postMessage(event);
});

self.addEventListener(
  "message",
  async (event: MessageEvent<EngineWorkerRequest>) => {
    const message = event.data;

    switch (message.type) {
      case "init":
        await session.start(message.options);
        return;
      case "search":
        await session.search(message.params);
        return;
      case "cancel":
        await session.cancel(message.searchId);
        return;
      case "dispose":
        await session.dispose();
        self.close();
        return;
    }
  },
);

export {};
