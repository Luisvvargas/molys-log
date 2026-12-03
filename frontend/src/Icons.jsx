// One line-icon family: 24 px grid, round caps, inherits currentColor. Always decorative.
const PATHS = {
  home: 'M4 11.2 12 4.5l8 6.7V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM9.5 20v-5h5v5',
  history: 'M5 6h.01M5 12h.01M5 18h.01M10 6h9M10 12h9M10 18h6',
  plus: 'M12 5v14M5 12h14',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 21h4',
  pets: 'M7 10c0-2.8 2.2-4.5 5-4.5s5 1.7 5 4.5v4.5c0 2.8-2.2 5-5 5s-5-2.2-5-5zM7.5 7.5C5 5.5 3 7 3 9.5s1 4 2.2 4M16.5 7.5C19 5.5 21 7 21 9.5s-1 4-2.2 4M10 12h.01M14 12h.01M11 15.5h2',
  cat: 'M5 9.5V4l4.2 3.2a8 8 0 0 1 5.6 0L19 4v8.5a7 7 0 0 1-14 0zM9.5 12h.01M14.5 12h.01M11 15.5h2',
  bird: 'M4 19c8 1 13-3 13-10a4 4 0 0 0-8 0v1c0 4-2 7-5 9zM17 8.5l3 1.2-3 1.3M13 8.5h.01',
  paw: 'M12 12c-2.5 0-5 2.6-5 5a2.5 2.5 0 0 0 3.5 2.2q1.5-.6 3 0A2.5 2.5 0 0 0 17 17c0-2.4-2.5-5-5-5zM5.5 10.5v1M9.3 6v1.5M14.7 6v1.5M18.5 10.5v1',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  chevron: 'M9.5 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 7.5v5.5M12 16.5h.01M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z',
  file: 'M7 3.5h6.5L18 8v10.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM13 3.5V8.5h5',
  image: 'M6 4.5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM4.5 17l4.5-4.5 3.5 3.5 2.5-2.5 4.5 4M15 9h.01',
  attach: 'M19 11.5l-7.3 7.3a4.5 4.5 0 0 1-6.4-6.4l7.6-7.6a3 3 0 0 1 4.3 4.3l-7.4 7.4a1.5 1.5 0 0 1-2.2-2.2l6.6-6.6',
  vaccine: 'M14.5 4l5.5 5.5M17.2 6.8l-2.7 2.7M11 7.5l5.5 5.5-6.5 6.5H4.5V14zM4.5 19.5L3 21M9.5 12l2 2',
  vet_visit: 'M8 5.5H6.5a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V7a1.5 1.5 0 0 0-1.5-1.5H16M9 3.5h6v4H9zM8.5 13.5l2.5 2.5 4.5-4.5',
  medication: 'M5.5 12.5l7-7a4.2 4.2 0 0 1 6 6l-7 7a4.2 4.2 0 0 1-6-6zM9 9l6 6',
  weight: 'M6.5 4.5h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2zM8 12a4 4 0 0 1 8 0zM12 12l1.5-2',
  note: 'M5 19.5l1-4L15.5 6a2 2 0 0 1 3 3L9 18.5zM13.5 8l3 3',
};

export default function Icon({ name, size = 26 }) {
  return <svg className={`icon icon-${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name] ?? PATHS.note} />
  </svg>;
}

// Placeholder portrait until pets have photos. The ring colour is the pet's vaccine status.
export const SPECIES_ICONS = { Dog: 'pets', Cat: 'cat', Bird: 'bird', Other: 'paw' };

export function PetAvatar({ pet, state = 'none', size = 40 }) {
  return <span className={`pet-avatar ${state}`} style={{ width: size, height: size }}>
    <svg className="ring" viewBox="0 0 40 40" fill="none" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><circle cx="20" cy="20" r="18.5" pathLength="1" /></svg>
    <Icon name={SPECIES_ICONS[pet.species] ?? 'paw'} size={Math.round(size * 0.6)} />
  </span>;
}
