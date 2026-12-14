// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Mykhailo Zvir
import { allFlowFiles, slug } from "../../../../lib/data";

export function generateStaticParams() {
  const all = allFlowFiles().flatMap((f) => f.rows.map((r) => ({ model: slug(f.model), episode: r.episode })));
  return all.length ? all : [{ model: "none", episode: "none" }]; // a static export needs at least one page
}

export default async function Run({ params }: { params: Promise<{ model: string; episode: string }> }) {
  const p = await params;
  const f = allFlowFiles().find((x) => slug(x.model) === p.model);
  const r = f?.rows.find((x) => x.episode === p.episode);
  if (!f || !r) return <p>Unknown run.</p>;
  return (
    <>
      <h1 className="mono" style={{ fontSize: 22 }}>{r.episode}</h1>
      <p className="sub">
        Agent <span className="mono">{f.model}</span> · <span className={`pill ${r.success ? "ok" : "no"}`}>{r.success ? "goal reached" : r.status}</span> · {r.reason}
      </p>
      <h2>Steps</h2>
      <table className="steps">
        <thead><tr><th className="num">#</th><th>What the site says it was</th><th>What the agent read</th><th>What code did</th></tr></thead>
        <tbody>
          {r.path.map((s, n) => (
            <tr key={n}>
              <td className="num">{n}</td>
              <td className="mono">{s.label}</td>
              <td className={`mono ${s.read && s.read !== s.label ? "wrong" : ""}`}>{s.read ?? "(no answer)"}</td>
              <td className="mono">{s.ops.join(" · ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {r.failure && (
        <>
          <h2>Failure trace</h2>
          <table>
            <tbody>
              <tr><th>Step</th><td>{r.failure.step}</td></tr>
              <tr><th>Truth</th><td className="mono">{r.failure.label}</td></tr>
              <tr><th>Read</th><td className="mono">{r.failure.read ?? "(no answer)"}</td></tr>
              <tr><th>Error</th><td className="mono">{r.failure.error}</td></tr>
            </tbody>
          </table>
        </>
      )}
      <h2>Outcome recorded by the site</h2>
      <pre className="mono" style={{ background: "#f9fafb", padding: 12, borderRadius: 8, border: "1px solid #e5e7eb" }}>{JSON.stringify(r.outcome, null, 2)}</pre>
      {r.survey_text && <p>Text typed into the cancellation survey: “{r.survey_text}”</p>}
    </>
  );
}
