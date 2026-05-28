import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { vi } from "vitest";
import { I18nProvider } from "../../components/I18nProvider";
import Soul from "./Soul";

function installHermesAPI(api: Partial<Window["hermesAPI"]>): void {
  Object.defineProperty(window, "hermesAPI", {
    configurable: true,
    value: {
      getLocale: vi.fn().mockResolvedValue("en"),
      setLocale: vi.fn().mockResolvedValue("en"),
      readSoul: vi.fn().mockResolvedValue("legacy local"),
      writeSoul: vi.fn().mockResolvedValue(true),
      resetSoul: vi.fn().mockResolvedValue("reset local"),
      getSoulState: vi.fn(),
      writeLocalSoul: vi.fn(),
      recomputeSoul: vi.fn(),
      ...api,
    },
  });
}

describe("Soul screen team mode", () => {
  it("shows team parent, editable local, and effective soul in team mode", async () => {
    installHermesAPI({
      getSoulState: vi.fn().mockResolvedValue({
        mode: "team",
        team_parent_soul: { content: "team parent soul" },
        local_soul: { content: "local soul" },
        effective_soul: { content: "effective soul", merge_status: "ok" },
        merge: { status: "ok" },
      }),
    });

    render(
      <I18nProvider>
        <Soul profile="default" />
      </I18nProvider>,
    );

    expect(await screen.findByText("Team Parent Persona")).toBeInTheDocument();
    expect(screen.getByText("Local Persona")).toBeInTheDocument();
    expect(screen.getByText("Effective Persona")).toBeInTheDocument();
    expect(screen.getByDisplayValue("team parent soul")).toBeDisabled();
    expect(screen.getByDisplayValue("local soul")).not.toBeDisabled();
    expect(screen.getByDisplayValue("effective soul")).toBeDisabled();
  });

  it("saves local persona through the Bridge and refreshes merged state", async () => {
    const getSoulState = vi
      .fn()
      .mockResolvedValueOnce({
        mode: "team",
        team_parent_soul: { content: "team" },
        local_soul: { content: "local v1" },
        effective_soul: { content: "effective v1" },
        merge: { status: "ok" },
      })
      .mockResolvedValueOnce({
        mode: "team",
        team_parent_soul: { content: "team" },
        local_soul: { content: "local v2" },
        effective_soul: { content: "effective v2" },
        merge: { status: "ok" },
      });
    const writeLocalSoul = vi.fn().mockResolvedValue({ saved: true });
    installHermesAPI({ getSoulState, writeLocalSoul });

    render(
      <I18nProvider>
        <Soul profile="default" />
      </I18nProvider>,
    );

    const localEditor = await screen.findByDisplayValue("local v1");
    fireEvent.change(localEditor, { target: { value: "local v2" } });

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });

    await waitFor(() =>
      expect(writeLocalSoul).toHaveBeenCalledWith("local v2", "default"),
    );
    expect(getSoulState).toHaveBeenCalledTimes(2);
    expect(await screen.findByDisplayValue("effective v2")).toBeInTheDocument();
  });

  it("keeps a single local editor outside team mode", async () => {
    installHermesAPI({
      getSoulState: vi.fn().mockResolvedValue({
        mode: "local",
        local_soul: { content: "local only" },
        team_parent_soul: null,
        effective_soul: { content: "local only" },
        merge: { status: "local" },
      }),
    });

    render(
      <I18nProvider>
        <Soul profile="default" />
      </I18nProvider>,
    );

    expect(await screen.findByDisplayValue("local only")).toBeInTheDocument();
    expect(screen.queryByText("Team Parent Persona")).not.toBeInTheDocument();
    expect(screen.queryByText("Effective Persona")).not.toBeInTheDocument();
  });
});
