import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = join(__dirname, "..");
const layoutSrc = readFileSync(
  join(ROOT, "src/renderer/src/screens/Layout/Layout.tsx"),
  "utf-8",
);

describe("Layout Team status affordances", () => {
  it("keeps Team as a first-class navigation entry", () => {
    expect(layoutSrc).toContain('view: "team"');
    expect(layoutSrc).toContain('labelKey: "navigation.team"');
    expect(layoutSrc).toContain("<Team");
  });

  it("shows a persistent Team status badge outside the Team page", () => {
    expect(layoutSrc).toContain("window.hermesAPI.getTeamStatus(activeProfile)");
    expect(layoutSrc).toContain("sidebar-team-badge");
    expect(layoutSrc).toContain("team-global-banner");
    expect(layoutSrc).toContain("Team mode active");
    expect(layoutSrc).toContain("Team API paused");
    expect(layoutSrc).toContain("Team unavailable");
  });
});
