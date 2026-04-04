import { Chess, type Move } from "chess.js";
import { buildAnalysisCacheKey, isAnalysisCacheEntryFresh } from "./cache";
import { WorkerBackedEngineRuntime, isEngineCancelledError } from "./runtime";
import {
  createDeltaScore,
  evaluateTerminalFen,
  normalizeUciScore,
  toNumericScore,
} from "./score";

type MoveOutcome = Readonly<{
  move: Move;
  childFen: string;
  score: NormalizedScore;
  numericScore: number;
  secondBestDelta: number;
  replies: readonly ReplyCandidate[];
}>;

export function createEngineService(
  runtime: EngineRuntime = new WorkerBackedEngineRuntime(),
  now: () => number = () => Date.now(),
): EngineService {
  const cache = new Map<string, AnalysisCacheEntry>();
  const activeFamilies = new Map<
    "position" | "piece",
    { requestId: string; cancel: () => Promise<void> }
  >();

  return {
    analyze(request, onResult) {
      const family = request.mode === "piece-moves" ? "piece" : "position";
      const cacheKey = buildAnalysisCacheKey(request);
      const cachedEntry = cache.get(cacheKey) ?? null;
      const current = activeFamilies.get(family);

      void current?.cancel();

      let cancelled = false;

      const emit = (result: AnalysisResult): void => {
        if (cancelled || activeFamilies.get(family)?.requestId !== request.id) {
          return;
        }

        onResult?.(result);
      };

      const cancel = async (): Promise<void> => {
        cancelled = true;

        if (activeFamilies.get(family)?.requestId === request.id) {
          activeFamilies.delete(family);
        }

        await runtime.cancel();
      };

      activeFamilies.set(family, {
        requestId: request.id,
        cancel,
      });

      const completed = (async (): Promise<AnalysisResult | null> => {
        try {
          const freshCache =
            cachedEntry !== null &&
            isAnalysisCacheEntryFresh(cachedEntry, now());

          if (cachedEntry) {
            const cachedResult = {
              ...cachedEntry.result,
              requestId: request.id,
              cacheKey,
              fromCache: true,
              supersedesRequestId: cachedEntry.result.requestId,
            } satisfies AnalysisResult;

            emit(cachedResult);

            if (freshCache && !request.allowBackgroundRefresh) {
              return cachedResult;
            }
          }

          await runtime.ensureReady();

          const result = await resolveAnalysisRequest(
            runtime,
            request,
            cacheKey,
            emit,
            () =>
              cancelled || activeFamilies.get(family)?.requestId !== request.id,
          );

          if (!result) {
            return null;
          }

          cache.set(cacheKey, {
            cacheKey,
            mode: request.mode,
            timestamp: now(),
            complete: result.complete,
            result,
          });

          emit(result);
          return result;
        } catch (error) {
          if (cancelled || isEngineCancelledError(error)) {
            return null;
          }

          throw error;
        } finally {
          if (activeFamilies.get(family)?.requestId === request.id) {
            activeFamilies.delete(family);
          }
        }
      })();

      return {
        completed,
        cancel,
      };
    },
    getCachedResult(request) {
      return cache.get(buildAnalysisCacheKey(request))?.result ?? null;
    },
    async dispose() {
      activeFamilies.clear();
      cache.clear();
      await runtime.dispose();
    },
  };
}

async function resolveAnalysisRequest(
  runtime: EngineRuntime,
  request: AnalysisRequest,
  cacheKey: string,
  emit: (result: AnalysisResult) => void,
  isCancelled: () => boolean,
): Promise<AnalysisResult | null> {
  switch (request.mode) {
    case "position-summary":
      return analyzePositionSummary(
        runtime,
        request,
        cacheKey,
        emit,
        isCancelled,
      );
    case "best-trappy":
      return analyzeBestTrappy(runtime, request, cacheKey, isCancelled);
    case "piece-moves":
      return analyzePieceMoves(runtime, request, cacheKey, isCancelled);
  }
}

async function analyzePositionSummary(
  runtime: EngineRuntime,
  request: AnalysisRequest,
  cacheKey: string,
  emit: (result: AnalysisResult) => void,
  isCancelled: () => boolean,
): Promise<AnalysisResult | null> {
  const chess = new Chess(request.fen);
  const legalMoves = chess.moves({ verbose: true });

  if (legalMoves.length === 0) {
    return {
      requestId: request.id,
      mode: request.mode,
      cacheKey,
      fromCache: false,
      complete: true,
      candidates: [],
    };
  }

  const multipv = Math.max(4, legalMoves.length);
  const sanByUci = buildSanByUci(legalMoves);
  const partialEmitter = (searchResult: UciSearchResult): void => {
    if (isCancelled()) {
      return;
    }

    const candidates = mapRootCandidates(
      searchResult,
      request.fen,
      request.ourSide,
      sanByUci,
    );

    emit({
      requestId: request.id,
      mode: request.mode,
      cacheKey,
      fromCache: false,
      complete: false,
      bestMove: candidates[0],
      candidates,
    });
  };

  const rootResult = await runtime.search(
    {
      searchId: `${request.id}:root`,
      fen: request.fen,
      multipv,
      budgetMs: request.maxLatencyMs,
    },
    {
      onInfo: partialEmitter,
    },
  );

  if (isCancelled()) {
    return null;
  }

  const candidates = mapRootCandidates(
    rootResult,
    request.fen,
    request.ourSide,
    sanByUci,
  );

  return {
    requestId: request.id,
    mode: request.mode,
    cacheKey,
    fromCache: false,
    complete: true,
    bestMove: candidates[0],
    candidates,
  };
}

async function analyzeBestTrappy(
  runtime: EngineRuntime,
  request: AnalysisRequest,
  cacheKey: string,
  isCancelled: () => boolean,
): Promise<AnalysisResult | null> {
  const chess = new Chess(request.fen);
  const legalMoves = chess.moves({ verbose: true });

  if (legalMoves.length === 0) {
    return {
      requestId: request.id,
      mode: request.mode,
      cacheKey,
      fromCache: false,
      complete: true,
      opponentReplies: [],
    };
  }

  const outcomes = await analyzeMoveOutcomes(
    runtime,
    request,
    legalMoves,
    isCancelled,
  );

  if (!outcomes || outcomes.length === 0) {
    return null;
  }

  const bestMoveScore = Math.max(
    ...outcomes.map((outcome) => outcome.numericScore),
  );
  const rankedMoves = outcomes
    .map((outcome) => {
      const absoluteDelta = Math.abs(bestMoveScore - outcome.numericScore);
      const trappiness = outcome.secondBestDelta - absoluteDelta;

      return {
        move: outcome.move,
        candidate: {
          uci: toRootUci(outcome.move),
          san: outcome.move.san,
          score: outcome.score,
          numericScore: outcome.numericScore,
          absoluteDelta,
          moveDelta: absoluteDelta,
          pv: [],
        } satisfies CandidateMove,
        replies: outcome.replies,
        trappiness,
      };
    })
    .sort((left, right) => {
      if (right.trappiness !== left.trappiness) {
        return right.trappiness - left.trappiness;
      }

      if (left.candidate.absoluteDelta !== right.candidate.absoluteDelta) {
        return left.candidate.absoluteDelta - right.candidate.absoluteDelta;
      }

      if (right.candidate.numericScore !== left.candidate.numericScore) {
        return right.candidate.numericScore - left.candidate.numericScore;
      }

      return left.candidate.uci.localeCompare(right.candidate.uci);
    });

  const bestTrappy = rankedMoves[0];

  return {
    requestId: request.id,
    mode: request.mode,
    cacheKey,
    fromCache: false,
    complete: true,
    bestTrappyMove: bestTrappy.candidate,
    opponentReplies: bestTrappy.replies.filter(
      (reply, index) => index === 0 || reply.absoluteDelta < 50,
    ),
  };
}

async function analyzePieceMoves(
  runtime: EngineRuntime,
  request: AnalysisRequest,
  cacheKey: string,
  isCancelled: () => boolean,
): Promise<AnalysisResult | null> {
  if (!request.pieceSquare) {
    return {
      requestId: request.id,
      mode: request.mode,
      cacheKey,
      fromCache: false,
      complete: true,
      pieceMoves: [],
    };
  }

  const chess = new Chess(request.fen);
  const legalMoves = chess.moves({ verbose: true });
  const outcomes = await analyzeMoveOutcomes(
    runtime,
    request,
    legalMoves,
    isCancelled,
  );

  if (!outcomes) {
    return null;
  }

  const bestMoveScore =
    outcomes.length === 0
      ? 0
      : Math.max(...outcomes.map((outcome) => outcome.numericScore));

  return {
    requestId: request.id,
    mode: request.mode,
    cacheKey,
    fromCache: false,
    complete: true,
    pieceMoves: outcomes
      .filter((outcome) => outcome.move.from === request.pieceSquare)
      .map(
        (outcome) =>
          ({
            uci: toRootUci(outcome.move),
            moveDelta: Math.abs(bestMoveScore - outcome.numericScore),
            opponentSecondBestDelta: createDeltaScore(outcome.secondBestDelta),
          }) satisfies PieceMoveAnalysis,
      ),
  };
}

async function analyzeMoveOutcomes(
  runtime: EngineRuntime,
  request: AnalysisRequest,
  legalMoves: readonly Move[],
  isCancelled: () => boolean,
): Promise<readonly MoveOutcome[] | null> {
  const outcomes: MoveOutcome[] = [];

  for (const move of legalMoves) {
    if (isCancelled()) {
      return null;
    }

    const childChess = new Chess(request.fen);
    const applied = childChess.move({
      from: move.from,
      to: move.to,
      promotion: move.promotion,
    });

    if (!applied) {
      continue;
    }

    const childFen = childChess.fen();
    const legalReplies = childChess.moves({ verbose: true });

    if (legalReplies.length === 0) {
      const terminal = evaluateTerminalFen(childFen, request.ourSide);

      outcomes.push({
        move,
        childFen,
        score: terminal.score,
        numericScore: terminal.numericScore,
        secondBestDelta: 0,
        replies: [],
      });
      continue;
    }

    const searchResult = await runtime.search({
      searchId: `${request.id}:${toRootUci(move)}`,
      fen: childFen,
      multipv: legalReplies.length,
      budgetMs: request.maxLatencyMs,
    });

    if (isCancelled()) {
      return null;
    }

    const replies = mapReplyCandidates(searchResult, childFen, request.ourSide);
    const bestReply = replies[0];
    const secondReply = replies[1];

    outcomes.push({
      move,
      childFen,
      score: bestReply.score,
      numericScore: bestReply.numericScore,
      secondBestDelta: secondReply
        ? Math.abs(bestReply.numericScore - secondReply.numericScore)
        : 0,
      replies,
    });
  }

  return outcomes;
}

function mapRootCandidates(
  searchResult: UciSearchResult,
  fen: string,
  ourSide: SessionSide,
  sanByUci: ReadonlyMap<string, string>,
): readonly CandidateMove[] {
  const mapped = searchResult.lines
    .filter((line) => line.pv[0])
    .map((line) => {
      const score = normalizeUciScore(line.score, fen, ourSide);
      const numericScore = toNumericScore(score);

      return {
        uci: line.pv[0],
        san: sanByUci.get(line.pv[0]),
        score,
        numericScore,
        absoluteDelta: 0,
        moveDelta: 0,
        pv: line.pv,
      } satisfies CandidateMove;
    });

  if (mapped.length === 0) {
    return [];
  }

  const bestScore = mapped[0].numericScore;

  return mapped.map((candidate) => ({
    ...candidate,
    absoluteDelta: Math.abs(bestScore - candidate.numericScore),
    moveDelta: Math.abs(bestScore - candidate.numericScore),
  }));
}

function mapReplyCandidates(
  searchResult: UciSearchResult,
  fen: string,
  ourSide: SessionSide,
): readonly ReplyCandidate[] {
  const mapped = searchResult.lines
    .filter((line) => line.pv[0])
    .map((line) => {
      const score = normalizeUciScore(line.score, fen, ourSide);
      const numericScore = toNumericScore(score);

      return {
        uci: line.pv[0],
        score,
        numericScore,
        absoluteDelta: 0,
        replyDelta: 0,
        pv: line.pv,
      } satisfies ReplyCandidate;
    });

  if (mapped.length === 0) {
    return [];
  }

  const bestScore = mapped[0].numericScore;

  return mapped.map((reply) => ({
    ...reply,
    absoluteDelta: Math.abs(bestScore - reply.numericScore),
    replyDelta: Math.abs(bestScore - reply.numericScore),
  }));
}

function buildSanByUci(
  legalMoves: readonly Move[],
): ReadonlyMap<string, string> {
  return new Map(legalMoves.map((move) => [toRootUci(move), move.san]));
}

function toRootUci(move: Pick<Move, "from" | "to" | "promotion">): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}
