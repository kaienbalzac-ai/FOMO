import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp } from '../context';
import { errorText, utcToLocal } from '../format';
import { C } from '../theme';
import { Button, Field, Link, Muted, Screen, T, Title } from '../ui';

// Domestic kickoff times in UTC, as in config/balance.json
export const CONTINENTS = [
  ['OCEANIA', 'Oceania', '08:30'], ['ASIA', 'Asia', '11:00'], ['AFRICA', 'Africa', '16:00'],
  ['EUROPE', 'Europe', '17:30'], ['SOUTH_AMERICA', 'South America', '20:30'], ['NORTH_AMERICA', 'North America', '21:30'],
];

export default function Register() {
  const { api, go, signIn, notify } = useApp();
  const [form, setForm] = useState({ username: '', password: '', clubName: '', continent: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const ready = /^[A-Za-z0-9_]{3,32}$/.test(form.username) && form.password.length >= 8
    && form.clubName.trim().length >= 3 && form.continent;

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const { token, joinedLeague } = await api('/auth/register', { body: form });
      await signIn(token);
      notify(joinedLeague ? 'Your club joined this season.' : 'Your club starts next season.');
    } catch (e) { setError(errorText(e.code)); setBusy(false); }
  };

  return (
    <Screen>
      <Link label="← Back to login" onPress={() => go('login')} />
      <Title>Create your club</Title>
      <Field label="Username" hint="3-32 letters, numbers, _" value={form.username} onChangeText={set('username')} maxLength={32} />
      <Field label="Password" hint="8+ characters" value={form.password} onChangeText={set('password')} secureTextEntry maxLength={128} />
      <Field label="Club name" hint="3-48 characters" value={form.clubName} onChangeText={set('clubName')} maxLength={48} autoCapitalize="words" />
      <T style={{ fontWeight: '600' }}>Continent</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }}>
        {CONTINENTS.map(([id, name, utc]) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: form.continent === id }} onPress={() => set('continent')(id)}
            style={{ width: '48.5%', padding: 10, borderRadius: 10, backgroundColor: C.charcoal, borderWidth: 2, borderColor: form.continent === id ? C.lime : C.charcoal }}>
            <T style={{ fontWeight: '600' }}>{name}</T>
            <Muted>Matches {utcToLocal(utc)}</Muted>
          </Pressable>
        ))}
      </View>
      <Muted>Starter kit: 1,000,000 CR, 25 players, 4 staff. Times are in your phone's time zone.</Muted>
      {error ? <T style={{ color: C.redSoft }}>{error}</T> : null}
      <Button label={busy ? 'CREATING…' : 'CREATE CLUB'} onPress={submit} disabled={!ready || busy} reason={busy ? null : 'Fill in all four fields.'} />
    </Screen>
  );
}
