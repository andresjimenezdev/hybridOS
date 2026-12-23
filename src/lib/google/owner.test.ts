import { afterEach, describe, expect, it, vi } from "vitest";
import { runOutboundSync } from "./export-bridge";
import { ownsSheet } from "./owner";

afterEach(() => vi.unstubAllEnvs());

describe("sheet ownership", () => {
  it("belongs only to the configured user", () => {
    vi.stubEnv("HYBRIDOS_USER_ID", "AAAA-1");
    expect(ownsSheet("aaaa-1")).toBe(true);
    expect(ownsSheet("bbbb-2")).toBe(false);
  });
  it("belongs to nobody when it is not configured", () => {
    vi.stubEnv("HYBRIDOS_USER_ID", "");
    expect(ownsSheet("aaaa-1")).toBe(false);
  });
  it("never exports another person's results", async () => {
    vi.stubEnv("HYBRIDOS_USER_ID", "aaaa-1");
    const from = vi.fn();
    const exporter = vi.fn();
    const result = await runOutboundSync({ from } as never, "bbbb-2", "strength_session", null, exporter);
    expect(result.ok).toBe(true);
    expect(exporter).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });
});
