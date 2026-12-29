(() => {
  const fmt = (n) =>
      Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 3 }),
    area = (n) => fmt(n) + " m²",
    date = (d) => d.slice(5).split("-").reverse().join("/"),
    shift = (d, n) =>
      new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
  const labels = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  function charts(days) {
    const rows = days.filter((d) => d.goal),
      sum = rows.reduce((s, d) => s + d.loss, 0),
      peak = Math.max(0, ...rows.map((d) => d.loss));
    function plot(line) {
      const values = days.map((d) =>
        !d.goal ? null : line ? (100 * d.done) / d.goal : d.loss,
      );
      const max = Math.max(line ? 100 : 1, ...values),
        y = (v) => 146 - (111 * v) / max;
      return `<article><h3>${line ? "Produtividade (%)" : "Perda diária (m²)"}</h3><svg viewBox="0 0 420 190" role="img" aria-label="${line ? "Produtividade" : "Perdas"} por dia da semana">
${[0, 0.5, 1].map((f) => `<path d="M0 ${y(max * f)}H420" stroke="currentColor" opacity=".13"/>`).join("")}
${line ? `<path d="M0 ${y(100)}H420" stroke="#549b96" stroke-dasharray="5 4"/>` : ""}
${values
  .map((v, i) => {
    const x = 30 + 60 * i,
      b = y(v);
    return `<g transform="translate(${x} 0)">${v === null ? "" : line ? `${i && values[i - 1] != null ? `<path d="M-60 ${y(values[i - 1])}L0 ${b}" stroke="#378b94" stroke-width="3"/>` : ""}<circle cy="${b}" r="5" fill="#378b94"/>` : `<rect x="-16" y="${b}" width="32" height="${146 - b}" rx="3" fill="${peak && v === peak ? "#bd683c" : "#547b9e"}"/>`}<text y="${b - 10}">${v === null ? "–" : fmt(+v.toFixed(2))}</text><text y="170">${labels[i]}</text></g>`;
  })
  .join(
    "",
  )}</svg><small>${line ? "Linha tracejada indica a meta de 100%." : "Maior perda em destaque. Traço indica dia sem lançamento."}</small></article>`;
    }
    return `<div class="apStats">${[
      ["Perda semanal", rows.length ? area(sum) : "—"],
      ["Perda mensal", area(days.month)],
      [
        "Maior perda",
        peak
          ? days
              .flatMap((d, i) =>
                d.loss === peak ? [labels[i] + " " + date(d.day)] : [],
              )
              .join(", ") +
            " · " +
            area(peak)
          : "—",
      ],
    ]
      .map(([k, v]) => `<article>${k}<strong>${v}</strong></article>`)
      .join("")}</div><div class="apPlots">${plot(false)}${plot(true)}</div>`;
  }
  window.CDEApontador = {
    mount({ db, host, notify }) {
      const root = document.createElement("section");
      root.className = "apPanel";
      host.append(root);
      let busy = false,
        anchor = null,
        data;
      async function run(action = "read", payload = {}) {
        if (busy) return;
        busy = true;
        try {
          const { data: r, error } = await db.rpc("pdi_apontador", {
            action,
            payload,
            anchor,
          });
          if (!root.isConnected) return;
          if (error) throw error;
          data = r;
          anchor = r.anchor;
          render();
          if (action !== "read") notify("Alterações salvas.");
        } catch (e) {
          notify(e.message, true);
          if (!data)
            root.innerHTML =
              '<button data-act="read">Tentar novamente</button>';
          anchor = data?.anchor || null;
        } finally {
          busy = false;
        }
      }
      const button = (a, t, d = "") =>
        `<button type="button" data-act="${a}" data-day="${d}">${t}</button>`;
      function render() {
        const { today, days, goal, role } = data,
          op = role === "operator",
          mg = role === "manager";
        days.month = data.month;
        root.innerHTML = `<header><div><small>DESEMPENHO / PRODUÇÃO</small><h1>Apontador</h1>Meta diária · ${area(goal)}</div><div>${op ? button("missing", "Solicitar inclusão") + button("manual", "Lançamento manual") + button("today", "Lançar hoje", today) : mg ? button("goal", "Editar meta") : ""}</div></header>
<section id="apForm"></section>
<header><div>${button("prev", "← Semana")} ${date(days[0].day)} a ${date(days[6].day)} ${days[6].day < today ? button("next", "Semana →") : ""}</div><label>Mês de referência <input type="month" value="${anchor.slice(0, 7)}" max="${today.slice(0, 7)}"></label>${button("current", "Hoje")}</header>
${charts(days)}
<article><h3>Fechamentos da semana</h3><div style="overflow:auto"><table><thead><tr>${["Dia", "Realizado", "Meta", "Produtividade", "Perda", "Salvo do dia · PCP", "Ajuste"].map((h) => "<th>" + h + "</th>").join("")}</tr></thead><tbody>${days.map((d, i) => `<tr><td>${labels[i]} ${date(d.day)}</td>${(d.goal ? [area(d.done), area(d.goal), fmt((d.done * 100) / d.goal) + "%", area(d.loss)] : ["—", "—", "—", "—"]).map((v) => "<td>" + v + "</td>").join("")}<td>${d.day > today ? "—" : area(d.saved)}</td><td>${d.pending ? "Em análise" : op && !d.goal && d.day < today && d.day >= shift(today, -7) ? button("missing", "Solicitar inclusão", d.day) : d.goal && op ? button("request", "Solicitar ajuste", d.day) : d.status || "—"}</td></tr>`).join("")}</tbody></table></div><small>Aproveitamento · cálculo suspenso</small></article>
<section id="apQueue"></section>`;
        for (const q of data.queue) {
          const item = document.createElement("article");
          item.textContent =
            q.day.split("-").reverse().join("/") +
            " · Realizado " +
            (q.original_done == null
              ? "Sem lançamento"
              : area(q.original_done)) +
            " → " +
            area(q.done) +
            " · Perda " +
            (q.original_loss == null ? "—" : area(q.original_loss)) +
            " → " +
            area(q.loss) +
            " · " +
            q.reason +
            " ";
          if (mg)
            item.insertAdjacentHTML(
              "beforeend",
              button("reject", "Recusar", q.id) +
                button("approve", "Aprovar ajuste", q.id),
            );
          root.querySelector("#apQueue").append(item);
        }
      }
      function form(a, day) {
        const d = data.days.find((x) => x.day === day),
          goal = a === "goal",
          missing = a === "missing",
          req = missing || a === "request",
          manual = a === "manual";
        const input = (name, label, value = "") =>
          `<label>${label} (m²)<input required type="number" min="${goal ? 0.001 : 0}" max="999999999" step=".001" name="${name}" value="${value}"></label>`;
        const box = root.querySelector("#apForm");
        box.innerHTML = `<article><h3>${goal ? "Meta para novos registros" : missing ? "Solicitar inclusão ao supervisor" : req ? "Solicitar ajuste · " + date(day) : manual ? "Lançamento manual" : "Fechamento · " + date(day)}</h3><form>${manual ? `<label>Data<input required type="date" name="day" max="${shift(data.today, -8)}"></label>` : missing ? `<label>Data<input required type="date" name="day" value="${day}" min="${shift(data.today, -7)}" max="${shift(data.today, -1)}"></label>` : `<input type="hidden" name="day" value="${day}">`}
${goal ? input("goal", "Meta", data.goal) : input("done", "Realizado do dia", d?.done ?? "") + input("loss", "Perda", d?.loss ?? "") + "<output></output>"}
${req ? '<label>Motivo<input required maxlength="500" name="reason"></label>' : ""}
${button("cancel", "Cancelar")}<button>${req ? "Enviar solicitação" : "Salvar"}</button></form><small>${manual ? "Para os sete dias anteriores, use Solicitar inclusão. Última data liberada para lançamento manual: " + shift(data.today, -8).split("-").reverse().join("/") + "" : ""}${goal ? "Os registros existentes mantêm a meta original." : ""}</small></article>`;
        const f = box.querySelector("form");
        if (!goal) {
          f.oninput = () => {
            const g = d?.goal || data.goal;
            f.querySelector("output").textContent =
              "Meta " +
              area(g) +
              " · Produtividade " +
              fmt((100 * f.elements.done.value) / g) +
              "%";
          };
          f.oninput();
        }
        f.onsubmit = (e) => {
          e.preventDefault();
          run(goal || req ? a : "create", {
            expected: data.goal,
            ...Object.fromEntries(new FormData(f)),
          });
        };
        box.scrollIntoView({ block: "nearest" });
      }
      root.onchange = (e) => {
        if (e.target.type === "month" && e.target.value) {
          anchor = e.target.value + "-01";
          run();
        }
      };
      root.onclick = (e) => {
        const { act: a, day } = e.target.dataset;
        if (!a || busy) return;
        if (a === "cancel")
          return root.querySelector("#apForm").replaceChildren();
        if (["missing", "today", "manual", "goal", "request"].includes(a))
          return form(a, day);
        if (["approve", "reject"].includes(a)) return run(a, { id: day });
        anchor =
          a === "prev"
            ? shift(data.days[0].day, -1)
            : a === "next"
              ? shift(data.days[6].day, 1)
              : null;
        run();
      };
      run();
      return { destroy: () => root.remove(), isBusy: () => busy };
    },
  };
})();
