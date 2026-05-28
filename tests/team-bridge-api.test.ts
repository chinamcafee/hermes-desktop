import { EventEmitter } from "events";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { delimiter, join } from "path";
import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  capturedRequests,
  responseQueue,
  execFileCalls,
  execFileResults,
  makeMockRequest,
} = vi.hoisted(() => {
  type CapturedRequest = {
    url: string;
    options: Record<string, unknown>;
    body: string;
  };
  const capturedRequests: CapturedRequest[] = [];
  const responseQueue: Array<
    { statusCode: number; body: unknown } | { error: NodeJS.ErrnoException }
  > = [];
  const execFileCalls: Array<{
    file: string;
    args: string[];
    options: { env?: Record<string, string>; cwd?: string; timeout?: number };
  }> = [];
  const execFileResults: Array<{
    stdout: string;
    stderr?: string;
    error?: Error | null;
  }> = [];

  function makeMockResponse(
    statusCode: number,
    body: unknown,
  ): EventEmitter & {
    statusCode: number;
    headers: Record<string, string>;
    resume: () => void;
  } {
    const res = new EventEmitter() as EventEmitter & {
      statusCode: number;
      headers: Record<string, string>;
      resume: () => void;
    };
    res.statusCode = statusCode;
    res.headers = {};
    res.resume = () => {};
    process.nextTick(() => {
      res.emit("data", Buffer.from(JSON.stringify(body)));
      res.emit("end");
    });
    return res;
  }

  function makeMockRequest(
    url: string,
    options: Record<string, unknown>,
    cb?: (res: ReturnType<typeof makeMockResponse>) => void,
  ): {
    write: (chunk: string) => void;
    end: () => void;
    on: (event: string, handler: (err?: Error) => void) => void;
    destroy: () => void;
  } {
    let body = "";
    const handlers: Record<string, (err?: Error) => void> = {};
    return {
      write: (chunk: string) => {
        body += chunk;
      },
      end: () => {
        capturedRequests.push({ url, options, body });
        const queued = responseQueue.shift() ?? { statusCode: 200, body: {} };
        if ("error" in queued) {
          process.nextTick(() => handlers.error?.(queued.error));
          return;
        }
        cb?.(makeMockResponse(queued.statusCode, queued.body));
      },
      on: (event: string, handler: (err?: Error) => void) => {
        handlers[event] = handler;
      },
      destroy: () => {},
    };
  }

  return {
    capturedRequests,
    responseQueue,
    execFileCalls,
    execFileResults,
    makeMockRequest,
  };
});

vi.mock("node:child_process", () => {
  const mock = {
    spawn: vi.fn(),
    execFileSync: vi.fn(),
    execFile: (
      file: string,
      args: string[],
      options: { env?: Record<string, string>; cwd?: string; timeout?: number },
      cb: (err: Error | null, stdout: string, stderr: string) => void,
    ) => {
      execFileCalls.push({ file, args, options });
      const queued = execFileResults.shift() ?? { stdout: "{}" };
      process.nextTick(() => {
        cb(queued.error ?? null, queued.stdout, queued.stderr ?? "");
      });
      return { pid: 1234 };
    },
  };
  return { ...mock, default: mock };
});

vi.mock("child_process", () => {
  const mock = {
    spawn: vi.fn(),
    execFileSync: vi.fn(),
    execFile: (
      file: string,
      args: string[],
      options: { env?: Record<string, string>; cwd?: string; timeout?: number },
      cb: (err: Error | null, stdout: string, stderr: string) => void,
    ) => {
      execFileCalls.push({ file, args, options });
      const queued = execFileResults.shift() ?? { stdout: "{}" };
      process.nextTick(() => {
        cb(queued.error ?? null, queued.stdout, queued.stderr ?? "");
      });
      return { pid: 1234 };
    },
  };
  return { ...mock, default: mock };
});

vi.mock("http", () => ({
  default: {
    request: (
      url: string,
      options: Record<string, unknown>,
      cb?: Parameters<typeof makeMockRequest>[2],
    ) => makeMockRequest(url, options, cb),
  },
}));

vi.mock("https", () => ({
  default: {
    request: (
      url: string,
      options: Record<string, unknown>,
      cb?: Parameters<typeof makeMockRequest>[2],
    ) => makeMockRequest(url, options, cb),
  },
}));

vi.mock("../src/main/hermes", () => ({
  ensureSshTunnelIfNeeded: () => Promise.resolve(),
  getApiUrl: () => "http://agent.example.test",
  getRemoteAuthHeader: () => ({
    Authorization: "Bearer desktop-agent-key",
  }),
  isRemoteMode: () => false,
}));

import {
  getTeamStatus,
  connectTeamCloud,
  loginTeamCloud,
  useTeamContext,
  disableTeamCloud,
  logoutTeamCloud,
  setTeamToken,
  getTeamBreaker,
  setTeamBreaker,
  getSoulState,
  writeLocalSoul,
  recomputeSoul,
  getCloudBackupStatus,
  runCloudBackup,
  scheduleCloudBackup,
} from "../src/main/team-bridge";

describe("Hermes Agent Bridge client", () => {
  beforeEach(() => {
    capturedRequests.length = 0;
    responseQueue.length = 0;
    execFileCalls.length = 0;
    execFileResults.length = 0;
    delete process.env.HERMES_AGENT_REPO;
  });

  it("gets team status through the configured Agent API URL with auth", async () => {
    responseQueue.push({ statusCode: 200, body: { mode: "team" } });

    const result = await getTeamStatus("default");

    expect(result).toEqual({ mode: "team" });
    expect(capturedRequests[0]).toMatchObject({
      url: "http://agent.example.test/api/team/status?profile=default",
      options: {
        method: "GET",
        headers: { Authorization: "Bearer desktop-agent-key" },
      },
      body: "",
    });
  });

  it("calls the complete Team Cloud management bridge without exposing tokens", async () => {
    for (let i = 0; i < 8; i += 1) {
      responseQueue.push({ statusCode: 200, body: { ok: true } });
    }

    await connectTeamCloud("http://team.test:8780", "default");
    await loginTeamCloud(
      {
        org: "hermes-labs",
        user: "alice",
        password: "secret-password",
        team: "hermes-labs",
        project: "default",
      },
      "default",
    );
    await useTeamContext(
      {
        org: "hermes-labs",
        team: "hermes-labs",
        project: "default",
        member: "hermes-labs:alice",
      },
      "default",
    );
    await disableTeamCloud("default");
    await logoutTeamCloud("default");
    await setTeamToken("hcs_manual", "default");
    await getTeamBreaker("default");
    await setTeamBreaker("open", "default");

    expect(capturedRequests.map((r) => r.url)).toEqual([
      "http://agent.example.test/api/team/connect?profile=default",
      "http://agent.example.test/api/team/login?profile=default",
      "http://agent.example.test/api/team/use?profile=default",
      "http://agent.example.test/api/team/off?profile=default",
      "http://agent.example.test/api/team/logout?profile=default",
      "http://agent.example.test/api/team/token?profile=default",
      "http://agent.example.test/api/team/breaker?profile=default",
      "http://agent.example.test/api/team/breaker?profile=default",
    ]);
    expect(JSON.parse(capturedRequests[1].body)).toEqual({
      org: "hermes-labs",
      user: "alice",
      password: "secret-password",
      team: "hermes-labs",
      project: "default",
    });
    expect(capturedRequests[0].body).not.toContain("hcs_manual");
    expect(JSON.parse(capturedRequests[7].body)).toEqual({ action: "open" });
  });

  it("writes local soul through the Bridge without renderer-visible team tokens", async () => {
    responseQueue.push({
      statusCode: 200,
      body: { saved: true, mode: "team", local_soul: { content: "local" } },
    });

    const result = await writeLocalSoul("local", "default");

    expect(result.saved).toBe(true);
    expect(capturedRequests[0].url).toBe(
      "http://agent.example.test/api/soul/local?profile=default",
    );
    expect(capturedRequests[0].options).toMatchObject({
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer desktop-agent-key",
      },
    });
    expect(JSON.parse(capturedRequests[0].body)).toEqual({ content: "local" });
    expect(capturedRequests[0].body).not.toContain("Team Cloud");
  });

  it("runs soul status and recompute endpoints", async () => {
    responseQueue.push({ statusCode: 200, body: { mode: "local" } });
    responseQueue.push({ statusCode: 200, body: { saved: true } });

    await expect(getSoulState("default")).resolves.toEqual({ mode: "local" });
    await expect(recomputeSoul("default")).resolves.toEqual({ saved: true });

    expect(capturedRequests.map((r) => r.url)).toEqual([
      "http://agent.example.test/api/soul/status?profile=default",
      "http://agent.example.test/api/soul/recompute?profile=default",
    ]);
  });

  it("calls resource-scoped cloud backup status, run, and schedule endpoints", async () => {
    responseQueue.push({ statusCode: 200, body: { resource: "memory" } });
    responseQueue.push({ statusCode: 200, body: { object_key: "k" } });
    responseQueue.push({ statusCode: 200, body: { enabled: true } });

    await getCloudBackupStatus("memory", "default");
    await runCloudBackup("memory", "default");
    await scheduleCloudBackup("soul", "daily", "default");

    expect(capturedRequests[0].url).toBe(
      "http://agent.example.test/api/cloud-backup/status?resource=memory&profile=default",
    );
    expect(capturedRequests[1].url).toBe(
      "http://agent.example.test/api/cloud-backup/run?profile=default",
    );
    expect(JSON.parse(capturedRequests[1].body)).toEqual({
      resource: "memory",
    });
    expect(capturedRequests[2].url).toBe(
      "http://agent.example.test/api/cloud-backup/schedule?profile=default",
    );
    expect(JSON.parse(capturedRequests[2].body)).toEqual({
      resource: "soul",
      cadence: "daily",
    });
  });

  it("rejects unsupported backup resources before making a network request", async () => {
    await expect(
      getCloudBackupStatus("team-memory" as "memory", "default"),
    ).rejects.toThrow("Unsupported cloud backup resource");
    expect(capturedRequests).toHaveLength(0);
  });

  it("falls back to CLI-backed team status when the local Agent Bridge is unavailable", async () => {
    const error = new Error("connect ECONNREFUSED 127.0.0.1:8642") as Error & {
      code: string;
    };
    error.code = "ECONNREFUSED";
    responseQueue.push({ error });
    execFileResults.push({
      stdout: JSON.stringify({
        mode: "team",
        remote: "http://team.test:8780",
        context: { org_id: "hermes-labs", member_id: "hermes-labs:alice" },
      }),
    });

    const result = await getTeamStatus("default");

    expect(result).toMatchObject({
      mode: "team",
      remote: "http://team.test:8780",
      context: { org_id: "hermes-labs", member_id: "hermes-labs:alice" },
    });
    expect(execFileCalls).toHaveLength(1);
    const payload = JSON.parse(
      execFileCalls[0].options.env?.HERMES_DESKTOP_TEAM_PAYLOAD ?? "{}",
    );
    expect(payload).toMatchObject({
      method: "GET",
      path: "/api/team/status",
      query: { profile: "default" },
    });
  });

  it("falls back to CLI-backed team status when the local Agent Bridge is too old for team endpoints", async () => {
    responseQueue.push({
      statusCode: 404,
      body: { detail: "404: Not Found" },
    });
    execFileResults.push({
      stdout: JSON.stringify({
        mode: "team",
        remote: "http://team.test:8780",
      }),
    });

    const result = await getTeamStatus("default");

    expect(result).toMatchObject({
      mode: "team",
      remote: "http://team.test:8780",
    });
    expect(execFileCalls).toHaveLength(1);
    const payload = JSON.parse(
      execFileCalls[0].options.env?.HERMES_DESKTOP_TEAM_PAYLOAD ?? "{}",
    );
    expect(payload).toMatchObject({
      method: "GET",
      path: "/api/team/status",
      query: { profile: "default" },
    });
  });

  it("prefers CLI-backed team status when the local Agent Bridge has stale local state", async () => {
    responseQueue.push({
      statusCode: 200,
      body: {
        mode: "local",
        remote: "",
        connection_configured: false,
        account_authenticated: false,
      },
    });
    execFileResults.push({
      stdout: JSON.stringify({
        mode: "team",
        remote: "http://team.test:8780",
        context: { org_id: "hermes-labs", member_id: "hermes-labs:alice" },
        account_authenticated: true,
      }),
    });

    const result = await getTeamStatus("default");

    expect(result).toMatchObject({
      mode: "team",
      remote: "http://team.test:8780",
      context: { org_id: "hermes-labs", member_id: "hermes-labs:alice" },
    });
    expect(execFileCalls).toHaveLength(1);
  });

  it("falls back to CLI-backed team connect without putting the URL in process arguments", async () => {
    const error = new Error("connect ECONNREFUSED 127.0.0.1:8642") as Error & {
      code: string;
    };
    error.code = "ECONNREFUSED";
    responseQueue.push({ error });
    execFileResults.push({
      stdout: JSON.stringify({
        url: "http://team.test:8780",
      }),
    });

    const result = await connectTeamCloud("http://team.test:8780", "default");

    expect(result).toMatchObject({ url: "http://team.test:8780" });
    expect(execFileCalls).toHaveLength(1);
    expect(execFileCalls[0].args.join(" ")).not.toContain("team.test");
    const payload = JSON.parse(
      execFileCalls[0].options.env?.HERMES_DESKTOP_TEAM_PAYLOAD ?? "{}",
    );
    expect(payload).toMatchObject({
      method: "POST",
      path: "/api/team/connect",
      query: { profile: "default" },
      body: { url: "http://team.test:8780" },
    });
  });

  it("prefers a Hermes Agent repo that actually contains Team Cloud modules for CLI fallback", async () => {
    const repo = mkdtempSync(join(tmpdir(), "hermes-agent-runtime-"));
    mkdirSync(join(repo, "hermes_cli"), { recursive: true });
    mkdirSync(join(repo, "venv", "bin"), { recursive: true });
    writeFileSync(join(repo, "hermes_cli", "main.py"), "", "utf-8");
    writeFileSync(join(repo, "hermes_cli", "team_cloud.py"), "", "utf-8");
    writeFileSync(join(repo, "hermes_cli", "team_soul.py"), "", "utf-8");
    writeFileSync(join(repo, "hermes_cli", "cloud_backup.py"), "", "utf-8");
    writeFileSync(join(repo, "venv", "bin", "python"), "", "utf-8");
    process.env.HERMES_AGENT_REPO = repo;

    const error = new Error("connect ECONNREFUSED 127.0.0.1:8642") as Error & {
      code: string;
    };
    error.code = "ECONNREFUSED";
    responseQueue.push({ error });
    execFileResults.push({ stdout: JSON.stringify({ mode: "team" }) });

    try {
      await getTeamStatus("default");

      expect(execFileCalls[0].file).toBe(join(repo, "venv", "bin", "python"));
      expect(execFileCalls[0].options.cwd).toBe(repo);
      expect(
        execFileCalls[0].options.env?.PYTHONPATH?.split(delimiter)[0],
      ).toBe(repo);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
