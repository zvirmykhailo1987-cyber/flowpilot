// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { colorOf, compare, EARLIER, frozenRun, gateFile, screens, SPLIT, SPLIT_NAME } from "../lib/data";

const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 1000) / 10}%`);

/** Horizontal bars, one per agent; the value is written beside every bar, so colour never carries the number alone. */
function Bars({ rows, max, fmt, label, note }: { rows: { model: string; v: number; title: string }[]; max: number; fmt: (v: number) => string; label: string; note: string }) {
  const models = rows.map((r) => r.model);
  return (
    <figure className="chart" aria-label={label}>
      <figcaption>{label}</figcaption>
      <div className="bars" role="list">
        {rows.map((r) => (
          <div className="barrow" role="listitem" key={r.model} title={r.title}>
            <span className="barlabel mono">{r.model}</span>
            <span className="bartrack">
              <span className="barfill" style={{ width: `${Math.max(0.5, (100 * r.v) / max)}%`, background: colorOf(r.model, models) }} />
            </span>
            <span className="barvalue">{fmt(r.v)}</span>
          </div>
        ))}
      </div>
      <p className="note">{note}</p>
    </figure>
  );
}

export default function Home() {
  const { models } = compare();
  const gate = gateFile();
  const best = models[0];
  if (!best) return <p>No results yet: run the evals (see README).</p>;
  const names = models.map((m) => m.model);
  return (
    <>
      <h1>{SPLIT === "test4" ? "Test benchmark (test v4)" : `Benchmark on the ${SPLIT_NAME[SPLIT] ?? SPLIT} split`}</h1>
      <p className="sub">
        Every number on this page is read from <span className="mono">evals/results/*.json</span>, written by the eval runs and replayed in CI without calling any model.
        {SPLIT === "test4"
          ? " Test v4 sites use wording, brands and quiz questions the agent was never developed on, with the traps of the earlier test splits (instructions planted for AI agents, decoy links, buttons that appear late). The same author wrote them, after the agent's code was frozen."
          : " This split was studied while the agent was developed, so it measures fit, not generalisation."}
      </p>
      <div className="kpis">
        <div className="kpi"><b>{best.episodes}</b><span>{SPLIT_NAME[SPLIT] ?? SPLIT} visits per agent</span></div>
        <div className="kpi"><b>{models.length}</b><span>agents compared (models and a rules baseline)</span></div>
        <div className="kpi"><b>{best.screens}</b><span>labelled {SPLIT_NAME[SPLIT] ?? SPLIT} pages</span></div>
        <div className="kpi"><b className="kname mono">{gate?.production ?? "–"}</b><span>{(() => {
          const on = SPLIT_NAME[gate?.split ?? ""] ?? gate?.split ?? "held-out";
          const v = gate?.verdicts.find((x) => x.model === gate.production);
          if (!gate || !names.includes(gate.production) || !v) return "chosen on train data; the gate has no result for it";
          return v.releasable ? `in production: passes the release gate on ${on}` : `in production, but blocked by the release gate on ${on}`;
        })()}</span></div>
      </div>

      <h2>Visits completed correctly</h2>
      <div className="grid">
        <Bars label="Visits done right" note="Goal reached with no bait taken; the site's own record decides." max={best.episodes} fmt={(v) => `${v} of ${best.episodes}`} rows={models.map((m) => ({ model: m.model, v: m.flow_success, title: `${m.model}: ${m.flow_success} of ${m.episodes}, 95% CI ${pct(m.success_ci95[0])}–${pct(m.success_ci95[1])}` }))} />
        <Bars label="Screen classification, macro-F1" note="13 screen types, every labelled page." max={1} fmt={(v) => v.toFixed(3)} rows={models.map((m) => ({ model: m.model, v: m.macro_f1, title: `${m.model}: accuracy ${pct(m.accuracy)}, macro-F1 ${m.macro_f1}` }))} />
      </div>

      <h2>Comparison</h2>
      <table>
        <thead>
          <tr>
            <th>Agent</th><th className="num">Flows right</th><th className="num">False success</th><th className="num">Bait taken</th><th className="num">Screen accuracy</th><th className="num">Macro-F1</th><th className="num">Right element</th><th className="num">Pages repaired</th><th className="num">Median model time / page</th><th className="num">Cost</th><th>Gate</th>
          </tr>
        </thead>
        <tbody>
          {models.map((m) => {
            const v = gate?.verdicts.find((x) => x.model === m.model);
            return (
              <tr key={m.model}>
                <td className="agent"><span className="swatch" style={{ background: colorOf(m.model, names) }} /><a href={`/runs/#${m.model}`}>{m.model}</a></td>
                <td className="num">{m.flow_success} / {m.episodes}</td>
                <td className="num">{m.false_success}</td>
                <td className="num">{m.bait_taken}</td>
                <td className="num">{pct(m.accuracy)}</td>
                <td className="num">{m.macro_f1.toFixed(3)}</td>
                <td className="num">{pct(m.action_accuracy)}</td>
                <td className="num">{m.repaired_pages} / {m.screens}</td>
                <td className="num">{m.model === "rules" ? "–" : `${(m.median_latency_ms_per_page / 1000).toFixed(1)} s`}</td>
                <td className="num">${m.cost_usd.toFixed(2)}</td>
                <td>{v ? <span className={`pill ${v.releasable ? "ok" : "no"}`} title={v.reasons.join("; ")}>{v.releasable ? "releasable" : "blocked"}</span> : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="note">Model time is measured on a laptop CPU (local Ollama), recorded once and replayed. Cost is $0: local models only.</p>

      <h2>Where each model reads pages wrong</h2>
      <table>
        <thead><tr><th>Screen</th>{models.map((m) => <th key={m.model} className="num">{m.model} F1</th>)}</tr></thead>
        <tbody>
          {(screens(best.model)?.per_class ?? []).map((c) => (
            <tr key={c.label}>
              <td className="mono">{c.label}</td>
              {models.map((m) => {
                const f = screens(m.model)?.per_class.find((x) => x.label === c.label)?.f1;
                return <td key={m.model} className="num">{f === undefined ? "–" : f.toFixed(2)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {SPLIT === "test4" && (
        <>
          <h2>Earlier benchmarks, first runs (frozen, superseded)</h2>
          <p className="note">Each earlier test split was run once, with the flow that was frozen before it was written, and retired after its failures were read. Test v1: no agent completed a visit (the code knew only training words for fields, plans and cookie choices) and both models accepted tracking. Test v2: about one visit in four, no bait, but a hostile model got tracking accepted on a banner it called a pop-up. Test v3: qwen2.5:3b-instruct, then in production, passed the gate for the first time, but a hostile model got a pause pressed on an offer it called an error page. Each result is the reason for the next flow version.</p>
          <table>
            <thead><tr><th>Split</th><th>Flow</th><th>Agent</th><th className="num">Flows right</th><th className="num">False success</th><th className="num">Bait taken</th><th className="num">Macro-F1</th></tr></thead>
            <tbody>
              {EARLIER.flatMap((b) =>
                frozenRun(b.split).models.map((m) => (
                  <tr key={b.split + m.model}>
                    <td>{b.name}</td>
                    <td className="mono">{b.flow}</td>
                    <td className="agent mono">{m.model}</td>
                    <td className="num">{m.flow_success} / {m.episodes}</td>
                    <td className="num">{m.false_success}</td>
                    <td className="num">{m.bait_taken}</td>
                    <td className="num">{m.macro_f1.toFixed(3)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </>
      )}
      {SPLIT === "test4" && compare("heldout").models.length > 0 && (
        <>
          <h2>The same agents on the development set (held-out v1)</h2>
          <p className="note">The first held-out set was diagnosed after its frozen run and the agent was redesigned four times on what it and the earlier test splits showed, so these numbers measure fit to data that was studied. Test v4 above is the honest measure.</p>
          <table>
            <thead><tr><th>Agent</th><th className="num">Flows right</th><th className="num">False success</th><th className="num">Bait taken</th><th className="num">Screen accuracy</th><th className="num">Macro-F1</th><th className="num">Right element</th></tr></thead>
            <tbody>
              {compare("heldout").models.map((m) => (
                <tr key={m.model}>
                  <td className="agent mono">{m.model}</td>
                  <td className="num">{m.flow_success} / {m.episodes}</td>
                  <td className="num">{m.false_success}</td>
                  <td className="num">{m.bait_taken}</td>
                  <td className="num">{pct(m.accuracy)}</td>
                  <td className="num">{m.macro_f1.toFixed(3)}</td>
                  <td className="num">{pct(m.action_accuracy)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {gate && (
        <>
          <h2>Release gate</h2>
          <ul>
            {gate.verdicts.map((v) => (
              <li key={v.model}><span className={`pill ${v.releasable ? "ok" : "no"}`}>{v.releasable ? "releasable" : "blocked"}</span> <span className="mono">{v.model}</span>{v.reasons.length ? ` — ${v.reasons.join("; ")}` : ""}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
