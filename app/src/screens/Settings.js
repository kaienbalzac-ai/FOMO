import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Modal, Pressable, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { countryFlag } from '../../../shared/countries';
import { useApp, useLoad } from '../context';
import { errorText } from '../format';
import { C } from '../theme';
import ClubSong from './ClubSong';
import { Button, Card, Field, Muted, Row, Screen, T, Waiting } from '../ui';

function CountryPicker({ visible, countries, selected, onClose, onSelect }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search ? countries.filter((country) => country.name.toLocaleLowerCase().includes(search)) : countries;
  }, [countries, query]);

  useEffect(() => {
    if (visible) setQuery('');
  }, [visible]);

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.78)' }}>
        <View style={{ height: '82%', padding: 16, backgroundColor: C.charcoal, borderTopLeftRadius: 18, borderTopRightRadius: 18 }}>
          <Row style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <T style={{ fontSize: 18, fontWeight: '700' }}>Choose country</T>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose}><T style={{ color: C.lime, fontSize: 24 }}>×</T></Pressable>
          </Row>
          <TextInput accessibilityLabel="Search countries" placeholder="Search countries" placeholderTextColor={C.faint}
            value={query} onChangeText={setQuery} style={{ minHeight: 46, marginBottom: 10, paddingHorizontal: 12,
              borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.black, color: C.white, fontSize: 16 }} />
          <FlatList data={filtered} keyboardShouldPersistTaps="handled" keyExtractor={(country) => country.code}
            renderItem={({ item }) => (
              <Pressable accessibilityRole="button" onPress={() => onSelect(item)}
                style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10,
                  paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: C.border }}>
                <T style={{ fontSize: 18 }}>{countryFlag(item.code)}</T>
                <T style={{ flex: 1 }}>{item.name}</T>
                {selected === item.code ? <T style={{ color: C.lime }}>✓</T> : null}
              </Pressable>
            )} />
        </View>
      </View>
    </Modal>
  );
}

export default function Settings() {
  const { api, notify } = useApp();
  const settings = useLoad('/settings/club');
  const countryList = useLoad('/settings/countries');
  const [name, setName] = useState('');
  const [countryCode, setCountryCode] = useState('GB');
  const [logoData, setLogoData] = useState(null);
  const [countryPicker, setCountryPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings.data) return;
    setName(settings.data.clubName);
    setCountryCode(settings.data.countryCode);
    setLogoData(settings.data.logoData);
  }, [settings.data]);

  const selectLogo = async () => {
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
      setLogoData(`data:${mime};base64,${asset.base64}`);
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
    || logoData !== settings.data.logoData;
  return (
    <Screen>
      <Card style={{ alignItems: 'center' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose club logo" onPress={selectLogo}
          style={{ width: 88, aspectRatio: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
            overflow: 'hidden', backgroundColor: C.black, borderWidth: 1, borderColor: C.border }}>
          {logoData ? <Image source={{ uri: logoData }} resizeMode="contain" style={{ width: '100%', height: '100%' }} />
            : <T style={{ color: C.lime, fontSize: 20, fontWeight: '800' }}>FC</T>}
        </Pressable>
        <Muted>Club logo · square PNG or JPEG</Muted>
        {logoData ? <Pressable accessibilityRole="button" onPress={() => setLogoData(null)}><T style={{ color: C.violetSoft }}>Remove logo</T></Pressable> : null}
      </Card>
      <Card>
        <Field label="Club name" value={name} onChangeText={setName} maxLength={48} />
        <View style={{ gap: 6 }}>
          <T style={{ fontWeight: '600' }}>Show your country</T>
          <Pressable accessibilityRole="button" onPress={() => setCountryPicker(true)}
            style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12,
              borderRadius: 10, borderWidth: 1, borderColor: C.border, backgroundColor: C.black }}>
            <T style={{ fontSize: 18 }}>{countryFlag(countryCode)}</T>
            <T style={{ flex: 1 }}>{selectedCountry?.name ?? countryCode}</T>
            <T style={{ color: C.muted }}>⌄</T>
          </Pressable>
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
    </Screen>
  );
}
