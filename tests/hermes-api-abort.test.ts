import { EventEmitter } from "events";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { responses, makeMockRequest } = vi.hoisted(() => {
  const responses: Array<
    EventEmitter & {
      statusCode: number;
      headers: Record<string, string>;
      setEncoding: (encoding: string) => void;
      resume: () => void;
    }
  > = [];

  function makeMockRequest(
    _url: string,
    _options: Record<string, unknown>,
    cb?: (res: (typeof responses)[number]) => void,
  ) {
    let body = "";
    const reqHandlers: Record<string, (err?: Error) => void> = {};
    return {
      write: (chunk: string) => {
        body += chunk;
      },
      end: () => {
        void body;
        const res = new EventEmitter() as (typeof responses)[number];
        res.statusCode = 200;
        res.headers = {};
        res.setEncoding = () => {};
        res.resume = () => {};
        responses.push(res);
        process.nextTick(() => cb?.(res));
      },
      on: (event: string, handler: (err?: Error) => void) => {
        reqHandlers[event] = handler;
      },
      destroy: () => {
        reqHandlers.error?.(new Error("aborted"));
      },
    };
  }

  return { responses, makeMockRequest };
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

vi.mock("../src/main/installer", () => ({
  HERMES_HOME: "/tmp/hermes-desktop-abort-test",
  HERMES_PYTHON: "/usr/bin/python3",
  HERMES_REPO: "/dev/null",
  hermesCliArgs: () => ["/dev/null"],
  getEnhancedPath: () => process.env.PATH || "",
}));

vi.mock("../src/main/config", () => ({
  getModelConfig: () => ({ model: "test-model", provider: "openrouter" }),
  readEnv: () => ({}),
  getConnectionConfig: () => ({
    mode: "remote" as const,
    remoteUrl: "http://test-api.example.com",
    apiKey: "test-key",
    ssh: {
      host: "",
      port: 22,
      username: "",
      keyPath: "",
      remotePort: 8642,
      localPort: 18642,
    },
  }),
}));

vi.mock("../src/main/ssh-tunnel", () => ({
  getSshTunnelUrl: () => null,
  isSshTunnelActive: () => false,
  isSshTunnelHealthy: () => Promise.resolve(false),
  startSshTunnel: () => Promise.resolve(),
}));

vi.mock("../src/main/utils", () => ({
  stripAnsi: (s: string) => s,
}));

vi.mock("../src/main/models", () => ({
  readModels: () => [],
}));

vi.mock("../src/main/process-options", () => ({
  HIDDEN_SUBPROCESS_OPTIONS: {},
}));

import {
  sendMessage,
  stopHealthPolling,
} from "../src/main/hermes";

describe("sendMessage API abort handling", () => {
  beforeEach(() => {
    responses.length = 0;
  });

  afterEach(() => {
    stopHealthPolling();
    responses.length = 0;
  });

  it("does not surface a response stream aborted error after caller aborts the request", async () => {
    const onDone = vi.fn();
    const onError = vi.fn();
    const handle = await sendMessage("hello", {
      onChunk: vi.fn(),
      onDone,
      onError,
    });
    await new Promise((resolve) => process.nextTick(resolve));

    handle.abort();
    responses[0].emit("error", new Error("aborted"));

    expect(onError).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
