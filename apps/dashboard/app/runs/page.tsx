// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { allFlowFiles, slug, SPLIT, SPLIT_NAME } from "../../lib/data";

export default function Runs() {
  const files = allFlowFiles();
  return (
    <>
      <h1>{SPLIT === "test4" ? "Test v4 visits" : `Visits on the ${SPLIT_NAME[SPLIT] ?? SPLIT} split`}</h1>
      <p className="sub">One row per visit. "done" when the site records the goal reached with nothing extra; anything else ends the visit as a failure. Open one to see every step and, for a failure, its trace.</p>
      {files.map((f) => (
        <section key={f.model} id={f.model}>
          <h2>
            <span className="mono">{f.model}</span> — {f.success} of {f.episodes} <span className="note">flow version {f.flow_version}, prompt {f.prompt_version}</span>
          </h2>
          <table>
            <thead><tr><th>Visit</th><th>Result</th><th className="num">Steps</th><th className="num">Repairs</th><th className="num">Model time</th><th>Why it ended</th></tr></thead>
            <tbody>
              {f.rows.map((r) => (
                <tr key={r.episode}>
                  <td><a className="mono" href={`/runs/${slug(f.model)}/${r.episode}/`}>{r.episode}</a></td>
                  <td><span className={`pill ${r.success ? "ok" : r.false_success ? "no" : "mid"}`}>{r.success ? "done" : r.false_success ? "false success" : r.status.replace("_", " ")}</span></td>
                  <td className="num">{r.steps}</td>
                  <td className="num">{r.repairs}</td>
                  <td className="num">{r.model_calls ? `${(r.model_latency_ms / 1000).toFixed(0)} s` : "–"}</td>
                  <td className="note">{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
