// WHAT A TEASER BRINGS INTO THE FILM, before the director says what goes: the people and things of the
// reel and its pictures. The places are added once they are found and drawn (useTeaser).
import { keyBeats } from './directions';
import { KINDS } from './model';

// One reel as it stands: another direction, a new picture or a new cast is another one.
export const ofReel = (reel) => [reel.direction?.key || '', ...reel.characterAnchors.map((a) => a.id), ...reel.beats.map((b) => `${b.id}.${b.version}${b.imageUrl || ''}`)].join('|');

// → [{ key, kind: 'character'|'prop'|'location'|'picture', name, url, description, status, on, replaces? }]
// `plates` is the film's plate of each name: one the film has already is not offered, and one that
// would take the place of another waits for the director to switch it on.
export const itemsOf = (reel, plates = {}) => {
  const plateOf = (name) => Object.entries(plates).find(([n]) => n.trim().toLowerCase() === name.toLowerCase())?.[1];
  const key = keyBeats(reel);
  const cast = reel.characterAnchors.filter((a) => !a.imageUrl || plateOf(a.name) !== a.imageUrl).map((a) => {
    const replaces = plateOf(a.name) || '';
    return { key: a.id, anchor: a.id, kind: a.kind === KINDS[1] ? 'prop' : 'character', name: a.name, url: a.imageUrl, description: [a.castingEnergy, a.wardrobeTexture, a.keyVisualCue].filter(Boolean).join('. '), status: a.imageUrl ? 'ready' : 'generating', on: !replaces, replaces };
  });
  const pictures = reel.beats.filter((b) => b.imageUrl).map((b) => ({ key: b.id, kind: 'picture', name: [reel.direction?.key, `Beat ${b.order}`].filter(Boolean).join(' · '), url: b.imageUrl, description: b.imagePrompt, status: 'ready', on: key.includes(b.id) }));
  return [...cast, ...pictures];
};
