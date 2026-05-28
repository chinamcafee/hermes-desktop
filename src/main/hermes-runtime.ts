import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "fs";
import { delimiter, dirname, join, resolve } from "path";
import { homedir } from "os";

export type HermesAgentRuntimeSource =
  | "desktop-config"
  | "env:HERMES_AGENT_REPO"
  | "env:HERMES_REPO"
  | "path:hermes"
  | "workspace-adjacent"
  | "desktop-adjacent"
  | "legacy-home"
  | "fallback";

export interface HermesAgentRuntime {
  repo: string;
  python: string;
  script: string;
  source: HermesAgentRuntimeSource;
  available: boolean;
  requiredModules: string[];
}

interface RuntimeCandidate {
  repo?: string;
  source: HermesAgentRuntimeSource;
}

interface ResolveOptions {
  requiredModules?: string[];
}

const DEFAULT_REQUIRED_MODULES = ["main.py", "inventory.py"];

function hermesHome(): string {
  return process.env.HERMES_HOME?.trim() || join(homedir(), ".hermes");
}

function desktopConfigFile(): string {
  return join(hermesHome(), "desktop.json");
}

function readDesktopConfig(): Record<string, unknown> {
  try {
    const f = desktopConfigFile();
    if (!existsSync(f)) return {};
    return JSON.parse(readFileSync(f, "utf-8"));
  } catch {
    return {};
  }
}

function writeDesktopConfig(data: Record<string, unknown>): void {
  const home = hermesHome();
  if (!existsSync(home)) mkdirSync(home, { recursive: true });
  writeFileSync(desktopConfigFile(), JSON.stringify(data, null, 2), "utf-8");
}

export function getConfiguredHermesAgentPath(): string {
  const data = readDesktopConfig();
  return typeof data.localHermesAgentPath === "string"
    ? data.localHermesAgentPath
    : "";
}

export function setConfiguredHermesAgentPath(path: string): void {
  const data = readDesktopConfig();
  const value = path.trim();
  if (value) {
    data.localHermesAgentPath = value;
  } else {
    delete data.localHermesAgentPath;
  }
  writeDesktopConfig(data);
}

function safeRealpath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function modulePath(repo: string, moduleName: string): string {
  return join(repo, "hermes_cli", moduleName);
}

function hasHermesAgentModules(
  repo: string | undefined,
  requiredModules: string[],
): repo is string {
  return Boolean(
    repo &&
      existsSync(join(repo, "hermes_cli")) &&
      requiredModules.every((moduleName) =>
        existsSync(modulePath(repo, moduleName)),
      ),
  );
}

function pythonForRepo(repo: string): string {
  const candidates =
    process.platform === "win32"
      ? [
          join(repo, ".venv", "Scripts", "python.exe"),
          join(repo, "venv", "Scripts", "python.exe"),
        ]
      : [join(repo, ".venv", "bin", "python"), join(repo, "venv", "bin", "python")];
  return candidates.find((candidate) => existsSync(candidate)) || "python3";
}

function scriptForRepo(repo: string): string {
  const candidates =
    process.platform === "win32"
      ? [
          join(repo, ".venv", "Scripts", "hermes.exe"),
          join(repo, "venv", "Scripts", "hermes.exe"),
        ]
      : [
          join(repo, "hermes"),
          join(repo, ".venv", "bin", "hermes"),
          join(repo, "venv", "bin", "hermes"),
        ];
  return candidates.find((candidate) => existsSync(candidate)) || "";
}

function baseSearchPath(): string {
  const home = homedir();
  const legacyRepo = join(hermesHome(), "hermes-agent");
  const extra =
    process.platform === "win32"
      ? [
          join(legacyRepo, ".venv", "Scripts"),
          join(legacyRepo, "venv", "Scripts"),
          process.env.APPDATA ? join(process.env.APPDATA, "npm") : undefined,
        ]
      : [
          join(home, ".local", "bin"),
          join(home, ".cargo", "bin"),
          join(legacyRepo, ".venv", "bin"),
          join(legacyRepo, "venv", "bin"),
          "/usr/local/bin",
          "/opt/homebrew/bin",
          "/opt/homebrew/sbin",
        ];
  return [...extra.filter((entry): entry is string => Boolean(entry)), process.env.PATH || ""]
    .filter(Boolean)
    .join(delimiter);
}

export function runtimePath(runtime: HermesAgentRuntime): string {
  const pythonDir = dirname(runtime.python);
  return [pythonDir, baseSearchPath()].filter(Boolean).join(delimiter);
}

function findExecutableOnPath(name: string): string | undefined {
  const suffixes =
    process.platform === "win32" ? ["", ".exe", ".cmd", ".bat"] : [""];
  for (const dir of baseSearchPath().split(delimiter)) {
    if (!dir) continue;
    for (const suffix of suffixes) {
      const candidate = join(dir, `${name}${suffix}`);
      if (existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

function repoFromHermesExecutable(requiredModules: string[]): string | undefined {
  const hermesPath = findExecutableOnPath("hermes");
  if (!hermesPath) return undefined;
  const realHermesPath = safeRealpath(hermesPath);
  const binDir = dirname(realHermesPath);
  const candidates = [
    binDir,
    resolve(binDir, "..", ".."),
    resolve(binDir, "..", "..", ".."),
  ];
  return candidates.find((repo) => hasHermesAgentModules(repo, requiredModules));
}

function uniqueRuntimeCandidates(requiredModules: string[]): RuntimeCandidate[] {
  const configured = getConfiguredHermesAgentPath();
  const candidates: RuntimeCandidate[] = [
    { repo: configured || undefined, source: "desktop-config" },
    { repo: process.env.HERMES_AGENT_REPO, source: "env:HERMES_AGENT_REPO" },
    { repo: process.env.HERMES_REPO, source: "env:HERMES_REPO" },
    { repo: repoFromHermesExecutable(requiredModules), source: "path:hermes" },
    { repo: resolve(process.cwd(), "..", "hermes-agent"), source: "workspace-adjacent" },
    {
      repo: resolve(__dirname, "..", "..", "..", "hermes-agent"),
      source: "desktop-adjacent",
    },
    { repo: join(hermesHome(), "hermes-agent"), source: "legacy-home" },
  ];
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (!candidate.repo) return false;
    const resolved = resolve(candidate.repo);
    if (seen.has(resolved)) return false;
    seen.add(resolved);
    candidate.repo = resolved;
    return true;
  });
}

export function resolveHermesAgentRuntime(
  options: ResolveOptions = {},
): HermesAgentRuntime {
  const requiredModules = options.requiredModules ?? DEFAULT_REQUIRED_MODULES;
  const candidates = uniqueRuntimeCandidates(requiredModules);
  const selected = candidates.find((candidate) =>
    hasHermesAgentModules(candidate.repo, requiredModules),
  );
  const repo = selected?.repo || join(hermesHome(), "hermes-agent");
  return {
    repo,
    python: pythonForRepo(repo),
    script: scriptForRepo(repo),
    source: selected?.source || "fallback",
    available: Boolean(selected),
    requiredModules,
  };
}

export function hermesRuntimeCliArgs(args: string[] = []): string[] {
  return ["-m", "hermes_cli.main", ...args];
}

export function getHermesRuntimeInfo(): HermesAgentRuntime & {
  configuredPath: string;
} {
  return {
    ...resolveHermesAgentRuntime(),
    configuredPath: getConfiguredHermesAgentPath(),
  };
}
