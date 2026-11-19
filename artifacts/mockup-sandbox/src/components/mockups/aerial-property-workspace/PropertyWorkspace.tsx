import { useState } from "react";
import "./_group.css";
import "./PropertyWorkspace.css";

type View = "measure" | "quote" | "history";
type Measure = { id: number; name: string; category: string; qty: string; unit: string; color: string };

const initialMeasures: Measure[] = [
  { id: 1, name: "Front lawn", category: "Lawn", qty: "4,200", unit: "sq ft", color: "#86b96d" },
  { id: 2, name: "Driveway", category: "Hardscape", qty: "1,150", unit: "sq ft", color: "#668ba6" },
  { id: 3, name: "Back lawn", category: "Lawn", qty: "6,800", unit: "sq ft", color: "#70a85e" },
];

const quotes = [
  { id: "Q-1024", title: "Lawn maintenance", date: "Nov 18, 2026", status: "Accepted", amount: "$571.87", tone: "accepted" },
  { id: "Q-1018", title: "Full service package", date: "Nov 10, 2026", status: "Draft", amount: "$1,242.00", tone: "draft" },
  { id: "Q-0992", title: "Fall cleanup", date: "Oct 02, 2026", status: "Declined", amount: "$386.50", tone: "declined" },
];

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "pin") return <svg {...common}><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
  if (name === "layers") return <svg {...common}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></svg>;
  if (name === "quote") return <svg {...common}><path d="M7 3h8l5 5v13H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z" /><path d="M15 3v6h5M8 13h7M8 17h7" /></svg>;
  if (name === "clock") return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  if (name === "search") return <svg {...common}><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>;
  if (name === "chevron") return <svg {...common}><path d="m8 10 4 4 4-4" /></svg>;
  if (name === "crosshair") return <svg {...common}><circle cx="12" cy="12" r="8" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4" /></svg>;
  if (name === "plus") return <svg {...common}><path d="M12 5v14M5 12h14" /></svg>;
  if (name === "edit") return <svg {...common}><path d="m14 5 5 5M4 20l4.2-.9L19 8.3a2.1 2.1 0 0 0-3-3L5.2 16.1 4 20Z" /></svg>;
  if (name === "arrow") return <svg {...common}><path d="M5 12h14M13 6l6 6-6 6" /></svg>;
  return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 8v4m0 4h.01" /></svg>;
}

function AerialMap({ activeTool, onToolChange }: { activeTool: string; onToolChange: (tool: string) => void }) {
  return <div className="apw-map" aria-label="Aerial property map with outlined lawn and driveway measurements">
    <svg className="apw-map-art" viewBox="0 0 980 490" role="img" aria-label="Overhead view of the Cheetah Clean property">
      <defs>
        <pattern id="map-grass" width="42" height="38" patternUnits="userSpaceOnUse">
          <rect width="42" height="38" fill="#849c69" /><path d="M4 4h7m18 2h5M12 20h11m12 11h4M2 33h5" stroke="#91aa75" strokeWidth="2" opacity=".6" />
        </pattern>
        <pattern id="map-road" width="36" height="36" patternUnits="userSpaceOnUse">
          <rect width="36" height="36" fill="#b7b8ac" /><path d="M0 9h36M0 27h36" stroke="#c5c6bb" strokeWidth="2" />
        </pattern>
        <pattern id="roof" width="32" height="18" patternUnits="userSpaceOnUse">
          <rect width="32" height="18" fill="#777c78" /><path d="M0 2h32M0 10h32" stroke="#8b908b" strokeWidth="1.5" />
        </pattern>
        <filter id="map-shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="1" dy="4" stdDeviation="5" floodOpacity=".3" /></filter>
      </defs>
      <rect width="980" height="490" fill="url(#map-grass)" />
      <path d="M0 402 980 385v105H0Z" fill="url(#map-road)" />
      <path d="M0 384 980 367" stroke="#e4e0d1" strokeWidth="8" />
      <path d="M0 412 980 395" stroke="#9fa198" strokeWidth="2" />
      <g opacity=".85" fill="#4d694d">
        <circle cx="64" cy="91" r="40"/><circle cx="143" cy="54" r="33"/><circle cx="902" cy="63" r="44"/>
        <circle cx="846" cy="122" r="33"/><circle cx="46" cy="272" r="35"/><circle cx="934" cy="263" r="35"/>
      </g>
      <g opacity=".44" fill="#a9b783">
        <circle cx="64" cy="85" r="23"/><circle cx="143" cy="49" r="20"/><circle cx="902" cy="57" r="25"/><circle cx="846" cy="116" r="20"/>
      </g>
      <g filter="url(#map-shadow)">
        <path d="M246 54 563 44l103 77-5 166-409 5-55-67 8-121Z" fill="url(#roof)" stroke="#5d625f" strokeWidth="6"/>
        <path d="m245 54 156-33 100 39-125 48Z" fill="#8d918c" stroke="#686d69" strokeWidth="4"/>
        <path d="m376 108 190-64 100 77-5 90-116 26-168-68Z" fill="#696f6d" stroke="#535a57" strokeWidth="4"/>
        <path d="m565 228 102-17-4 75-103 22Z" fill="#8b8e88" stroke="#676b67" strokeWidth="4"/>
      </g>
      <path d="M137 258 246 257l-5 101-104 2Z" fill="#bac0a3" stroke="#d5d5c5" strokeWidth="3"/>
      <path d="M671 291 809 286l4 90-141 5Z" fill="#989c96" stroke="#e0e0d5" strokeWidth="3"/>
      <path d="M120 230 244 230 245 294 313 294 316 364 120 366Z" fill="rgba(109,173,88,.62)" stroke="#d4ef9b" strokeWidth="4" strokeDasharray="10 4"/>
      <path d="M669 279 797 274 803 378 668 380Z" fill="rgba(98,139,171,.58)" stroke="#b6d7ea" strokeWidth="4" />
      <path d="M251 298 602 295 603 362 252 365Z" fill="rgba(108,163,81,.42)" stroke="#a7d47e" strokeWidth="3" strokeDasharray="8 5" />
      {[120,244,245,313,316,669,797,803].map((x,i) => <circle key={i} cx={x} cy={[230,230,294,294,364,279,274,378][i]} r="6" fill="#f3f4e9" stroke={i < 5 ? "#89b960" : "#6893ad"} strokeWidth="3" />)}
      <g className="apw-map-label" fontFamily="DM Sans, sans-serif" textAnchor="middle">
        <rect x="138" y="258" width="110" height="44" rx="7" fill="#173d37" opacity=".92"/><text x="193" y="276" fill="#fff" fontSize="12" fontWeight="700">Front lawn</text><text x="193" y="291" fill="#d9ebc8" fontSize="11">4,200 sq ft</text>
        <rect x="699" y="316" width="100" height="42" rx="7" fill="#233f4b" opacity=".95"/><text x="749" y="333" fill="#fff" fontSize="12" fontWeight="700">Driveway</text><text x="749" y="347" fill="#d4e3e9" fontSize="11">1,150 sq ft</text>
      </g>
      <path d="M0 126h980M0 210h980" stroke="#d4d6c7" strokeOpacity=".12" />
    </svg>
    <div className="apw-map-top">
      <span className="apw-map-location"><Icon name="pin" size={15} /> 4710 Frederica St, Owensboro, KY</span>
      <span className="apw-imagery">AERIAL IMAGERY <Icon name="chevron" size={13} /></span>
    </div>
    <div className="apw-map-tools" role="group" aria-label="Map tools">
      {["Draw area", "Measure distance", "Select"].map((tool, i) => <button key={tool} onClick={() => onToolChange(tool)} className={activeTool === tool ? "is-on" : ""} type="button"><span className="apw-tool-symbol">{i === 0 ? "□" : i === 1 ? "↔" : "⌖"}</span>{tool}</button>)}
    </div>
    <div className="apw-map-controls"><button type="button" aria-label="Zoom in">+</button><button type="button" aria-label="Zoom out">−</button></div>
    <div className="apw-map-scale"><span /> 25 ft</div>
    <div className="apw-map-caption"><span className="apw-live-dot" /> SAVED PROPERTY · LAST MEASURED NOV 18, 2026</div>
  </div>;
}

export function PropertyWorkspace() {
  const [view, setView] = useState<View>("measure");
  const [measures, setMeasures] = useState(initialMeasures);
  const [revision, setRevision] = useState(3);
  const [activeTool, setActiveTool] = useState("Draw area");
  const [notice, setNotice] = useState("");
  const [quoteCreated, setQuoteCreated] = useState(false);

  const addMeasurement = () => {
    const id = Date.now();
    setMeasures(current => [...current, { id, name: "New measurement", category: "Lawn", qty: "0", unit: "sq ft", color: "#d6a951" }]);
    setNotice("New measurement added to this property.");
  };
  const updateMeasurement = (id: number, key: "name" | "qty", value: string) => {
    setMeasures(current => current.map(item => item.id === id ? { ...item, [key]: value } : item));
  };
  const saveRevision = () => { setRevision(current => current + 1); setNotice(`Measurement revision v${revision + 1} saved.`); };

  return <main className="apw">
    <div className="apw-shell">
      <header className="apw-header">
        <div className="apw-brand">
          <div className="apw-brand-mark" aria-hidden="true"><span>A</span><i /></div>
          <div><span className="apw-eyebrow">Aerial Quote</span><h1 className="apw-display">Property workspace</h1></div>
        </div>
        <div className="apw-header-right">
          <label className="apw-search"><Icon name="search" size={17} /><input aria-label="Search properties and quotes" placeholder="Search properties, customers…" /></label>
          <button className="apw-avatar" type="button" aria-label="Account for CW">CW</button>
        </div>
      </header>

      <section className="apw-property-bar apw-rise" aria-label="Current property">
        <div className="apw-house-thumb" aria-hidden="true"><span className="apw-thumb-roof" /><span className="apw-thumb-lawn" /></div>
        <div className="apw-property-name">
          <div className="apw-property-heading"><span className="apw-eyebrow">PROPERTY RECORD</span><span className="apw-client-tag">CLIENT</span></div>
          <h2 className="apw-display">Cheetah Clean</h2>
          <p>4710 Frederica St, Owensboro, KY 42301</p>
        </div>
        <div className="apw-property-meta"><span className="apw-meta-icon"><Icon name="layers" /></span><div><strong>3 saved</strong><small>Measurements</small></div></div>
        <div className="apw-property-meta"><span className="apw-meta-icon"><Icon name="quote" /></span><div><strong>{quoteCreated ? "3 total" : "2 total"}</strong><small>Quotes</small></div></div>
        <div className="apw-property-meta apw-last-measured"><span className="apw-meta-icon"><Icon name="clock" /></span><div><strong>Nov 18, 2026</strong><small>Last measured</small></div></div>
        <div className="apw-property-actions"><button type="button" className="apw-subtle-button"><Icon name="edit" size={15} /> Edit property</button><button type="button" className="apw-icon-button" aria-label="More property options">···</button></div>
      </section>

      <nav className="apw-workflow" aria-label="Property actions">
        <button type="button" onClick={() => { setView("measure"); setNotice(""); }} className={`apw-workflow-item ${view === "measure" ? "active" : ""}`}>
          <span className="apw-action-icon"><Icon name="pin" size={21} /></span><span><strong>Measure property</strong><small>Update saved areas and dimensions</small></span><span className="apw-action-arrow">↗</span>
        </button>
        <button type="button" onClick={() => { setView("quote"); setNotice(""); }} className={`apw-workflow-item ${view === "quote" ? "active" : ""}`}>
          <span className="apw-action-icon"><Icon name="quote" size={21} /></span><span><strong>Build quote</strong><small>Start a quote from saved measurements</small></span><span className="apw-action-arrow">↗</span>
        </button>
        <button type="button" onClick={() => { setView("history"); setNotice(""); }} className={`apw-workflow-item ${view === "history" ? "active" : ""}`}>
          <span className="apw-action-icon"><Icon name="clock" size={21} /></span><span><strong>Quote history</strong><small>Review every outcome over time</small></span><span className="apw-action-arrow">↗</span>
        </button>
      </nav>

      {notice && <div className="apw-notice" role="status">{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice("")}>×</button></div>}

      {view === "measure" && <div className="apw-main-grid apw-rise">
        <section className="apw-primary-column">
          <div className="apw-section-heading">
            <div><span className="apw-eyebrow">FIELD RECORD / REVISION V{revision}</span><h2 className="apw-display">Measure property</h2><p>Saved dimensions stay with this address. Quotes can reuse them whenever you return.</p></div>
            <div className="apw-revision-control"><span>REVISION</span><select value={revision} onChange={e => { setRevision(Number(e.target.value)); setNotice(`Loaded measurement revision v${e.target.value}.`); }} aria-label="Select saved measurement revision"><option value={3}>v3 · Nov 18, 2026</option><option value={2}>v2 · Oct 30, 2026</option><option value={1}>v1 · Sep 12, 2026</option></select></div>
          </div>
          <AerialMap activeTool={activeTool} onToolChange={setActiveTool} />
          <div className="apw-map-tool-mobile">
            {["Draw area", "Measure distance", "Select"].map(tool => <button type="button" onClick={() => setActiveTool(tool)} className={activeTool === tool ? "selected" : ""} key={tool}>{tool}</button>)}
          </div>
          <section className="apw-measurements">
            <div className="apw-card-head">
              <div><span className="apw-eyebrow">SAVED MEASUREMENTS</span><h3 className="apw-display">Areas on this property <span>{measures.length}</span></h3></div>
              <button type="button" className="apw-add-button" onClick={addMeasurement}><Icon name="plus" size={16} /> Add measurement</button>
            </div>
            <div className="apw-measure-list">
              {measures.map((item, index) => <div className="apw-measure-row" key={item.id}>
                <span className="apw-color-swatch" style={{ backgroundColor: item.color }} />
                <span className="apw-measure-index apw-mono">0{index + 1}</span>
                <label className="apw-measure-name"><span className="apw-mobile-label">NAME</span><input aria-label={`${item.name} measurement name`} value={item.name} onChange={e => updateMeasurement(item.id, "name", e.target.value)} /></label>
                <span className="apw-measure-category"><span className="apw-mobile-label">CATEGORY</span>{item.category}</span>
                <label className="apw-measure-quantity"><span className="apw-mobile-label">AREA</span><input aria-label={`${item.name} quantity`} value={item.qty} onChange={e => updateMeasurement(item.id, "qty", e.target.value)} /><small>{item.unit}</small></label>
                <button className="apw-row-edit" type="button" aria-label={`Edit ${item.name}`} onClick={() => setNotice(`Editing ${item.name} on the map.`)}><Icon name="edit" size={16} /></button>
              </div>)}
            </div>
            <div className="apw-measure-footer"><span><span className="apw-status-dot" /> All measurements saved in revision v{revision}</span><button type="button" onClick={saveRevision}>Save new revision <Icon name="arrow" size={15} /></button></div>
          </section>
        </section>
        <aside className="apw-side-column">
          <section className="apw-side-card apw-property-link">
            <div className="apw-side-card-top"><span className="apw-eyebrow">PROPERTY / CUSTOMER</span><button type="button" aria-label="Edit customer relationship" onClick={() => setNotice("Customer link: Cheetah Clean.")}><Icon name="edit" size={15} /></button></div>
            <div className="apw-linked-customer"><div className="apw-customer-avatar">CC</div><div><strong>Cheetah Clean</strong><span>Customer since Mar 2024</span></div><span className="apw-link-indicator" title="Linked customer">↗</span></div>
            <div className="apw-address-line"><Icon name="pin" size={15} /><span>4710 Frederica St<br />Owensboro, KY 42301</span></div>
            <div className="apw-side-divider" />
            <div className="apw-property-facts"><div><span>PROPERTY TYPE</span><strong>Single family</strong></div><div><span>SAVED SINCE</span><strong>Sep 12, 2026</strong></div></div>
          </section>
          <section className="apw-side-card apw-history-card">
            <div className="apw-card-head apw-small-card-head"><div><span className="apw-eyebrow">RECENT ACTIVITY</span><h3 className="apw-display">Quote history</h3></div><button type="button" className="apw-text-link" onClick={() => setView("history")}>View all <Icon name="arrow" size={14} /></button></div>
            {quotes.slice(0, 2).map(quote => <article className="apw-quote-row" key={quote.id}>
              <div className={`apw-quote-mark ${quote.tone}`}><Icon name="quote" size={16} /></div><div className="apw-quote-info"><strong>{quote.title}</strong><span>{quote.id} · {quote.date}</span></div>
              <div className="apw-quote-value"><strong>{quote.amount}</strong><span className={`apw-status-pill ${quote.tone}`}>{quote.status}</span></div>
            </article>)}
            <button className="apw-history-bottom-link" type="button" onClick={() => setView("history")}>See all quotes for this property <Icon name="arrow" size={14} /></button>
          </section>
          <div className="apw-reuse-note"><span className="apw-reuse-mark"><Icon name="layers" size={18} /></span><p><strong>One property. Every visit.</strong><br />Measurements and quote outcomes stay together in this record.</p></div>
        </aside>
      </div>}

      {view === "quote" && <section className="apw-secondary-view apw-rise">
        <div className="apw-secondary-intro"><div><span className="apw-eyebrow">NEW QUOTE / FROM SAVED MEASUREMENTS</span><h2 className="apw-display">Build a quote for this property</h2><p>Start with revision v{revision}. Your property record and measurements stay unchanged while you price the work.</p></div><span className="apw-quote-state">SEPARATE FROM MEASUREMENTS</span></div>
        <div className="apw-quote-builder">
          <div className="apw-builder-left">
            <div className="apw-builder-block"><span className="apw-eyebrow">PROPERTY</span><h3 className="apw-display">Cheetah Clean</h3><p>4710 Frederica St, Owensboro, KY 42301</p></div>
            <div className="apw-builder-block"><div className="apw-builder-heading"><div><span className="apw-eyebrow">USING REVISION V{revision}</span><h3 className="apw-display">Choose services</h3></div><button type="button" className="apw-text-link" onClick={() => setView("measure")}>Review measurements <Icon name="arrow" size={14} /></button></div>
              {measures.slice(0, 3).map(item => <div className="apw-quote-measure" key={item.id}><span className="apw-color-swatch" style={{ backgroundColor: item.color }} /><span>{item.name}</span><strong>{item.qty} <small>{item.unit}</small></strong></div>)}
            </div>
            <div className="apw-builder-block"><span className="apw-eyebrow">PRICING PROFILE</span><select className="apw-profile-select" aria-label="Select pricing profile"><option>General Contracting · v4</option><option>Residential Care · v2</option></select></div>
          </div>
          <div className="apw-builder-right">
            <span className="apw-eyebrow">QUOTE DRAFT</span><label className="apw-field-label">Quote name<input defaultValue="Lawn maintenance · Nov 2026" /></label>
            <div className="apw-line-item"><div><strong>Lawn mowing</strong><span>Front lawn · 4,200 sq ft</span></div><strong>$252.00</strong></div>
            <div className="apw-line-item"><div><strong>Driveway sealing</strong><span>Driveway · 1,150 sq ft</span></div><strong>$287.50</strong></div>
            <button type="button" className="apw-add-service" onClick={() => setNotice("Choose a service from your saved pricing profiles.")}><Icon name="plus" size={15} /> Add a service</button>
            <div className="apw-quote-subtotal"><span>Subtotal</span><strong>$539.50</strong><span>Tax (6.00%)</span><strong>$32.37</strong></div>
            <div className="apw-total-row"><span>Estimated total</span><strong>$571.87</strong></div>
            <div className="apw-builder-actions"><button type="button" className="apw-save-draft" onClick={() => setNotice("Quote draft saved to this property.")}>Save draft</button><button type="button" className="apw-create-quote" onClick={() => { setQuoteCreated(true); setNotice("Quote created and added to this property's history."); }}>Create quote <Icon name="arrow" size={15} /></button></div>
          </div>
        </div>
      </section>}

      {view === "history" && <section className="apw-secondary-view apw-rise">
        <div className="apw-secondary-intro"><div><span className="apw-eyebrow">PROPERTY RECORD / QUOTES</span><h2 className="apw-display">Every quote, one address</h2><p>Wins, drafts, and declines stay connected to Cheetah Clean’s property.</p></div><button type="button" className="apw-create-quote" onClick={() => setView("quote")}>Build a quote <Icon name="arrow" size={15} /></button></div>
        <div className="apw-history-overview"><div><span>ALL QUOTES</span><strong>{quoteCreated ? "3" : "2"}</strong></div><div><span>ACCEPTED</span><strong>1</strong></div><div><span>OPEN / DRAFT</span><strong>{quoteCreated ? "2" : "1"}</strong></div><div><span>TOTAL WON</span><strong>$571.87</strong></div></div>
        <div className="apw-history-table">
          <div className="apw-history-table-head"><span>QUOTE</span><span>CREATED</span><span>MEASUREMENTS</span><span>STATUS</span><span>TOTAL</span><span /></div>
          {[...quotes.slice(0, quoteCreated ? 2 : 3), ...(quoteCreated ? [{ id: "Q-1025", title: "Lawn maintenance · Nov 2026", date: "Nov 19, 2026", status: "Draft", amount: "$571.87", tone: "draft" } as typeof quotes[number]] : [])].map((item, index) => <article className="apw-history-table-row" key={item.id}>
            <div className="apw-history-quote"><div className={`apw-quote-mark ${item.tone}`}><Icon name="quote" size={16} /></div><div><strong>{item.title}</strong><span>{item.id} · Cheetah Clean</span></div></div>
            <span>{item.date}</span><span>Revision v{index === 2 ? 2 : 3}</span><span className={`apw-status-pill ${item.tone}`}>{item.status}</span><strong>{item.amount}</strong><button type="button" className="apw-row-edit" aria-label={`Open ${item.id}`} onClick={() => setNotice(`${item.id} selected.`)}>···</button>
          </article>)}
        </div>
      </section>}
      <footer className="apw-footer"><span>AERIAL QUOTE <i>·</i> PROPERTY RECORD</span><span>Changes to measurements are saved as revisions.</span></footer>
    </div>
  </main>;
}
