import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
test("Períodos independentes e comparação sem imputar zero a dados ausentes", async () => {
  const { window } = new JSDOM('<div id="host"></div>', {
    runScripts: "outside-only",
  });
  window.eval(readFileSync("assets/indicadores.js", "utf8"));
  const calls = [];
  const host = window.document.querySelector("#host");
  const item = {
    id: 1,
    title: "Recebimentos",
    sector: "A",
    goal: { target: 100, dir: "min", unit: "%", history: [{ value: 85 }] },
    previous: { target: 100, dir: "min", value: 75 },
  };
  window.CDEIndicators(
    host,
    {
      rpc: async (name, payload) => {
        calls.push(payload);
        return {
          data: { items: [item, { id: 2, title: "Sem meta", sector: "A" }] },
        };
      },
    },
    "2027-01-01",
  );
  const q = (s) => host.shadowRoot.querySelector(s);
  await new Promise(resolve=>setImmediate(resolve));
  for (const [cycle, start] of Object.entries({
    week: "2026-12-28",
    day: "2027-01-01",
    month: "2027-01-01",
    quarter: "2027-01-01",
    half: "2027-01-01",
  })) {
    q("#cycle").value = cycle;
    q("#cycle").onchange();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.at(-1).p_data.cycle, cycle);
    assert.equal(calls.at(-1).p_period, start);
  }
  q("#compare").click();
  assert.match(q("#panel").textContent, /85% de aderência média/);
  assert.match(q("#panel").textContent, /\+10 p\.p\./);
  assert.equal(q("#responsible"), null);
  window.close();
});
