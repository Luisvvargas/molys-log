import { useEffect, useState } from 'react';
import MolyLogo from './MolyLogo.jsx';
import './intro.css';

const PLAY_MS = 2800; // keep in sync with intro.css
const STATIC_MS = 400;
const LOOP_MS = 3600;

// mode: 'play' (full animation) or 'static' (prefers-reduced-motion).
// The inline script in index.html decides the mode before first paint.
export default function Intro({ mode, onDone }) {
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    // The overlay now covers the page, so the pre-paint background can go.
    document.documentElement.removeAttribute('data-intro');
    const timer = mode === 'loop'
      ? setInterval(() => setCycle((value) => value + 1), LOOP_MS)
      : setTimeout(onDone, mode === 'play' ? PLAY_MS : STATIC_MS);
    const onKey = (event) => { if (event.key === 'Escape') onDone(); };
    window.addEventListener('keydown', onKey);
    return () => {
      if (mode === 'loop') clearInterval(timer);
      else clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [mode, onDone]);

  const animationMode = mode === 'loop' ? 'play' : mode;
  return <div key={cycle} className={`intro intro-${animationMode}`} onClick={onDone}>
    <div className="intro-disc" />
    <MolyLogo />
    <button className="intro-skip" type="button">Skip intro</button>
  </div>;
}
