import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { errorText } from './format';

export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

// Loads one read route: { data, error, reload }. Refreshes every `every` ms if given.
export function useLoad(path, every) {
  const { api } = useApp();
  const [state, setState] = useState({ data: null, error: null });
  const reload = useCallback(async () => {
    try { setState({ data: await api(path), error: null }); } catch (e) { setState((s) => ({ data: s.data, error: errorText(e.code) })); }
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
