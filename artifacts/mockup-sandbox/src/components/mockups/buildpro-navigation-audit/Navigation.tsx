import { useState } from "react";
import {
  ArrowUpRight, Banknote, BriefcaseBusiness, Building2, Calculator, ChevronDown,
  CircleHelp, ClipboardList, CreditCard, FileCheck2, FileText, HardHat, Home,
  Landmark, Map, Menu, Package, Receipt, Route, Settings, ShieldCheck, UsersRound,
  Wrench, X,
} from "lucide-react";

const groups = [
  { title: "Home", primary: true, items: [["Dashboard", "/", Home]] },
  { title: "Work", primary: true, items: [["Jobs", "/jobs", BriefcaseBusiness], ["Quotes", "/estimates", FileCheck2], ["Materials", "/materials", Package]] },
  { title: "People", items: [["People", "/people", UsersRound], ["Field Crew", "/crew", HardHat]] },
  { title: "Money", items: [["Invoices", "/invoices", FileText], ["Expenses", "/expenses", Receipt], ["Mileage", "/mileage", Map], ["Banking", "/banking", Landmark], ["Square Transactions", "/square-transactions", CreditCard], ["Accounting & Tax", "/accounting", ClipboardList]] },
  { title: "Tools", items: [["Route Planner", "/route-planner", Route], ["Assets", "/assets", Wrench], ["Trim-Out Catalog", "/trim-out-catalog", Package], ["Bids & Contracts", "/bids", ShieldCheck], ["Grants", "/grants", FileText], ["Find Equipment", "/equipment", Calculator], ["My Equipment", "/equipment/inventory", Wrench]] },
  { title: "Manage", items: [["Settings", "/settings", Settings], ["Integrations & APIs", "/integrations", Banknote], ["Website", "/website", ArrowUpRight]] },
] as const;

function DestinationList({ compact = false }: { compact?: boolean }) {
  return <div className={compact ? "bp-dest-grid" : "bp-nav-groups"}>
    {groups.map(group => <section className="bp-group" key={group.title}>
      <details open={"primary" in group ? group.primary : undefined}>
        <summary><span>{group.title}</span><ChevronDown size={13}/></summary>
        <div className="bp-group-items">{group.items.map(([label, path, Icon]) =>
          <div className={`bp-dest ${path === "/estimates" ? "bp-quotes-dest" : ""}`} key={path}>
            <Icon aria-hidden="true"/><span>{label}</span><code>{path}</code>
            {path === "/estimates" && <small className="bp-subdest">Build Quote · Aerial Quote · Quote Center</small>}
          </div>
        )}</div>
      </details>
    </section>)}
  </div>;
}

export function Navigation() {
  const [moreOpen, setMoreOpen] = useState(true);
  return <main className="bp-nav-mock">
    <style>{`
      .bp-nav-mock{--navy:#10283a;--teal:#2a9293;--amber:#df9b2f;--ink:#243846;--line:#dce4e5;--paper:#f4f6f3;min-height:100vh;background:var(--paper);color:var(--ink);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;display:flex}
      .bp-nav-mock *{box-sizing:border-box}.bp-side{width:244px;flex-shrink:0;background:var(--navy);color:#eef4f4;padding:17px 13px 13px;display:flex;flex-direction:column;min-height:100vh}
      .bp-brand{display:flex;align-items:center;gap:10px;padding:2px 8px 15px;border-bottom:1px solid #ffffff20}.bp-brand-mark{width:34px;height:34px;border-radius:9px;background:var(--teal);display:grid;place-items:center;color:white}.bp-brand strong{font-size:17px;letter-spacing:-.04em}.bp-brand small{display:block;color:#adc2c8;font-size:9px;margin-top:2px;letter-spacing:.08em;text-transform:uppercase}
      .bp-context{margin:13px 1px 4px;padding:10px;border:1px solid #ffffff29;background:#ffffff0b;border-radius:10px;display:flex;align-items:center;gap:8px;color:#eaf1f2;font-size:10px}.bp-context span:first-of-type{flex:1}.bp-readonly{font-size:8px;color:#e0b864;border:1px solid #bd8a3b80;padding:3px 6px;border-radius:20px;white-space:nowrap}
      .bp-nav-groups{overflow:auto;padding-top:9px;flex:1}.bp-group{margin:0 0 7px}.bp-group details>summary{cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;padding:7px 8px;border-radius:7px;color:#91aeb5;text-transform:uppercase;letter-spacing:.13em;font-size:9px;font-weight:800}.bp-group details>summary::-webkit-details-marker{display:none}.bp-group details>summary svg{transition:transform .18s}.bp-group details:not([open])>summary svg{transform:rotate(-90deg)}.bp-group-items{display:grid;gap:2px}.bp-dest{display:grid;grid-template-columns:15px 1fr auto;align-items:center;gap:8px;min-height:30px;padding:5px 9px;border-radius:7px;color:#d6e2e4;font-size:10px}.bp-dest svg{width:14px;height:14px;color:#94b4bc}.bp-dest code{font-size:8px;color:#91a8ad;font-family:ui-monospace,SFMono-Regular,monospace}.bp-group:first-child .bp-dest{background:#2a929326;color:white}.bp-group:nth-child(2) .bp-dest{background:#ffffff08}.bp-dest.bp-quotes-dest{grid-template-columns:15px 1fr auto}.bp-subdest{grid-column:2 / 4;color:#9fcac4;font-size:8px;margin-top:-3px;padding-bottom:2px}.bp-side-foot{border-top:1px solid #ffffff20;padding:12px 8px 0;color:#9ab1b8;font-size:9px;display:flex;justify-content:space-between}
      .bp-nav-main{flex:1;min-width:0}.bp-top{height:57px;background:#fff;border-bottom:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;padding:0 26px}.bp-context-light{display:flex;align-items:center;gap:7px;padding:7px 10px;border:1px solid #d5e0df;border-radius:20px;background:#f7faf8;font-size:10px;color:#425964}.bp-context-light .bp-readonly{color:#88601d;background:#fbf4e5;border-color:#e9d39e}.bp-user{width:29px;height:29px;border-radius:50%;display:grid;place-items:center;background:#e7eeea;color:#3a605e;font-size:9px;font-weight:700}
      .bp-body{padding:27px clamp(16px,3vw,42px);max-width:1120px;margin:auto}.bp-kicker{font-size:9px;letter-spacing:.17em;text-transform:uppercase;color:#66837e;font-weight:800}.bp-title{font-family:Georgia,serif;font-weight:500;letter-spacing:-.045em;font-size:31px;margin:8px 0 7px;color:#173347}.bp-intro{max-width:670px;color:#647680;font-size:12px;line-height:1.6;margin:0 0 18px}.bp-areas{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:7px;margin-bottom:15px}.bp-area{background:#fff;border:1px solid var(--line);border-radius:9px;padding:10px 11px;display:flex;align-items:center;gap:8px;min-height:44px}.bp-area b{font-size:10px}.bp-area i{width:20px;height:20px;border-radius:6px;background:#e7f0ed;display:grid;place-items:center;color:#327d77;font-style:normal;font-size:8px;font-weight:800}.bp-area small{display:none}.bp-route-card{background:#fff;border:1px solid var(--line);border-radius:12px;padding:15px 16px 13px;box-shadow:0 10px 28px #213c4a0a}.bp-route-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}.bp-route-head h2{font-size:12px;margin:0;color:#1e3949}.bp-route-head span{font-size:8px;color:#809096}.bp-note{padding:9px 11px;border-left:3px solid var(--amber);background:#faf6ed;color:#715f3e;font-size:9px;line-height:1.5;margin-bottom:11px;border-radius:0 7px 7px 0}.bp-dest-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 18px}.bp-route-card .bp-group details>summary{color:#61837e;padding:5px 4px}.bp-route-card .bp-dest{color:#405964}.bp-route-card .bp-dest svg{color:#648a84}.bp-route-card .bp-dest code{color:#768990}.bp-route-card .bp-subdest{color:#53827c}.bp-route-card .bp-group:first-child .bp-dest{background:transparent;color:#405964}.bp-mobile-bar,.bp-more-sheet,.bp-mobile-context,.bp-mobile-top{display:none}
      @media(max-width:760px){.bp-nav-mock{display:block;padding-bottom:144px}.bp-side,.bp-top{display:none}.bp-mobile-top{height:52px;background:var(--navy);color:white;display:flex;align-items:center;justify-content:space-between;padding:0 14px}.bp-mobile-top .bp-brand{border:0;padding:0}.bp-mobile-top .bp-brand-mark{width:29px;height:29px}.bp-mobile-top .bp-brand strong{font-size:14px}.bp-mobile-context{display:flex;align-items:center;gap:6px;font-size:8px;color:#dfebed}.bp-mobile-context .bp-readonly{font-size:7px}.bp-body{padding:21px 14px}.bp-title{font-size:27px}.bp-intro{font-size:11px;margin-bottom:14px}.bp-areas{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.bp-area{padding:8px;min-height:39px;gap:6px}.bp-area b{font-size:9px}.bp-area i{width:18px;height:18px;font-size:7px}.bp-route-card{padding:12px 11px}.bp-route-head{align-items:flex-start;gap:7px}.bp-route-head span{text-align:right}.bp-note{font-size:8px;padding:8px}.bp-dest-grid{grid-template-columns:1fr 1fr;gap:8px 13px}.bp-group details>summary{padding:6px 3px;font-size:8px}.bp-dest{grid-template-columns:13px 1fr;gap:6px;padding:5px 2px;min-height:27px;font-size:9px;color:#344d5a}.bp-dest code{display:none}.bp-subdest{grid-column:2;color:#54847c;font-size:7px}.bp-group:first-child .bp-dest,.bp-group:nth-child(2) .bp-dest{background:transparent;color:#344d5a}.bp-more-sheet{display:block;position:fixed;z-index:5;left:7px;right:7px;bottom:64px;background:#fff;border:1px solid #cedbda;border-radius:14px 14px 8px 8px;padding:11px 11px 8px;max-height:62vh;overflow:auto;box-shadow:0 -12px 36px #142f3a25;transform:translateY(0);opacity:1;transition:transform .18s,opacity .18s}.bp-more-sheet.is-hidden{transform:translateY(14px);opacity:0;pointer-events:none}.bp-sheet-head{display:flex;align-items:center;justify-content:space-between;margin:0 0 6px;color:#1b394a;font-weight:750;font-size:11px}.bp-sheet-head button{border:0;background:#edf2ef;border-radius:6px;padding:5px;display:grid;place-items:center;color:#3e6263}.bp-mobile-bar{display:flex;position:fixed;z-index:6;bottom:0;left:0;right:0;background:#fff;border-top:1px solid #d7e1e0;box-shadow:0 -4px 18px #17364b14;height:64px;align-items:stretch}.bp-mobile-bar button{flex:1;border:0;background:transparent;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:9px;color:#6b7c83;font-weight:650}.bp-mobile-bar button svg{width:17px;height:17px}.bp-mobile-bar button.active{color:#237e7d}.bp-mobile-bar button:last-child{color:#a66e1e}.bp-nav-main{min-height:100vh}}
    `}</style>
    <aside className="bp-side">
      <div className="bp-brand"><div className="bp-brand-mark"><Building2 size={19}/></div><div><strong>BuildPro</strong><small>Owner workspace</small></div></div>
      <div className="bp-context"><Building2 size={14}/><span>All Businesses</span><b className="bp-readonly">Read-only</b><ChevronDown size={12}/></div>
      <DestinationList/>
      <div className="bp-side-foot"><span>Daily operations</span><CircleHelp size={13}/></div>
    </aside>
    <section className="bp-nav-main">
      <div className="bp-mobile-top"><div className="bp-brand"><div className="bp-brand-mark"><Building2 size={16}/></div><strong>BuildPro</strong></div><div className="bp-mobile-context"><span>All Businesses</span><b className="bp-readonly">Read-only</b><ChevronDown size={11}/></div></div>
      <header className="bp-top"><div className="bp-context-light"><Building2 size={13}/>All Businesses <span className="bp-readonly">Read-only</span><ChevronDown size={11}/></div><div className="bp-user" aria-label="Account">CW</div></header>
      <div className="bp-body">
        <div className="bp-kicker">Proposed navigation / owner</div>
        <h1 className="bp-title">Fewer choices up front. Every route within reach.</h1>
        <p className="bp-intro">Home and Work stay direct. People, Money, Tools, and Manage expand only when needed. The six area names remain familiar while the proposed Work map brings Jobs, Quotes, and Materials together.</p>
        <div className="bp-areas">{groups.map((g,i)=><div className="bp-area" key={g.title}><i>0{i+1}</i><b>{g.title}</b></div>)}</div>
        <div className="bp-route-card">
          <div className="bp-route-head"><h2>Proposed destination map</h2><span>Secondary groups expand on demand</span></div>
          <div className="bp-note"><b>Quotes is the single Work entry at /estimates.</b> It contains Build Quote, Aerial Quote, and Quote Center entry points. The direct /aerial-quote route remains compatible; it is not a separate Tools item.</div>
          <DestinationList compact/>
        </div>
      </div>
      <div className={`bp-more-sheet ${moreOpen ? "" : "is-hidden"}`} aria-label="More navigation drawer preview">
        <div className="bp-sheet-head"><span>More destinations</span><button aria-label="Close More drawer" onClick={()=>setMoreOpen(false)}><X size={14}/></button></div>
        <DestinationList compact/>
      </div>
      <nav className="bp-mobile-bar" aria-label="Owner mobile navigation">
        <button className="active"><Home/><span>Home</span></button><button><BriefcaseBusiness/><span>Jobs</span></button><button><Route/><span>Routes</span></button><button><ClipboardList/><span>Accounting</span></button><button onClick={()=>setMoreOpen(v=>!v)} aria-expanded={moreOpen}><Menu/><span>More</span></button>
      </nav>
    </section>
  </main>;
}
