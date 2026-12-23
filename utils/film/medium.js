// WHAT A FILM IS MADE IN, and how it looks: `medium` is one of these or the director's own words, `style`
// their look in words. Either may be empty: the crew then reads it from the script.
export const MEDIA = ['Live action', '2D animation', '3D animation', 'Stop-motion', 'Anime'];

// Both, as the crew gets them.
export const styleOf = (film) => [film?.medium, film?.style].map((x) => String(x || '').trim().replace(/[.\s]+$/, '')).filter(Boolean).join('. ');
