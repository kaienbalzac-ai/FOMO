import { useCallback, useEffect, useReducer, useRef } from 'react';
import { API_URL } from './api';
import { initialLive, liveReducer } from './liveState';

// One WebSocket per match screen. Reconnects after 2s; the server keeps your last tactics.
export function useLiveMatch(token, fixtureId) {
  const [state, dispatch] = useReducer(liveReducer, initialLive);
  const socket = useRef(null);

  useEffect(() => {
    let closed = false, over = false, retry = null;
    const open = () => {
      const ws = new WebSocket(`${API_URL.replace(/^http/, 'ws')}/live`);
      socket.current = ws;
      ws.onopen = () => ws.send(JSON.stringify({ type: 'AUTH', token }));
      ws.onmessage = ({ data }) => {
        const msg = JSON.parse(data);
        if (msg.type === 'AUTHED') return ws.send(JSON.stringify({ type: 'SUBSCRIBE', fixtureId }));
        if (msg.type === 'FULL_TIME') over = true;
        return dispatch(msg);
      };
      ws.onclose = () => {
        if (closed || over) return;
        dispatch({ type: 'CONNECTION', value: 'LOST' });
        retry = setTimeout(open, 2000);
      };
    };
    open();
    return () => { closed = true; clearTimeout(retry); socket.current?.close(); };
  }, [token, fixtureId]);

  const send = useCallback((command) => {
    if (socket.current?.readyState === 1) socket.current.send(JSON.stringify({ type: 'COMMAND', fixtureId, command }));
  }, [fixtureId]);

  return { state, send, dispatch };
}
