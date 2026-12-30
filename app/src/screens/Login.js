import { useState } from 'react';
import { View } from 'react-native';
import { useApp } from '../context';
import { errorText } from '../format';
import { C } from '../theme';
import { Button, Field, Link, Muted, Screen, T } from '../ui';

export default function Login() {
  const { api, go, signIn } = useApp();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const ready = username.length >= 3 && password.length >= 8;

  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const { token } = await api('/auth/login', { body: { username: username.trim(), password } });
      await signIn(token);
    } catch (e) { setError(errorText(e.code)); setBusy(false); }
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', paddingVertical: 48 }}>
        <T style={{ color: C.lime, fontSize: 48, fontWeight: '700' }}>FOMO</T>
        <Muted>Football Manager Online</Muted>
      </View>
      <Field label="Username" value={username} onChangeText={setUsername} textContentType="username" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry textContentType="password" />
      {error ? <T style={{ color: C.redSoft }}>{error}</T> : null}
      <Button label={busy ? 'LOGGING IN…' : 'LOG IN'} onPress={submit} disabled={!ready || busy} />
      <View style={{ alignItems: 'center' }}><Link label="New manager? Create your club" onPress={() => go('register')} /></View>
    </Screen>
  );
}
