import { useState } from 'react';
import Icon, { SPECIES_ICONS } from './Icons.jsx';
import { api, TODAY, TYPE_LABELS } from './lib.js';

function problem(input) {
  const { validity, type } = input;
  if (validity.badInput) return type === 'date' ? 'Enter a full date' : 'Enter a number';
  if (validity.valueMissing || (input.required && !input.value.trim())) return 'Required';
  if (validity.rangeOverflow) return type === 'date' ? "Can't be in the future" : `Must be ${input.max} or less`;
  if (validity.rangeUnderflow) return type === 'date' ? "Can't be before the dose" : 'Must be more than 0';
  if (validity.stepMismatch) return 'Use up to 2 decimals';
  return validity.valid ? '' : 'Check this field';
}

// Field state, inline errors and the saving → saved button, shared by both forms.
function useForm(initial, path, onCreated, onError) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [phase, setPhase] = useState('idle'); // idle | saving | saved

  const submit = async (event) => {
    event.preventDefault();
    if (phase !== 'idle') return;
    const bad = [...event.currentTarget.elements].filter((input) => input.willValidate && input.name && problem(input));
    setErrors(Object.fromEntries(bad.map((input) => [input.name, problem(input)])));
    if (bad.length) { bad[0].focus(); return; }
    onError(''); setPhase('saving');
    try {
      const created = await api(path, { method: 'POST', body: JSON.stringify(form) });
      setPhase('saved');
      await new Promise((resolve) => setTimeout(resolve, 450));
      await onCreated(created);
    } catch (error) { onError(error.message); setPhase('idle'); }
  };
  const field = (name) => ({
    name, value: form[name], error: errors[name],
    onChange: (event) => { setForm({ ...form, [name]: event.target.value }); setErrors({ ...errors, [name]: '' }); },
  });
  return { form, setForm, submit, field, phase };
}

function Field({ label, optional, error, as: Control = 'input', ...props }) {
  const id = `field-${props.name}`;
  return <div className="field">
    <label htmlFor={id}>{label}{optional && <small> optional</small>}</label>
    <Control id={id} autoComplete="off" aria-invalid={error ? 'true' : undefined} aria-describedby={error ? `${id}-error` : undefined} {...props} />
    {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
  </div>;
}

function Choices({ legend, name, options, value, onChange }) {
  return <fieldset className="choices">
    <legend>{legend}</legend>
    <div className={`choice-grid of-${options.length}`}>{options.map(([option, label, icon]) => <label className="choice" key={option}>
      <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} />
      <Icon name={icon} size={28} /><span>{label}</span>
    </label>)}</div>
  </fieldset>;
}

function FormScreen({ title, context, action, phase, onSubmit, onCancel, children }) {
  return <form className="form" noValidate onSubmit={onSubmit}>
    <div className="form-header">
      <div><h1>{title}</h1>{context && <p className="meta">{context}</p>}</div>
      <button className="icon-button" type="button" onClick={onCancel} aria-label="Close"><Icon name="close" /></button>
    </div>
    {children}
    <div className="form-submit"><button className={`primary ${phase}`} aria-disabled={phase !== 'idle'}>
      {phase === 'saved' && <Icon name="check" size={24} />}{{ idle: action, saving: 'Saving…', saved: 'Saved' }[phase]}
    </button></div>
  </form>;
}

const SPECIES = Object.entries(SPECIES_ICONS).map(([name, icon]) => [name, name, icon]);
const TYPES = Object.entries(TYPE_LABELS).map(([type, label]) => [type, label, type]);
const TITLE_EXAMPLES = { vaccine: 'Rabies', vet_visit: 'Annual checkup', medication: 'Flea tablet', weight: 'Monthly weigh-in', note: 'New food' };

export function PetForm({ step, onCreated, onCancel, onError }) {
  const { form, setForm, submit, field, phase } = useForm({ name: '', species: 'Dog', breed: '', birthDate: '' }, '/pets', onCreated, onError);
  return <FormScreen title="New pet" context={step} action="Save pet" phase={phase} onSubmit={submit} onCancel={onCancel}>
    <Field label="Name" required maxLength="80" placeholder="Moly" {...field('name')} />
    <Choices legend="Species" name="species" options={SPECIES} value={form.species} onChange={(species) => setForm({ ...form, species })} />
    <Field label="Breed" optional maxLength="80" placeholder="Schnauzer" {...field('breed')} />
    <Field label="Birth date" optional type="date" max={TODAY} {...field('birthDate')} />
  </FormScreen>;
}

export function RecordForm({ pet, step, preset, onCreated, onCancel, onError }) {
  const { form, setForm, submit, field, phase } = useForm({ recordType: 'vet_visit', title: '', occurredOn: TODAY, notes: '', weightKg: '', nextDueDate: '', ...preset }, `/pets/${pet.id}/records`, onCreated, onError);
  return <FormScreen title="New record" context={[pet.name, step].filter(Boolean).join(' · ')} action="Save" phase={phase} onSubmit={submit} onCancel={onCancel}>
    <Choices legend="Type" name="record-type" options={TYPES} value={form.recordType} onChange={(recordType) => setForm({ ...form, recordType, weightKg: '', nextDueDate: '' })} />
    <Field label="Title" required maxLength="120" placeholder={TITLE_EXAMPLES[form.recordType]} {...field('title')} />
    {form.recordType === 'weight' && <Field label="Weight (kg)" required type="number" inputMode="decimal" min="0.01" max="999" step="0.01" placeholder="7.85" {...field('weightKg')} />}
    <Field label="Date" required type="date" max={TODAY} {...field('occurredOn')} />
    {form.recordType === 'vaccine' && <Field label="Next dose" optional type="date" min={form.occurredOn} {...field('nextDueDate')} />}
    <Field label="Notes" optional as="textarea" maxLength="4000" rows="3" {...field('notes')} />
    <p className="hint meta"><Icon name="attach" size={20} />Add files after saving</p>
  </FormScreen>;
}
