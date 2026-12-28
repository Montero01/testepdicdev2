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
</style><header><label>Setor<select id=sector></select></label><label>Competência<input type=month id=month required></label><button id=refresh>Atualizar</button></header>
<p id=message role=status></p><div id=panel></div>
<dialog><h2></h2><form id=editor></form></dialog>`;
  const $ = (s) => root.querySelector(s),
    dialog = $("dialog"),
    editor = $("#editor"),
    month = $("#month"),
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
  month.value = today.slice(0, 7) < "2027-01" ? "2027-01" : today.slice(0, 7);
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
    if (busy || !month.value || month.reportValidity?.() === false) return false;
    busy = true;
    host.inert = true;
    editor.inert = true;
    $("#message").textContent = action === "read" ? "Carregando…" : "Salvando…";
    if (action === "read") panel.replaceChildren();
    try {
      const response = await db.rpc("cde_indicadores", {
        p_period: month.value + "-01",
        p_action: action,
        p_data: data,
      });
      if (!host.isConnected) return false;
      if (response.error) throw response.error;
      state = response.data;
      items = state.items || [];
      rows = items.map((x) => [x.sector, x.title, x.definition, x.frequency]);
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
    draw();
  };
  month.onchange = () => {
    if (month.value) sync();
    else panel.replaceChildren();
  };
  $("#refresh").onclick = () => sync();
  function draw() {
    if (!items.length) {
      panel.replaceChildren();
      return;
    }
    const ids = items.flatMap((x, i) =>
      x.sector === sectors[sector] ? [i] : [],
    );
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
 <div class="${a === 100 ? "ok" : ""}"><small>Aderência</small><strong>${a == null ? "—" : fmt(Math.floor(a * 100) / 100) + "%"}</strong><progress max=100 value="${a ?? 0}"></progress></div>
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
  const period = () => month.value.split("-").reverse().join("/");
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
      `<p>${period()} · Meta ${g.dir === "min" ? "≥" : "≤"} ${fmt(g.target)} ${esc(g.unit)}</p><label>Resultado atualizado do mês<input name=value type=number min=0 step=0.000001 required></label><output>Aderência —</output>`,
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
          ? fmt(Math.floor(score(g, +e.target.value) * 100) / 100) + "%"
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
            `<li>${fmt(h.value)} ${esc(g.unit)} · Meta ${h.dir === "min" ? "≥" : "≤"} ${fmt(h.target)} · ${fmt(Math.floor(score(h, h.value) * 100) / 100)}%<br><small>${esc(h.by)} · ${esc(h.date)}</small></li>`,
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
      if(dialog.open) dialog.close();
      host.remove();
    },
  };
};
