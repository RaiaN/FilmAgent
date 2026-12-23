import { useCallback, useRef, useState } from 'react';

// The size of an element, followed as it changes. → [ref, { width, height }], both 0 until it is known
export const useRoom = () => {
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const watch = useRef(null);
  const ref = useCallback((el) => {
    watch.current?.disconnect();
    watch.current = null;
    if (!el) return;
    const read = () => setRoom((was) => { const next = { width: el.clientWidth, height: el.clientHeight }; return next.width === was.width && next.height === was.height ? was : next; });
    watch.current = new ResizeObserver(read);
    watch.current.observe(el);
    read();
  }, []);
  return [ref, room];
};
