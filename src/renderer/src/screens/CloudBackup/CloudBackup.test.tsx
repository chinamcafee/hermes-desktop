import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import CloudBackup from "./CloudBackup";

function installHermesAPI(api: Partial<Window["hermesAPI"]>): void {
  Object.defineProperty(window, "hermesAPI", {
    configurable: true,
    value: {
      getCloudBackupStatus: vi.fn(),
      runCloudBackup: vi.fn(),
      scheduleCloudBackup: vi.fn(),
      ...api,
    },
  });
}

describe("CloudBackup screen", () => {
  it("loads separate memory and soul backup status cards", async () => {
    installHermesAPI({
      getCloudBackupStatus: vi.fn((resource: "memory" | "soul") =>
        Promise.resolve({
          enabled: true,
          endpoint: "http://minio.test:9000",
          bucket: "hermes-backups",
          resource,
          [`${resource}_schedule`]: resource === "memory" ? "daily" : "off",
          history: [
            {
              key: `${resource}/latest.json`,
              size: 128,
              last_modified: "2026-05-24T10:00:00Z",
            },
          ],
        }),
      ),
    });

    render(<CloudBackup profile="default" />);

    expect(await screen.findByText("Memory Backup")).toBeInTheDocument();
    expect(screen.getByText("Soul Backup")).toBeInTheDocument();
    expect(screen.getByText("memory/latest.json")).toBeInTheDocument();
    expect(screen.getByText("soul/latest.json")).toBeInTheDocument();
  });

  it("runs manual backup and schedule changes through Bridge APIs", async () => {
    const getCloudBackupStatus = vi.fn((resource: "memory" | "soul") =>
      Promise.resolve({
        enabled: true,
        resource,
        memory_schedule: "off",
        soul_schedule: "off",
        history: [],
      }),
    );
    const runCloudBackup = vi.fn().mockResolvedValue({ object_key: "k" });
    const scheduleCloudBackup = vi.fn().mockResolvedValue({ enabled: true });
    installHermesAPI({
      getCloudBackupStatus,
      runCloudBackup,
      scheduleCloudBackup,
    });

    render(<CloudBackup profile="default" />);

    const memoryCard = await screen.findByTestId("cloud-backup-memory");
    await act(async () => {
      fireEvent.click(
        memoryCard.querySelector(
          '[data-testid="cloud-backup-run"]',
        ) as HTMLButtonElement,
      );
    });

    expect(runCloudBackup).toHaveBeenCalledWith("memory", "default");

    await act(async () => {
      fireEvent.change(
        memoryCard.querySelector(
          '[data-testid="cloud-backup-cadence"]',
        ) as HTMLSelectElement,
        { target: { value: "daily" } },
      );
    });
    await act(async () => {
      fireEvent.click(
        memoryCard.querySelector(
          '[data-testid="cloud-backup-schedule"]',
        ) as HTMLButtonElement,
      );
    });

    expect(scheduleCloudBackup).toHaveBeenCalledWith(
      "memory",
      "daily",
      "default",
    );
  });
});
