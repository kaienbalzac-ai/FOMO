import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { request } from './api';
import { AppContext } from './context';
import { loadToken, saveToken } from './storage';
import { C } from './theme';
import { T } from './ui';
import Login from './screens/Login';
import Register from './screens/Register';
import Home from './screens/Home';
import Squad from './screens/Squad';
import Competitions from './screens/Competitions';
import Live from './screens/Live';
import Locked from './screens/Locked';
import Market from './screens/Market';

const NAV = [['home', 'HOME'], ['squad', 'SQUAD'], ['talent', 'TALENT'], ['stadium', 'STADIUM'], ['shop', 'MARKET']];
const LOCKED = { talent: 'Talent', stadium: 'Stadium' };

export default function App() {
  const [token, setToken] = useState(undefined); // undefined = still reading storage
  const [route, setRoute] = useState({ name: 'login' });
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const signIn = useCallback(async (value) => {
    await saveToken(value);
    setToken(value);
    setRoute({ name: value ? 'home' : 'login' });
  }, []);

  const notify = useCallback((message) => {
    clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  const go = useCallback((name, params) => setRoute({ name, ...params }), []);

  const api = useCallback(async (path, options) => {
    try {
      return await request(path, { token, ...options });
    } catch (e) {
      if (e.code === 'NOT_LOGGED_IN') signIn(null);
      throw e;
    }
  }, [token, signIn]);

  useEffect(() => {
    loadToken().then((saved) => { setToken(saved); if (saved) setRoute({ name: 'home' }); });
  }, []);

  // Android back button: up to Home (or Login) before leaving the app
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const root = token ? 'home' : 'login';
      if (route.name === root) return false;
      setRoute({ name: root });
      return true;
    });
    return () => sub.remove();
  }, [route.name, token]);

  const value = useMemo(() => ({ token, api, go, notify, signIn }), [token, api, go, notify, signIn]);

  let screen = null;
  if (token === undefined) screen = <View style={s.splash}><T style={s.logo}>FOMO</T></View>;
  else if (!token) screen = route.name === 'register' ? <Register /> : <Login />;
  else if (route.name === 'squad') screen = <Squad />;
  else if (route.name === 'shop') screen = <Market />;
  else if (route.name === 'competitions') screen = <Competitions initial={route.tab} />;
  else if (route.name === 'live') screen = <Live key={route.fixtureId} fixtureId={route.fixtureId} />;
  else if (LOCKED[route.name]) screen = <Locked name={LOCKED[route.name]} />;
  else screen = <Home />;

  const tab = route.name === 'competitions' ? 'home' : route.name;
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.black} />
        <AppContext.Provider value={value}>
          <View style={s.body}>{screen}</View>
          {toast ? <View style={s.toast} accessibilityLiveRegion="polite"><T>{toast}</T></View> : null}
          {token && route.name !== 'live' ? (
            <View style={s.nav}>
              {NAV.map(([id, label]) => (
                <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: tab === id }}
                  accessibilityLabel={LOCKED[id] ? `${label}, coming soon` : label} onPress={() => go(id)} style={s.navItem}>
                  <T style={[s.navText, LOCKED[id] && s.navLocked, tab === id && s.navOn]}>{label}</T>
                </Pressable>
              ))}
            </View>
          ) : null}
        </AppContext.Provider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.black },
  body: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { color: C.lime, fontSize: 48, fontWeight: '700' },
  nav: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.charcoal },
  navItem: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  navText: { fontSize: 12, fontWeight: '600' },
  navLocked: { color: C.faint },
  navOn: { color: C.lime },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 72, padding: 12, borderRadius: 10, backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.violet, alignItems: 'center' },
});
