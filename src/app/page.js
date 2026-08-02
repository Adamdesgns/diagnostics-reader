"use client";
import React, { useState, useEffect, useRef } from "react";

const TOOL_OPTIONS = ["Scan tool", "Multimeter", "Test light", "Pressure/vacuum gauges", "Jump pack / charger", "Basic hand tools", "None"];
const EXPERIENCE = ["Pro tech", "Experienced DIYer", "Beginner"];

export default function AnvilOS() {
  const [screen, setScreen] = useState("intake");
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState("");

  const [vehicle, setVehicle] = useState("");
  const [mileage, setMileage] = useState("");
  const [exp, setExp] = useState("Experienced DIYer");
  const [complaint, setComplaint] = useState("");
  const [tools, setTools] = useState(["Multimeter"]);
  const [safe, setSafe] = useState("safe");

  const [diagnosisId, setDiagnosisId] = useState(null);
  const [turn, setTurn] = useState(null);
  const [entering, setEntering] = useState(false);
  const [reading, setReading] = useState("");

  const [garage, setGarage] = useState([]);
  const [copied, setCopied] = useState(false);
  const topRef = useRef(null);

  useEffect(() => { refreshHistory(); }, []);
  useEffect(() => { if (topRef.current) topRef.current.scrollTo({ top: 0, behavior: "smooth" }); }, [turn, screen]);

  const toggleTool = (t) => setTools((c) => (c.includes(t) ? c.filter((x) => x !== t) : [...c, t]));

  async function refreshHistory() {
    try {
      const r = await fetch("/api/history");
      const d = await r.json();
      setGarage(d.items || []);
    } catch {}
  }

  async function callApi(payload) {
    setThinking(true); setError(""); setEntering(false); setReading("");
    try {
      const r = await fetch("/api/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "error");
      setDiagnosisId(d.diagnosisId);
      setTurn(d.turn);
      setScreen("console");
      if (d.turn?.phase === "complete") refreshHistory();
    } catch (e) {
      setError(e?.message && e.message !== "error"
        ? e.message
        : "Couldn't reach the diagnostic service. Check the server / API key.");
    } finally { setThinking(false); }
  }

  function startDiagnosis() {
    if (!vehicle.trim() || !complaint.trim()) { setError("Add the vehicle and the problem to start."); return; }
    setTurn(null); setDiagnosisId(null);
    callApi({ intake: { vehicle, mileage, exp, tools, safe, complaint } });
  }
  const submitReading = () => { if (reading.trim()) callApi({ diagnosisId, message: `TEST ${turn.test?.number} RESULT: ${reading.trim()}` }); };
  const skipTest = () => callApi({ diagnosisId, message: `SKIP TEST ${turn.test?.number}. Give a different test I can do.` });
  const noTool = () => callApi({ diagnosisId, message: `I DON'T HAVE THE TOOL for test ${turn.test?.number}. Route around it.` });

  function newDiagnosis() { setScreen("intake"); setTurn(null); setDiagnosisId(null); setComplaint(""); setError(""); }
  const copyHandoff = () => { if (turn?.handoff) { navigator.clipboard?.writeText(turn.handoff); setCopied(true); setTimeout(() => setCopied(false), 1400); } };

  const stage = !turn ? 0 : turn.phase === "complete" ? 3 : (turn.last_result_note ? 2 : 1);
  const stages = ["Intake", "Read", "Testing", "Repair"];

  return (
    <div className="desk">
      <div className="win">
        <div className="titlebar">
          <div className="lights"><span className="l r" /><span className="l y" /><span className="l g" /></div>
          <div className="title"><span className="logo-dot" aria-hidden />Diagnostics Reader</div>
          <div className="seg">{stages.map((s, i) => <span key={s} className={"seg-i" + (i <= stage ? " on" : "")}>{s}</span>)}</div>
        </div>

        <div className="split">
          <aside className="sidebar">
            <div className="side-label">Session</div>
            <button className={"side-item" + (screen === "intake" ? " sel" : "")} onClick={newDiagnosis}><span className="ic">＋</span> New diagnosis</button>
            {turn && <button className={"side-item" + (screen === "console" ? " sel" : "")} onClick={() => setScreen("console")}><span className="ic dot" /> {vehicle || "Active job"}</button>}
            <div className="side-label">Library</div>
            <button className={"side-item" + (screen === "garage" ? " sel" : "")} onClick={() => { refreshHistory(); setScreen("garage"); }}><span className="ic">▦</span> Garage <span className="count">{garage.length || ""}</span></button>
            <div className="side-foot">Diagnostics Reader · test before you replace · powered by Claude</div>
          </aside>

          <main className="content" ref={topRef}>
            {screen === "intake" && <Intake {...{ vehicle, setVehicle, mileage, setMileage, exp, setExp, complaint, setComplaint, tools, toggleTool, safe, setSafe, startDiagnosis, error, thinking }} />}
            {screen === "console" && <Console {...{ turn, thinking, error, entering, setEntering, reading, setReading, submitReading, skipTest, noTool, newDiagnosis, copyHandoff, copied }} />}
            {screen === "garage" && <Garage garage={garage} onBack={() => setScreen(turn ? "console" : "intake")} />}
          </main>
        </div>
      </div>
    </div>
  );
}

function Intake(p) {
  const { vehicle, setVehicle, mileage, setMileage, exp, setExp, complaint, setComplaint, tools, toggleTool, safe, setSafe, startDiagnosis, error, thinking } = p;
  return (
    <section className="pane">
      <h1 className="h1">New diagnosis</h1>
      <p className="lede">Log the vehicle and symptom. Diagnostics Reader builds the plan and walks it <strong>one test at a time</strong> — like a master tech, never a parts changer.</p>
      <div className="card group">
        <label className="fld"><span>Vehicle</span><input className="mono" value={vehicle} onChange={(e) => setVehicle(e.target.value)} placeholder="VIN, or Year Make Model" /></label>
        <div className="sep" />
        <div className="row">
          <label className="fld"><span>Mileage</span><input className="mono" value={mileage} onChange={(e) => setMileage(e.target.value)} placeholder="approx" /></label>
          <div className="fld"><span>Experience</span><div className="segctl">{EXPERIENCE.map((x) => <button key={x} className={"segbtn" + (exp === x ? " on" : "")} onClick={() => setExp(x)}>{x}</button>)}</div></div>
        </div>
      </div>
      <div className="card group"><label className="fld"><span>The problem</span><textarea value={complaint} onChange={(e) => setComplaint(e.target.value)} placeholder="What's it doing? When is it worse?" rows={3} /></label></div>
      <div className="card group">
        <div className="fld"><span>Tools on hand</span><div className="chips">{TOOL_OPTIONS.map((t) => <button key={t} className={"chip" + (tools.includes(t) ? " on" : "")} onClick={() => toggleTool(t)}>{t}</button>)}</div></div>
        <div className="sep" />
        <div className="fld"><span>Safety</span><div className="segctl narrow">
          <button className={"segbtn" + (safe === "safe" ? " on" : "")} onClick={() => setSafe("safe")}>Safe to work on</button>
          <button className={"segbtn danger" + (safe === "unsafe" ? " on" : "")} onClick={() => setSafe("unsafe")}>Smoke / leak / unsafe</button>
        </div></div>
      </div>
      {error && <div className="err">{error}</div>}
      <div className="bar"><button className="btn primary" onClick={startDiagnosis} disabled={thinking}>{thinking ? "Working…" : "Start diagnosis"}</button></div>
    </section>
  );
}

function Console(p) {
  const { turn, thinking, error, entering, setEntering, reading, setReading, submitReading, skipTest, noTool, newDiagnosis, copyHandoff, copied } = p;
  if (!turn) return <div className="working"><div className="dots big"><span /><span /><span /></div><p>Reading the symptom…</p></div>;
  const complete = turn.phase === "complete";
  const kd = turn.keep_driving || "safe";
  const kdMap = { safe: ["Safe to drive", "kd-safe"], caution: ["Drive with caution", "kd-caution"], stop: ["Do not drive", "kd-stop"] };
  const [kdText, kdCls] = kdMap[kd] || kdMap.safe;
  return (
    <section className="pane">
      <div className={"kd " + kdCls}><span className="led" />{kdText}</div>
      <h1 className="h1 sym">{turn.symptom}</h1>
      <div className="card group">
        <div className="grp-label">Most likely</div>
        {(turn.suspects || []).map((s, i) => <div key={i} className="suspect"><span className="rank">{i + 1}</span>{s}</div>)}
        {(turn.dont_replace || (turn.ruled_out || []).length > 0) && <div className="sep" />}
        {turn.dont_replace && <div className="tag hold">Don't replace yet — {turn.dont_replace}</div>}
        {(turn.ruled_out || []).map((r, i) => <div key={i} className="tag ruled">Ruled out — {r}</div>)}
      </div>
      {turn.last_result_note && <div className="note"><span className="ndot" />{turn.last_result_note}</div>}
      {!complete && turn.test && (
        <div className={"card test" + (turn.test.safety ? " hazard" : "")}>
          <div className="test-head"><span className="led amber pulse" /><span className="test-no">Test {turn.test.number}</span><h2>{turn.test.title}</h2></div>
          {turn.test.safety && <div className="safety">⚠︎ {turn.test.safety}</div>}
          <ol className="steps">{(turn.test.steps || []).map((s, i) => <li key={i}>{s}</li>)}</ol>
          <div className="meta">
            {turn.test.tool && turn.test.tool !== "None" && <div><span className="mk">Tool</span><span className="mono">{turn.test.tool}</span></div>}
            {turn.test.expected && <div><span className="mk">Expect</span><span className="mono gauge">{turn.test.expected}</span></div>}
          </div>
          {!entering ? (
            <div className="bar">
              <button className="btn primary" onClick={() => setEntering(true)} disabled={thinking}>Enter results</button>
              <button className="btn" onClick={skipTest} disabled={thinking}>Skip</button>
              <button className="btn" onClick={noTool} disabled={thinking}>No tool</button>
            </div>
          ) : (
            <div className="entry">
              <textarea className="mono" rows={2} value={reading} autoFocus onChange={(e) => setReading(e.target.value)} placeholder="Type the reading / what you saw…" />
              <div className="bar"><button className="btn primary" onClick={submitReading} disabled={thinking}>{thinking ? "Reading…" : "Submit"}</button><button className="btn" onClick={() => setEntering(false)} disabled={thinking}>Back</button></div>
            </div>
          )}
          {thinking && <div className="dots"><span /><span /><span /></div>}
          {error && <div className="err">{error}</div>}
        </div>
      )}
      {complete && (
        <div className="card done">
          <div className="done-badge">Fault isolated</div>
          {turn.repair && (<><div className="grp-label">Repair</div><p>{turn.repair}</p></>)}
          {turn.confirmation && (<><div className="grp-label">Confirm the fix</div><p>{turn.confirmation}</p></>)}
          <div className="bar"><button className="btn primary" onClick={newDiagnosis}>New diagnosis</button></div>
        </div>
      )}
      {turn.handoff && (
        <div className="card handoff">
          <div className="hh"><span>AI Handoff Summary</span><button className="btn tiny" onClick={copyHandoff}>{copied ? "Copied" : "Copy"}</button></div>
          <pre className="mono">{turn.handoff}</pre>
        </div>
      )}
    </section>
  );
}

function Garage({ garage, onBack }) {
  return (
    <section className="pane">
      <div className="pane-head"><h1 className="h1">Garage</h1><button className="btn" onClick={onBack}>Back</button></div>
      {garage.length === 0 ? (
        <div className="empty">No saved jobs yet. Finish a diagnosis and it's kept here across sessions, tied to your account.</div>
      ) : (
        <div className="glist">
          {garage.map((g) => (
            <div key={g.id} className="card g-item">
              <div className="g-top"><span className="mono veh">{g.vehicle}</span><span className="g-date">{new Date(g.date).toLocaleDateString()}</span></div>
              <div className="g-sym">{g.symptom || g.complaint}</div>
              {g.repair && <div className="g-rep">{g.repair}</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
