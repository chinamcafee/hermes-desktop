import { useState } from "react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { vi } from "vitest";
import Team from "./Team";

function installHermesAPI(api: Partial<Window["hermesAPI"]>): void {
  Object.defineProperty(window, "hermesAPI", {
    configurable: true,
    value: {
      getTeamStatus: vi.fn().mockResolvedValue({ mode: "local" }),
      connectTeamCloud: vi.fn().mockResolvedValue({ ok: true }),
      loginTeamCloud: vi.fn().mockResolvedValue({ ok: true }),
      useTeamContext: vi.fn().mockResolvedValue({ ok: true }),
      disableTeamCloud: vi.fn().mockResolvedValue({ ok: true }),
      logoutTeamCloud: vi.fn().mockResolvedValue({ ok: true }),
      setTeamToken: vi.fn().mockResolvedValue({ ok: true }),
      getTeamBreaker: vi.fn().mockResolvedValue({ mode: "auto", state: "closed" }),
      setTeamBreaker: vi.fn().mockResolvedValue({ mode: "manual_open", state: "open" }),
      openExternal: vi.fn().mockResolvedValue(undefined),
      ...api,
    },
  });
}

describe("Team screen", () => {
  it("does not refetch status in a render loop when parent status callback rerenders", async () => {
    const getTeamStatus = vi.fn().mockResolvedValue({
      mode: "team",
      remote: "http://team.test:8780",
      remote_status: "ready",
      account_authenticated: true,
      context: {
        org_id: "hermes-labs",
        team_id: "hermes-labs",
        member_id: "hermes-labs:alice",
      },
      session: { role: "user" },
      breaker: { mode: "auto", state: "closed" },
    });
    installHermesAPI({ getTeamStatus });

    function Parent(): React.JSX.Element {
      const [, setCount] = useState(0);
      return (
        <Team
          profile="default"
          onStatusChange={() => setCount((value) => value + 1)}
        />
      );
    }

    render(<Parent />);

    expect(await screen.findByText("Team mode active")).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });

    expect(getTeamStatus).toHaveBeenCalledTimes(1);
  });

  it("shows prominent team mode status and dashboard link", async () => {
    installHermesAPI({
      getTeamStatus: vi.fn().mockResolvedValue({
        mode: "team",
        remote: "http://team.test:8780",
        remote_status: "ready",
        context: {
          org_id: "hermes-labs",
          team_id: "hermes-labs",
          project_id: "default",
          member_id: "hermes-labs:alice",
        },
        session: { role: "user" },
        breaker: { mode: "auto", state: "closed" },
      }),
    });

    render(<Team profile="default" />);

    expect(await screen.findByText("Team mode active")).toBeInTheDocument();
    expect(screen.getAllByText("hermes-labs:alice").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Open Dashboard/i })).toBeInTheDocument();
  });

  it("shows signed-in identity instead of the login form when authenticated", async () => {
    installHermesAPI({
      getTeamStatus: vi.fn().mockResolvedValue({
        mode: "team",
        remote: "http://team.test:8780",
        remote_status: "ready",
        account_authenticated: true,
        context: {
          org_id: "hermes-labs",
          team_id: "hermes-labs",
          project_id: "default",
          member_id: "hermes-labs:alice",
        },
        session: {
          email: "alice@example.test",
          member_id: "hermes-labs:alice",
          role: "admin",
        },
        breaker: { mode: "auto", state: "closed" },
      }),
    });

    render(<Team profile="default" />);

    expect(await screen.findByText("Signed in")).toBeInTheDocument();
    expect(screen.getAllByText("alice@example.test").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Login" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Logout" })).toBeEnabled();
  });

  it("treats a configured Team Cloud URL without member login as login required", async () => {
    installHermesAPI({
      getTeamStatus: vi.fn().mockResolvedValue({
        mode: "local",
        remote: "http://team.test:8780",
        remote_status: "ready",
        connection_configured: true,
        account_authenticated: false,
        login_required: true,
        context: null,
        session: null,
        breaker: { mode: "auto", state: "closed" },
      }),
    });

    render(<Team profile="default" />);

    expect(await screen.findByText("Team login required")).toBeInTheDocument();
    expect(screen.getByText(/Use a Team Cloud member account/)).toBeInTheDocument();
    expect(screen.queryByText("Team mode active")).not.toBeInTheDocument();
  });

  it("connects, logs in, selects context, and controls breaker through bridge APIs", async () => {
    const connectTeamCloud = vi.fn().mockResolvedValue({ ok: true });
    const loginTeamCloud = vi.fn().mockResolvedValue({ ok: true });
    const useTeamContext = vi.fn().mockResolvedValue({ ok: true });
    const setTeamBreaker = vi.fn().mockResolvedValue({ ok: true });
    const getTeamStatus = vi
      .fn()
      .mockResolvedValueOnce({ mode: "local" })
      .mockResolvedValueOnce({ mode: "local" })
      .mockResolvedValue({
        mode: "team",
        remote: "http://team.test:8780",
        context: {
          org_id: "hermes-labs",
          team_id: "hermes-labs",
          project_id: "default",
          member_id: "hermes-labs:alice",
        },
        session: { role: "user" },
        account_authenticated: true,
      });
    installHermesAPI({
      getTeamStatus,
      connectTeamCloud,
      loginTeamCloud,
      useTeamContext,
      setTeamBreaker,
    });

    render(<Team profile="default" />);

    fireEvent.change(await screen.findByLabelText("Team Cloud URL"), {
      target: { value: "http://team.test:8780" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    });
    expect(connectTeamCloud).toHaveBeenCalledWith("http://team.test:8780", "default");

    fireEvent.change(screen.getByLabelText("Organization"), {
      target: { value: "hermes-labs" },
    });
    fireEvent.change(screen.getByLabelText("User ID"), {
      target: { value: "alice" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: "default" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Login" }));
    });
    expect(loginTeamCloud).toHaveBeenCalledWith(
      {
        org: "hermes-labs",
        user: "alice",
        password: "secret",
        team: "",
        project: "default",
      },
      "default",
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Use Context" }));
    });
    expect(useTeamContext).toHaveBeenCalledWith(
      {
        org: "hermes-labs",
        team: "hermes-labs",
        project: "default",
        member: "hermes-labs:alice",
      },
      "default",
    );

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Pause API" }));
    });
    expect(setTeamBreaker).toHaveBeenCalledWith("open", "default");

    await waitFor(() => expect(screen.getByText(/Saved/)).toBeInTheDocument());
  });

  it("keeps breaker controls visible and removes the advanced token panel", async () => {
    installHermesAPI({
      getTeamStatus: vi.fn().mockResolvedValue({
        mode: "team",
        remote: "http://team.test:8780",
        remote_status: "ready",
        account_authenticated: true,
        context: {
          org_id: "hermes-labs",
          team_id: "hermes-labs",
          member_id: "hermes-labs:alice",
        },
        session: { role: "user" },
        breaker: { mode: "auto", state: "closed" },
      }),
    });

    render(<Team profile="default" />);

    const breaker = await screen.findByText("API Breaker");
    const panel = breaker.closest("section");
    expect(panel).not.toBeNull();
    expect(within(panel as HTMLElement).getByRole("button", { name: "Pause API" })).toBeEnabled();
    expect(within(panel as HTMLElement).getByRole("button", { name: "Resume API" })).toBeEnabled();
    expect(within(panel as HTMLElement).getByRole("button", { name: "Auto Recover" })).toBeEnabled();
    expect(screen.queryByText("Advanced Token")).not.toBeInTheDocument();
  });
});
