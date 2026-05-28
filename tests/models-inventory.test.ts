import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "fs";
import { delimiter, join } from "path";
import { tmpdir } from "os";

function makeAgentRepo(root: string, captureFile: string): string {
  const repo = join(root, "hermes-agent");
  mkdirSync(join(repo, "hermes_cli"), { recursive: true });
  mkdirSync(join(repo, "venv", "bin"), { recursive: true });
  writeFileSync(join(repo, "hermes_cli", "main.py"), "", "utf-8");
  writeFileSync(join(repo, "hermes_cli", "inventory.py"), "", "utf-8");
  const payload = JSON.stringify({
    provider: "openrouter",
    model: "anthropic/claude-sonnet-4.5",
    providers: [
      {
        slug: "openrouter",
        name: "OpenRouter",
        api_url: "https://openrouter.ai/api/v1",
        models: ["anthropic/claude-sonnet-4.5", "openai/gpt-5.2"],
        total_models: 2,
        source: "built-in",
        authenticated: true,
        is_user_defined: false,
      },
    ],
  });
  const python = join(repo, "venv", "bin", "python");
  writeFileSync(
    python,
    `#!/bin/sh
printf '%s\\n%s\\n%s\\n%s\\n' "$PWD" "$HERMES_HOME" "$PYTHONPATH" "$*" > "${captureFile}"
printf '%s\\n' '${payload.replace(/'/g, "'\\''")}'
`,
    "utf-8",
  );
  chmodSync(python, 0o755);
  return repo;
}

describe("Desktop model inventory", () => {
  let tempRoot: string;
  let oldEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), "hermes-models-"));
    oldEnv = { ...process.env };
    vi.resetModules();
  });

  afterEach(() => {
    process.env = oldEnv;
    if (existsSync(tempRoot)) rmSync(tempRoot, { recursive: true, force: true });
  });

  it("lists models from Hermes Agent canonical inventory with profile-scoped HERMES_HOME", async () => {
    const captureFile = join(tempRoot, "capture.txt");
    const repo = makeAgentRepo(tempRoot, captureFile);
    const hermesHome = join(tempRoot, "home");
    process.env.HERMES_HOME = hermesHome;
    process.env.HERMES_AGENT_REPO = repo;

    const { listModels } = await import("../src/main/models");

    const models = await listModels("work");

    const capture = readFileSync(captureFile, "utf-8").trimEnd();
    const [cwd, childHome, pythonPath] = capture.split("\n");
    expect(cwd).toBe(realpathSync(repo));
    expect(childHome).toBe(join(hermesHome, "profiles", "work"));
    expect(pythonPath.split(delimiter)[0]).toBe(repo);
    expect(capture).toContain("build_models_payload");
    expect(models).toEqual([
      expect.objectContaining({
        name: "anthropic/claude-sonnet-4.5",
        provider: "openrouter",
        model: "anthropic/claude-sonnet-4.5",
        baseUrl: "https://openrouter.ai/api/v1",
      }),
      expect.objectContaining({
        name: "openai/gpt-5.2",
        provider: "openrouter",
        model: "openai/gpt-5.2",
        baseUrl: "https://openrouter.ai/api/v1",
      }),
    ]);
  });
});
