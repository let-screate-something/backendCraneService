import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api } from "./api";
import { MachineForm } from "./MachineForm";
import type { Enquiry, Machine, MachineDraft, VehicleUpload } from "./types";

type ViewFilter = "all" | "rent" | "sale";
const money = (value: number | null) => value === null ? "On request" : `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value)}`;
const adminLogo = `${import.meta.env.BASE_URL}anika-logo.svg`;

function Login({ onLogin, serverAvailable }: { onLogin: (email: string, password: string) => Promise<void>; serverAvailable: boolean | null }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try { await onLogin(email, password); } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not sign in."); }
    finally { setBusy(false); }
  }

  return <main className="login-shell"><section className="login-card"><div className="login-brand"><img className="brand-mark" src={adminLogo} alt="" /><span>Anika <b>Enterprises</b><small>ADMINISTRATION</small></span></div><p className="eyebrow">Secure sign in</p><h1>Welcome back.</h1><p className="login-intro">Sign in to manage the equipment fleet.</p><p className={`server-status${serverAvailable === false ? " offline" : ""}`} role="status">{serverAvailable === null ? "Checking backend server…" : serverAvailable ? "Backend server connected." : "Backend server not reachable. Start the backend server before signing in."}</p><form onSubmit={submit} className="login-form"><label>Email address<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label><label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<span>→</span></button></form><small className="login-footnote">Admin access is configured in the API environment.</small></section><aside className="login-aside"><div><p className="eyebrow">Fleet control</p><h2>The machines<br />behind every<br /><em>big move.</em></h2><p>Manage availability, pricing and equipment details from one place.</p></div><span className="login-graphic">AE</span></aside></main>;
}

export function App() {
  const [email, setEmail] = useState("");
  const [machines, setMachines] = useState<Machine[]>([]);
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [activeView, setActiveView] = useState<"fleet" | "enquiries">("fleet");
  const [loading, setLoading] = useState(true);
  const [serverAvailable, setServerAvailable] = useState<boolean | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ViewFilter>("all");
  const [editing, setEditing] = useState<Machine | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [enquirySearch, setEnquirySearch] = useState("");
  const [enquiryFilter, setEnquiryFilter] = useState<"all" | "live" | "solved">("all");
  const [messageTarget, setMessageTarget] = useState<Enquiry | null>(null);
  const [messageChannel, setMessageChannel] = useState<"whatsapp" | "email">("whatsapp");
  const [messageText, setMessageText] = useState("");

  const loadMachines = useCallback(async () => {
    const result = await api.machines();
    setMachines(result.machines);
  }, []);

  const loadEnquiries = useCallback(async () => {
    const result = await api.enquiries();
    setEnquiries(result.enquiries);
  }, []);

  useEffect(() => {
    let active = true;
    api.health().then(async () => {
      if (!active) return;
      setServerAvailable(true);
      try {
        const user = await api.me();
        if (!active) return;
        setEmail(user.email);
        await Promise.all([loadMachines(), loadEnquiries()]);
      } catch { /* A reachable API can correctly return 401 when signed out. */ }
    }).catch(() => { if (active) setServerAvailable(false); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadEnquiries, loadMachines]);

  async function login(emailAddress: string, password: string) {
    const user = await api.login(emailAddress, password);
    setEmail(user.email);
    await Promise.all([loadMachines(), loadEnquiries()]);
  }

  async function logout() {
    await api.logout();
    setEmail(""); setMachines([]); setEnquiries([]);
  }

  async function changeEnquiryStatus(enquiry: Enquiry, status: Enquiry["status"]) {
    try {
      const result = await api.updateEnquiryStatus(enquiry.id, status);
      setEnquiries((current) => current.map((item) => item.id === enquiry.id ? result.enquiry : item));
      setNotice(status === "solved" ? "Enquiry marked solved." : "Enquiry reopened.");
      window.setTimeout(() => setNotice(""), 3200);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not update enquiry.");
      window.setTimeout(() => setNotice(""), 3200);
    }
  }

  async function saveMachine(draft: MachineDraft, files: VehicleUpload[]) {
    setSaving(true); setFormError("");
    try {
      if (editing) await api.updateMachine(editing.id, draft, files);
      else await api.createMachine(draft, files);
      await loadMachines();
      setEditing(undefined);
      setNotice(editing ? "Machine updated." : "Machine added to the fleet.");
      window.setTimeout(() => setNotice(""), 3200);
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : "Could not save this machine."); }
    finally { setSaving(false); }
  }

  async function deleteMachine(machine: Machine) {
    const registration = machine.registrationNumber || machine.name;
    if (!window.confirm(`Delete ${registration} and any linked rental or sale listing? This cannot be undone.`)) return;
    try {
      await api.deleteMachine(machine.id);
      await loadMachines();
      setNotice(`Vehicle ${registration} deleted from the fleet.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not delete this vehicle.");
    }
    window.setTimeout(() => setNotice(""), 4000);
  }

  const visibleMachines = useMemo(() => machines.filter((machine) => {
    const matchesMode = filter === "all" || (filter === "rent" ? machine.forRent : machine.forSale);
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || `${machine.name} ${machine.brand} ${machine.category} ${machine.branch}`.toLowerCase().includes(q);
    return matchesMode && matchesSearch;
  }), [machines, filter, search]);
  const visibleEnquiries = useMemo(() => enquiries.filter((enquiry) => {
    const query = enquirySearch.trim().toLowerCase();
    const matchesStatus = enquiryFilter === "all" || enquiry.status === enquiryFilter;
    const matchesQuery = !query || `${enquiry.name} ${enquiry.phone} ${enquiry.whatsapp ?? ""} ${enquiry.email ?? ""} ${enquiry.details ?? ""} ${enquiry.machineName ?? ""} ${enquiry.location ?? ""}`.toLowerCase().includes(query);
    return matchesStatus && matchesQuery;
  }), [enquiries, enquiryFilter, enquirySearch]);

  function composeMessage(enquiry: Enquiry, channel: "whatsapp" | "email") {
    setMessageTarget(enquiry);
    setMessageChannel(channel);
    setMessageText(`Hi ${enquiry.name},\n\nThanks for contacting Anika Enterprises${enquiry.machineName ? ` about ${enquiry.machineName}` : ""}. `);
  }

  function openMessageDraft() {
    if (!messageTarget) return;
    const subject = `Re: Your Anika Enterprises enquiry${messageTarget.machineName ? ` - ${messageTarget.machineName}` : ""}`;
    if (messageChannel === "email" && messageTarget.email) {
      window.location.href = `mailto:${messageTarget.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;
    } else {
      const rawPhone = messageTarget.whatsapp || messageTarget.phone;
      const phone = rawPhone.replace(/\D/g, "");
      window.open(`https://wa.me/${phone}?text=${encodeURIComponent(messageText)}`, "_blank", "noopener,noreferrer");
    }
    setMessageTarget(null);
  }

  if (loading) return <div className="loading-screen"><img className="loading-mark" src={adminLogo} alt="" /><p>Loading fleet workspace…</p></div>;
  if (!email) return <Login onLogin={login} serverAvailable={serverAvailable} />;

  const available = machines.filter((machine) => machine.status === "available").length;
  const rentals = machines.filter((machine) => machine.forRent).length;
  const sales = machines.filter((machine) => machine.forSale).length;

  return <div className="admin-shell">
    <aside className="sidebar"><div className="login-brand"><img className="brand-mark" src={adminLogo} alt="" /><span>Anika <b>Enterprises</b><small>ADMIN CONSOLE</small></span></div><div className="side-section-label">WORKSPACE</div><button className={`side-link ${activeView === "fleet" ? "active" : ""}`} onClick={() => setActiveView("fleet")}><span className="side-icon">▦</span> Fleet</button><button className={`side-link ${activeView === "enquiries" ? "active" : ""}`} onClick={() => setActiveView("enquiries")}><span className="side-icon">✉</span> Enquiries <span className="nav-count">{enquiries.filter((item) => item.status === "live").length}</span></button><div className="sidebar-bottom"><span className="sidebar-avatar">{email.slice(0, 1).toUpperCase()}</span><div className="sidebar-user"><b>Administrator</b><small>{email}</small></div><button className="logout-link" onClick={logout} aria-label="Sign out">↗</button></div></aside>
    <main className="admin-main"><header className="topbar"><div><p className="eyebrow">Anika Enterprises / Admin</p><h1>{activeView === "fleet" ? "Fleet overview" : "Customer enquiries"}</h1></div>{activeView === "fleet" && <button className="button button-primary add-machine" onClick={() => { setFormError(""); setEditing(null); }}>＋ Add machine</button>}</header>
      {activeView === "fleet" ? <>
      <section className="welcome-row"><div><h2>Equipment, at a glance.</h2><p>Manage the machines available for rent and sale.</p></div><span className="today-pill"><i /> Local inventory</span></section>
      <section className="stats-grid" aria-label="Fleet summary"><article className="stat-card"><span>Total machines</span><strong>{machines.length}</strong><small>Units in the inventory</small></article><article className="stat-card"><span>Available</span><strong>{available}</strong><small>Ready to be listed</small></article><article className="stat-card"><span>For rent</span><strong>{rentals}</strong><small>Rental listings</small></article><article className="stat-card"><span>For sale</span><strong>{sales}</strong><small>Dealership listings</small></article></section>
      <section className="fleet-panel"><div className="fleet-panel-head"><div><p className="eyebrow">Inventory</p><h2>Machines <span>{visibleMachines.length}</span></h2></div><label className="admin-search"><span>⌕</span><input aria-label="Search inventory" placeholder="Search equipment" value={search} onChange={(e) => setSearch(e.target.value)} /></label></div>
        <div className="fleet-toolbar"><div className="admin-tabs" role="tablist" aria-label="Listing type">{(["all", "rent", "sale"] as const).map((item) => <button key={item} role="tab" aria-selected={filter === item} className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item === "all" ? "All vehicles" : item === "rent" ? "For rent" : "For sale"}</button>)}</div><span className="sample-note">Live database</span></div>
        <div className="table-scroll"><table><thead><tr><th>Vehicle</th><th>Listing</th><th>Registration</th><th>Price</th><th>Status</th><th><span className="sr-only">Edit</span></th></tr></thead><tbody>
          {visibleMachines.map((machine) => <tr key={machine.id}><td><div className="machine-cell"><div className="table-photo">{machine.photos[0] ? <img src={machine.photos[0]} alt="" /> : <span>AE</span>}</div><div><b>{machine.name}</b><small>{machine.brand} · {machine.category}</small></div></div></td><td><div className="listing-tags">{machine.forRent && <span>Rent</span>}{machine.forSale && <span>Sale</span>}</div><small className="category-label">{machine.category}</small></td><td>{machine.registrationNumber}</td><td><b className="table-price">{machine.forRent && <span>{money(machine.rentPerHour)}<small> / hour</small></span>}{machine.forRent && machine.forSale && <i> · </i>}{machine.forSale && <span>{money(machine.salePrice)}</span>}{machine.forSale && <small> · {machine.unitsAvailable ?? 0} units</small>}</b></td><td><span className={`status-tag ${machine.status}`}>{machine.status === "maintenance" ? "Maintenance" : machine.status[0].toUpperCase() + machine.status.slice(1)}</span></td><td><div className="enquiry-actions"><button className="edit-button" onClick={() => { setFormError(""); setEditing(machine); }}>Edit</button><button className="edit-button delete-button" onClick={() => void deleteMachine(machine)}>Delete</button></div></td></tr>)}
          {!visibleMachines.length && <tr><td colSpan={6} className="no-machines">No machines found. Try another search or add a machine.</td></tr>}
        </tbody></table></div>
      <div className="table-footer">Showing {visibleMachines.length} of {machines.length} machines <span>Admin changes are saved to the fleet database.</span></div>
      </section>
      </> : <section className="fleet-panel enquiry-panel"><div className="fleet-panel-head"><div><p className="eyebrow">Inbox</p><h2>Queries <span>{enquiries.length}</span></h2></div><label className="admin-search"><span>⌕</span><input aria-label="Search enquiries" placeholder="Search customer or query" value={enquirySearch} onChange={(e) => setEnquirySearch(e.target.value)} /></label></div><div className="fleet-toolbar"><div className="admin-tabs" role="tablist" aria-label="Enquiry status">{(["all", "live", "solved"] as const).map((item) => <button key={item} role="tab" aria-selected={enquiryFilter === item} className={enquiryFilter === item ? "selected" : ""} onClick={() => setEnquiryFilter(item)}>{item === "all" ? "All queries" : item === "live" ? "Open" : "Solved"} ({item === "all" ? enquiries.length : enquiries.filter((entry) => entry.status === item).length})</button>)}</div><button className="edit-button" onClick={() => void loadEnquiries()}>Refresh</button></div><div className="table-scroll"><table><thead><tr><th>Query / customer</th><th>Vehicle</th><th>Type</th><th>Contact</th><th>Submitted</th><th>Status</th><th>Actions</th></tr></thead><tbody>{visibleEnquiries.map((enquiry) => <tr key={enquiry.id}><td className="query-cell"><b>{enquiry.details || "Enquiry"}</b><small>{enquiry.name}{enquiry.location ? ` · ${enquiry.location}` : ""}</small></td><td>{enquiry.machineName ?? "General query"}<small className="query-reg">{enquiry.registrationNumber ?? (enquiry.vehicleId ? "Registration unavailable" : "No vehicle selected")}</small></td><td><span className="listing-tags"><span>{enquiry.type}</span></span></td><td><a href={`tel:${enquiry.phone}`}>{enquiry.phone}</a>{enquiry.email && <small>{enquiry.email}</small>}{enquiry.whatsapp && <small>WhatsApp: {enquiry.whatsapp}</small>}</td><td>{new Date(enquiry.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}{enquiry.solvedAt && <small>Solved {new Date(enquiry.solvedAt).toLocaleDateString("en-IN")}</small>}</td><td><span className={`status-tag ${enquiry.status === "live" ? "maintenance" : "available"}`}>{enquiry.status}</span></td><td><div className="enquiry-actions">{(enquiry.whatsapp || enquiry.phone) && <button className="edit-button" onClick={() => composeMessage(enquiry, "whatsapp")}>WhatsApp</button>}{enquiry.email && <button className="edit-button" onClick={() => composeMessage(enquiry, "email")}>Email</button>}<button className="edit-button" onClick={() => void changeEnquiryStatus(enquiry, enquiry.status === "live" ? "solved" : "live")}>{enquiry.status === "live" ? "Mark solved" : "Reopen"}</button></div></td></tr>)}{!visibleEnquiries.length && <tr><td colSpan={7} className="no-machines">{enquiries.length ? "No queries match these filters." : "No enquiries yet."}</td></tr>}</tbody></table></div><div className="table-footer">Showing {visibleEnquiries.length} of {enquiries.length} enquiries. <span>Messages open as editable drafts in WhatsApp or your email app.</span></div></section>}
      {notice && <div className="toast" role="status">✓ {notice}</div>}
      {messageTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMessageTarget(null); }}><section className="message-modal" role="dialog" aria-modal="true" aria-labelledby="message-title"><div className="modal-head"><div><p className="kicker">Reply to {messageTarget.name}</p><h2 id="message-title">Write a message</h2></div><button type="button" className="icon-button" onClick={() => setMessageTarget(null)} aria-label="Close message">×</button></div><div className="message-form"><label>Send with<select value={messageChannel} onChange={(event) => setMessageChannel(event.target.value as "whatsapp" | "email")}><option value="whatsapp" disabled={!messageTarget.whatsapp && !messageTarget.phone}>WhatsApp · {messageTarget.whatsapp || messageTarget.phone}</option><option value="email" disabled={!messageTarget.email}>Email · {messageTarget.email || "No email supplied"}</option></select></label><label>Message<textarea rows={8} maxLength={2000} value={messageText} onChange={(event) => setMessageText(event.target.value)} /></label><small className="helper-text">This opens an editable draft. You’ll review and send it in WhatsApp or your email app.</small><div className="form-actions"><button className="button button-muted" onClick={() => setMessageTarget(null)}>Cancel</button><button className="button button-primary" disabled={!messageText.trim()} onClick={openMessageDraft}>Open {messageChannel === "email" ? "email" : "WhatsApp"} draft <span>↗</span></button></div></div></section></div>}
      {editing !== undefined && <MachineForm machine={editing} onSave={saveMachine} onCancel={() => setEditing(undefined)} saving={saving} error={formError} />}
    </main>
  </div>;
}
