import { expect, it } from "vitest";
import { invitePath } from "./invite";

it("only builds a path from a well-formed invitation", () => {
  expect(invitePath("0123456789abcdef0123456789abcdef")).toBe("/invitacion/0123456789abcdef0123456789abcdef");
  for (const value of [undefined, "", "//evil.example", "../ajustes", "0123"]) expect(invitePath(value)).toBeNull();
});
