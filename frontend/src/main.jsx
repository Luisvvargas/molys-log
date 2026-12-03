import { StrictMode, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Intro from './Intro.jsx';

function Root() {
  const [intro, setIntro] = useState(() => document.documentElement.dataset.intro);
  const endIntro = useCallback(() => {
    try { localStorage.setItem('molys:intro:v1', 'seen'); } catch { /* storage unavailable */ }
    setIntro(undefined);
  }, []);

  // App mounts immediately so its data loads behind the intro; React 18 needs the string form of `inert`.
  return <>
    <div inert={intro ? '' : undefined}><App /></div>
    {intro && <Intro mode={intro} onDone={endIntro} />}
  </>;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
