export const SESSION_COMMAND_KINDS = [
  "apply-move",
  "jump-to-breadcrumb",
  "reset-to-root",
  "flip-selected-side",
  "commit-two-ply",
] as const;

export function createApplyMoveCommand(move: SessionMove): ApplyMoveCommand {
  return {
    kind: "apply-move",
    move,
  };
}

export function createJumpToBreadcrumbCommand(
  ply: number,
): JumpToBreadcrumbCommand {
  return {
    kind: "jump-to-breadcrumb",
    ply,
  };
}

export function createResetToRootCommand(): ResetToRootCommand {
  return {
    kind: "reset-to-root",
  };
}

export function createFlipSelectedSideCommand(): FlipSelectedSideCommand {
  return {
    kind: "flip-selected-side",
  };
}

export function createCommitTwoPlyCommand(
  firstMove: SessionMove,
  secondMove: SessionMove,
): CommitTwoPlyCommand {
  return {
    kind: "commit-two-ply",
    moves: [firstMove, secondMove],
  };
}
