import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { countryFlag } from '../../../shared/countries';
import { useApp, useLoad } from '../context';
import { errorText } from '../format';
import { C } from '../theme';
import CountryPicker from './CountryPicker';
import ClubSong from './ClubSong';
import Face from './Face';
import { VERSION } from './Loading';
import { Button, Card, Field, Muted, Row, Screen, T, Waiting } from '../ui';

// Asks once more, because a forgotten password cannot be sent by email yet
function LogOut({ clubName }) {
  const { api, signIn } = useApp();
  const [sure, setSure] = useState(false);
  const leave = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* offline: this phone still forgets the login */ }
    await signIn(null);
  };
  return (
    <Card>
      <Muted>You are logged in as the manager of {clubName}.</Muted>
      {sure ? (
        <>
          <Muted>You need your username and password to come back.</Muted>
          <Row>
            <View style={{ flex: 1 }}><Button label="STAY" kind="quiet" onPress={() => setSure(false)} /></View>
            <View style={{ flex: 1 }}><Button label="YES, LOG OUT" onPress={leave} /></View>
          </Row>
        </>
      ) : <Button label="LOG OUT" kind="quiet" onPress={() => setSure(true)} />}
    </Card>
  );
}

export default function Settings() {
  const { api, notify } = useApp();
  const settings = useLoad('/settings/club');
  const countryList = useLoad('/settings/countries');
  const [name, setName] = useState('');
  const [countryCode, setCountryCode] = useState('GB');
  const [logoData, setLogoData] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [countryPicker, setCountryPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings.data) return;
    setName(settings.data.clubName);
    setCountryCode(settings.data.countryCode);
    setLogoData(settings.data.logoData);
    setPhoto(settings.data.managerPhoto);
  }, [settings.data]);

  const choosePicture = async (use) => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.68,
        base64: true,
      });
      if (result.canceled) return;
      const asset = result.assets?.[0];
      const mime = asset?.mimeType;
      if (!asset?.base64 || !['image/png', 'image/jpeg'].includes(mime)) {
        notify('Choose a PNG or JPEG image.');
        return;
      }
      if (asset.base64.length > 700000) {
        notify('That image is too large. Choose a smaller PNG or JPEG.');
        return;
      }
      use(`data:${mime};base64,${asset.base64}`);
    } catch (error) {
      notify(errorText(error.code ?? 'IMAGE_PICKER'));
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const result = await api('/settings/club', {
        method: 'PUT',
        body: { clubName: name, countryCode, logoData },
      });
      // sent apart, so two large pictures never go in one message
      if (photo !== settings.data.managerPhoto) await api('/settings/club', { method: 'PUT', body: { managerPhoto: photo } });
      setName(result.clubName);
      setCountryCode(result.countryCode);
      setLogoData(result.logoData);
      notify('Club settings saved.');
      await settings.reload();
    } catch (error) {
      notify(errorText(error.code));
    } finally {
      setBusy(false);
    }
  };

  if (!settings.data || !countryList.data) return <Screen><Waiting {...(settings.data ? countryList : settings)} /></Screen>;
  const selectedCountry = countryList.data.find((country) => country.code === countryCode);
  const changed = name.trim() !== settings.data.clubName || countryCode !== settings.data.countryCode
    || logoData !== settings.data.logoData || photo !== settings.data.managerPhoto;
  return (
    <Screen>
      <LogOut clubName={settings.data.clubName} />
      <Card style={{ alignItems: 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose club logo" onPress={() => choosePicture(setLogoData)}
          style={{ width: 88, aspectRatio: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
            overflow: 'hidden', backgroundColor: C.black, borderWidth: 1, borderColor: C.border }}>
          {logoData ? <Image source={{ uri: logoData }} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
            : <T style={{ color: C.lime, fontSize: 20, fontWeight: '800' }}>FC</T>}
        </Pressable>
        <Muted>Club logo · square PNG or JPEG</Muted>
        {logoData ? <Pressable accessibilityRole="button" onPress={() => setLogoData(null)}><T style={{ color: C.violetSoft }}>Remove logo</T></Pressable> : null}
      </Card>
      <Card style={{ alignItems: 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose your photo" onPress={() => choosePicture(setPhoto)}
          style={{ width: 88, aspectRatio: 1, borderRadius: 44, overflow: 'hidden', borderWidth: 1, borderColor: C.violet }}>
          {photo ? <Image source={{ uri: photo }} resizeMode="cover" style={{ width: '100%', height: '100%' }} /> : <Face id={`coach-${settings.data.clubId}`} size={86} />}
        </Pressable>
        <Muted style={{ textAlign: 'center' }}>Your picture as manager. Opponents see it before a match.</Muted>
        {photo ? <Pressable accessibilityRole="button" onPress={() => setPhoto(null)}><T style={{ color: C.violetSoft }}>Use the drawing instead</T></Pressable> : null}
      </Card>
      <Card>
        <Field label="Club name" value={name} onChangeText={setName} maxLength={48} />
        <View style={{ gap: 6 }}>
          <T style={{ fontWeight: '600' }}>Your country</T>
          <Pressable accessibilityRole="button" onPress={() => setCountryPicker(true)}
            style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12,
              borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.black }}>
            <T style={{ fontSize: 18 }}>{countryFlag(countryCode)}</T>
            <T style={{ flex: 1 }}>{selectedCountry?.name ?? countryCode}</T>
            <T style={{ color: C.muted }}>⌄</T>
          </Pressable>
          <Muted>Your academy finds young players from this country every season.</Muted>
        </View>
        <Button label={busy ? 'SAVING…' : 'SAVE SETTINGS'} onPress={save}
          disabled={busy || !changed || name.trim().length < 3} />
      </Card>
      <ClubSong clubId={settings.data.clubId} saved={settings.data} onSaved={settings.reload} />
      <CountryPicker visible={countryPicker} countries={countryList.data} selected={countryCode}
        onClose={() => setCountryPicker(false)} onSelect={(country) => {
          setCountryCode(country.code);
          setCountryPicker(false);
        }} />
      {VERSION ? <Muted style={{ textAlign: 'center' }}>Version {VERSION}</Muted> : null}
    </Screen>
  );
}
