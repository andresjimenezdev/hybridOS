import { describe, expect, it } from "vitest";
import { SaveQueue, type SendResult } from "./save-queue";

type Payload = { weight: number };

function deferredSender() {
  const calls: Array<{ payload: Payload; resolve: (result: SendResult) => void }> = [];
  const send = (payload: Payload) => new Promise<SendResult>((resolve) => { calls.push({ payload, resolve }); });
  return { calls, send };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("SaveQueue", () => {
  it("sends an edit made while the previous version was being saved", async () => {
    const { calls, send } = deferredSender();
    const queue = new SaveQueue<Payload>(send);
    queue.set("set:1", { weight: 60 });
    const result = queue.flush();
    await tick();
    queue.set("set:1", { weight: 62.5 });
    void queue.flush();
    await tick();
    expect(calls).toHaveLength(1);
    calls[0].resolve("ok");
    await tick();
    expect(calls.map((call) => call.payload.weight)).toEqual([60, 62.5]);
    expect(queue.size).toBe(1);
    calls[1].resolve("ok");
    expect((await result).status).toBe("saved");
    expect(queue.size).toBe(0);
  });

  it("reports invalid values without blocking the rest, and recovers once corrected", async () => {
    const queue = new SaveQueue<Payload>(async (payload) => payload.weight < 0 ? "invalid" : "ok");
    queue.set("set:1", { weight: -1 });
    queue.set("set:2", { weight: 50 });
    expect(await queue.flush()).toEqual({ status: "invalid", invalidKeys: ["set:1"] });
    expect(queue.size).toBe(1);
    queue.set("set:1", { weight: 40 });
    expect(await queue.flush()).toEqual({ status: "saved", invalidKeys: [] });
  });

  it("keeps the edit when the network fails and retries it on the next flush", async () => {
    let online = false;
    const queue = new SaveQueue<Payload>(async () => {
      if (!online) throw new Error("network");
      return "ok";
    });
    queue.set("set:1", { weight: 60 });
    expect((await queue.flush()).status).toBe("offline");
    expect(queue.size).toBe(1);
    online = true;
    expect((await queue.flush()).status).toBe("saved");
    expect(queue.size).toBe(0);
  });
});
