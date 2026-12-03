import { useEffect, useMemo, useState } from 'react';
import './styles.css';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';
const TODAY = new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
const TYPE_LABELS = { vaccine: 'Vaccine', vet_visit: 'Vet visit', medication: 'Medication', weight: 'Weight', note: 'Note' };

async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}/api${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
  });
  const contentType = response.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(body?.error ?? `Request failed (${response.status})`);
  return body;
}

function formatDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}

function initials(name) { return name.trim().slice(0, 2).toUpperCase(); }
function petEmoji(species) {
  return { Dog: '🐶', Cat: '🐱', Bird: '🐦', Other: '🐾' }[species] ?? '🐾';
}

function PetForm({ onCreated, onCancel, onError }) {
  const [form, setForm] = useState({ name: '', species: 'Dog', breed: '', birthDate: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault(); onError(''); setBusy(true);
    try { onCreated(await api('/pets', { method: 'POST', body: JSON.stringify(form) })); }
    catch (error) { onError(error.message); }
    finally { setBusy(false); }
  };

  return <form className="panel form" onSubmit={submit}>
    <div className="section-heading"><div><span className="eyebrow">New profile</span><h1>Add a pet</h1></div><button className="icon-button" type="button" onClick={onCancel} aria-label="Close">×</button></div>
    <label>Name<input required maxLength="80" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Moly" /></label>
    <div className="form-grid">
      <label>Species<select value={form.species} onChange={(e) => setForm({ ...form, species: e.target.value })}><option>Dog</option><option>Cat</option><option>Bird</option><option>Other</option></select></label>
      <label>Breed<input maxLength="80" value={form.breed} onChange={(e) => setForm({ ...form, breed: e.target.value })} placeholder="Golden retriever" /></label>
    </div>
    <label>Birth date<input type="date" max={TODAY} value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></label>
    <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Create pet profile'}</button>
  </form>;
}

function RecordForm({ pet, onCreated, onCancel, onError }) {
  const [form, setForm] = useState({ recordType: 'vet_visit', title: '', occurredOn: TODAY, notes: '', weightKg: '', nextDueDate: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault(); onError(''); setBusy(true);
    try { onCreated(await api(`/pets/${pet.id}/records`, { method: 'POST', body: JSON.stringify(form) })); }
    catch (error) { onError(error.message); }
    finally { setBusy(false); }
  };

  return <form className="panel form" onSubmit={submit}>
    <div className="section-heading"><div><span className="eyebrow">{pet.name}</span><h1>Add health record</h1></div><button className="icon-button" type="button" onClick={onCancel} aria-label="Close">×</button></div>
    <div className="form-grid">
      <label>Type<select value={form.recordType} onChange={(e) => setForm({ ...form, recordType: e.target.value, weightKg: '', nextDueDate: '' })}>{Object.entries(TYPE_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <label>Date<input required type="date" max={TODAY} value={form.occurredOn} onChange={(e) => setForm({ ...form, occurredOn: e.target.value })} /></label>
    </div>
    <label>Title<input required maxLength="120" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Annual wellness exam" /></label>
    {form.recordType === 'weight' && <label>Weight (kg)<input required type="number" min="0.01" max="999" step="0.01" value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} /></label>}
    {form.recordType === 'vaccine' && <label>Next dose due<input type="date" min={form.occurredOn} value={form.nextDueDate} onChange={(e) => setForm({ ...form, nextDueDate: e.target.value })} /></label>}
    <label>Notes<textarea maxLength="4000" rows="4" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Add details, medication instructions or observations…" /></label>
    <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Add to timeline'}</button>
  </form>;
}

function UploadButton({ recordId, onUploaded, onError }) {
  const [busy, setBusy] = useState(false);
  const selectFile = async (event) => {
    const file = event.target.files?.[0]; if (!file) return;
    setBusy(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('The file must be 5 MB or smaller.');
      const dataBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(file);
      });
      onUploaded(await api(`/records/${recordId}/attachments`, { method: 'POST', body: JSON.stringify({ fileName: file.name, contentType: file.type, dataBase64 }) }));
    } catch (error) { onError(error.message); }
    finally { setBusy(false); event.target.value = ''; }
  };
  return <label className="file-button">{busy ? 'Uploading…' : '+ Add file'}<input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} onChange={selectFile} /></label>;
}

function Timeline({ records, onUploaded, onError }) {
  if (!records.length) return <div className="empty"><span>＋</span><h3>No health records yet</h3><p>Add the first visit, vaccine, medication or weight entry.</p></div>;
  return <div className="timeline">{records.map((record) => <article className="timeline-item" key={record.id}>
    <div aria-hidden="true" className={`type-icon ${record.recordType}`}>{record.recordType === 'vaccine' ? '✦' : record.recordType === 'weight' ? '↗' : '●'}</div>
    <div className="record-card">
      <div className="record-top"><div><span className="record-type">{TYPE_LABELS[record.recordType]}</span><h3>{record.title}</h3></div><time>{formatDate(record.occurredOn)}</time></div>
      {record.notes && <p>{record.notes}</p>}
      <div className="record-meta">{record.weightKg && <span>{record.weightKg} kg</span>}{record.nextDueDate && <span>Next due {formatDate(record.nextDueDate)}</span>}</div>
      <div className="attachments">{record.attachments.map((file) => <a key={file.id} href={`${API_BASE}/api/attachments/${file.id}`} target="_blank" rel="noreferrer">▱ {file.fileName}</a>)}<UploadButton recordId={record.id} onUploaded={(file) => onUploaded(record.id, file)} onError={onError} /></div>
    </div>
  </article>)}</div>;
}

function Vitals({ records }) {
  // records arrive newest first
  const visit = records.find((r) => r.recordType === 'vet_visit');
  const weight = records.find((r) => r.weightKg);
  const dueDates = records.filter((r) => r.recordType === 'vaccine' && r.nextDueDate).map((r) => r.nextDueDate).sort();
  const due = dueDates.find((date) => date >= TODAY) ?? dueDates.at(-1);
  return <section className="stats vitals" aria-label="Pet summary">
    <div><span>Next vaccine</span><strong>{due ? formatDate(due) : 'None set'}</strong></div>
    <div><span>Last vet visit</span><strong>{visit ? formatDate(visit.occurredOn) : 'None yet'}</strong></div>
    <div><span>Latest weight</span><strong>{weight ? `${weight.weightKg} kg` : 'None yet'}</strong></div>
  </section>;
}

export default function App() {
  const [health, setHealth] = useState(null); const [pets, setPets] = useState([]); const [records, setRecords] = useState([]);
  const [alerts, setAlerts] = useState([]); const [selectedId, setSelectedId] = useState(null); const [view, setView] = useState('dashboard');
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const selectedPet = useMemo(() => pets.find((pet) => pet.id === selectedId) ?? null, [pets, selectedId]);
  const [recordsLoading, setRecordsLoading] = useState(false);

  useEffect(() => {
    api('/health').then(setHealth).catch(() => setHealth({ status: 'degraded' }));
    Promise.all([api('/pets'), api('/alerts')])
      .then(([petList, alertList]) => { setPets(petList); setAlerts(alertList); setSelectedId(petList[0]?.id ?? null); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    setRecords([]);
    if (!selectedId) return undefined;
    let current = true;
    setRecordsLoading(true);
    api(`/pets/${selectedId}/records`)
      .then((list) => { if (current) setRecords(list); })
      .catch((e) => { if (current) setError(e.message); })
      .finally(() => { if (current) setRecordsLoading(false); });
    return () => { current = false; };
  }, [selectedId]);

  const guard = (action) => async (...args) => { setError(''); try { await action(...args); } catch (requestError) { setError(requestError.message); } };
  const petCreated = guard(async (pet) => { setPets((current) => [...current, pet]); setSelectedId(pet.id); setRecords([]); setView('dashboard'); });
  const recordCreated = guard(async (record) => {
    setRecords((current) => [record, ...current].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn)));
    setPets((current) => current.map((pet) => pet.id === selectedId ? { ...pet, recordCount: pet.recordCount + 1 } : pet));
    setView('dashboard'); setAlerts(await api('/alerts'));
  });
  const fileUploaded = (recordId, file) => setRecords((current) => current.map((record) => record.id === recordId ? { ...record, attachments: [...record.attachments, file] } : record));

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#top" onClick={() => setView('dashboard')}><span className="brand-mark" aria-hidden="true">🐾</span><span>Moly's Log<small>Happy pets, healthy stories</small></span></a><div className="top-actions"><span role="status" className={`cloud-status ${health?.status === 'ok' ? 'online' : ''}`}><i />{!health ? 'Checking cloud' : health.status === 'ok' ? 'All synced' : 'Cloud degraded'}</span><button className="secondary" onClick={() => setView('pet')}><span aria-hidden="true">＋</span> Add pet</button></div></header>
    <aside className="sidebar"><span className="nav-label">My pet family</span><nav aria-label="My pets">{pets.map((pet) => <button aria-current={selectedId === pet.id ? 'true' : undefined} className={selectedId === pet.id ? 'pet-nav active' : 'pet-nav'} key={pet.id} onClick={() => { setSelectedId(pet.id); setView('dashboard'); }}><span className="pet-avatar" aria-hidden="true"><span>{petEmoji(pet.species)}</span><small>{initials(pet.name)}</small></span><span>{pet.name}<small>{pet.species}{pet.breed ? ` · ${pet.breed}` : ''}</small></span><b aria-label={`${pet.recordCount} records`}>{pet.recordCount}</b></button>)}{!pets.length && !loading && <p className="sidebar-empty">Add your first pet to begin.</p>}</nav><div className="privacy-note"><span aria-hidden="true">🔒</span><div><strong>Safe & private</strong><small>Files are served securely through the API.</small></div></div></aside>
    <main id="top" className="content">
      {error && <div className="error-banner" role="alert"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}>×</button></div>}
      {loading ? <div className="loading" role="status">Loading Moly's Log…</div> : view === 'pet' ? <PetForm onError={setError} onCreated={petCreated} onCancel={() => setView('dashboard')} /> : view === 'record' && selectedPet ? <RecordForm onError={setError} pet={selectedPet} onCreated={recordCreated} onCancel={() => setView('dashboard')} /> : <>
        <section className="hero"><div className="hero-copy"><span className="eyebrow">Health overview</span><h1>{selectedPet ? `${selectedPet.name}'s happy story` : 'Welcome to Moly’s Log'}</h1><p>{selectedPet ? 'Visits, vaccines and little milestones — all together.' : 'Create a pet profile to start a medical timeline.'}</p>{selectedPet ? <button className="primary" onClick={() => setView('record')}><span aria-hidden="true">＋</span> Add health record</button> : <button className="primary" onClick={() => setView('pet')}>Add your first pet</button>}</div><div className="hero-pet" aria-hidden="true"><span>{selectedPet ? petEmoji(selectedPet.species) : '🐾'}</span><i>♡</i></div></section>
        {selectedPet && !recordsLoading && <Vitals records={records} />}
        {alerts.length > 0 && <section className="alert-card"><div><span className="alert-icon">!</span><div><span className="eyebrow">Upcoming care</span><h2>Vaccine reminders</h2></div></div><div className="alert-list">{alerts.map((alert) => <button key={alert.id} className={alert.daysUntilDue < 0 ? 'overdue' : ''} onClick={() => setSelectedId(alert.petId)}><strong>{alert.petName}</strong><span>{alert.title}</span><time>{alert.daysUntilDue < 0 ? `${Math.abs(alert.daysUntilDue)} days overdue` : alert.daysUntilDue === 0 ? 'Due today' : `Due in ${alert.daysUntilDue} days`}</time></button>)}</div></section>}
        {selectedPet && <section className="history"><div className="section-heading"><div><span className="eyebrow">Medical history</span><h2>Health timeline</h2></div><span className="record-count">{records.length} {records.length === 1 ? 'record' : 'records'}</span></div>{recordsLoading ? <p className="loading" role="status">Loading records…</p> : <Timeline records={records} onUploaded={fileUploaded} onError={setError} />}</section>}
        <section className="stats"><div><span>Pets</span><strong>{pets.length}</strong><small>profiles organized</small></div><div><span>Health records</span><strong>{pets.reduce((sum, pet) => sum + pet.recordCount, 0)}</strong><small>stored in PostgreSQL</small></div><div><span>Vaccine reminders</span><strong>{alerts.length}</strong><small>due within 30 days</small></div></section>
      </>}
    </main>
    <nav className="mobile-nav" aria-label="Quick actions"><button className={view === 'dashboard' ? 'active' : ''} onClick={() => setView('dashboard')}><span aria-hidden="true">⌂</span>Home</button><button disabled={!selectedPet} onClick={() => setView('record')}><span aria-hidden="true">＋</span>Record</button><button className={view === 'pet' ? 'active' : ''} onClick={() => setView('pet')}><span aria-hidden="true">🐾</span>Pet</button></nav>
  </div>;
}
