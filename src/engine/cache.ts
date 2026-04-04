const FRESHNESS_WINDOWS_MS: Readonly<Record<AnalysisMode, number>> = {
  "position-summary": 1500,
  "best-trappy": 4000,
  "piece-moves": 500,
};

export function buildAnalysisCacheKey(request: AnalysisRequest): string {
  const pieceSquareSegment = request.pieceSquare
    ? `|piece:${request.pieceSquare}`
    : "";

  return `${request.fen}|our:${request.ourSide}|mode:${request.mode}${pieceSquareSegment}`;
}

export function isAnalysisCacheEntryFresh(
  entry: AnalysisCacheEntry,
  now: number,
): boolean {
  return now - entry.timestamp <= FRESHNESS_WINDOWS_MS[entry.mode];
}
