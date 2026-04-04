type SessionSide = import("chess.js").Color;
type SessionSquare = import("chess.js").Square;
type SessionPromotionPiece = Extract<
  import("chess.js").PieceSymbol,
  "q" | "r" | "b" | "n"
>;

type SessionMove = Readonly<{
  from: SessionSquare;
  to: SessionSquare;
  promotion?: SessionPromotionPiece;
}>;

type SessionHistoryEntry = Readonly<{
  ply: number;
  move: SessionMove;
  uci: string;
  san: string;
  fen: string;
}>;

type SessionState = Readonly<{
  initialFen: string;
  history: readonly SessionHistoryEntry[];
  selectedSide: SessionSide;
}>;

type SessionPosition = Readonly<{
  fen: string;
  piecePlacement: string;
  turn: SessionSide;
  castlingRights: string;
  enPassantSquare: SessionSquare | null;
  halfmoveClock: number;
  fullmoveNumber: number;
  isCheck: boolean;
}>;

type SessionLegalMove = Readonly<{
  color: SessionSide;
  from: SessionSquare;
  to: SessionSquare;
  san: string;
  lan: string;
  before: string;
  after: string;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: SessionPromotionPiece;
  flags: string;
  uci: string;
}>;

type SessionTerminalReason =
  | "checkmate"
  | "stalemate"
  | "threefold-repetition"
  | "fifty-move-rule"
  | "insufficient-material";

type SessionTerminalStatus =
  | Readonly<{
      isTerminal: false;
      reason: null;
      boardLocked: false;
    }>
  | Readonly<{
      isTerminal: true;
      reason: SessionTerminalReason;
      boardLocked: true;
    }>;

type SessionBreadcrumb = Readonly<{
  ply: number;
  label: string;
  san: string | null;
  fen: string;
  isCurrent: boolean;
}>;

type CreateInitialSessionOptions = Readonly<{
  fen?: string;
  selectedSide?: SessionSide;
}>;

type ApplyMoveCommand = Readonly<{
  kind: "apply-move";
  move: SessionMove;
}>;

type JumpToBreadcrumbCommand = Readonly<{
  kind: "jump-to-breadcrumb";
  ply: number;
}>;

type ResetToRootCommand = Readonly<{
  kind: "reset-to-root";
}>;

type FlipSelectedSideCommand = Readonly<{
  kind: "flip-selected-side";
}>;

type CommitTwoPlyCommand = Readonly<{
  kind: "commit-two-ply";
  moves: readonly [SessionMove, SessionMove];
}>;

type SessionCommand =
  | ApplyMoveCommand
  | JumpToBreadcrumbCommand
  | ResetToRootCommand
  | FlipSelectedSideCommand
  | CommitTwoPlyCommand;

type InteractionDeviceMode = "desktop" | "phone";

type InteractionDragState = Readonly<{
  sourceSquare: SessionSquare;
  overSquare: SessionSquare | null;
}>;

type InteractionPromotionContext = Readonly<{
  sourceSquare: SessionSquare;
  targetSquare: SessionSquare;
  availablePromotions: readonly SessionPromotionPiece[];
}>;

type InteractionState = Readonly<{
  deviceMode: InteractionDeviceMode;
  hoveredPieceSquare: SessionSquare | null;
  selectedPieceSquare: SessionSquare | null;
  dragState: InteractionDragState | null;
  pendingDestinationSquare: SessionSquare | null;
  hoveredArrowMoveUci: string | null;
  pendingPromotion: InteractionPromotionContext | null;
}>;

type InteractionTransition = Readonly<{
  interactionState: InteractionState;
  sessionCommand: SessionCommand | null;
}>;

type InteractionDropResult = Readonly<{
  interactionState: InteractionState;
  sessionCommand: SessionCommand | null;
  accepted: boolean;
}>;

type AnalysisMode = "position-summary" | "best-trappy" | "piece-moves";

type AnalysisRequest = Readonly<{
  id: string;
  fen: string;
  ourSide: SessionSide;
  mode: AnalysisMode;
  pieceSquare?: SessionSquare;
  maxLatencyMs: number;
  allowBackgroundRefresh?: boolean;
}>;

type NormalizedScore =
  | Readonly<{
      kind: "cp";
      value: number;
    }>
  | Readonly<{
      kind: "mate";
      ply: number;
      forSide: "us" | "opponent";
    }>;

type CandidateMove = Readonly<{
  uci: string;
  san?: string;
  score: NormalizedScore;
  numericScore: number;
  absoluteDelta: number;
  moveDelta: number;
  pv: readonly string[];
}>;

type ReplyCandidate = Readonly<{
  uci: string;
  score: NormalizedScore;
  numericScore: number;
  absoluteDelta: number;
  replyDelta: number;
  pv: readonly string[];
}>;

type PieceMoveAnalysis = Readonly<{
  uci: string;
  moveDelta: number;
  opponentSecondBestDelta: Readonly<{
    numeric: number;
    score: NormalizedScore;
  }>;
}>;

type AnalysisResult = Readonly<{
  requestId: string;
  mode: AnalysisMode;
  cacheKey: string;
  fromCache: boolean;
  complete: boolean;
  supersedesRequestId?: string;
  bestMove?: CandidateMove;
  candidates?: readonly CandidateMove[];
  bestTrappyMove?: CandidateMove;
  opponentReplies?: readonly ReplyCandidate[];
  pieceMoves?: readonly PieceMoveAnalysis[];
}>;

type AnalysisCacheEntry = Readonly<{
  cacheKey: string;
  mode: AnalysisMode;
  timestamp: number;
  complete: boolean;
  result: AnalysisResult;
}>;

type UciRawScore =
  | Readonly<{
      kind: "cp";
      value: number;
    }>
  | Readonly<{
      kind: "mate";
      value: number;
    }>;

type UciInfoSnapshot = Readonly<{
  depth: number;
  multipv: number;
  score: UciRawScore;
  pv: readonly string[];
}>;

type UciSearchParams = Readonly<{
  searchId: string;
  fen: string;
  multipv: number;
  budgetMs: number;
  searchMoves?: readonly string[];
}>;

type UciSearchResult = Readonly<{
  searchId: string;
  bestMove: string | null;
  lines: readonly UciInfoSnapshot[];
  complete: boolean;
}>;

type EngineOptions = Readonly<{
  analyseMode: boolean;
  threads: number;
  hash: number;
}>;

type EngineWorkerRequest =
  | Readonly<{
      type: "init";
      options?: Partial<EngineOptions>;
    }>
  | Readonly<{
      type: "search";
      params: UciSearchParams;
    }>
  | Readonly<{
      type: "cancel";
      searchId?: string;
    }>
  | Readonly<{
      type: "dispose";
    }>;

type EngineWorkerEvent =
  | Readonly<{
      type: "ready";
      recovered: boolean;
    }>
  | Readonly<{
      type: "info";
      result: UciSearchResult;
    }>
  | Readonly<{
      type: "bestmove";
      result: UciSearchResult;
    }>
  | Readonly<{
      type: "error";
      kind:
        | "engine-startup-failure"
        | "engine-timeout"
        | "malformed-uci-output"
        | "cancelled-request";
      message: string;
      searchId?: string;
    }>;

type EngineRuntime = Readonly<{
  ensureReady: () => Promise<void>;
  search: (
    params: UciSearchParams,
    callbacks?: Readonly<{
      onInfo?: (result: UciSearchResult) => void;
    }>,
  ) => Promise<UciSearchResult>;
  cancel: (searchId?: string) => Promise<void>;
  dispose: () => Promise<void>;
}>;

type EngineAnalysisExecution = Readonly<{
  completed: Promise<AnalysisResult | null>;
  cancel: () => Promise<void>;
}>;

type EngineService = Readonly<{
  analyze: (
    request: AnalysisRequest,
    onResult?: (result: AnalysisResult) => void,
  ) => EngineAnalysisExecution;
  getCachedResult: (request: AnalysisRequest) => AnalysisResult | null;
  dispose: () => Promise<void>;
}>;

type AnalysisRequestFamily = "position" | "piece";

type AnalysisSnapshot = Readonly<{
  family: AnalysisRequestFamily;
  requestId: string | null;
  mode: AnalysisMode | null;
  cacheKey: string | null;
  pieceSquare: SessionSquare | null;
  result: AnalysisResult | null;
  loading: boolean;
  refreshing: boolean;
  fromCache: boolean;
  complete: boolean;
  error: string | null;
}>;

type AnalysisCoordinatorState = Readonly<{
  position: AnalysisSnapshot;
  piece: AnalysisSnapshot;
}>;

type AnalysisScheduler = Readonly<{
  setTimeout: (callback: () => void, delayMs: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}>;
