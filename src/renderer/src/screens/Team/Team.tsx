import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, ExternalLink, Refresh, Users } from "../../assets/icons";
import type {
  TeamBreakerAction,
  TeamBreakerStatus,
  TeamContext,
  TeamStatus,
} from "../../../../shared/team-bridge";

interface TeamProps {
  profile?: string;
  onStatusChange?: (status: TeamStatus | null) => void;
}

type BusyAction =
  | "connect"
  | "login"
  | "use"
  | "off"
  | "logout"
  | "breaker"
  | "refresh"
  | "";

function valueFromContext(
  context: TeamContext | null | undefined,
  snake: string,
  camel: string,
): string {
  const value = context?.[snake] ?? context?.[camel];
  return typeof value === "string" ? value : "";
}

function valueFromObject(source: unknown, ...keys: string[]): string {
  if (!source || typeof source !== "object") return "";
  const record = source as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isPaused(status: TeamStatus | null): boolean {
  const breaker = status?.breaker;
  return breaker?.mode === "manual_open" || breaker?.state === "open";
}

function isAuthenticated(status: TeamStatus | null): boolean {
  if (!status) return false;
  if (status.account_authenticated === true || status.accountAuthenticated === true) {
    return true;
  }
  return (
    status.mode === "team" &&
    Boolean(status.context) &&
    !status.session?.error
  );
}

function loginRequired(status: TeamStatus | null): boolean {
  if (!status || isAuthenticated(status)) return false;
  return Boolean(
    status.login_required === true ||
      status.loginRequired === true ||
      status.connection_configured === true ||
      status.connectionConfigured === true ||
      status.remote,
  );
}

function statusTitle(status: TeamStatus | null): string {
  if (!status) return "Team unavailable";
  if (isPaused(status)) return "Team API paused";
  if (isAuthenticated(status)) return "Team mode active";
  if (loginRequired(status)) return "Team login required";
  if (String(status.remote_status || status.remoteStatus || "").startsWith("error")) {
    return "Team unavailable";
  }
  return "Local mode";
}

function statusClass(status: TeamStatus | null): string {
  if (!status) return "unavailable";
  if (isPaused(status)) return "paused";
  if (isAuthenticated(status)) return "team";
  if (loginRequired(status)) return "login-required";
  if (String(status.remote_status || status.remoteStatus || "").startsWith("error")) {
    return "unavailable";
  }
  return "local";
}

function breakerLabel(breaker?: TeamBreakerStatus): string {
  if (!breaker) return "unknown";
  return `${breaker.mode || "auto"} / ${breaker.state || "closed"}`;
}

function remoteStatus(status: TeamStatus | null): string {
  if (!status) return "unknown";
  return String(status.remote_status || status.remoteStatus || "not checked");
}

function dashboardUrl(remote?: string): string {
  const base = String(remote || "").trim().replace(/\/+$/, "");
  return base ? `${base}/dashboard/` : "";
}

function Team({ profile, onStatusChange }: TeamProps): React.JSX.Element {
  const [status, setStatus] = useState<TeamStatus | null>(null);
  const [teamUrl, setTeamUrl] = useState("");
  const [org, setOrg] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [team, setTeam] = useState("");
  const [project, setProject] = useState("");
  const [member, setMember] = useState("");
  const [busy, setBusy] = useState<BusyAction>("refresh");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const onStatusChangeRef = useRef(onStatusChange);

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const applyStatus = useCallback((next: TeamStatus | null): void => {
    setStatus(next);
    onStatusChangeRef.current?.(next);
    if (!next) return;
    if (next.remote) setTeamUrl((current) => current || next.remote || "");
    const context = next.context || next.saved_context || next.savedContext;
    if (context) {
      setOrg((current) => current || valueFromContext(context, "org_id", "orgId"));
      setTeam((current) => current || valueFromContext(context, "team_id", "teamId"));
      setProject(
        (current) => current || valueFromContext(context, "project_id", "projectId"),
      );
      setMember(
        (current) => current || valueFromContext(context, "member_id", "memberId"),
      );
    }
  }, []);

  const loadStatus = useCallback(async (): Promise<void> => {
    setBusy((current) => current || "refresh");
    setError("");
    try {
      const next = await window.hermesAPI.getTeamStatus(profile);
      applyStatus(next);
    } catch (err) {
      setError(errorMessage(err));
      applyStatus(null);
    } finally {
      setBusy((current) => (current === "refresh" ? "" : current));
    }
  }, [applyStatus, profile]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  async function runAction(action: BusyAction, fn: () => Promise<unknown>): Promise<void> {
    setBusy(action);
    setError("");
    setMessage("");
    try {
      await fn();
      setMessage("Saved");
      if (action !== "breaker") await loadStatus();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  }

  async function connect(): Promise<void> {
    await runAction("connect", () => window.hermesAPI.connectTeamCloud(teamUrl, profile));
  }

  async function login(): Promise<void> {
    await runAction("login", () =>
      window.hermesAPI.loginTeamCloud(
        { org, user, password, team, project },
        profile,
      ),
    );
    setPassword("");
  }

  async function useContext(): Promise<void> {
    await runAction("use", () =>
      window.hermesAPI.useTeamContext({ org, team, project, member }, profile),
    );
  }

  async function disableTeamMode(): Promise<void> {
    await runAction("off", () => window.hermesAPI.disableTeamCloud(profile));
  }

  async function logout(): Promise<void> {
    await runAction("logout", () => window.hermesAPI.logoutTeamCloud(profile));
    setPassword("");
  }

  async function setBreaker(action: TeamBreakerAction): Promise<void> {
    await runAction("breaker", async () => {
      const breaker = await window.hermesAPI.setTeamBreaker(action, profile);
      const next = status ? { ...status, breaker } : null;
      applyStatus(next);
    });
  }

  async function refreshBreaker(): Promise<void> {
    await runAction("breaker", async () => {
      const breaker = await window.hermesAPI.getTeamBreaker(profile);
      const next = status ? { ...status, breaker } : null;
      applyStatus(next);
    });
  }

  const dashboard = useMemo(() => dashboardUrl(status?.remote || teamUrl), [
    status?.remote,
    teamUrl,
  ]);
  const context = status?.context;
  const savedContext = status?.saved_context || status?.savedContext;
  const session = status?.session;
  const authenticated = isAuthenticated(status);
  const actionBusy = busy !== "" && busy !== "refresh";
  const role =
    valueFromObject(session, "role") ||
    valueFromContext(context, "role", "role") ||
    valueFromContext(savedContext, "role", "role") ||
    "-";
  const orgId =
    valueFromContext(context, "org_id", "orgId") ||
    valueFromContext(savedContext, "org_id", "orgId") ||
    org ||
    "-";
  const teamId =
    valueFromContext(context, "team_id", "teamId") ||
    valueFromContext(savedContext, "team_id", "teamId") ||
    team ||
    "-";
  const projectId =
    valueFromContext(context, "project_id", "projectId") ||
    valueFromContext(savedContext, "project_id", "projectId") ||
    project ||
    "-";
  const memberId =
    valueFromContext(context, "member_id", "memberId") ||
    valueFromContext(savedContext, "member_id", "memberId") ||
    valueFromObject(session, "member_id", "memberId") ||
    member ||
    "-";
  const signedInName =
    valueFromObject(session, "email", "user_email", "userEmail") ||
    valueFromObject(session, "user_id", "userId", "username") ||
    user ||
    memberId;

  return (
    <div className="team-container">
      <div className="team-header">
        <div>
          <h2 className="settings-header team-title">Team</h2>
          <p className="memory-subtitle">
            Manage the Team Cloud connection through the same Hermes Agent
            profile used by CLI.
          </p>
        </div>
      </div>

      <section className={`team-status-hero ${statusClass(status)}`}>
        <div className="team-status-main">
          <div className="team-status-icon">
            {statusClass(status) === "unavailable" ? (
              <Alert size={24} />
            ) : (
              <Users size={24} />
            )}
          </div>
          <div className="team-status-copy">
            <div className="team-status-kicker">
              {authenticated ? "Team Mode" : "Local Workspace"}
            </div>
            <div className="team-status-label">{statusTitle(status)}</div>
            <div className="team-status-meta">
              <span>{profile || "default"}</span>
              <span>{remoteStatus(status)}</span>
              <span>{breakerLabel(status?.breaker)}</span>
            </div>
          </div>
        </div>

        <div className="team-hero-actions">
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => void loadStatus()}
            disabled={busy === "refresh" || actionBusy}
          >
            <Refresh size={14} />
            Refresh
          </button>
          <button
            className="btn btn-secondary btn-sm"
            disabled={!dashboard}
            onClick={() => dashboard && window.hermesAPI.openExternal(dashboard)}
          >
            <ExternalLink size={14} />
            Open Dashboard
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => void disableTeamMode()}
            disabled={busy === "off" || actionBusy || !status?.remote}
          >
            Local Mode
          </button>
          <button
            className="btn btn-danger btn-sm"
            onClick={() => void logout()}
            disabled={busy === "logout" || actionBusy || !authenticated}
          >
            Logout
          </button>
        </div>

        <div className="team-hero-grid">
          <div>
            <span>Identity</span>
            <strong>{authenticated ? signedInName : "Not signed in"}</strong>
          </div>
          <div>
            <span>Organization</span>
            <strong>{orgId}</strong>
          </div>
          <div>
            <span>Team</span>
            <strong>{teamId}</strong>
          </div>
          <div>
            <span>Project</span>
            <strong>{projectId}</strong>
          </div>
          <div>
            <span>Member</span>
            <strong>{memberId}</strong>
          </div>
          <div>
            <span>Role</span>
            <strong>{role}</strong>
          </div>
        </div>
      </section>

      {error && <div className="memory-error">{error}</div>}
      {loginRequired(status) && (
        <div className="team-message team-message-warning">
          Team Cloud URL is configured, but this profile has no valid member
          login. Sign in before using Team mode.
        </div>
      )}
      {message && <div className="team-message">{message}</div>}

      <div className="team-grid">
        <section className="team-panel team-panel-wide">
          <div className="team-panel-header">
            <div>
              <h3>Connection</h3>
              <p>Set the Team Cloud URL used by the active Hermes profile.</p>
            </div>
            <span>{status?.remote ? "configured" : "not configured"}</span>
          </div>
          <div className="team-inline-form">
            <label className="team-field">
              <span>Team Cloud URL</span>
              <input
                className="input"
                value={teamUrl}
                onChange={(event) => setTeamUrl(event.target.value)}
                placeholder="http://localhost:8780"
              />
            </label>
            <button
              className="btn btn-primary"
              onClick={() => void connect()}
              disabled={busy === "connect" || actionBusy || !teamUrl.trim()}
            >
              Connect
            </button>
          </div>
        </section>

        <section className="team-panel">
          <div className="team-panel-header">
            <div>
              <h3>Member Login</h3>
              <p>Use a Team Cloud member account for this local profile.</p>
            </div>
            <span>{authenticated ? role : "required"}</span>
          </div>
          {authenticated ? (
            <div className="team-signed-in-card">
              <div>
                <span>Signed in</span>
                <strong>{signedInName}</strong>
              </div>
              <div className="team-signed-in-grid">
                <div>
                  <span>Member</span>
                  <strong>{memberId}</strong>
                </div>
                <div>
                  <span>Role</span>
                  <strong>{role}</strong>
                </div>
                <div>
                  <span>Organization</span>
                  <strong>{orgId}</strong>
                </div>
                <div>
                  <span>Team</span>
                  <strong>{teamId}</strong>
                </div>
              </div>
              <div className="team-actions">
                <button
                  className="btn btn-secondary"
                  onClick={() => dashboard && window.hermesAPI.openExternal(dashboard)}
                  disabled={!dashboard}
                >
                  Open Admin Console
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="team-form-grid">
                <label className="team-field">
                  <span>Organization</span>
                  <input
                    className="input"
                    value={org}
                    onChange={(event) => setOrg(event.target.value)}
                  />
                </label>
                <label className="team-field">
                  <span>User ID</span>
                  <input
                    className="input"
                    value={user}
                    onChange={(event) => setUser(event.target.value)}
                  />
                </label>
                <label className="team-field">
                  <span>Password</span>
                  <input
                    className="input"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </label>
                <label className="team-field">
                  <span>Team</span>
                  <input
                    className="input"
                    value={team}
                    onChange={(event) => setTeam(event.target.value)}
                    placeholder="optional"
                  />
                </label>
                <label className="team-field">
                  <span>Project</span>
                  <input
                    className="input"
                    value={project}
                    onChange={(event) => setProject(event.target.value)}
                    placeholder="optional"
                  />
                </label>
              </div>
              <div className="team-actions">
                <button
                  className="btn btn-primary"
                  onClick={() => void login()}
                  disabled={
                    busy === "login" ||
                    actionBusy ||
                    !org.trim() ||
                    !user.trim() ||
                    !password
                  }
                >
                  Login
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => dashboard && window.hermesAPI.openExternal(dashboard)}
                  disabled={!dashboard}
                >
                  Admin Console
                </button>
              </div>
            </>
          )}
        </section>

        <section className="team-panel">
          <div className="team-panel-header">
            <div>
              <h3>Context Selection</h3>
              <p>Adjust the org/team/project/member context used by Agent.</p>
            </div>
            <span>{role}</span>
          </div>
          <div className="team-context-list">
            <div>
              <span>Organization</span>
              <strong>{orgId}</strong>
            </div>
            <div>
              <span>Team</span>
              <strong>{teamId}</strong>
            </div>
            <div>
              <span>Project</span>
              <strong>{projectId}</strong>
            </div>
            <div>
              <span>Member</span>
              <strong>{memberId}</strong>
            </div>
          </div>
          {authenticated ? (
            <>
              <div className="team-form-grid">
                <label className="team-field">
                  <span>Organization</span>
                  <input
                    className="input"
                    value={org}
                    onChange={(event) => setOrg(event.target.value)}
                  />
                </label>
                <label className="team-field">
                  <span>Team</span>
                  <input
                    className="input"
                    value={team}
                    onChange={(event) => setTeam(event.target.value)}
                    placeholder="optional"
                  />
                </label>
                <label className="team-field">
                  <span>Project</span>
                  <input
                    className="input"
                    value={project}
                    onChange={(event) => setProject(event.target.value)}
                    placeholder="optional"
                  />
                </label>
                <label className="team-field">
                  <span>Member</span>
                  <input
                    className="input"
                    value={member}
                    onChange={(event) => setMember(event.target.value)}
                    placeholder="optional"
                  />
                </label>
              </div>
              <div className="team-actions">
                <button
                  className="btn btn-primary"
                  onClick={() => void useContext()}
                  disabled={busy === "use" || actionBusy || !org.trim()}
                >
                  Use Context
                </button>
              </div>
            </>
          ) : (
            <div className="team-empty-note">
              Sign in with a member account before changing the active context.
            </div>
          )}
        </section>

        <section className="team-panel team-panel-wide">
          <div className="team-panel-header">
            <div>
              <h3>API Breaker</h3>
              <p>
                Control Team Cloud access from this profile without deleting the
                saved connection.
              </p>
            </div>
            <span>{breakerLabel(status?.breaker)}</span>
          </div>
          <div className="team-breaker-summary">
            <div>
              <span>Mode</span>
              <strong>{status?.breaker?.mode || "auto"}</strong>
            </div>
            <div>
              <span>State</span>
              <strong>{status?.breaker?.state || "closed"}</strong>
            </div>
            <div>
              <span>Remote</span>
              <strong>{remoteStatus(status)}</strong>
            </div>
          </div>
          <div className="team-breaker-actions">
            <button
              className="btn btn-secondary"
              onClick={() => void setBreaker("open")}
              disabled={busy === "breaker"}
            >
              Pause API
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => void setBreaker("close")}
              disabled={busy === "breaker"}
            >
              Resume API
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => void setBreaker("auto")}
              disabled={busy === "breaker"}
            >
              Auto Recover
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => void refreshBreaker()}
              disabled={busy === "breaker"}
            >
              Refresh Breaker
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

export default Team;
