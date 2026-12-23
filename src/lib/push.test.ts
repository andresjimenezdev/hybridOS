import { expect, it } from "vitest";
import { isPushEndpoint } from "./push";

it("only accepts the browsers' push services", () => {
  expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true);
  expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
  expect(isPushEndpoint("http://web.push.apple.com/abc")).toBe(false);
  expect(isPushEndpoint("https://push.apple.com.example.com/abc")).toBe(false);
  expect(isPushEndpoint("https://localhost/abc")).toBe(false);
  expect(isPushEndpoint("https://web.push.apple.com:8443/abc")).toBe(false);
  expect(isPushEndpoint(null)).toBe(false);
});
