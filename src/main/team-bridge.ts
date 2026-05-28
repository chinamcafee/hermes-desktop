import { execFile } from "child_process";
import http from "http";
import https from "https";
import { delimiter } from "path";
import {
  ensureSshTunnelIfNeeded,
  getApiUrl,
  getRemoteAuthHeader,
  isRemoteMode,
} from "./hermes";
import {
  resolveHermesAgentRuntime,
  runtimePath,
} from "./hermes-runtime";
import { HIDDEN_SUBPROCESS_OPTIONS } from "./process-options";
import { profileHome } from "./utils";
import type {
  CloudBackupCadence,
  CloudBackupResource,
  CloudBackupRunResult,
  CloudBackupStatus,
  SoulState,
  TeamBreakerAction,
  TeamBreakerStatus,
  TeamCommandResult,
  TeamContextInput,
  TeamLoginInput,
  TeamStatus,
} from "../shared/team-bridge";

const SUPPORTED_BACKUP_RESOURCES = new Set<CloudBackupResource>([
  "memory",
  "soul",
]);
const SUPPORTED_BACKUP_CADENCES = new Set<CloudBackupCadence>([
  "off",
  "hourly",
  "daily",
  "weekly",
  "monthly",
]);

const TEAM_CLI_FALLBACK_SCRIPT = String.raw`
import json
import os
import sys


def _quiet(*_args, **_kwargs):
    pass


def _main():
    payload = json.loads(os.environ.get("HERMES_DESKTOP_TEAM_PAYLOAD") or "{}")
    method = str(payload.get("method") or "").upper()
    path = str(payload.get("path") or "")
    query = payload.get("query") if isinstance(payload.get("query"), dict) else {}
    body = payload.get("body") if isinstance(payload.get("body"), dict) else {}

    if method == "GET" and path == "/api/team/status":
        from hermes_cli.team_cloud import team_status

        return team_status(print_fn=_quiet)

    if method == "POST" and path == "/api/team/connect":
        from hermes_cli.team_cloud import connect_team_cloud

        return connect_team_cloud(str(body.get("url") or ""), print_fn=_quiet)

    if method == "POST" and path == "/api/team/login":
        from hermes_cli.team_cloud import login_team_cloud

        return login_team_cloud(
            org_id=str(body.get("org") or ""),
            user_id=str(body.get("user") or ""),
            password=str(body.get("password") or ""),
            team_id=str(body.get("team") or ""),
            project_id=str(body.get("project") or ""),
            print_fn=_quiet,
        )

    if method == "POST" and path == "/api/team/use":
        from hermes_cli.team_cloud import team_use

        return team_use(
            org_id=str(body.get("org") or ""),
            team_id=str(body.get("team") or ""),
            project_id=str(body.get("project") or ""),
            member_id=str(body.get("member") or ""),
            print_fn=_quiet,
        )

    if method == "POST" and path == "/api/team/off":
        from hermes_cli.team_cloud import team_off

        return team_off(print_fn=_quiet)

    if method == "POST" and path == "/api/team/logout":
        from hermes_cli.team_cloud import team_logout

        return team_logout(print_fn=_quiet)

    if method == "POST" and path == "/api/team/token":
        from hermes_cli.team_cloud import team_token_set

        result = team_token_set(str(body.get("token") or ""), print_fn=_quiet)
        return result if isinstance(result, dict) else {"saved": True}

    if method == "GET" and path == "/api/team/breaker":
        from hermes_cli.team_cloud import team_breaker_status

        return team_breaker_status()

    if method == "POST" and path == "/api/team/breaker":
        from hermes_cli.team_cloud import (
            team_breaker_auto,
            team_breaker_close,
            team_breaker_open,
            team_breaker_status,
        )

        action = str(body.get("action") or "status").strip().lower()
        if action == "status":
            return team_breaker_status()
        if action == "open":
            return team_breaker_open(print_fn=_quiet)
        if action == "close":
            return team_breaker_close(print_fn=_quiet)
        if action == "auto":
            return team_breaker_auto(print_fn=_quiet)
        raise RuntimeError("unsupported_team_breaker_action")

    if method == "GET" and path == "/api/soul/status":
        from hermes_cli.team_soul import resolve_soul_state

        return resolve_soul_state()

    if method == "PUT" and path == "/api/soul/local":
        from hermes_cli.team_soul import save_local_soul

        return save_local_soul(str(body.get("content") or ""))

    if method == "POST" and path == "/api/soul/recompute":
        from hermes_cli.team_soul import read_local_soul, save_local_soul

        local = read_local_soul()
        return save_local_soul(str(local.get("content") or ""))

    if method == "GET" and path == "/api/cloud-backup/status":
        from hermes_cli.cloud_backup import cloud_backup_status, list_cloud_backups

        status = cloud_backup_status(print_fn=_quiet)
        resource = str(query.get("resource") or "")
        if resource:
            status["resource"] = resource
            status["history"] = list_cloud_backups(resource)
        return status

    if method == "POST" and path == "/api/cloud-backup/run":
        from hermes_cli.cloud_backup import run_cloud_backup_now

        return run_cloud_backup_now(str(body.get("resource") or ""), print_fn=_quiet)

    if method == "POST" and path == "/api/cloud-backup/schedule":
        from hermes_cli.cloud_backup import schedule_cloud_backup

        return schedule_cloud_backup(
            str(body.get("resource") or ""),
            str(body.get("cadence") or ""),
            print_fn=_quiet,
        )

    raise RuntimeError(f"unsupported_desktop_team_fallback_endpoint:{method}:{path}")


try:
    print(json.dumps(_main(), ensure_ascii=False))
except Exception as exc:
    print(str(exc), file=sys.stderr)
    raise
`;

function assertResource(resource: CloudBackupResource): void {
  if (!SUPPORTED_BACKUP_RESOURCES.has(resource)) {
    throw new Error("Unsupported cloud backup resource");
  }
}

function assertCadence(cadence: CloudBackupCadence): void {
  if (!SUPPORTED_BACKUP_CADENCES.has(cadence)) {
    throw new Error("Unsupported cloud backup cadence");
  }
}

function buildBridgeUrl(path: string, query?: Record<string, string>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value) params.set(key, value);
  }
  const qs = params.toString();
  return `${getApiUrl()}${path}${qs ? `?${qs}` : ""}`;
}

async function bridgeRequest<T>(
  method: "GET" | "POST" | "PUT",
  path: string,
  options: {
    query?: Record<string, string>;
    body?: Record<string, unknown>;
  } = {},
): Promise<T> {
  try {
    return await bridgeHttpRequest<T>(method, path, options);
  } catch (err) {
    if (!isRemoteMode() && isBridgeUnavailableError(err)) {
      return await runTeamCliFallback<T>(method, path, options);
    }
    throw err;
  }
}

async function bridgeHttpRequest<T>(
  method: "GET" | "POST" | "PUT",
  path: string,
  options: {
    query?: Record<string, string>;
    body?: Record<string, unknown>;
  } = {},
): Promise<T> {
  await ensureSshTunnelIfNeeded();

  const target = buildBridgeUrl(path, options.query);
  const requester = target.startsWith("https") ? https.request : http.request;
  const body = options.body ? JSON.stringify(options.body) : "";
  const headers: Record<string, string> = {
    ...getRemoteAuthHeader(),
  };
  if (body) {
    headers["Content-Type"] = "application/json";
    headers["Content-Length"] = Buffer.byteLength(body).toString();
  }

  return await new Promise<T>((resolve, reject) => {
    const req = requester(
      target,
      {
        method,
        headers,
        timeout: 30000,
      },
      (res) => {
        let raw = "";
        res.setEncoding?.("utf-8");
        res.on("data", (chunk) => {
          raw += chunk.toString();
        });
        res.on("end", () => {
          let parsed: unknown = {};
          if (raw.trim()) {
            try {
              parsed = JSON.parse(raw);
            } catch {
              parsed = { detail: raw };
            }
          }

          const status = res.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            const detail =
              typeof parsed === "object" && parsed !== null
                ? (parsed as { detail?: string; error?: { message?: string } })
                    .detail ||
                  (parsed as { error?: { message?: string } }).error?.message
                : "";
            const err = new Error(
              detail || `Hermes Agent Bridge returned HTTP ${status}`,
            ) as Error & { statusCode?: number };
            err.statusCode = status;
            reject(err);
            return;
          }
          resolve(parsed as T);
        });
        res.on("error", (err) => reject(err));
      },
    );

    req.on("error", (err) => reject(err));
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Hermes Agent Bridge request timed out"));
    });
    if (body) req.write(body);
    req.end();
  });
}

function isBridgeUnavailableError(error: unknown): boolean {
  const code =
    typeof error === "object" && error !== null
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const statusCode =
    typeof error === "object" && error !== null
      ? Number((error as { statusCode?: unknown }).statusCode ?? 0)
      : 0;
  if (statusCode === 404) {
    return true;
  }
  if (
    [
      "ECONNREFUSED",
      "ECONNRESET",
      "EHOSTUNREACH",
      "ENETUNREACH",
      "ETIMEDOUT",
    ].includes(code)
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.includes("ECONNREFUSED") ||
    message.includes("ECONNRESET") ||
    message.includes("timed out")
  );
}

function runTeamCliFallback<T>(
  method: "GET" | "POST" | "PUT",
  path: string,
  options: {
    query?: Record<string, string>;
    body?: Record<string, unknown>;
  } = {},
): Promise<T> {
  const query = options.query ?? {};
  const selectedHome = profileHome(query.profile);
  const runtime = resolveHermesAgentRuntime({
    requiredModules: ["main.py", "team_cloud.py", "team_soul.py", "cloud_backup.py"],
  });
  const payload = JSON.stringify({
    method,
    path,
    query,
    body: options.body ?? {},
  });

  return new Promise<T>((resolve, reject) => {
    execFile(
      runtime.python,
      ["-c", TEAM_CLI_FALLBACK_SCRIPT],
      {
        cwd: runtime.repo,
        timeout: 30000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          HERMES_HOME: selectedHome,
          HERMES_DESKTOP_TEAM_PAYLOAD: payload,
          PATH: runtimePath(runtime),
          PYTHONPATH: [runtime.repo, process.env.PYTHONPATH || ""]
            .filter(Boolean)
            .join(delimiter),
        },
        ...HIDDEN_SUBPROCESS_OPTIONS,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || err.message || "").toString().trim()));
          return;
        }
        const raw = (stdout || "").toString().trim();
        if (!raw) {
          resolve({} as T);
          return;
        }
        try {
          resolve(JSON.parse(raw) as T);
        } catch (parseErr) {
          reject(
            new Error(
              `Hermes CLI fallback returned invalid JSON: ${
                (parseErr as Error).message
              }`,
            ),
          );
        }
      },
    );
  });
}

function profileQuery(profile?: string): Record<string, string> {
  return profile ? { profile } : {};
}

function teamStatusAuthenticated(status: TeamStatus | null | undefined): boolean {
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

function teamStatusHasRemote(status: TeamStatus | null | undefined): boolean {
  return Boolean(
    status?.remote ||
      status?.connection_configured === true ||
      status?.connectionConfigured === true ||
      status?.context ||
      status?.saved_context ||
      status?.savedContext,
  );
}

function shouldProbeCliTeamStatus(status: TeamStatus): boolean {
  if (isRemoteMode()) return false;
  return !teamStatusAuthenticated(status);
}

function preferTeamStatus(primary: TeamStatus, fallback: TeamStatus): TeamStatus {
  if (teamStatusAuthenticated(fallback) && !teamStatusAuthenticated(primary)) {
    return fallback;
  }
  if (!teamStatusHasRemote(primary) && teamStatusHasRemote(fallback)) {
    return fallback;
  }
  return primary;
}

export function getTeamStatus(profile?: string): Promise<TeamStatus> {
  const options = { query: profileQuery(profile) };
  return bridgeHttpRequest<TeamStatus>("GET", "/api/team/status", options)
    .then(async (status) => {
      if (!shouldProbeCliTeamStatus(status)) {
        return status;
      }
      try {
        const fallback = await runTeamCliFallback<TeamStatus>(
          "GET",
          "/api/team/status",
          options,
        );
        return preferTeamStatus(status, fallback);
      } catch {
        return status;
      }
    })
    .catch(async (err) => {
      if (!isRemoteMode() && isBridgeUnavailableError(err)) {
        return await runTeamCliFallback<TeamStatus>(
          "GET",
          "/api/team/status",
          options,
        );
      }
      throw err;
    });
}

export function connectTeamCloud(
  url: string,
  profile?: string,
): Promise<TeamCommandResult> {
  return bridgeRequest<TeamCommandResult>("POST", "/api/team/connect", {
    query: profileQuery(profile),
    body: { url },
  });
}

export function loginTeamCloud(
  input: TeamLoginInput,
  profile?: string,
): Promise<TeamCommandResult> {
  return bridgeRequest<TeamCommandResult>("POST", "/api/team/login", {
    query: profileQuery(profile),
    body: {
      org: input.org,
      user: input.user,
      password: input.password,
      team: input.team ?? "",
      project: input.project ?? "",
    },
  });
}

export function useTeamContext(
  input: TeamContextInput,
  profile?: string,
): Promise<TeamCommandResult> {
  return bridgeRequest<TeamCommandResult>("POST", "/api/team/use", {
    query: profileQuery(profile),
    body: {
      org: input.org,
      team: input.team ?? "",
      project: input.project ?? "",
      member: input.member ?? "",
    },
  });
}

export function disableTeamCloud(
  profile?: string,
): Promise<TeamCommandResult> {
  return bridgeRequest<TeamCommandResult>("POST", "/api/team/off", {
    query: profileQuery(profile),
  });
}

export function logoutTeamCloud(profile?: string): Promise<TeamCommandResult> {
  return bridgeRequest<TeamCommandResult>("POST", "/api/team/logout", {
    query: profileQuery(profile),
  });
}

export function setTeamToken(
  token: string,
  profile?: string,
): Promise<TeamCommandResult> {
  return bridgeRequest<TeamCommandResult>("POST", "/api/team/token", {
    query: profileQuery(profile),
    body: { token },
  });
}

export function getTeamBreaker(profile?: string): Promise<TeamBreakerStatus> {
  return bridgeRequest<TeamBreakerStatus>("GET", "/api/team/breaker", {
    query: profileQuery(profile),
  });
}

export function setTeamBreaker(
  action: TeamBreakerAction,
  profile?: string,
): Promise<TeamBreakerStatus> {
  return bridgeRequest<TeamBreakerStatus>("POST", "/api/team/breaker", {
    query: profileQuery(profile),
    body: { action },
  });
}

export function getSoulState(profile?: string): Promise<SoulState> {
  return bridgeRequest<SoulState>("GET", "/api/soul/status", {
    query: profileQuery(profile),
  });
}

export function writeLocalSoul(
  content: string,
  profile?: string,
): Promise<SoulState> {
  return bridgeRequest<SoulState>("PUT", "/api/soul/local", {
    query: profileQuery(profile),
    body: { content },
  });
}

export function recomputeSoul(profile?: string): Promise<SoulState> {
  return bridgeRequest<SoulState>("POST", "/api/soul/recompute", {
    query: profileQuery(profile),
  });
}

export async function getCloudBackupStatus(
  resource: CloudBackupResource,
  profile?: string,
): Promise<CloudBackupStatus> {
  assertResource(resource);
  return await bridgeRequest<CloudBackupStatus>(
    "GET",
    "/api/cloud-backup/status",
    {
      query: { resource, ...profileQuery(profile) },
    },
  );
}

export async function runCloudBackup(
  resource: CloudBackupResource,
  profile?: string,
): Promise<CloudBackupRunResult> {
  assertResource(resource);
  return await bridgeRequest<CloudBackupRunResult>(
    "POST",
    "/api/cloud-backup/run",
    {
      query: profileQuery(profile),
      body: { resource },
    },
  );
}

export async function scheduleCloudBackup(
  resource: CloudBackupResource,
  cadence: CloudBackupCadence,
  profile?: string,
): Promise<Record<string, unknown>> {
  assertResource(resource);
  assertCadence(cadence);
  return await bridgeRequest<Record<string, unknown>>(
    "POST",
    "/api/cloud-backup/schedule",
    {
      query: profileQuery(profile),
      body: { resource, cadence },
    },
  );
}
