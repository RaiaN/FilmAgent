import { useRef, useState } from 'react';
import { Input, Select } from '@arco-design/web-react';
import { IconImage } from '@arco-design/web-react/icon';
import { MEDIA } from '../../utils/film/medium';
import { createBrowserClient } from '../../utils/film/core/client';
import { readLook } from '../../utils/film/teaser/editor';
import { C, DropArea, storeFile } from './ui';

// WHAT THE FILM IS MADE IN, and how it looks: a medium from the list or typed, and the look in words.
// Pictures dropped here are read into those words, which the director can then change; the pictures
// themselves go nowhere else. `chosen` is the medium read from the script while none is set.

const isPicture = (f) => f.type.startsWith('image/');
const readPictures = async (files) => readLook(await Promise.all(files.map(storeFile)), { client: createBrowserClient() });

export const LookFields = ({ medium = '', style = '', onChange, chosen = '', read = readPictures, disabled = false }) => {
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState('');
  const file = useRef(null);
  // what is there when the pictures have been read, not when they were dropped
  const now = useRef({});
  now.current = { medium, style };
  const take = async (files) => {
    if (reading || disabled) return;
    setReading(true);
    setProblem('');
    try {
      const seen = await read(files);
      const { medium: set, style: words } = now.current;
      onChange({ medium: set || seen.medium, style: [words.trim().replace(/[.\s]+$/, ''), seen.look].filter(Boolean).join('. ') });
    } catch (e) { setProblem(e.message || String(e)); } finally { setReading(false); }
  };
  return (
    <DropArea onFiles={take} accept={isPicture} hint="Drop pictures: their look is read into words">
      <div data-look-fields style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 10, alignItems: 'start' }}>
        <label style={{ display: 'grid', gap: 6, fontSize: 14, color: C.ink, fontWeight: 600 }}>Medium
          <Select aria-label="Medium" value={medium} disabled={disabled} allowCreate showSearch onChange={(v) => onChange({ medium: String(v || '').trim(), style })} getPopupContainer={(n) => n.parentElement} style={{ fontWeight: 400 }}>
            <Select.Option value="">{chosen && !medium ? `From the script: ${chosen}` : 'From the script'}</Select.Option>
            {[...MEDIA, ...(medium && !MEDIA.includes(medium) ? [medium] : [])].map((x) => <Select.Option key={x} value={x}>{x}</Select.Option>)}
          </Select>
        </label>
        <div style={{ gridColumn: 'span 1', display: 'grid', gap: 6 }}>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 10, fontSize: 14 }}>
            <span style={{ color: C.ink, fontWeight: 600, flex: 1 }}>Look</span>
            <input ref={file} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => { const fs = [...(e.target.files || [])].filter(isPicture); e.target.value = ''; if (fs.length) take(fs); }} />
            <button type="button" data-pictures disabled={disabled || reading} className={reading ? 'st-pulse' : 'st-ghost'} onClick={() => file.current?.click()} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontSize: 13, color: reading ? C.work : C.text, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}><IconImage /> {reading ? 'Reading the pictures…' : 'From pictures'}</button>
          </span>
          <Input.TextArea aria-label="Look" value={style} disabled={disabled} onChange={(v) => onChange({ medium, style: v })} autoSize={{ minRows: 1, maxRows: 4 }} placeholder="Type it, or drop pictures (optional)" />
        </div>
      </div>
      {problem && <div data-look-problem style={{ paddingTop: 6, fontSize: 13, color: C.warn }}>{problem}</div>}
    </DropArea>
  );
};
