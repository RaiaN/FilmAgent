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
  const [writing, setWriting] = useState(false);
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
      <div data-look-fields style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 210px) minmax(0, 1fr)', gap: 8, alignItems: 'start' }}>
        <Select aria-label="Medium" value={medium} disabled={disabled} allowCreate showSearch onChange={(v) => onChange({ medium: String(v || '').trim(), style })} getPopupContainer={(n) => n.parentElement}>
          <Select.Option value="">{chosen && !medium ? `Medium: ${chosen}` : 'Medium: from the script'}</Select.Option>
          {[...MEDIA, ...(medium && !MEDIA.includes(medium) ? [medium] : [])].map((x) => <Select.Option key={x} value={x}>{x}</Select.Option>)}
        </Select>
        <div style={{ position: 'relative' }}>
          {/* one line until it is being written */}
          <Input.TextArea aria-label="Look" title={writing ? undefined : style} value={style} disabled={disabled} onFocus={() => setWriting(true)} onBlur={() => setWriting(false)} onChange={(v) => onChange({ medium, style: v })} autoSize={{ minRows: 1, maxRows: writing ? 6 : 1 }} placeholder="Look: type it, or drop pictures" style={{ paddingRight: 38, resize: 'none', ...(writing ? {} : { overflow: 'hidden' }) }} />
          <input ref={file} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={(e) => { const fs = [...(e.target.files || [])].filter(isPicture); e.target.value = ''; if (fs.length) take(fs); }} />
          <button type="button" data-pictures aria-label={reading ? 'Reading the pictures…' : 'Look from pictures'} title={reading ? 'Reading the pictures…' : 'Look from pictures'} disabled={disabled || reading} className={reading ? 'st-pulse' : 'st-ghost'} onClick={() => file.current?.click()} style={{ position: 'absolute', right: 4, top: 3, width: 28, height: 26, display: 'grid', placeItems: 'center', background: 'none', border: 0, padding: 0, fontSize: 16, color: reading ? C.work : C.text, cursor: 'pointer' }}><IconImage /></button>
        </div>
      </div>
      {problem && <div data-look-problem style={{ paddingTop: 6, fontSize: 13, color: C.warn }}>{problem}</div>}
    </DropArea>
  );
};
