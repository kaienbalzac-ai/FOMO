import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { request } from './api';
import { AppContext, forgetSeen } from './context';
import { DEFAULTS, placeById, readShortcuts } from './shortcuts';
import { loadChoice, loadToken, saveChoice, saveToken } from './storage';
import { C } from './theme';
import { T } from './ui';
import Loading from './screens/Loading';
import Manual from './screens/Manual';
import DressingRoom from './screens/DressingRoom';
import TransferNews from './screens/TransferNews';
import ClubHistory from './screens/ClubHistory';
import Awards from './screens/Awards';
import Login from './screens/Login';
import Register from './screens/Register';
import Home from './screens/Home';
import Squad from './screens/Squad';
import Talent from './screens/Talent';
import Shop from './screens/Shop';
import Stadium from './screens/Stadium';
import Competitions from './screens/Competitions';
import Live from './screens/Live';
import MatchPrep from './screens/MatchPrep';
import Cups from './screens/Cups';
import Assistant from './screens/Assistant';
import Talks from './screens/Talks';
import Replay from './screens/Replay';
import Reputation from './screens/Reputation';
import ClubStats from './screens/ClubStats';
import Inbox from './screens/Inbox';
import Board from './screens/Board';
import Matches from './screens/Matches';
import Recruitment from './screens/Recruitment';
import Settings from './screens/Settings';
import Finance from './screens/Finance';
import Sponsorship from './screens/Sponsorship';

import { GROUPS, groupOf } from './places';
import { Tabs } from './ui';

const SCREEN_TITLES = {
  squad: 'Players',
  talent: 'Talents',
  shop: 'Shop',
  stadium: 'Stadium',
  competitions: 'Competitions',
  matches: 'Matches',
  live: 'Live Match',
  replay: 'Replay',
  prep: 'Match Prep',
  stats: 'Club Stats',
  recruitment: 'Recruitment',
  settings: 'Club Settings',
  inbox: 'Inbox',
  board: 'The Board',
  finance: 'Finance',
  talks: 'Player Talks',
  cups: 'Daily Cup',
  assistant: 'Assistant',
  reputation: 'Reputation',
  sponsorship: 'Sponsorship',
  manual: 'Manual',
  room: 'Dressing Room',
  news: 'Transfer News',
  history: 'Trophy Room',
  awards: 'Awards',
};
const LOADING_MS = 1500; // long enough to read the tip

const SHORTCUTS_KEY = 'fomo.shortcuts';

export default function App() {
  const [token, setToken] = useState(undefined); // undefined = still reading storage
  const [opening, setOpening] = useState(true);
  const [route, setRoute] = useState({ name: 'login' });
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const [shortcuts, keepShortcuts] = useState(DEFAULTS);
  const setShortcuts = useCallback((next) => { keepShortcuts(next); saveChoice(SHORTCUTS_KEY, JSON.stringify(next)); }, []);

  const signIn = useCallback(async (value) => {
    forgetSeen();
    await saveToken(value);
    setToken(value);
    setRoute({ name: value ? 'home' : 'login' });
  }, []);

  const notify = useCallback((message) => {
    clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  }, []);

  const go = useCallback((name, params) => setRoute({ name, ...params, from: route.name }), [route.name]);

  const api = useCallback(async (path, options) => {
    try {
      return await request(path, { token, ...options });
    } catch (e) {
      if (e.code === 'NOT_LOGGED_IN') signIn(null);
      throw e;
    }
  }, [token, signIn]);

  useEffect(() => {
    Promise.all([loadToken(), loadChoice(SHORTCUTS_KEY)]).then(([saved, text]) => {
      const chosen = readShortcuts(text);
      keepShortcuts(chosen);
      setToken(saved);
      const [name, params] = placeById(chosen.start)?.go ?? ['home'];
      if (saved) setRoute({ name, ...params });
    });
  }, []);

  useEffect(() => { const timer = setTimeout(() => setOpening(false), LOADING_MS); return () => clearTimeout(timer); }, []);

  // A match opened from Matches or Competitions goes back there, to the same tab; everything else goes back to the Club Hub
  const origin = route.name === 'live' || route.name === 'prep' || route.name === 'replay' ? route.back ?? (route.from === 'matches' ? 'matches' : null) : null;
  const back = useCallback(() => (origin ? go(origin, { tab: route.tab }) : go('home')), [origin, go, route.tab]);

  // Android back button: up to Home (or Login) before leaving the app
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const root = token ? 'home' : 'login';
      if (route.name === root) return false;
      if (token) back(); else setRoute({ name: root });
      return true;
    });
    return () => sub.remove();
  }, [route.name, token, back]);

  const value = useMemo(() => ({ token, api, go, notify, signIn, route, shortcuts, setShortcuts }), [token, api, go, notify, signIn, route, shortcuts, setShortcuts]);

  let screen = null;
  if (token === undefined || opening) screen = <Loading ms={LOADING_MS} />;
  else if (!token) screen = route.name === 'register' ? <Register /> : <Login />;
  else if (route.name === 'squad') screen = <Squad />;
  else if (route.name === 'talent') screen = <Talent />;
  else if (route.name === 'shop') screen = <Shop />;
  else if (route.name === 'stadium') screen = <Stadium />;
  else if (route.name === 'competitions') screen = <Competitions initial={route.tab} />;
  else if (route.name === 'matches') screen = <Matches initial={route.tab} />;
  else if (route.name === 'live') screen = <Live key={route.fixtureId} fixtureId={route.fixtureId} />;
  else if (route.name === 'replay') screen = <Replay key={route.fixtureId} fixtureId={route.fixtureId} />;
  else if (route.name === 'prep') screen = <MatchPrep fixtureId={route.fixtureId} />;
  else if (route.name === 'recruitment') screen = <Recruitment position={route.position} section={route.section} />;
  else if (route.name === 'stats') screen = <ClubStats />;
  else if (route.name === 'settings') screen = <Settings />;
  else if (route.name === 'reputation') screen = <Reputation />;
  else if (route.name === 'talks') screen = <Talks />;
  else if (route.name === 'cups') screen = <Cups />;
  else if (route.name === 'assistant') screen = <Assistant />;
  else if (route.name === 'finance') screen = <Finance />;
  else if (route.name === 'sponsorship') screen = <Sponsorship />;
  else if (route.name === 'inbox') screen = <Inbox />;
  else if (route.name === 'board') screen = <Board />;
  else if (route.name === 'room') screen = <DressingRoom />;
  else if (route.name === 'news') screen = <TransferNews />;
  else if (route.name === 'history') screen = <ClubHistory />;
  else if (route.name === 'awards') screen = <Awards />;
  else if (route.name === 'manual') screen = <Manual />;
  else screen = <Home />;

  const group = token && !opening ? groupOf(route.name) : null;
  const showBack = !!token && !opening && route.name !== 'home';
  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.root}>
        <StatusBar barStyle="light-content" backgroundColor={C.black} />
        <AppContext.Provider value={value}>
          {showBack ? (
            <View style={s.header}>
              <Pressable accessibilityRole="button"
                accessibilityLabel={origin ? `Back to ${SCREEN_TITLES[origin]}` : 'Back to Club Hub'}
                onPress={back} style={s.back}>
                <T style={s.backArrow}>{origin ? `‹ ${SCREEN_TITLES[origin]}` : '‹ Club Hub'}</T>
              </Pressable>
              <T style={s.headerTitle}>
                {route.name === 'squad' && route.tab === 'tactics' ? 'Formation' : SCREEN_TITLES[group ?? route.name] ?? ''}
              </T>
            </View>
          ) : null}
          {group ? <View style={s.group}><Tabs small value={route.name} onChange={(name) => setRoute({ name, from: route.from })} items={GROUPS[group]} /></View> : null}
          <View style={s.body}>{screen}</View>
          {toast ? <View style={s.toast} accessibilityLiveRegion="polite"><T>{toast}</T></View> : null}
        </AppContext.Provider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.black },
  body: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center' },
  header: { height: 52, maxWidth: 480, width: '100%', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.black },
  group: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 8 },
  back: { minWidth: 112, height: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  backArrow: { color: C.lime, fontSize: 14, lineHeight: 18, fontWeight: '700' },
  headerTitle: { fontSize: 15, fontWeight: '700' },
  toast: { position: 'absolute', left: 16, right: 16, bottom: 72, padding: 12, borderRadius: 10, backgroundColor: C.charcoal, borderWidth: 1, borderColor: C.violet, alignItems: 'center' },
});
