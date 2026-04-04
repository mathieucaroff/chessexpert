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
