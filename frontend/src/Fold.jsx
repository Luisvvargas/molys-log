import { useId, useState } from 'react';
import Icon from './Icons.jsx';

// A list row that expands in place. `children` stays mounted; CSS hides it from everyone while closed.
export default function Fold({ className = '', head, startOpen = false, children }) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  return <li className={`fold ${className}${open ? ' open' : ''}`}>
    <button type="button" className="row" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{head}<Icon name="chevron" size={24} /></button>
    <div className="fold-body" id={id}><div><div className="fold-content">{children}</div></div></div>
  </li>;
}
