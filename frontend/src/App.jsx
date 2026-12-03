import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PetForm, RecordForm } from './Forms.jsx';
import Fold from './Fold.jsx';
import Icon, { PetAvatar } from './Icons.jsx';
import MolyLogo from './MolyLogo.jsx';
import { FirstRecord, Tour, Welcome } from './Onboarding.jsx';
import ReminderSheet from './Sheet.jsx';
import Timeline, { FileLink } from './Timeline.jsx';
import { api, careState, completeTour, currentVaccines, daysUntil, dueLabel, fetchAlerts, formatDate, nextCare, petAge, plural, STATE_SHORT, stateOf, TODAY, tourCompleted, TYPE_LABELS } from './lib.js';
import './styles.css';

const RECENT = 3;
const REMINDERS = 2;
const PET_STATES = { overdue: 'vaccine overdue', soon: 'vaccine due soon', ok: 'vaccines up to date' };

function Skeleton() {
  return <div className="skeleton" role="status"><span className="sr-only">Loading…</span><i /><i /><i /></div>;
}

function Empty({ icon, title, children, action }) {
  return <div className="empty">{icon}<h2>{title}</h2>{children && <p>{children}</p>}{action}</div>;
}

function Section({ title, more, children }) {
  return <section className="section"><div className="section-head"><h2>{title}</h2>{more}</div>{children}</section>;
}

// How far the current dose has run, from the day it was given to the day the next one is due.
function DoseCycle({ care, state }) {
  const total = daysUntil(care.nextDueDate) - daysUntil(care.occurredOn);
  const share = total > 0 ? Math.min(1, Math.max(0, -daysUntil(care.occurredOn) / total)) : 1;
  return <div className="cycle" aria-hidden="true"><i className={state} style={{ width: `${Math.max(4, share * 100)}%` }} /></div>;
}

function NextCare({ care, onAdd }) {
  const state = stateOf(care);
  return <section className={`care ${state}`} aria-labelledby="care-title" data-tour="care">
    <div className="care-top">
      <span className={`tile solid ${state}`}><Icon name={state === 'overdue' ? 'alert' : 'vaccine'} size={28} /></span>
      <div><h2 id="care-title">Next care</h2><strong>{care ? care.title : 'Nothing scheduled'}</strong></div>
    </div>
    {care ? <>
      <p className="care-when"><b className={`due-big ${state}`}>{dueLabel(daysUntil(care.nextDueDate))}</b><time dateTime={care.nextDueDate.slice(0, 10)}>{formatDate(care.nextDueDate)}</time></p>
      <DoseCycle care={care} state={state} />
    </> : <p className="care-hint">Add a vaccine with its next dose to get a reminder.</p>}
    <button className="primary" type="button" onClick={() => onAdd(care ? { recordType: 'vaccine', title: care.title } : { recordType: 'vaccine' })}>{care ? 'Log dose' : 'Add vaccine'}</button>
  </section>;
}

// The last weigh-ins as a small line, oldest to newest. Only drawn with two or more.
function WeightTrend({ records }) {
  const weights = records.filter((record) => record.weightKg).slice(0, 6).reverse().map((record) => record.weightKg);
  if (weights.length < 2) return <Icon name="weight" />;
  const low = Math.min(...weights), span = Math.max(...weights) - low || 1;
  const points = weights.map((kg, i) => [2 + (i * 40) / (weights.length - 1), 22 - ((kg - low) / span) * 18]);
  const [x, y] = points.at(-1);
  return <svg className="trend" width="44" height="26" viewBox="0 0 44 26" aria-hidden="true">
    <polyline points={points.map((p) => p.join(',')).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx={x} cy={y} r="3" fill="currentColor" />
  </svg>;
}

// Each metric opens what is behind the number; without data it starts the missing record.
function Metrics({ records, onShow, onAdd }) {
  const weight = records.find((record) => record.weightKg);
  const visit = records.find((record) => record.recordType === 'vet_visit');
  const metric = (type, label, value, onClick, visual = <Icon name={type} />) => <button type="button" className={`metric-${type}`} onClick={onClick}>{visual}<strong>{value}</strong><span>{label}</span></button>;
  return <div className="metrics">
    {metric('weight', 'Weight', weight ? `${weight.weightKg} kg` : '—', () => (weight ? onShow('weight') : onAdd({ recordType: 'weight' })), <WeightTrend records={records} />)}
    {metric('vet_visit', 'Last visit', visit ? formatDate(visit.occurredOn, { month: 'short', day: 'numeric' }) : '—', () => (visit ? onShow('vet_visit') : onAdd({ recordType: 'vet_visit' })))}
    {metric('history', 'Records', records.length, () => onShow('all'))}
  </div>;
}

// For a pet with little history: the three records that make the home screen useful.
const STARTER = [
  ['vaccine', 'Vaccine with next dose', (r) => r.recordType === 'vaccine' && r.nextDueDate],
  ['weight', 'Weight', (r) => r.weightKg],
  ['vet_visit', 'Vet visit', (r) => r.recordType === 'vet_visit'],
];
function Starter({ records, onAdd }) {
  const items = STARTER.map(([type, label, test]) => ({ type, label, done: records.some(test) }));
  const done = items.filter((item) => item.done).length;
  if (done === items.length || records.length >= 3) return null;
  return <Section title="Get started" more={<span className="meta">{done} of {items.length}</span>}>
    <div className="segments" aria-hidden="true">{items.map((item) => <i key={item.type} className={item.done ? 'on' : undefined} />)}</div>
    <ul className="list starter">{items.map((item) => <li key={item.type}>{item.done
      ? <div className="row done"><span className="tile solid ok"><Icon name="check" /></span><span className="row-text"><strong>{item.label}</strong><span className="meta">Done</span></span></div>
      : <button type="button" className="row" onClick={() => onAdd({ recordType: item.type })}><span className={`tile ${item.type}`}><Icon name={item.type} /></span><span className="row-text"><strong>{item.label}</strong></span><span className="row-value add-label">Add</span><Icon name="chevron" size={24} /></button>}</li>)}</ul>
  </Section>;
}

// Empty history: the record types it will hold, as a small stack of tiles.
function EmptyArt() {
  return <span className="empty-art" aria-hidden="true">{['vet_visit', 'vaccine', 'weight'].map((type) => <span key={type} className={`tile ${type}`}><Icon name={type} /></span>)}</span>;
}

function Vaccines({ records }) {
  const vaccines = currentVaccines(records).sort((a, b) => (a.nextDueDate ?? '9999').localeCompare(b.nextDueDate ?? '9999'));
  if (!vaccines.length) return null;
  return <Section title="Vaccines"><ul className="list vaccines">{vaccines.map((vaccine) => {
    const state = stateOf(vaccine);
    return <Fold key={vaccine.id} className={`vaccine-row ${state}`} head={<><span className="row-text"><strong>{vaccine.title}</strong></span><span className={`row-value ${state}`}>{STATE_SHORT[state]}</span></>}>
      <dl className="facts">
        <div><dt>Given</dt><dd>{formatDate(vaccine.occurredOn)}</dd></div>
        <div><dt>Next due</dt><dd>{vaccine.nextDueDate ? formatDate(vaccine.nextDueDate) : 'Not set'}</dd></div>
      </dl>
    </Fold>;
  })}</ul></Section>;
}

function Files({ records }) {
  const files = records.flatMap((record) => record.attachments).slice(0, 2);
  if (!files.length) return null;
  return <Section title="Files"><ul className="list">{files.map((file) => <li key={file.id}><FileLink file={file} /></li>)}</ul></Section>;
}

function Reminders({ alerts, onOpen }) {
  return <ul className="list reminders">{alerts.map((alert) => {
    const state = careState(alert.daysUntilDue);
    return <li key={alert.id}><button type="button" className="row" aria-haspopup="dialog" onClick={() => onOpen(alert)}>
      <span className={`tile solid ${state}`}><Icon name={state === 'overdue' ? 'alert' : 'vaccine'} /></span>
      <span className="row-text"><strong>{alert.title}</strong><span className={`due ${state}`}>{dueLabel(alert.daysUntilDue)}</span></span>
      <span className="row-value">{alert.petName}</span>
      <Icon name="chevron" size={24} />
    </button></li>;
  })}</ul>;
}

export default function App() {
  const [health, setHealth] = useState(null);
  const [pets, setPets] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | failed
  const [selectedId, setSelectedId] = useState(null);
  const [records, setRecords] = useState([]);
  const [recordsStatus, setRecordsStatus] = useState('loading');
  const [recordsAttempt, setRecordsAttempt] = useState(0);
  const [view, setView] = useState('home'); // home | history | care | pets | pet | record
  const [preset, setPreset] = useState(null);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // { text, recordId? }
  const [reminder, setReminder] = useState(null); // alert shown in the sheet
  const [switched, setSwitched] = useState(false); // the status ring draws itself only after changing pet
  const [seenStates, setSeenStates] = useState({});
  const [onboarding, setOnboarding] = useState(false); // first pet, then its first record
  const [touring, setTouring] = useState(false);
  const mainRef = useRef(null);
  const shownView = useRef(view);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  const selectedPet = useMemo(() => pets.find((pet) => pet.id === selectedId) ?? null, [pets, selectedId]);
  const care = useMemo(() => nextCare(records), [records]);
  const ready = recordsStatus === 'ready';
  const byDate = useMemo(() => [...alerts].sort((a, b) => a.daysUntilDue - b.daysUntilDue), [alerts]);
  // Alerts cover every pet; "up to date" is only known once that pet's records have been read.
  const petState = (pet) => {
    const alert = byDate.find((item) => item.petId === pet.id);
    return alert ? careState(alert.daysUntilDue) : seenStates[pet.id] ?? 'none';
  };
  const isForm = view === 'pet' || view === 'record';
  // First-visit screens keep the user on one path, without the tab bar.
  const noNav = view === 'first' || (status === 'ready' && !pets.length && !isForm);

  const load = useCallback(() => {
    setStatus('loading'); setHealth(null);
    api('/health').then(setHealth).catch(() => setHealth({ status: 'degraded' }));
    Promise.all([api('/pets'), fetchAlerts()])
      .then(([petList, alertList]) => { setPets(petList); setAlerts(alertList); setSelectedId(petList[0]?.id ?? null); setStatus('ready'); })
      .catch(() => setStatus('failed'));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    setRecords([]); setFilter('all');
    if (!selectedId) return undefined;
    let current = true;
    setRecordsStatus('loading');
    api(`/pets/${selectedId}/records`)
      .then((list) => { if (current) { setRecords(list); setRecordsStatus('ready'); } })
      .catch(() => { if (current) setRecordsStatus('failed'); });
    return () => { current = false; };
  }, [selectedId, recordsAttempt]);

  useEffect(() => {
    if (ready && selectedId) setSeenStates((current) => ({ ...current, [selectedId]: stateOf(care) }));
  }, [ready, selectedId, care]);

  // Left open overnight, the app reloads so "today" and the due dates are right.
  useEffect(() => {
    const refresh = () => { if (!document.hidden && !isForm && new Date().toLocaleDateString('en-CA') !== TODAY) window.location.reload(); };
    document.addEventListener('visibilitychange', refresh); window.addEventListener('focus', refresh);
    return () => { document.removeEventListener('visibilitychange', refresh); window.removeEventListener('focus', refresh); };
  }, [isForm]);

  // A new view starts at the top, and keyboard and screen-reader users land in it.
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [view]);

  // The coach marks start the first time a profile reaches a pet's home screen.
  useEffect(() => {
    if (status === 'ready' && view === 'home' && selectedPet && ready && !reminder && !tourCompleted()) setTouring(true);
  }, [status, view, selectedPet, ready, reminder]);
  const endTour = useCallback(() => { completeTour(); setTouring(false); }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const go = (next) => { setError(''); setView(next); };
  const switchPet = (id) => { if (id !== selectedId) setSwitched(true); setSelectedId(id); };
  const selectPet = (id) => { switchPet(id); go('home'); };
  const showHistory = (type) => { setFilter(type); go('history'); };
  const addRecord = (values = null) => { setPreset(values); if (!selectedPet) setOnboarding(true); go(selectedPet ? 'record' : 'pet'); };
  const startOnboarding = () => { setOnboarding(true); go('pet'); };
  const leaveOnboarding = () => { setOnboarding(false); go('home'); };

  const petCreated = (pet) => {
    setPets((current) => [...current, pet]); setSelectedId(pet.id);
    if (onboarding) { go('first'); return; }
    setNotice({ text: `${pet.name}'s profile is ready` }); go('home');
  };
  const recordCreated = async (record) => {
    setOnboarding(false);
    if (selectedRef.current === record.petId) setRecords((current) => [record, ...current].sort((a, b) => b.occurredOn.localeCompare(a.occurredOn)));
    setPets((current) => current.map((pet) => (pet.id === record.petId ? { ...pet, recordCount: pet.recordCount + 1 } : pet)));
    setNotice({ text: 'Record saved', recordId: record.id }); go('home');
    try { setAlerts(await fetchAlerts()); } catch { setError('Record saved, but reminders could not be refreshed.'); }
  };
  const fileUploaded = (recordId, file) => {
    setRecords((current) => current.map((record) => (record.id === recordId ? { ...record, attachments: [...record.attachments, file] } : record)));
    setNotice({ text: 'File attached' });
  };

  const timeline = (list) => <Timeline records={list} all={records} newId={notice?.recordId} onUploaded={fileUploaded} onError={setError} />;
  // Loading, error and empty states shared by Home and History; null when there are records to show.
  const recordsState = () => {
    if (recordsStatus === 'loading') return <Skeleton />;
    if (recordsStatus === 'failed') return <Empty icon={<Icon name="alert" size={32} />} title="Records didn't load" action={<button className="secondary" type="button" onClick={() => setRecordsAttempt((n) => n + 1)}>Try again</button>} />;
    if (!records.length) return <Empty icon={<EmptyArt />} title="No records yet" action={<button className="secondary" type="button" onClick={() => addRecord()}>Add a record</button>} />;
    return null;
  };

  const avatar = (pet, size) => <><PetAvatar pet={pet} size={size} state={petState(pet)} />{PET_STATES[petState(pet)] && <span className="sr-only">{PET_STATES[petState(pet)]}, </span>}</>;
  const welcome = <Welcome onStart={startOnboarding} />;
  const seeAll = (count, action) => <button className="text-button" type="button" onClick={action}>See all {count}</button>;

  const renderHome = () => {
    if (!selectedPet) return welcome;
    const others = byDate.filter((alert) => alert.id !== care?.id);
    return <>
      {pets.length > 1 && <nav className={switched ? 'pet-switch switched' : 'pet-switch'} aria-label="Switch pet">{pets.map((pet) => <button type="button" key={pet.id} aria-current={pet.id === selectedId ? 'true' : undefined}
        onClick={(event) => { switchPet(pet.id); event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}>{avatar(pet, 40)}<span className="pet-name">{pet.name}</span></button>)}</nav>}
      <header className="patient">
        {pets.length === 1 && avatar(selectedPet, 56)}
        <div><h1>{selectedPet.name}</h1><p>{[selectedPet.breed || selectedPet.species, petAge(selectedPet.birthDate)].filter(Boolean).join(' · ')}</p></div>
      </header>
      {ready && <>
        <NextCare care={care} onAdd={addRecord} />
        <Metrics records={records} onShow={showHistory} onAdd={addRecord} />
        <Starter records={records} onAdd={addRecord} />
        {others.length > 0 && <Section title="Reminders" more={others.length > REMINDERS && seeAll(alerts.length, () => go('care'))}><Reminders alerts={others.slice(0, REMINDERS)} onOpen={setReminder} /></Section>}
      </>}
      <Section title="History" more={records.length > RECENT && seeAll(records.length, () => showHistory('all'))}>{recordsState() ?? timeline(records.slice(0, RECENT))}</Section>
      {ready && <><Vaccines records={records} /><Files records={records} /></>}
    </>;
  };

  const renderHistory = () => {
    if (!selectedPet) return welcome;
    const types = Object.keys(TYPE_LABELS).filter((type) => records.some((record) => record.recordType === type));
    const active = types.includes(filter) ? filter : 'all';
    const shown = active === 'all' ? records : records.filter((record) => record.recordType === active);
    const years = [...new Set(shown.map((record) => record.occurredOn.slice(0, 4)))];
    return <>
      <header className="page-head"><h1>History</h1><p>{selectedPet.name}</p></header>
      {types.length > 1 && <div className="filters" role="group" aria-label="Filter by type">{['all', ...types].map((type) => <button type="button" key={type} aria-pressed={active === type} onClick={() => setFilter(type)}>{type !== 'all' && <Icon name={type} size={24} />}{type === 'all' ? 'All' : TYPE_LABELS[type]}</button>)}</div>}
      {recordsState() ?? years.map((year) => <Section title={year} key={year}>{timeline(shown.filter((record) => record.occurredOn.startsWith(year)))}</Section>)}
    </>;
  };

  const renderCare = () => <>
    <header className="page-head"><h1>Reminders</h1><p>Overdue and next 30 days</p></header>
    {byDate.length ? <Reminders alerts={byDate} onOpen={setReminder} /> : <Empty icon={<span className="tile solid ok big"><Icon name="check" size={32} /></span>} title="All up to date">No vaccines due in the next 30 days.</Empty>}
  </>;

  const renderPets = () => <>
    <header className="page-head"><h1>Pets</h1></header>
    {pets.length > 0 && <ul className="list pet-list">{pets.map((pet) => <li key={pet.id}><button type="button" className="row" aria-current={selectedId === pet.id ? 'true' : undefined} onClick={() => selectPet(pet.id)}>
      {avatar(pet, 52)}
      <span className="row-text"><strong>{pet.name}</strong><span className="meta">{pet.breed || pet.species} · {plural(pet.recordCount, 'record')}</span></span>
      <Icon name={selectedId === pet.id ? 'check' : 'chevron'} size={24} />
    </button></li>)}</ul>}
    <button className="secondary wide" type="button" onClick={() => go('pet')}><Icon name="plus" size={24} />Add pet</button>
  </>;

  const renderView = () => {
    if (status === 'loading') return <div className="boot"><MolyLogo /><Skeleton /></div>;
    if (status === 'failed') return <Empty icon={<MolyLogo />} title="We couldn't connect" action={<button className="primary" type="button" onClick={load}>Try again</button>}>Check your connection and try again.</Empty>;
    if (view === 'pet') return <PetForm step={onboarding && !pets.length ? 'Step 1 of 2' : null} onError={setError} onCreated={petCreated} onCancel={leaveOnboarding} />;
    if (view === 'record' && selectedPet) return <RecordForm pet={selectedPet} step={onboarding ? 'Step 2 of 2' : null} preset={preset} onError={setError} onCreated={recordCreated} onCancel={() => (onboarding ? go('first') : go('home'))} />;
    if (view === 'first' && selectedPet) return <FirstRecord pet={selectedPet} onPick={(recordType) => addRecord({ recordType })} onSkip={leaveOnboarding} />;
    return { history: renderHistory, care: renderCare, pets: renderPets }[view]?.() ?? renderHome();
  };

  const tab = (name, icon, label, badge = 0) => <button type="button" className="tab" data-tour={name} aria-current={view === name ? 'page' : undefined} onClick={() => (name === 'history' ? showHistory('all') : go(name))}>
    <span className="tab-icon"><Icon name={icon} />{badge > 0 && <b aria-hidden="true">{badge}</b>}</span><span>{label}{badge > 0 && <span className="sr-only">, {badge} due</span>}</span>
  </button>;

  return <div className={['app-shell', isForm && 'is-form', noNav && 'no-nav'].filter(Boolean).join(' ')}>
    <header className="topbar">
      <button className="brand" type="button" onClick={() => go('home')} aria-label="Moly's Log, home"><MolyLogo /><span>Moly's Log</span></button>
      <span role="status" className={`cloud-status ${health?.status === 'ok' ? 'online' : health ? 'degraded' : ''}`}><i />{!health ? 'Connecting' : health.status === 'ok' ? 'Synced' : 'Cloud issue'}</span>
    </header>
    <main ref={mainRef} tabIndex={-1} className="content"><div className="view" key={`${status}-${view}`}>{renderView()}</div></main>
    <nav className="tabbar" aria-label="Main">
      {tab('home', 'home', 'Home')}
      {tab('history', 'history', 'History')}
      <button type="button" className="tab tab-add" data-tour="add" disabled={status !== 'ready'} aria-label={selectedPet || status !== 'ready' ? 'Add record' : 'Add pet'} onClick={() => addRecord()}><span className="tab-icon"><Icon name="plus" size={28} /></span><span>Add</span></button>
      {tab('care', 'bell', 'Reminders', alerts.length)}
      {tab('pets', 'pets', 'Pets')}
    </nav>
    {touring && !isForm && view === 'home' && <Tour onDone={endTour} />}
    {reminder && <ReminderSheet key={reminder.id} alert={reminder} isCurrentPet={reminder.petId === selectedId} onClose={() => setReminder(null)}
      onLog={() => { switchPet(reminder.petId); addRecord({ recordType: 'vaccine', title: reminder.title }); }} onOpenPet={() => selectPet(reminder.petId)} />}
    <div className="snackbars">
      <div role="status">{notice && <p className="snackbar" key={notice.text}><Icon name="check" size={24} />{notice.text}</p>}</div>
      <div role="alert">{error && <p className="snackbar error"><Icon name="alert" size={24} /><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError('')}><Icon name="close" size={24} /></button></p>}</div>
    </div>
  </div>;
}
