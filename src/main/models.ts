import { execFile } from "child_process";
import { existsSync, readFileSync } from "fs";
import { delimiter, join } from "path";
import { createHash, randomUUID } from "crypto";
import { HERMES_HOME } from "./installer";
import { safeWriteFile, profilePaths } from "./utils";
import DEFAULT_MODELS from "./default-models";
import {
  resolveHermesAgentRuntime,
  runtimePath,
} from "./hermes-runtime";
import { HIDDEN_SUBPROCESS_OPTIONS } from "./process-options";

const MODELS_FILE = join(HERMES_HOME, "models.json");

export interface SavedModel {
  id: string;
  name: string;
  provider: string;
  model: string;
  baseUrl: string;
  apiMode?: string | null;
  authenticated?: boolean;
  source?: string;
  userDefined?: boolean;
  warning?: string;
  createdAt: number;
}

interface InventoryProviderRow {
  slug?: string;
  name?: string;
  api_url?: string;
  base_url?: string;
  baseUrl?: string;
  models?: Array<string | Record<string, unknown>>;
  authenticated?: boolean;
  source?: string;
  is_user_defined?: boolean;
  warning?: string;
}

interface InventoryPayload {
  providers?: InventoryProviderRow[];
}

const INVENTORY_SCRIPT = String.raw`
import json
from hermes_cli.inventory import build_models_payload, load_picker_context

payload = build_models_payload(
    load_picker_context(),
    include_unconfigured=True,
    picker_hints=True,
    canonical_order=True,
    max_models=50,
)
print(json.dumps(payload, ensure_ascii=False))
`;

const MUTATION_SCRIPT = String.raw`
import json
import os
import sys

from hermes_cli.config import load_config, save_config


def _norm(value):
    return str(value or "").strip()


def _same_url(left, right):
    return _norm(left).rstrip("/") == _norm(right).rstrip("/")


def _providers(cfg):
    providers = cfg.get("custom_providers") or []
    return providers if isinstance(providers, list) else []


def _save(cfg, providers):
    cfg["custom_providers"] = providers
    save_config(cfg)


payload = json.loads(os.environ.get("HERMES_DESKTOP_MODEL_PAYLOAD") or "{}")
op = _norm(payload.get("op"))
cfg = load_config()
providers = _providers(cfg)

if op in {"add", "update"}:
    name = _norm(payload.get("name")) or "Custom"
    base_url = _norm(payload.get("base_url"))
    model = _norm(payload.get("model"))
    old_base_url = _norm(payload.get("old_base_url")) or base_url
    if not base_url:
        raise RuntimeError("custom_model_base_url_required")
    if not model:
        raise RuntimeError("custom_model_id_required")

    entry = None
    for item in providers:
        if isinstance(item, dict) and _same_url(item.get("base_url"), old_base_url):
            entry = item
            break
    if entry is None:
        entry = {}
        providers.append(entry)

    entry["name"] = name
    entry["base_url"] = base_url
    entry["model"] = model
    models = entry.get("models")
    if not isinstance(models, dict):
        models = {}
    models.setdefault(model, {})
    old_model = _norm(payload.get("old_model"))
    if old_model and old_model != model:
        models.pop(old_model, None)
    entry["models"] = models
    _save(cfg, providers)
    print(json.dumps({"ok": True, "name": name, "base_url": base_url, "model": model}))
elif op == "remove":
    base_url = _norm(payload.get("base_url"))
    model = _norm(payload.get("model"))
    if not base_url:
        raise RuntimeError("custom_model_base_url_required")
    changed = False
    next_providers = []
    for item in providers:
        if not isinstance(item, dict) or not _same_url(item.get("base_url"), base_url):
            next_providers.append(item)
            continue
        models = item.get("models")
        if isinstance(models, dict) and model in models:
            models.pop(model, None)
            changed = True
        if _norm(item.get("model")) == model:
            item["model"] = next(iter(models.keys()), "") if isinstance(models, dict) and models else ""
            changed = True
        if (isinstance(models, dict) and models) or _norm(item.get("model")):
            item["models"] = models
            next_providers.append(item)
    if changed:
        _save(cfg, next_providers)
    print(json.dumps({"ok": changed}))
else:
    raise RuntimeError("unsupported_model_mutation")
`;

export function readModels(): SavedModel[] {
  try {
    if (!existsSync(MODELS_FILE)) return [];
    return JSON.parse(readFileSync(MODELS_FILE, "utf-8"));
  } catch {
    return [];
  }
}

function writeModels(models: SavedModel[]): void {
  safeWriteFile(MODELS_FILE, JSON.stringify(models, null, 2));
}

interface CustomProviderEntry {
  name: string;
  provider: string;
  model: string;
  baseUrl: string;
  apiKey?: string;
  apiMode?: string;
}

function loadCustomProviders(profile?: string): CustomProviderEntry[] {
  const { configFile } = profilePaths(profile);
  if (!existsSync(configFile)) return [];
  const content = readFileSync(configFile, "utf-8");
  const result: CustomProviderEntry[] = [];
  const lines = content.split("\n");
  let inCustom = false;
  let current: CustomProviderEntry | null = null;
  for (const line of lines) {
    if (/^\s*custom_providers\s*:/.test(line)) {
      inCustom = true;
      continue;
    }
    if (inCustom) {
      if (/^\s*-\s*name\s*:/.test(line)) {
        if (current && current.model && current.baseUrl) result.push(current);
        const m = line.match(/name\s*:\s*["']?([^"'\n#]+)["']?/);
        current = {
          name: m ? m[1].trim() : "Custom",
          provider: "custom",
          model: "",
          baseUrl: "",
        };
      } else if (current) {
        const bm = line.match(/base_url\s*:\s*["']?([^"'\n#]+)["']?/);
        if (bm) current.baseUrl = bm[1].trim();
        const mm = line.match(/^\s*model\s*:\s*["']?([^"'\n#]+)["']?/);
        if (mm) current.model = mm[1].trim();
        const am = line.match(/api_key\s*:\s*["']?([^"'\n#]+)["']?/);
        if (am) current.apiKey = am[1].trim();
        const apim = line.match(/api_mode\s*:\s*["']?([^"'\n#]+)["']?/);
        if (apim) current.apiMode = apim[1].trim();
      }
      if (
        /^[a-z]/.test(line) &&
        !/^\s/.test(line) &&
        !/^\s*-\s*name/.test(line)
      ) {
        if (current && current.model && current.baseUrl) result.push(current);
        inCustom = false;
        current = null;
      }
    }
  }
  if (current && current.model && current.baseUrl) result.push(current);
  return result;
}

function seedDefaults(profile?: string): SavedModel[] {
  const models: SavedModel[] = DEFAULT_MODELS.map((m) => ({
    id: randomUUID(),
    name: m.name,
    provider: m.provider,
    model: m.model,
    baseUrl: m.baseUrl,
    createdAt: Date.now(),
  }));
  try {
    const { envFile } = profilePaths(profile);
    const cpModels = loadCustomProviders(profile);
    for (const cp of cpModels) {
      models.push({
        id: randomUUID(),
        name: cp.name,
        provider: cp.provider,
        model: cp.model,
        baseUrl: cp.baseUrl,
        apiMode: cp.apiMode || null,
        createdAt: Date.now(),
      });
      if (cp.apiKey) {
        try {
          let envContent = existsSync(envFile)
            ? readFileSync(envFile, "utf-8")
            : "";
          const envKey =
            "CUSTOM_PROVIDER_" +
            cp.name.replace(/[^A-Za-z0-9]/g, "_").toUpperCase() +
            "_KEY";
          const keyRegex = new RegExp(
            "^" + envKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=.*$",
            "m",
          );
          if (!keyRegex.test(envContent)) {
            envContent =
              envContent.trimEnd() + "\n" + envKey + "=" + cp.apiKey + "\n";
            safeWriteFile(envFile, envContent);
          }
        } catch {
          /* best-effort */
        }
      }
    }
  } catch (e) {
    console.error("Failed to load custom providers:", e);
  }
  writeModels(models);
  return models;
}

function stableModelId(provider: string, model: string, baseUrl: string): string {
  const digest = createHash("sha1")
    .update(`${provider}\n${model}\n${baseUrl}`)
    .digest("hex")
    .slice(0, 12);
  return `inventory:${encodeURIComponent(provider)}:${encodeURIComponent(model)}:${digest}`;
}

function parseModelId(id: string): {
  provider: string;
  model: string;
  baseUrl: string;
} | null {
  if (!id.startsWith("inventory:")) return null;
  const parts = id.split(":");
  if (parts.length < 4) return null;
  try {
    return {
      provider: decodeURIComponent(parts[1]),
      model: decodeURIComponent(parts[2]),
      baseUrl: "",
    };
  } catch {
    return null;
  }
}

function normalizeInventoryModel(
  item: string | Record<string, unknown>,
): { model: string; name: string; baseUrl: string } | null {
  if (typeof item === "string") {
    const value = item.trim();
    return value ? { model: value, name: value, baseUrl: "" } : null;
  }
  const model =
    String(item.id || item.model || item.name || item.slug || "").trim();
  if (!model) return null;
  return {
    model,
    name: String(item.label || item.name || model).trim(),
    baseUrl: String(item.base_url || item.baseUrl || "").trim(),
  };
}

function modelsFromInventory(payload: InventoryPayload): SavedModel[] {
  const result: SavedModel[] = [];
  const seen = new Set<string>();
  for (const row of payload.providers ?? []) {
    const provider = String(row.slug || "").trim();
    if (!provider) continue;
    const rowBaseUrl = String(row.api_url || row.base_url || row.baseUrl || "").trim();
    for (const rawModel of row.models ?? []) {
      const normalized = normalizeInventoryModel(rawModel);
      if (!normalized) continue;
      const baseUrl = normalized.baseUrl || rowBaseUrl;
      const key = `${provider}\n${normalized.model}\n${baseUrl}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        id: stableModelId(provider, normalized.model, baseUrl),
        name: normalized.name,
        provider,
        model: normalized.model,
        baseUrl,
        authenticated: row.authenticated,
        source: row.source,
        userDefined: Boolean(row.is_user_defined),
        warning: row.warning,
        createdAt: 0,
      });
    }
  }
  return result;
}

function runInventory(profile?: string): Promise<SavedModel[]> {
  const runtime = resolveHermesAgentRuntime();
  const { home } = profilePaths(profile);
  return new Promise((resolve, reject) => {
    execFile(
      runtime.python,
      ["-c", INVENTORY_SCRIPT],
      {
        cwd: runtime.repo,
        timeout: 30000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          HERMES_HOME: home,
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
        try {
          resolve(modelsFromInventory(JSON.parse(stdout.toString() || "{}")));
        } catch (parseErr) {
          reject(parseErr);
        }
      },
    );
  });
}

function runMutation(payload: Record<string, string>, profile?: string): Promise<void> {
  const runtime = resolveHermesAgentRuntime();
  const { home } = profilePaths(profile);
  return new Promise((resolve, reject) => {
    execFile(
      runtime.python,
      ["-c", MUTATION_SCRIPT],
      {
        cwd: runtime.repo,
        timeout: 30000,
        maxBuffer: 1024 * 1024,
        env: {
          ...process.env,
          HERMES_HOME: home,
          HERMES_DESKTOP_MODEL_PAYLOAD: JSON.stringify(payload),
          PATH: runtimePath(runtime),
          PYTHONPATH: [runtime.repo, process.env.PYTHONPATH || ""]
            .filter(Boolean)
            .join(delimiter),
        },
        ...HIDDEN_SUBPROCESS_OPTIONS,
      },
      (err, _stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || err.message || "").toString().trim()));
          return;
        }
        resolve();
      },
    );
  });
}

export async function listModels(profile?: string): Promise<SavedModel[]> {
  const runtime = resolveHermesAgentRuntime();
  if (runtime.available) {
    try {
      const models = await runInventory(profile);
      if (models.length > 0) return models;
    } catch (err) {
      console.error("Failed to load Hermes Agent model inventory:", err);
    }
  }
  if (!existsSync(MODELS_FILE)) {
    return seedDefaults(profile);
  }
  return readModels();
}

export async function addModel(
  name: string,
  provider: string,
  model: string,
  baseUrl: string,
  profile?: string,
): Promise<SavedModel> {
  if (baseUrl.trim()) {
    await runMutation({
      op: "add",
      name,
      provider,
      model,
      base_url: baseUrl,
    }, profile);
    return {
      id: stableModelId(provider, model, baseUrl),
      name,
      provider,
      model,
      baseUrl: baseUrl || "",
      source: "user-config",
      userDefined: true,
      createdAt: Date.now(),
    };
  }

  const models = readModels();

  // Dedup: if same model ID + provider exists, return existing
  const existing = models.find(
    (m) => m.model === model && m.provider === provider,
  );
  if (existing) return existing;

  const entry: SavedModel = {
    id: randomUUID(),
    name,
    provider,
    model,
    baseUrl: baseUrl || "",
    createdAt: Date.now(),
  };
  models.push(entry);
  writeModels(models);
  return entry;
}

export async function removeModel(id: string, profile?: string): Promise<boolean> {
  const parsed = parseModelId(id);
  if (parsed) {
    const current = (await listModels(profile)).find((m) => m.id === id);
    if (current?.userDefined && current.baseUrl) {
      await runMutation({
        op: "remove",
        provider: current.provider,
        model: current.model,
        base_url: current.baseUrl,
      }, profile);
      return true;
    }
  }

  const models = readModels();
  const filtered = models.filter((m) => m.id !== id);
  if (filtered.length === models.length) return false;
  writeModels(filtered);
  return true;
}

export async function updateModel(
  id: string,
  fields: Partial<Pick<SavedModel, "name" | "provider" | "model" | "baseUrl">>,
  profile?: string,
): Promise<boolean> {
  const current = (await listModels(profile)).find((m) => m.id === id);
  if (current?.userDefined && current.baseUrl) {
    await runMutation({
      op: "update",
      old_model: current.model,
      old_base_url: current.baseUrl,
      name: fields.name || current.name,
      provider: fields.provider || current.provider,
      model: fields.model || current.model,
      base_url: fields.baseUrl || current.baseUrl,
    }, profile);
    return true;
  }

  const models = readModels();
  const idx = models.findIndex((m) => m.id === id);
  if (idx === -1) return false;
  models[idx] = { ...models[idx], ...fields };
  writeModels(models);
  return true;
}
