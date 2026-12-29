import { useEffect, useRef, useState } from 'react';

const RETRY = 5000;

// Saves shortly after each change to `deps`, and at once when the note is left. `ready`: the note has loaded, so
// later changes are the user's own. One mounted editor is one note (see OnePerPath in App.jsx).
export function useAutosave(saveFn, deps, ready, delay = 900) {
  const [status, setStatus] = useState('saved');
  const timer = useRef(null);
  const loaded = useRef(false);
  const unsaved = useRef(false);
  const mounted = useRef(false);
  const running = useRef(null);
  const saveFnRef = useRef(saveFn);
  saveFnRef.current = saveFn;

  const save = async () => {
    try {
      // One save at a time, so an older text can never arrive after a newer one
      while (unsaved.current) {
        unsaved.current = false;
        await saveFnRef.current();
      }
      setStatus('saved');
    } catch {
      unsaved.current = true;
      setStatus('error');
      clearTimeout(timer.current);
      if (mounted.current) timer.current = setTimeout(flush, RETRY);
    }
    return !unsaved.current;
  };
  const flush = () => {
    clearTimeout(timer.current);
    running.current ??= save().finally(() => { running.current = null; });
    return running.current;
  };

  useEffect(() => {
    if (!ready) {
      loaded.current = unsaved.current = false;
      clearTimeout(timer.current);
      return;
    }
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    unsaved.current = true;
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, delay);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ...deps]);

  useEffect(() => {
    mounted.current = true;
    const onHide = () => { if (document.hidden && unsaved.current) flush(); };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', onHide);
      if (unsaved.current) flush();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return status;
}
