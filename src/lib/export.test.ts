import { expect, it } from "vitest";
import { toCsv } from "./export";

it("writes a file that a Spanish spreadsheet opens as is", () => {
  expect(toCsv([["Peso", "Nota"], [82.5, 'dijo "bien"; seguir'], [null, "=1+1"], [true, "normal"]]))
    .toBe('\uFEFFPeso;Nota\r\n82,5;"dijo ""bien""; seguir"\r\n;\'=1+1\r\nsí;normal\r\n');
});
