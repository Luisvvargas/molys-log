import { useEffect, useRef } from 'react';
import Icon from './Icons.jsx';
import { careState, dueLabel, formatDate } from './lib.js';

// Reminder detail. A native modal dialog: it traps focus, closes with Escape and returns focus to the row.
export default function ReminderSheet({ alert, isCurrentPet, onClose, onLog, onOpenPet }) {
  const dialog = useRef(null);
  const state = careState(alert.daysUntilDue);
  useEffect(() => { if (!dialog.current.open) dialog.current.showModal(); }, []);
  const closeThen = (action) => () => { dialog.current.close(); action?.(); };

  return <dialog ref={dialog} className="sheet" aria-labelledby="sheet-title" onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current.close(); }}>
    <div className="sheet-body">
      <div className="sheet-top">
        <span className={`tile solid ${state}`}><Icon name={state === 'overdue' ? 'alert' : 'vaccine'} size={28} /></span>
        <button className="icon-button" type="button" aria-label="Close" onClick={closeThen()}><Icon name="close" /></button>
      </div>
      <h2 id="sheet-title">{alert.title}</h2>
      <p className={`due-big ${state}`}>{dueLabel(alert.daysUntilDue)}</p>
      <p className="meta">{alert.petName} · {formatDate(alert.nextDueDate)}</p>
      <button className="primary" type="button" onClick={closeThen(onLog)}>Log dose</button>
      {!isCurrentPet && <button className="secondary" type="button" onClick={closeThen(onOpenPet)}>Open {alert.petName}</button>}
    </div>
  </dialog>;
}
