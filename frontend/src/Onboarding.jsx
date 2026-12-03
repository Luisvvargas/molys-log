import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Icon, { PetAvatar } from './Icons.jsx';
import MolyLogo from './MolyLogo.jsx';

// First visit, before any pet exists.
export function Welcome({ onStart }) {
  return <div className="welcome">
    <MolyLogo />
    <h1>Pet care, clearly organized</h1>
    <ul className="welcome-points">
      <li><span className="tile ok"><Icon name="vaccine" /></span><span><strong>Next care</strong><span className="meta">Due dates colored by urgency</span></span></li>
      <li><span className="tile"><Icon name="history" /></span><span><strong>Health history</strong><span className="meta">Visits, vaccines, weight and notes</span></span></li>
      <li><span className="tile pdf"><Icon name="file" /></span><span><strong>Vet files</strong><span className="meta">PDFs and photos kept with each record</span></span></li>
    </ul>
    <div className="welcome-cta">
      <button className="primary" type="button" onClick={onStart}>Add your pet</button>
      <p className="meta">No sign-up. Your pets are linked to this browser.</p>
    </div>
  </div>;
}

const FIRST_TYPES = [['vaccine', 'Vaccine'], ['vet_visit', 'Vet visit'], ['weight', 'Weight'], ['note', 'Note']];

// Right after the first pet is saved: one tap starts its first record.
export function FirstRecord({ pet, onPick, onSkip }) {
  return <div className="first-record">
    <p className="step-label">Step 2 of 2</p>
    <span className="ready-avatar"><PetAvatar pet={pet} size={88} state="ok" /><span className="ready-check"><Icon name="check" size={20} /></span></span>
    <h1>{pet.name} is ready</h1>
    <p className="lead">Start the history with a first record.</p>
    <div className="first-grid">{FIRST_TYPES.map(([type, label]) => <button type="button" key={type} className={`first-choice ${type}`} onClick={() => onPick(type)}>
      <span className={`tile ${type}`}><Icon name={type} size={28} /></span>{label}
    </button>)}</div>
    <button className="text-button skip" type="button" onClick={onSkip}>Skip for now</button>
  </div>;
}

const STEPS = [
  { target: 'care', title: 'Next care', text: 'What is due next and when. The color shows how urgent it is.' },
  { target: 'add', title: 'Add', text: 'Log a vaccine, visit, weight or note in a few taps.' },
  { target: 'history', title: 'History', text: 'Every record, newest first. Tap one for notes and files.' },
];

// Coach marks: a dimmed screen with one element left visible, and a short card next to it.
export function Tour({ onDone }) {
  const [step, setStep] = useState(0);
  const [hole, setHole] = useState(null);
  const card = useRef(null);
  const last = step === STEPS.length - 1;

  useLayoutEffect(() => {
    const target = document.querySelector(`[data-tour="${STEPS[step].target}"]`);
    if (!target) { setHole(null); return undefined; }
    if (!target.closest('.tabbar')) target.scrollIntoView({ block: 'center' });
    const measure = () => { const r = target.getBoundingClientRect(); setHole({ top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 }); };
    measure();
    window.addEventListener('resize', measure); window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [step]);

  // The app sits behind the intro (inert) on a first visit: take focus once it is reachable.
  useEffect(() => {
    const timer = setInterval(() => {
      const button = card.current?.querySelector('.primary');
      if (button && !button.closest('[inert]')) { button.focus({ preventScroll: true }); clearInterval(timer); }
    }, 120);
    return () => clearInterval(timer);
  }, [step]);

  const finish = useCallback(() => onDone(), [onDone]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') finish(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [finish]);

  const below = hole && hole.top + hole.height + 220 < window.innerHeight;
  const place = !hole ? { top: '30%' } : below ? { top: hole.top + hole.height + 14 } : { bottom: window.innerHeight - hole.top + 14 };
  return <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
    {hole && <div className="tour-hole" style={hole} />}
    <div ref={card} className="tour-card" style={place} key={step}>
      <div className="tour-dots" aria-label={`Step ${step + 1} of ${STEPS.length}`} role="img">{STEPS.map((item, index) => <i key={item.target} className={index === step ? 'on' : undefined} />)}</div>
      <h2 id="tour-title">{STEPS[step].title}</h2>
      <p id="tour-text">{STEPS[step].text}</p>
      <div className="tour-actions">
        {!last && <button className="text-button" type="button" onClick={finish}>Skip</button>}
        <button className="primary" type="button" onClick={() => (last ? finish() : setStep(step + 1))}>{last ? 'Done' : 'Next'}</button>
      </div>
    </div>
  </div>;
}
