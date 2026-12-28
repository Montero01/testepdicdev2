window.CDEIndicators = function (host, db, today) {
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>*{box-sizing:border-box}
small,label,p{color:var(--muted)}small,label{font-size:13px}
button,select,input,textarea{font:inherit;border-radius:9px;padding:10px 13px;max-width:100%;min-width:0;background:var(--surface);color:inherit;border:1px solid var(--line)}
button,select,summary{cursor:pointer}button{background:var(--cde-tool-bg);color:var(--cde-tool-text);border:none;font-weight:600;font-size:14px}
button:hover{background:var(--cde-tool-hover)}button.primary{color:white;background:var(--cde-action-bg)}button.primary:hover{background:var(--cde-action-hover)}
h1,h2,h3,p{margin:0}h1{font-size:28px;letter-spacing:-.8px}h2{font-size:21px}h3{font-size:16px}
.push{margin-left:auto}header{margin-bottom:25px}label{display:grid;gap:5px}input,textarea,select{color:var(--text);font-size:15px}
section,article,details{background:var(--surface);border:1px solid var(--line);box-shadow:var(--cde-panel-shadow);border-radius:14px;margin:12px 0;padding:18px}
article{display:grid;grid-template-columns:minmax(180px,2fr) repeat(3,minmax(100px,1fr));align-items:center;gap:16px;overflow-wrap:anywhere}
article small{display:block;margin:4px 0}strong{font-size:19px;font-variant-numeric:tabular-nums}progress{display:block;width:100%;height:8px;accent-color:var(--purple)}.ok{color:#26704e}.ok progress{accent-color:#26704e}
.actions{grid-column:1/-1;border-top:1px solid var(--line);padding-top:12px;gap:7px}
summary{font-weight:650}summary:before{content:'▸';color:var(--purple)}details[open] summary:before{content:'▾'}
form{display:grid;gap:14px;margin-top:16px}textarea{width:100%;resize:vertical}
dialog{width:min(94%,520px);border:none;border-radius:16px;padding:24px;color:inherit}dialog::backdrop{background:#14294388}
.check{display:flex;align-items:center;color:var(--text)}input[type=checkbox]{accent-color:var(--purple);width:18px;height:18px}
.badge{background:var(--purple-tint);color:var(--purple);padding:5px 10px;border-radius:7px;font-size:13px}li{margin:8px 0}footer{color:var(--muted);font-size:13px;margin-top:20px}
@media(max-width:820px){article{grid-template-columns:repeat(3,1fr);gap:10px;padding:14px}article div:first-child{grid-column:1/-1}strong{font-size:16px}header .push{margin:0}header div{width:100%}h1{font-size:24px}section{padding:14px}.actions .push{margin:0}label{max-width:100%}}

.row,summary,.actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap}label{max-width:100%}header{display:flex;align-items:end;gap:12px;flex-wrap:wrap;margin:16px 0}
#message{color:var(--danger)}dialog{background:var(--surface)}.row b{overflow-wrap:anywhere}
</style><header><label>Setor<select id=sector></select></label><label>Frequência<select id=cycle></select></label><label>Data de referência<input type=date id=reference required min=1900-01-01 max=9998-12-31></label><button id=refresh>Atualizar</button></header>
<div class=row><button id=prev aria-label="Período anterior">‹</button><b id=range></b><button id=next aria-label="Próximo período">›</button></div>
<div class=row style="margin:16px 0"><button class=primary id=goals>Metas</button><button id=compare>Comparar indicadores</button></div><p id=message role=status></p><div id=panel></div>
<dialog><h2></h2><form id=editor></form></dialog>`;
  const $ = (s) => root.querySelector(s),
    dialog = $("dialog"),
    editor = $("#editor"),
    select = $("#sector"),
    panel = $("#panel");
  let state = {},
    items = [],
    rows = [],
    sectors = [],
    sector = 0,
    people = [],
    agents = [],
    links = [],
    writers = [],
    busy = false;
  const reference = $("#reference"),
    cycle = $("#cycle"),
    range = $("#range");
  const labels = {
    day: "Diária",
    week: "Semanal",
    month: "Mensal",
    quarter: "Trimestral",
    half: "Semestral",
  };
  cycle.innerHTML = Object.entries(labels)
    .map(([id, label]) => `<option value="${id}">${label}</option>`)
    .join("");
  cycle.value = "month";
  reference.value = today;
  let comparing = false,
    all = false,
    responsible = "",
    chosen = new Set(),
    loaded = false;
  function span(offset = 0) {
    const d = new Date(reference.value + "T00:00:00Z");
    const stride = { month: 1, quarter: 3, half: 6 }[cycle.value];
    const days = cycle.value === "week" ? 7 : 1;
    if (stride)
      d.setUTCMonth(
        Math.floor(d.getUTCMonth() / stride) * stride + offset * stride,
        1,
      );
    else
      d.setUTCDate(
        d.getUTCDate() +
          offset * days -
          (days === 7 ? (d.getUTCDay() + 6) % 7 : 0),
      );
    const start = d.toISOString().slice(0, 10);
    if (stride) d.setUTCMonth(d.getUTCMonth() + stride, 0);
    else d.setUTCDate(d.getUTCDate() + days - 1);
    const end = d.toISOString().slice(0, 10);
    const br = (x) => x.split("-").reverse().join("/");
    return {
      start,
      label: start === end ? br(start) : br(start) + " a " + br(end),
    };
  }
  const period = () => labels[cycle.value] + " · " + span().label;
  function reload() {
    loaded = false;
    panel.replaceChildren();
    range.textContent = "";
    if (reference.value && reference.reportValidity?.() !== false) sync();
  }
  reference.onchange = cycle.onchange = reload;
  for (const offset of [-1, 1])
    $(offset === 1 ? "#next" : "#prev").onclick = () => {
      if (!reference.value) return;
      reference.value = span(offset).start;
      reload();
    };
  function switchView(value) {
    comparing = value;
    $("#compare").className = value ? "primary" : "";
    $("#goals").className = value ? "" : "primary";
    draw();
  }
  $("#compare").onclick = () => switchView(true);
  $("#goals").onclick = () => switchView(false);
  const pct = (x) => (x == null ? "—" : fmt(Math.round(x * 100) / 100) + "%");
  function compare(ids) {
    const pool = all ? items.map((_, i) => i) : ids;
    const matches = pool.filter(
      (i) =>
        !responsible || items[i].agents?.some((a) => a.agent === responsible),
    );
    const view = matches
      .filter((i) => !chosen.size || chosen.has(items[i].id))
      .map((i) => {
        const g = get(i),
          x = g.history.at(-1)?.value,
          prev = items[i].previous;
        const current = score(g, x),
          before = prev ? score(prev, prev.value) : null;
        return {
          i,
          g,
          x,
          current,
          before,
          delta:
            current == null || before == null
              ? null
              : Math.round((current - before) * 100) / 100,
        };
      })
      .sort((a, b) => (b.current ?? -1) - (a.current ?? -1));
    const measured = view.filter((r) => r.current != null);
    const avg = measured.length
      ? measured.reduce((s, r) => s + r.current, 0) / measured.length
      : null;
    panel.innerHTML = `<section><div class=row><h2>Comparar indicadores</h2><label class=check><input type=checkbox id=all ${all ? "checked" : ""}>Todos os setores disponíveis</label>
 ${admin() ? `<label>Responsável atual<select id=responsible><option value="">Todos</option>${agents.map((a, i) => `<option value="${esc(a.id)}" ${responsible === a.id ? "selected" : ""}>${esc(people[i])}</option>`).join("")}</select></label>` : ""}</div>
 <p>Período anterior · ${span(-1).label}</p><small>Resultados compartilhados pertencem ao indicador. A média dá o mesmo peso a cada indicador com resultado.</small>
 <details><summary>Escolher indicadores · ${view.length} em exibição</summary><button id=clear>Mostrar todos</button>${matches.map((i) => `<label class=check><input type=checkbox data-pick="${items[i].id}" ${chosen.has(items[i].id) ? "checked" : ""}>${esc(items[i].sector)} · ${esc(items[i].title)}</label>`).join("")}</details>
 <div class=row><strong>${pct(avg)} de aderência média</strong><span class=badge>${measured.length} de ${view.length} com resultado</span><span>${measured.filter((r) => r.current === 100).length} na meta</span></div></section>
 ${
   view
     .map(
       ({
         i,
         g,
         x,
         current,
         before,
         delta,
       }) => `<article><div><small>${esc(items[i].sector)}</small><h3>${esc(items[i].title)}</h3><small>${g.target == null ? "Sem meta" : (x == null ? "Sem lançamento" : fmt(x)) + " / meta " + (g.dir === "min" ? "≥ " : "≤ ") + fmt(g.target) + " " + esc(g.unit)}</small></div>
 <div><small>Atual</small><strong>${pct(current)}</strong>${current == null ? "" : `<progress max=100 value="${current}"></progress>`}</div>
 <div><small>Anterior</small><strong>${pct(before)}</strong>${before == null ? "" : `<progress max=100 value="${before}"></progress>`}</div>
 <div><small>Variação</small><strong class="${delta > 0 ? "ok" : ""}">${delta == null ? "—" : (delta > 0 ? "+" : "") + fmt(delta) + " p.p."}</strong></div></article>`,
     )
     .join("") || "<p>Nenhum indicador para os filtros selecionados.</p>"
 }`;
    $("#all").onchange = (e) => {
      all = e.target.checked;
      chosen.clear();
      draw();
    };
    if (admin())
      $("#responsible").onchange = (e) => {
        responsible = e.target.value;
        chosen.clear();
        draw();
      };
    $("#clear").onclick = () => {
      chosen.clear();
      draw();
    };
    root.querySelectorAll("[data-pick]").forEach(
      (input) =>
        (input.onchange = () => {
          const top = window.scrollY;
          if (input.checked) chosen.add(+input.dataset.pick);
          else chosen.delete(+input.dataset.pick);
          draw();
          $("details").open = true;
          window.scrollTo(0, top);
        }),
    );
  }
  const admin = () => state.manager,
    canWrite = (i) => items[i].writable,
    get = (i) => items[i].goal ?? { history: [], unit: "%", dir: "min" };
  const esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  const fmt = (n) => n.toLocaleString("pt-BR", { maximumFractionDigits: 6 });
  const options = (a, v) =>
    a
      .map(
        (n, i) =>
          `<option value="${i}" ${i === v ? "selected" : ""}>${esc(n)}</option>`,
      )
      .join("");
  function score(g, x) {
    if (x == null || g.target == null) return null;
    if (g.dir === "max") return x <= g.target ? 100 : (100 * g.target) / x;
    return Math.min(100, (100 * x) / g.target);
  }

  async function sync(action = "read", data = {}) {
    if (busy || !reference.value || reference.reportValidity?.() === false)
      return false;
    busy = true;
    host.inert = true;
    editor.inert = true;
    $("#message").textContent = action === "read" ? "Carregando…" : "Salvando…";
    if (action === "read") panel.replaceChildren();
    try {
      const response = await db.rpc("cde_indicadores", {
        p_period: span().start,
        p_action: action,
        p_data: { ...data, cycle: cycle.value },
      });
      if (!host.isConnected) return false;
      if (response.error) throw response.error;
      state = response.data;
      loaded = true;
      range.textContent = period();
      items = state.items || [];
      rows = items.map((x) => [
        x.sector,
        x.title,
        x.definition,
        labels[cycle.value],
      ]);
      const previous = sectors[sector];
      sectors = [...new Set(items.map((x) => x.sector))];
      sector = Math.max(0, sectors.indexOf(previous || state.home));
      select.innerHTML = options(sectors, sector);
      agents = state.people || [];
      people = agents.map((x) =>
        [x.name, x.department].filter(Boolean).join(" · "),
      );
      links = items.map((x) =>
        (x.agents || []).map((a) => agents.findIndex((p) => p.id === a.agent)),
      );
      writers = items.map((x) =>
        (x.agents || [])
          .filter((a) => a.can_write)
          .map((a) => agents.findIndex((p) => p.id === a.agent)),
      );
      $("#message").textContent = items.length
        ? ""
        : "Nenhum indicador vinculado ao seu perfil.";
      draw();
      return true;
    } catch (e) {
      $("#message").textContent =
        e.code === "PGRST202"
          ? "Indicadores aguardando instalação da migração no Supabase."
          : "Falha ao carregar ou salvar. Atualize e tente novamente.";
      if (dialog.open) alert(e.message || $("#message").textContent);
      return false;
    } finally {
      busy = false;
      host.inert = false;
      editor.inert = false;
    }
  }
  select.onchange = () => {
    sector = +select.value;
    all = false;
    chosen.clear();
    draw();
  };
  $("#refresh").onclick = () => sync();
  function draw() {
    if (!loaded || !items.length) {
      panel.replaceChildren();
      return;
    }
    const ids = items.flatMap((x, i) =>
      x.sector === sectors[sector] ? [i] : [],
    );
    if (comparing) return compare(ids);
    $("#panel").innerHTML =
      `<section class=row><div><h2>${esc(sectors[sector])}</h2><small>${ids.filter((i) => get(i).target != null).length} de ${ids.length} com meta definida · ${ids.filter((i) => get(i).history.length).length} com resultado</small></div><span class=badge>${admin() ? "Gestão" : sectors.indexOf(state.home) === sector ? "Meu setor" : "Meus vínculos"}</span>${admin() ? '<button class=push data-action="team" data-index="">Agentes do setor</button>' : ""}</section>
 <details><summary>Regras dos indicadores <small class=push>Conceitos e cálculo</small></summary>
 <p>Mínimo usa realizado ÷ meta. Máximo usa meta ÷ realizado. Ao atingir ou superar o objetivo, a aderência fica em 100%. Para limite zero, qualquer valor positivo resulta em 0%. Sem lançamento, o percentual fica em aberto.</p>
 <form id=rules>${ids.map((i) => `<label>${esc(rows[i][1])} · ${esc(rows[i][3])}<textarea name="r${i}" required ${admin() ? "" : "readonly"}>${esc(rows[i][2])}</textarea></label>`).join("")}${admin() ? "<button class=primary>Salvar regras do setor</button>" : ""}</form></details>
 ${ids.map(card).join("")}`;

    $("#rules").onsubmit = (e) => {
      e.preventDefault();
      if (!admin()) return;
      const f = new FormData(e.target);
      const rules = ids.map((i) => ({
        id: items[i].id,
        definition: f.get("r" + i).trim(),
      }));
      if (rules.some((x) => !x.definition))
        return alert("Preencha cada definição.");
      sync("rules", { rules });
    };
  }
  function card(i) {
    const g = get(i),
      x = g.history.at(-1)?.value,
      a = score(g, x),
      unit = " " + esc(g.unit);
    return `<article><div><h3>${esc(rows[i][1])}</h3><small>${esc(rows[i][3])}</small><small>Responsáveis · ${(items[i].agents || []).map((a) => esc(a.name)).join(", ") || "A definir"}</small></div>
 <div><small>Meta</small><strong>${g.target == null ? "—" : (g.dir === "min" ? "≥ " : "≤ ") + fmt(g.target) + unit}</strong></div>
 <div><small>Realizado</small><strong>${x == null ? "—" : fmt(x) + unit}</strong></div>
 <div class="${a === 100 ? "ok" : ""}"><small>Aderência</small><strong>${a == null ? "—" : fmt(Math.round(a * 100) / 100) + "%"}</strong><progress max=100 value="${a ?? 0}"></progress></div>
 ${
   canWrite(i) || g.history.length
     ? `<div class=actions>${admin() ? `<button data-action="permissions" data-index="${i}">Vínculos e acessos</button><button data-action="targetForm" data-index="${i}">${g.target == null ? "Definir" : "Editar"} meta</button>` : ""}
 ${g.history.length ? `<button data-action="logView" data-index="${i}">Histórico (${g.history.length})</button>` : ""}
 ${canWrite(i) && g.target != null ? `<button class="primary push" data-action="entry" data-index="${i}">Lançar resultado</button>` : canWrite(i) && !admin() ? "<small>Aguardando meta</small>" : ""}</div>`
     : ""
 }</article>`;
  }
  function modal(title, html, save) {
    $("dialog h2").textContent = title;
    editor.innerHTML =
      html +
      `<div class=actions><button type=button data-action="close" data-index="">${save ? "Cancelar" : "Fechar"}</button>${save ? '<button class="primary push">Salvar</button>' : ""}</div>`;

    editor.onsubmit = async (e) => {
      e.preventDefault();
      if (!save || (await save(new FormData(editor)))) dialog.close();
    };
    dialog.showModal();
  }
  function team() {
    if (!admin()) return;
    modal(
      "Agentes · " + sectors[sector],
      `<p>${
        agents
          .filter((x) => x.sector === sectors[sector])
          .map((x) => esc(x.name))
          .join(", ") || "Sem agentes"
      }</p>
 <label>Conta do PDI<select required name=who><option value="">Selecione</option>${options(
   agents.map((x, i) => people[i] + " / " + (x.sector || "Sem vínculo")),
   -1,
 )}</select></label>
 <label>Setor principal<select name=dest>${options(sectors, sector)}<option value="-1">Retirar do setor</option></select></label>
 <small>A mudança mantém os vínculos individuais.</small>`,
      (f) =>
        sync("team", {
          agent: agents[+f.get("who")].id,
          sector: sectors[+f.get("dest")] ?? null,
        }),
    );
  }
  function permissions(i) {
    if (!admin()) return;
    modal(
      rows[i][1],
      `<p>A Diretoria, a Gerência e Gabriel já podem lançar. Autorizar lançamento também vincula o agente a este indicador em todos os meses.</p>` +
        people
          .map(
            (n, p) =>
              `<div class=row><b>${esc(n)}</b><label class=check><input type=checkbox name=link value=${p} ${links[i].includes(p) ? "checked" : ""}>Responsável</label><label class=check><input type=checkbox name=write value=${p} ${writers[i].includes(p) ? "checked" : ""}>Pode lançar</label></div>`,
          )
          .join(""),
      (f) => {
        const write = f.getAll("write"),
          selected = new Set([...write, ...f.getAll("link")]);
        return sync("links", {
          id: items[i].id,
          agents: [...selected].map((p) => ({
            agent: agents[p].id,
            can_write: write.includes(p),
          })),
        });
      },
    );
  }

  function targetForm(i) {
    if (!admin()) return;
    const g = get(i);
    modal(
      rows[i][1],
      `<p>${period()}</p><label>Objetivo<select name=dir><option value=min>Mínimo · quanto maior, melhor</option><option value=max ${g.dir === "max" ? "selected" : ""}>Máximo · quanto menor, melhor</option></select></label>
 <label>Meta<input name=target type=number step=0.000001 min=0 required value="${g.target ?? ""}"></label><label>Unidade<input name=unit required maxlength=15 value="${esc(g.unit)}" ${g.history.length ? "readonly" : ""}></label><small>Editar a meta recalcula a aderência atual. O histórico mantém a meta usada em cada lançamento.</small>`,
      (f) => {
        const target = +f.get("target"),
          dir = f.get("dir"),
          unit = f.get("unit").trim();
        if (!unit || (!target && dir === "min")) {
          alert("Informe a unidade e use uma meta mínima maior que zero.");
          return false;
        }

        return sync("goal", { id: items[i].id, target, dir, unit });
      },
    );
  }
  function entry(i) {
    const g = get(i);
    if (!canWrite(i) || g.target == null) return;
    modal(
      rows[i][1],
      `<p>${period()} · Meta ${g.dir === "min" ? "≥" : "≤"} ${fmt(g.target)} ${esc(g.unit)}</p><label>Resultado atualizado do período<input name=value type=number min=0 step=0.000001 required></label><output>Aderência —</output>`,
      (f) => {
        return sync("entry", {
          id: items[i].id,
          target: g.target,
          dir: g.dir,
          unit: g.unit,
          value: +f.get("value"),
        });
      },
    );
    editor.elements.value.oninput = (e) =>
      (editor.querySelector("output").textContent =
        "Aderência " +
        (e.target.value && e.target.validity.valid
          ? fmt(Math.round(score(g, +e.target.value) * 100) / 100) + "%"
          : "—"));
  }
  function logView(i) {
    if (!items[i]) return;
    const g = get(i);
    modal(
      "Histórico · " + rows[i][1],
      `<p>${period()}</p><ol>${g.history
        .slice()
        .reverse()
        .map(
          (h) =>
            `<li>${fmt(h.value)} ${esc(g.unit)} · Meta ${h.dir === "min" ? "≥" : "≤"} ${fmt(h.target)} · ${fmt(Math.round(score(h, h.value) * 100) / 100)}%<br><small>${esc(h.by)} · ${esc(h.date)}</small></li>`,
        )
        .join("")}</ol>`,
    );
  }
  const actions = {
    team,
    permissions,
    targetForm,
    entry,
    logView,
    close: () => dialog.close(),
  };
  root.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (btn) actions[btn.dataset.action](+btn.dataset.index);
  });
  sync();
  return {
    destroy() {
      if (dialog.open) dialog.close();
      host.remove();
    },
  };
};
