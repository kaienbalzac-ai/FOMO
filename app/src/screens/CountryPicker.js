import { useEffect, useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, TextInput, View } from 'react-native';
import { countryFlag } from '../../../shared/countries';
import { C } from '../theme';
import { Row, T } from '../ui';

export default function CountryPicker({ visible, countries, selected, onClose, onSelect }) {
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
