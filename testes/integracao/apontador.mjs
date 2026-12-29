// Executar na raiz com @electric-sql/pglite e playwright-core instalados e Chromium disponível.
import { PGlite } from "@electric-sql/pglite";
import { chromium } from "playwright-core";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create schema auth;create schema pdi_performance_private;
create function pdi_performance_private.today_manaus() returns date language sql as $$select date '2026-12-18'$$;
create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create table auth.users as select auth.uid() id,'lucasperes@pdicde.com' email,now() email_confirmed_at;
create table profiles as select auth.uid() id,false is_master,'user' role;
create table pdi_pcp_daily as select date '2026-12-18' work_date,3 m2_saved,false is_deleted;
insert into pdi_pcp_daily values('2026-12-18',4,false),('2026-12-18',9,true);`);
await db.exec(
  fs.readFileSync("supabase/migrations/20261231090000_apontador.sql", "utf8"),
);
await db.exec(
  fs.readFileSync(
    "supabase/migrations/20261231100000_apontador_semana.sql",
    "utf8",
  ),
);
async function rpc({ action, payload = {}, anchor = null }) {
  return (
    await db.query("select public.pdi_apontador($1,$2,$3) j", [
      action,
      JSON.stringify(payload),
      anchor,
    ])
  ).rows[0].j;
}
const create = (n) =>
  rpc({
    action: "create",
    payload: { day: "2026-12-" + n, done: 600, loss: 10, expected: 800 },
  });
for (const n of [11, 12, 13, 14, 15, 16, 17, 19])
  await assert.rejects(create(n));
for (const n of ["09", 10]) await create(n);
await assert.rejects(create(10));
await assert.rejects(rpc({ action: "goal", payload: { goal: 850 } }));
const b = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  args: [],
});
try {
  const p = await b.newPage();
  p.setDefaultTimeout(2500);
  p.on("pageerror", console.error);
  p.on("console", (m) => console.log(m.text()));
  await p.exposeFunction("callDb", async (args) => ({ data: await rpc(args) }));
  await p.setContent("<main></main>");
  for (const path of [
    "modelo.css",
    "assets/cde-design-tokens.css",
    "assets/pdi-visual.css",
    "assets/botoes-cde.css",
    "assets/apontador.css",
  ])
    await p.addStyleTag({ path });
  await p.addScriptTag({ path: "assets/apontador.js" });
  const mount = () =>
    p.evaluate(() => {
      document.querySelector("main").replaceChildren();
      CDEApontador.mount({
        host: document.querySelector("main"),
        db: { rpc: (_, args) => callDb(args) },
        notify: console.log,
      });
    });
  await mount();
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  await click("Lançamento manual");
  assert.equal(await p.locator("[name=day]").getAttribute("max"), "2026-12-10");
  await p.fill("[name=day]", "2025-01-01");
  await p.fill("[name=done]", "300");
  await p.fill("[name=loss]", "4");
  await click("Salvar");
  await p.waitForSelector("text=300 m²");
  await click("Solicitar inclusão");
  assert.equal(await p.locator("[name=day]").getAttribute("min"), "2026-12-11");
  await click("Cancelar");
  await click("Lançar hoje");
  await p.fill("[name=done]", "640");
  await p.fill("[name=loss]", "5");
  await click("Salvar");
  await p.waitForSelector("text=80%");
  for (const width of [360, 768, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await p
    .locator("tr")
    .filter({ hasText: "18/12" })
    .getByRole("button")
    .click();
  await p.fill("[name=loss]", "7");
  await p.fill("[name=reason]", "Recontagem");
  await click("Enviar solicitação");
  await p.waitForSelector("text=Em análise");
  await db.exec("update auth.users set email='rodrigofreire@pdicde.com'");
  await mount();
  await click("Aprovar ajuste");
  await p.waitForSelector("text=Aprovado");
  await click("Editar meta");
  await p.fill("[name=goal]", "900");
  await click("Salvar");
  await p.waitForSelector("text=Meta diária · 900");
  const result = await rpc({ action: "read" });
  assert.equal(result.month, 27);
  assert.equal(result.days[4].goal, 800);
  assert.equal(result.days[4].saved, 7);
  await db.exec("update auth.users set email='lucasperes@pdicde.com'");
  const missing = {
    action: "missing",
    payload: { day: "2026-12-11", done: 500, loss: 8, reason: "Esquecimento" },
  };
  const pending = await rpc(missing);
  assert.equal(pending.month, 27);
  await assert.rejects(rpc(missing));
  await db.exec("update auth.users set email='rodrigofreire@pdicde.com'");
  const approved = await rpc({
    action: "approve",
    payload: { id: pending.queue[0].id },
  });
  assert.equal(approved.month, 35);
  console.log("OK");
} finally {
  await b.close();
}
