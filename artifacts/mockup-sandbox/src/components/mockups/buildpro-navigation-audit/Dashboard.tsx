import { useState } from "react";
import {
  ArrowRight, Bell, BriefcaseBusiness, CalendarDays, Check,
  CircleAlert, ClipboardCheck, FileCheck2, FileText, HardHat, MapPin, Package,
  Receipt, Route, ShieldCheck, Wallet, Wrench, Award, ScrollText, Image,
} from "lucide-react";

const actions = [
  { label: "New Job", detail: "Start a work order", icon: BriefcaseBusiness },
  { label: "Scan Receipt", detail: "Add an expense", icon: Receipt },
  { label: "Route Plan", detail: "Arrange today’s stops", icon: Route },
  { label: "Owner Withdrawal", detail: "Record a payment", icon: Wallet },
];

const toolbox = [
  { label: "Materials", detail: "Catalog", route: "/materials", icon: Package },
  { label: "Trim-Out Catalog", detail: "Browse items", route: "/trim-out-catalog", icon: Image },
  { label: "Equipment & Assets", detail: "Find · inventory · assets", route: "/equipment", icon: Wrench },
  { label: "Bids & Contracts", detail: "Review opportunities", route: "/bids", icon: ScrollText },
  { label: "Grants", detail: "Explore programs", route: "/grants", icon: Award },
];

export function Dashboard() {
  const [notice, setNotice] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const toggleTask = (task: string) => setChecked(prev => prev.includes(task) ? prev.filter(item => item !== task) : [...prev, task]);
  return <main className="bp-dash">
    <style>{`
      .bp-dash{--navy:#122d40;--teal:#287f7b;--amber:#d8952d;--ink:#203746;--line:#dce4e3;--mist:#f2f5f1;min-height:100vh;background:var(--mist);color:var(--ink);padding:clamp(15px,2.5vw,29px);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
      .bp-dash *{box-sizing:border-box}.bp-dash-shell{max-width:1180px;margin:0 auto}.bp-dash-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}.bp-greeting{display:flex;align-items:center;gap:10px}.bp-mark{width:34px;height:34px;border-radius:9px;background:var(--navy);color:#e2a743;display:grid;place-items:center;font-size:10px;font-weight:850}.bp-greeting small{display:block;color:#76868b;text-transform:uppercase;letter-spacing:.14em;font-weight:750;font-size:8px}.bp-greeting h1{font-family:Georgia,serif;font-weight:500;font-size:23px;letter-spacing:-.04em;margin:2px 0 0;color:#173547}.bp-top-right{display:flex;align-items:center;gap:8px}.bp-context-dash{border:1px solid #d4dfdd;border-radius:8px;background:#fff;padding:7px 9px;font-size:9px;color:#49616a;display:flex;gap:7px;align-items:center}.bp-ro{font-size:8px;background:#faf2e1;color:#8b6526;border:1px solid #ecd8ae;border-radius:12px;padding:3px 5px;font-weight:750}.bp-bell{border:1px solid var(--line);background:#fff;color:#557078;width:31px;height:31px;border-radius:8px;display:grid;place-items:center}.bp-build{background:#dca13b;color:#1d3542;border:0;border-radius:8px;padding:9px 12px;font-weight:800;font-size:10px;display:flex;align-items:center;gap:7px;cursor:pointer}
      .bp-lead{background:var(--navy);color:#eff6f4;border-radius:13px;position:relative;overflow:hidden;padding:17px 21px;display:flex;justify-content:space-between;gap:16px;align-items:center;box-shadow:0 12px 26px #16384b18}.bp-lead:after{content:"";position:absolute;width:230px;height:230px;border:1px solid #5ea9a333;border-radius:50%;right:18%;top:-167px;box-shadow:0 0 0 22px #5ea9a311,0 0 0 46px #5ea9a30c}.bp-lead-copy{position:relative;z-index:1}.bp-eyebrow{display:flex;align-items:center;gap:7px;color:#9ac7c1;text-transform:uppercase;font-size:8px;letter-spacing:.14em;font-weight:800}.bp-lead h2{font-family:Georgia,serif;font-size:22px;letter-spacing:-.04em;font-weight:500;margin:7px 0 4px}.bp-lead p{max-width:540px;margin:0;color:#c1d0d1;font-size:10px;line-height:1.55}.bp-demo-tag{font-size:7px;text-transform:uppercase;letter-spacing:.1em;color:#d5bc83;background:#ffffff10;border:1px solid #ffffff24;padding:5px 7px;border-radius:20px;position:absolute;right:12px;top:10px}
      .bp-dashboard-grid{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(310px,.85fr);gap:12px;margin-top:12px;align-items:start}.bp-col{display:grid;gap:11px}.bp-panel{border:1px solid var(--line);background:#fff;border-radius:11px;overflow:hidden}.bp-panel-head{padding:12px 14px 9px;display:flex;align-items:flex-start;justify-content:space-between;gap:9px}.bp-panel-head h3{font-size:12px;margin:0;color:#1e3b4b}.bp-panel-head p{margin:3px 0 0;color:#829096;font-size:9px}.bp-head-mark{color:#60837d}.bp-line{display:flex;align-items:center;gap:10px;padding:9px 14px;border-top:1px solid #edf0ee}.bp-line-icon{width:27px;height:27px;border-radius:8px;display:grid;place-items:center;background:#edf4f0;color:#39847b;flex-shrink:0}.bp-line-copy{flex:1;min-width:0}.bp-line-copy b{display:block;font-size:10px}.bp-line-copy small{display:block;color:#7c8b91;font-size:8px;margin-top:3px}.bp-meta{font-size:8px;font-weight:750;color:#94661d;background:#fbf4e5;border-radius:20px;padding:4px 7px;white-space:nowrap}.bp-meta.red{color:#9c5b47;background:#f9eeeb}.bp-task-check{width:18px;height:18px;border:1px solid #cad9d3;background:white;color:#428077;border-radius:5px;display:grid;place-items:center;padding:0;cursor:pointer}.bp-task-check.on{background:#e7f2ed}.bp-progress{height:4px;background:#e8eeeb;border-radius:5px;margin-top:7px;overflow:hidden}.bp-progress i{display:block;height:100%;background:var(--teal);border-radius:5px}.bp-line-action{border:1px solid #d8e3df;color:#3e716c;background:#fff;border-radius:7px;padding:6px 8px;font-size:8px;font-weight:750;cursor:pointer}
      .bp-private{display:inline-flex;align-items:center;gap:4px;font-size:7px;font-weight:800;color:#82601f;background:#fbf3e2;border:1px solid #ead8b2;border-radius:20px;padding:4px 6px;white-space:nowrap}.bp-schedule{padding:0 14px 9px}.bp-stop{display:flex;gap:9px;padding:8px 0;border-top:1px solid #edf0ee}.bp-time{width:35px;color:#527c79;font-size:8px;font-weight:800;padding-top:2px}.bp-stop b{font-size:9px;display:block}.bp-stop small{font-size:8px;color:#819095;display:flex;align-items:center;gap:3px;margin-top:3px}
      .bp-health{padding:0 13px 12px}.bp-health-context{display:flex;justify-content:space-between;gap:8px;margin:0 0 8px;color:#788a8d;font-size:8px}.bp-health-context b{color:#657b7a;font-weight:750}.bp-health-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.bp-stat{border:1px solid #e8ece9;background:#f8faf7;border-radius:8px;padding:8px}.bp-stat span{display:block;color:#829097;font-size:8px}.bp-stat b{display:block;color:#214253;font-size:13px;margin-top:4px}.bp-stat small{font-size:7px;color:#728682}.bp-score{margin-top:8px;padding:8px 9px;display:flex;align-items:center;gap:9px;border-radius:8px;background:#f4f8f5}.bp-score-ring{width:30px;height:30px;border:3px solid #dceae2;border-top-color:#418c78;border-right-color:#418c78;border-radius:50%;display:grid;place-items:center;color:#377c6c;font-weight:800;font-size:8px}.bp-score b{font-size:9px}.bp-score small{display:block;color:#788a89;font-size:7px;margin-top:2px}
      .bp-quick,.bp-toolbox{padding:12px 13px}.bp-quick h3,.bp-toolbox h3{font-size:12px;margin:0;color:#1e3b4b}.bp-quick>p,.bp-toolbox>p{font-size:8px;color:#7c8b91;margin:3px 0 9px}.bp-quick-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}.bp-quick button{min-height:43px;text-align:left;background:#fafbf8;border:1px solid #e2e8e4;border-radius:8px;padding:7px;display:flex;align-items:center;gap:7px;color:#344d59;cursor:pointer;transition:transform .18s,background .18s}.bp-quick button:hover,.bp-tool button:hover{transform:translateY(-1px);background:#f1f6f0}.bp-quick-icon{width:23px;height:23px;border-radius:7px;background:#e2efec;color:#347e78;display:grid;place-items:center;flex-shrink:0}.bp-quick button b{display:block;font-size:8px}.bp-quick button small{display:block;font-size:7px;color:#859197;margin-top:2px}
      .bp-tool-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:5px}.bp-tool{min-height:36px;text-align:left;background:#fafbf8;border:1px solid #e2e8e4;border-radius:7px;padding:6px 7px;display:flex;align-items:center;gap:7px;color:#344d59;cursor:pointer;transition:transform .18s,background .18s}.bp-tool svg{color:#54827c;flex-shrink:0}.bp-tool b{display:block;font-size:8px}.bp-tool small{display:block;color:#879296;font-size:7px;margin-top:2px}.bp-notice{margin-top:9px;padding:8px 10px;border-radius:8px;background:#e8f2ef;color:#2e7069;font-size:9px}
      .bp-secondary-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.bp-secondary-panel{background:#fff;border:1px solid var(--line);border-radius:11px;overflow:hidden}.bp-secondary-head{display:flex;justify-content:space-between;align-items:center;padding:11px 13px 8px}.bp-secondary-head h3{font-size:11px;margin:0;color:#1e3b4b}.bp-secondary-head p{font-size:7px;color:#829096;margin:3px 0 0}.bp-sample-pill{font-size:7px;color:#866221;background:#fbf4e5;border:1px solid #ecdcb8;border-radius:20px;padding:4px 6px;white-space:nowrap;font-weight:750}.bp-withdraw-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:0 12px 11px}.bp-withdraw-stat{border:1px solid #e8ece9;background:#f8faf7;border-radius:8px;padding:8px}.bp-withdraw-stat span{display:block;color:#829097;font-size:7px;text-transform:uppercase;letter-spacing:.06em;font-weight:750}.bp-withdraw-stat b{display:block;color:#214253;font-size:13px;margin-top:4px}.bp-withdraw-stat small{display:block;font-size:7px;color:#728682;margin-top:2px}.bp-activity-list{padding:0 12px 8px}.bp-activity-row{display:flex;align-items:center;gap:8px;padding:7px 0;border-top:1px solid #edf0ee}.bp-activity-icon{width:23px;height:23px;border-radius:7px;background:#eaf2ef;color:#458178;display:grid;place-items:center;flex-shrink:0}.bp-activity-row b{display:block;font-size:8px;color:#344d59}.bp-activity-row small{display:block;font-size:7px;color:#849195;margin-top:2px}.bp-activity-row time{margin-left:auto;font-size:7px;color:#7d8b8d;white-space:nowrap}
      @media(max-width:740px){.bp-dash{padding:13px 11px 22px}.bp-dash-top{align-items:flex-start;margin-bottom:12px}.bp-greeting{gap:7px}.bp-mark{width:29px;height:29px}.bp-greeting h1{font-size:19px}.bp-greeting small{font-size:7px}.bp-top-right{gap:5px}.bp-context-dash{padding:6px 7px;font-size:8px}.bp-context-dash .bp-ro{display:none}.bp-build{padding:7px 8px;font-size:8px;gap:4px}.bp-bell{display:none}.bp-lead{padding:15px 13px}.bp-lead h2{font-size:20px;max-width:260px}.bp-lead p{font-size:9px;padding-right:3px}.bp-demo-tag{top:9px;right:9px;font-size:6px}.bp-dashboard-grid{grid-template-columns:1fr;gap:9px;margin-top:9px}.bp-col{gap:9px}.bp-panel-head{padding:11px 12px 8px}.bp-line{padding:8px 11px;gap:8px}.bp-line-icon{width:25px;height:25px}.bp-line-copy b{font-size:9px}.bp-line-copy small{font-size:7px}.bp-meta{font-size:7px;padding:4px 5px}.bp-schedule{padding:0 12px 8px}.bp-health{padding:0 10px 10px}.bp-health-grid{gap:4px}.bp-stat{padding:7px 6px}.bp-stat b{font-size:11px}.bp-stat span,.bp-stat small{font-size:7px}.bp-quick,.bp-toolbox{padding:11px}.bp-quick-grid{gap:5px}.bp-quick button{min-height:41px;padding:6px}.bp-quick button b,.bp-tool b{font-size:7px}.bp-quick button small,.bp-tool small{font-size:6px}.bp-tool-grid{gap:4px}.bp-tool{padding:6px;min-height:35px}.bp-panel-head h3{font-size:11px}.bp-secondary-grid{grid-template-columns:1fr;gap:9px;margin-top:9px}.bp-secondary-head{padding:10px 11px 7px}.bp-withdraw-summary{padding:0 10px 9px;gap:5px}.bp-withdraw-stat{padding:7px}.bp-withdraw-stat b{font-size:12px}.bp-activity-list{padding:0 10px 7px}}
    `}</style>
    <div className="bp-dash-shell">
      <header className="bp-dash-top">
        <div className="bp-greeting"><div className="bp-mark">BP</div><div><small>BuildPro / Owner home</small><h1>Good morning, Willard.</h1></div></div>
        <div className="bp-top-right"><div className="bp-context-dash"><span>All Businesses</span><span className="bp-ro">Read-only</span></div><button className="bp-build" onClick={()=>setNotice("Preview only · Build Quote opens the unified Quotes workspace at /estimates.")}>Build Quote <ArrowRight size={12}/></button><button className="bp-bell" aria-label="Notifications" onClick={()=>setNotice("Illustrative notification preview.")}><Bell size={14}/></button></div>
      </header>
      <section className="bp-lead"><span className="bp-demo-tag">Sample · not live</span><div className="bp-lead-copy"><div className="bp-eyebrow"><CircleAlert size={12}/>Next action</div><h2>Two follow-ups are due today.</h2><p>Clear the internal reminders, then pick up the active job or private estimate already in progress.</p></div></section>
      <div className="bp-dashboard-grid">
        <div className="bp-col">
          <section className="bp-panel">
            <div className="bp-panel-head"><div><h3>Needs Attention</h3><p>Items that may need a decision or follow-through.</p></div><CircleAlert className="bp-head-mark" size={16}/></div>
            <div className="bp-line"><span className="bp-line-icon"><CalendarDays size={13}/></span><span className="bp-line-copy"><b>Prospect follow-ups</b><small>2 internal reminders due today</small></span><span className="bp-meta">Due today</span></div>
            <div className="bp-line"><span className="bp-line-icon"><FileText size={13}/></span><span className="bp-line-copy"><b>Outstanding invoices</b><small>1 overdue · review in Accounting</small></span><span className="bp-meta red">$1,840</span></div>
            <div className="bp-line"><span className="bp-line-icon"><ShieldCheck size={13}/></span><span className="bp-line-copy"><b>Compliance item</b><small>Renewal due in 6 days</small></span><span className="bp-meta">Soon</span></div>
          </section>
          <section className="bp-panel">
            <div className="bp-panel-head"><div><h3>Tasks</h3><p>Small follow-through items</p></div><ClipboardCheck className="bp-head-mark" size={16}/></div>
            {["Confirm materials delivery","Finish job checklist photos"].map((task,i)=><div className="bp-line" key={task}><button className={`bp-task-check ${checked.includes(task)?"on":""}`} aria-label={`${checked.includes(task)?"Uncheck":"Complete"} ${task}`} onClick={()=>toggleTask(task)}>{checked.includes(task)&&<Check size={12}/>}</button><span className="bp-line-copy"><b style={{textDecoration:checked.includes(task)?"line-through":"none"}}>{task}</b><small>{i===0?"Job 024 · today":"Job 024 · this week"}</small></span><span className="bp-meta">{i===0?"Today":"Upcoming"}</span></div>)}
          </section>
          <section className="bp-panel">
            <div className="bp-panel-head"><div><h3>Today’s Schedule</h3><p>Route stops at a glance</p></div><Route className="bp-head-mark" size={16}/></div>
            <div className="bp-schedule"><div className="bp-stop"><span className="bp-time">8:30</span><div><b>Site measure</b><small><MapPin size={9}/> Job location · North side</small></div></div><div className="bp-stop"><span className="bp-time">11:00</span><div><b>Materials pickup</b><small><MapPin size={9}/> Supplier stop · East district</small></div></div><div className="bp-stop"><span className="bp-time">14:00</span><div><b>Project check-in</b><small><MapPin size={9}/> Job location · West district</small></div></div></div>
          </section>
        </div>
        <div className="bp-col">
          <section className="bp-panel">
            <div className="bp-panel-head"><div><h3>Continue Working</h3><p>Resume a job or a private estimating draft.</p></div><HardHat className="bp-head-mark" size={16}/></div>
            <div className="bp-line"><span className="bp-line-icon"><BriefcaseBusiness size={13}/></span><span className="bp-line-copy"><b>Kitchen refresh · Job 024</b><small>Checklist · 6 of 9 complete</small><div className="bp-progress"><i style={{width:"67%"}}/></div></span><button className="bp-line-action" onClick={()=>setNotice("Preview only · continue in Jobs.")}>Continue</button></div>
            <div className="bp-line"><span className="bp-line-icon"><FileCheck2 size={13}/></span><span className="bp-line-copy"><b>Kitchen refresh · Draft quote</b><small><span className="bp-private">PRIVATE · NOT SENT</span> · estimate in progress</small></span><button className="bp-line-action" onClick={()=>setNotice("Preview only · resume the draft in Quotes.")}>Resume</button></div>
          </section>
          <section className="bp-panel">
            <div className="bp-panel-head"><div><h3>Business Health</h3><p>Operational snapshot · illustrative values</p></div><Wallet className="bp-head-mark" size={16}/></div>
            <div className="bp-health"><div className="bp-health-context"><b>All Businesses · Read-only</b><span>Nov 19, 2026 · sample period</span></div><div className="bp-health-grid"><div className="bp-stat"><span>Revenue</span><b>$18,426</b><small>month to date</small></div><div className="bp-stat"><span>Expenses</span><b>$12,873</b><small>month to date</small></div><div className="bp-stat"><span>Operational net</span><b>$5,553</b><small>before write-offs</small></div><div className="bp-stat"><span>Active jobs</span><b>7</b><small>current</small></div></div><div className="bp-score"><div className="bp-score-ring">78</div><div><b>Business Score · steady</b><small>Illustrative sample score, not connected to live data.</small></div></div></div>
          </section>
          <section className="bp-panel">
            <div className="bp-quick"><h3>Quick Actions</h3><p>Frequent starts, each continues in its existing area.</p><div className="bp-quick-grid">{actions.map(({label,detail,icon:Icon})=><button key={label} onClick={()=>setNotice(`Preview only · ${label} opens its existing BuildPro destination.`)}><span className="bp-quick-icon"><Icon size={12}/></span><span><b>{label}</b><small>{detail}</small></span></button>)}</div></div>
          </section>
          <section className="bp-panel">
            <div className="bp-toolbox"><h3>Toolbox</h3><p>Specialized tools, kept separate from quick actions.</p><div className="bp-tool-grid">{toolbox.map(({label,detail,route,icon:Icon})=><button className="bp-tool" key={label} onClick={()=>setNotice(`Preview only · ${label} is available at ${route}.`)}><Icon size={12}/><span><b>{label}</b><small>{detail}</small></span></button>)}</div></div>
          </section>
          {notice&&<div role="status" className="bp-notice">{notice}</div>}
        </div>
      </div>
      <section className="bp-secondary-grid" aria-label="Additional dashboard summaries">
        <article className="bp-secondary-panel">
          <div className="bp-secondary-head"><div><h3>Owner Withdrawals</h3><p>Money withdrawn from the business</p></div><span className="bp-sample-pill">Illustrative sample</span></div>
          <div className="bp-withdraw-summary">
            <div className="bp-withdraw-stat"><span>Earned</span><b>$24,680</b><small>From completed and active jobs</small></div>
            <div className="bp-withdraw-stat"><span>Taken Out</span><b>$4,850</b><small>Withdrawn</small></div>
            <div className="bp-withdraw-stat"><span>Owed to You</span><b>$19,830</b><small>Still owed</small></div>
          </div>
        </article>
        <article className="bp-secondary-panel">
          <div className="bp-secondary-head"><div><h3>Recent Activity</h3><p>Latest business events</p></div><span className="bp-sample-pill">Sample events</span></div>
          <div className="bp-activity-list">
            <div className="bp-activity-row"><span className="bp-activity-icon"><Receipt size={11}/></span><span><b>Expense recorded · materials</b><small>Supply purchase logged</small></span><time>Nov 19 · 9:10</time></div>
            <div className="bp-activity-row"><span className="bp-activity-icon"><FileText size={11}/></span><span><b>Invoice payment received</b><small>Payment applied to open balance</small></span><time>Nov 18 · 3:42</time></div>
            <div className="bp-activity-row"><span className="bp-activity-icon"><Wallet size={11}/></span><span><b>Owner withdrawal recorded</b><small>Capital activity updated</small></span><time>Nov 17 · 11:26</time></div>
          </div>
        </article>
      </section>
    </div>
  </main>;
}
