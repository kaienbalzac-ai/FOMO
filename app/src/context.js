import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { errorText } from './format';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

// The last answer of every route, so a screen you have seen before opens at once and then refreshes.
// Emptied on sign-in and sign-out: one manager must never see another's club.
const seen = new Map();
// Forms copy what they load, so an old answer could overwrite what is being typed
const FORMS = /^\/(settings\/club|tactics)/;
export const forgetSeen = () => seen.clear();

// Loads one read route: { data, error, reload }. Refreshes every `every` ms if given.
export function useLoad(path, every) {
  const { api } = useApp();
  const [state, setState] = useState(() => ({ data: seen.get(path) ?? null, error: null }));
  const latest = useRef(path);
  const reload = useCallback(async () => {
    latest.current = path;
    const current = () => latest.current === path; // a slow answer for an earlier choice is dropped
    try {
      const data = await api(path);
      if (!FORMS.test(path)) seen.set(path, data);
      if (current()) setState({ data, error: null });
    } catch (e) {
      if (current()) setState((s) => ({ data: s.data, error: errorText(e.code) }));
    }
  }, [api, path]);
  useEffect(() => {
    reload();
    if (!every) return undefined;
    const timer = setInterval(reload, every);
    return () => clearInterval(timer);
  }, [reload, every]);
  return { ...state, reload };
}

export function useNow(every = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
