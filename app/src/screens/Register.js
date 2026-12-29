import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApp, useLoad } from '../context';
import { countryFlag } from '../../../shared/countries';
import { errorText, utcToLocal } from '../format';
import { C } from '../theme';
import CountryPicker from './CountryPicker';
import { Button, Field, Link, Muted, Screen, T, Title } from '../ui';

// Domestic kickoff times in UTC, as in config/balance.json
export const CONTINENTS = [
  ['OCEANIA', 'Oceania', '08:30'], ['ASIA', 'Asia', '11:00'], ['AFRICA', 'Africa', '16:00'],
  ['EUROPE', 'Europe', '17:30'], ['SOUTH_AMERICA', 'South America', '20:30'], ['NORTH_AMERICA', 'North America', '21:30'],
];

export default function Register() {
  const { api, go, signIn, notify } = useApp();
  const [form, setForm] = useState({ username: '', password: '', clubName: '', continent: null, countryCode: null });
  const countries = useLoad('/settings/countries');
  const [picking, setPicking] = useState(false);
  const country = countries.data?.find((c) => c.code === form.countryCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const ready = /^[A-Za-z0-9_]{3,32}$/.test(form.username) && form.password.length >= 8
    && form.clubName.trim().length >= 3 && form.continent && form.countryCode;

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
      <T style={{ fontWeight: '600' }}>Where do you want to play?</T>
      <Muted>Your league and cup are on this continent.</Muted>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }}>
        {CONTINENTS.map(([id, name, utc]) => (
          <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: form.continent === id }} onPress={() => set('continent')(id)}
            style={{ width: '48.5%', padding: 10, borderRadius: 10, backgroundColor: C.charcoal, borderWidth: 2, borderColor: form.continent === id ? C.lime : C.charcoal }}>
            <T style={{ fontWeight: '600' }}>{name}</T>
            <Muted>Matches {utcToLocal(utc)}</Muted>
          </Pressable>
        ))}
      </View>
      <T style={{ fontWeight: '600' }}>Where are you from?</T>
      <Muted>Your first squad and your academy come from this country. Every country is equally strong, and you can buy players from anywhere.</Muted>
      <Pressable accessibilityRole="button" accessibilityLabel="Choose your country" onPress={() => (countries.data ? setPicking(true) : countries.reload())}
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 2, borderColor: country ? C.lime : C.border, backgroundColor: C.charcoal }}>
        <T style={{ fontSize: 20 }}>{country ? countryFlag(country.code) : '🌍'}</T>
        <T style={{ flex: 1, fontWeight: '600' }}>{country?.name ?? (countries.error ? 'Could not load. Tap to try again.' : countries.data ? 'Choose your country' : 'Loading…')}</T>
        <T style={{ color: C.muted }}>⌄</T>
      </Pressable>
      {countries.data ? <CountryPicker visible={picking} countries={countries.data} selected={form.countryCode} onClose={() => setPicking(false)}
        onSelect={(c) => { set('countryCode')(c.code); setPicking(false); }} /> : null}
      <Muted>Starter kit: 1,000,000 CR, 25 players, 4 staff. Times are in your phone's time zone.</Muted>
      {error ? <T style={{ color: C.redSoft }}>{error}</T> : null}
      <Button label={busy ? 'CREATING…' : 'CREATE CLUB'} onPress={submit} disabled={!ready || busy} reason={busy ? null : 'Fill in every field, then choose a continent and a country.'} />
    </Screen>
  );
}
