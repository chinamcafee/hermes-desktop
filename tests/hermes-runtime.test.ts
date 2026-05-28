import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "fs";
import { join } from "path";
import { tmpdir } from "os";

function makeAgentRepo(root: string, name: string): string {
  const repo = join(root, name);
  mkdirSync(join(repo, "hermes_cli"), { recursive: true });
  mkdirSync(join(repo, ".venv", "bin"), { recursive: true });
  writeFileSync(join(repo, "hermes_cli", "main.py"), "", "utf-8");
  writeFileSync(join(repo, "hermes_cli", "inventory.py"), "", "utf-8");
  writeFileSync(join(repo, ".venv", "bin", "python"), "", "utf-8");
  return repo;
}

describe("Hermes Agent runtime resolver", () => {
  let tempRoot: string;
  let oldEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), "hermes-runtime-"));
    oldEnv = { ...process.env };
    vi.resetModules();
  });

  afterEach(() => {
    process.env = oldEnv;
    if (existsSync(tempRoot)) rmSync(tempRoot, { recursive: true, force: true });
  });

  it("uses the Desktop-configured Local Hermes Agent path before env and legacy installs", async () => {
    const hermesHome = join(tempRoot, "home");
    const configured = makeAgentRepo(tempRoot, "configured-agent");
    const envRepo = makeAgentRepo(tempRoot, "env-agent");
    mkdirSync(hermesHome, { recursive: true });
    writeFileSync(
      join(hermesHome, "desktop.json"),
      JSON.stringify({ localHermesAgentPath: configured }),
      "utf-8",
    );
    process.env.HERMES_HOME = hermesHome;
    process.env.HERMES_AGENT_REPO = envRepo;

    const { resolveHermesAgentRuntime } = await import(
      "../src/main/hermes-runtime"
    );

    const runtime = resolveHermesAgentRuntime();

    expect(runtime.repo).toBe(configured);
    expect(runtime.python).toBe(join(configured, ".venv", "bin", "python"));
    expect(runtime.source).toBe("desktop-config");
    expect(runtime.available).toBe(true);
  });
});
