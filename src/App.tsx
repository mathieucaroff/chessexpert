import { SESSION_COMMAND_KINDS } from "./domain/session/commands";
import { createInitialSessionState } from "./domain/session/model";
import {
  selectSessionBreadcrumbs,
  selectSessionLegalMoves,
  selectSessionPosition,
  selectSessionSelectedSide,
  selectSessionTerminalStatus,
} from "./domain/session/selectors";

export function App() {
  const session = createInitialSessionState();
  const position = selectSessionPosition(session);
  const legalMoves = selectSessionLegalMoves(session);
  const terminalStatus = selectSessionTerminalStatus(session);
  const breadcrumbs = selectSessionBreadcrumbs(session);
  const selectedSide = selectSessionSelectedSide(session);

  return (
    <main className="app-shell">
      <section className="hero-card">
        <p className="eyebrow">Chess Expert</p>
        <h1>Project bootstrap complete</h1>
        <p className="lede">
          The repository now has a minimal application shell and the canonical
          phase-1 session domain surface required by backlog item P1.1.
        </p>
      </section>

      <section className="panel-grid">
        <article className="panel">
          <h2>Current position</h2>
          <dl>
            <div>
              <dt>FEN</dt>
              <dd>{position.fen}</dd>
            </div>
            <div>
              <dt>Turn</dt>
              <dd>{position.turn}</dd>
            </div>
            <div>
              <dt>Selected side</dt>
              <dd>{selectedSide}</dd>
            </div>
            <div>
              <dt>Legal moves</dt>
              <dd>{legalMoves.length}</dd>
            </div>
            <div>
              <dt>Terminal</dt>
              <dd>
                {terminalStatus.isTerminal
                  ? terminalStatus.reason
                  : "not terminal"}
              </dd>
            </div>
            <div>
              <dt>Breadcrumbs</dt>
              <dd>{breadcrumbs.length}</dd>
            </div>
          </dl>
        </article>

        <article className="panel">
          <h2>Stable command surface</h2>
          <ul>
            {SESSION_COMMAND_KINDS.map((kind) => (
              <li key={kind}>{kind}</li>
            ))}
          </ul>
        </article>
      </section>
    </main>
  );
}
