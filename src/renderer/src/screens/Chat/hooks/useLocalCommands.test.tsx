import { renderHook, act } from "@testing-library/react";
import { vi } from "vitest";
import { I18nProvider } from "../../../components/I18nProvider";
import { useLocalCommands } from "./useLocalCommands";

function installHermesAPI(api: Partial<Window["hermesAPI"]>): void {
  Object.defineProperty(window, "hermesAPI", {
    configurable: true,
    value: {
      getLocale: vi.fn().mockResolvedValue("en"),
      setLocale: vi.fn().mockResolvedValue("en"),
      readSoul: vi.fn().mockResolvedValue("legacy local"),
      getSoulState: vi.fn(),
      ...api,
    },
  });
}

function renderLocalCommands(addAgentMessage = vi.fn()) {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <I18nProvider>{children}</I18nProvider>
  );
  const hook = renderHook(
    () =>
      useLocalCommands({
        profile: "default",
        usage: null,
        setFastMode: vi.fn().mockResolvedValue(undefined),
        onClear: vi.fn(),
        addAgentMessage,
      }),
    { wrapper },
  );
  return hook;
}

describe("useLocalCommands persona command", () => {
  it("shows team parent, local, and effective persona when the Agent Bridge is in team mode", async () => {
    const addAgentMessage = vi.fn();
    installHermesAPI({
      getSoulState: vi.fn().mockResolvedValue({
        mode: "team",
        team_parent_soul: { content: "team parent persona" },
        local_soul: { content: "local persona" },
        effective_soul: { content: "effective persona", merge_status: "ok" },
        merge: { status: "ok" },
      }),
    });
    const { result } = renderLocalCommands(addAgentMessage);

    await act(async () => {
      await result.current.executeLocal("/persona");
    });

    expect(addAgentMessage).toHaveBeenCalledWith(
      expect.stringContaining("Team Parent Persona"),
    );
    const message = addAgentMessage.mock.calls[0][0] as string;
    expect(message).toContain("team parent persona");
    expect(message).toContain("local persona");
    expect(message).toContain("effective persona");
  });
});
