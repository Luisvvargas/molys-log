import { useState } from 'react';
import Fold from './Fold.jsx';
import Icon from './Icons.jsx';
import { api, API_BASE, currentVaccines, withProfile, fileDetails, formatDate, STATE_SHORT, stateOf, TYPE_LABELS, weightChange } from './lib.js';

function UploadButton({ record, onUploaded, onError }) {
  const [busy, setBusy] = useState(false);
  const selectFile = async (event) => {
    const input = event.target;
    const file = input.files?.[0]; if (!file) return;
    onError(''); setBusy(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('The file must be 5 MB or smaller.');
      const dataBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('The file could not be read.'));
        reader.readAsDataURL(file);
      });
      onUploaded(record.id, await api(`/records/${record.id}/attachments`, { method: 'POST', body: JSON.stringify({ fileName: file.name, contentType: file.type, dataBase64 }) }));
    } catch (error) { onError(error.message); }
    finally { setBusy(false); input.value = ''; }
  };
  return <label className={busy ? 'secondary file-button busy' : 'secondary file-button'}>
    <Icon name="attach" size={24} /><span>{busy ? 'Uploading…' : 'Add file'}<span className="sr-only"> to {record.title} (PDF, JPG or PNG, up to 5 MB)</span></span>
    <input type="file" accept="application/pdf,image/jpeg,image/png" disabled={busy} onChange={selectFile} />
  </label>;
}

export function FileLink({ file }) {
  const image = file.contentType?.startsWith('image/');
  return <a className="row file-link" href={`${API_BASE}/api${withProfile(`/attachments/${file.id}`)}`} target="_blank" rel="noreferrer">
    <span className={image ? 'tile weight' : 'tile pdf'}><Icon name={image ? 'image' : 'file'} /></span>
    <span className="row-text"><strong>{file.fileName}</strong><span className="meta">{fileDetails(file)}</span></span>
    <span className="sr-only">(opens in a new tab)</span>
  </a>;
}

function Entry({ record, change, dueState, isNew, onUploaded, onError }) {
  const value = record.weightKg ? `${record.weightKg} kg` : dueState && STATE_SHORT[dueState];
  return <Fold className={isNew ? 'entry is-new' : 'entry'} startOpen={isNew} head={<>
    <span className={`tile ${record.recordType}`}><Icon name={record.recordType} /></span>
    <span className="row-text"><strong>{record.title}</strong><span className="meta"><span className="sr-only">{TYPE_LABELS[record.recordType]}, </span><time dateTime={record.occurredOn.slice(0, 10)}>{formatDate(record.occurredOn)}</time></span></span>
    {value && <span className={`row-value ${record.weightKg ? '' : dueState}`}>{value}</span>}
    {!value && record.attachments.length > 0 && <span className="row-value files-count"><Icon name="attach" size={18} />{record.attachments.length}<span className="sr-only"> attached</span></span>}
  </>}>
    <dl className="facts">
      <div><dt>Type</dt><dd>{TYPE_LABELS[record.recordType]}</dd></div>
      {change && <div><dt>Change</dt><dd>{change}</dd></div>}
      {record.nextDueDate && <div><dt>Next due</dt><dd>{formatDate(record.nextDueDate)}</dd></div>}
    </dl>
    {record.notes && <p className="notes">{record.notes}</p>}
    {record.attachments.length > 0 && <ul>{record.attachments.map((file) => <li key={file.id}><FileLink file={file} /></li>)}</ul>}
    <UploadButton record={record} onUploaded={onUploaded} onError={onError} />
  </Fold>;
}

// `all` is the pet's full history: it decides which vaccines are current and how weight has changed.
export default function Timeline({ records, all, newId, onUploaded, onError }) {
  const current = new Set(currentVaccines(all).filter((record) => record.nextDueDate).map((record) => record.id));
  return <ol className="list">{records.map((record) => <Entry key={record.id} record={record} change={weightChange(record, all)} dueState={current.has(record.id) ? stateOf(record) : null}
    isNew={record.id === newId} onUploaded={onUploaded} onError={onError} />)}</ol>;
}
