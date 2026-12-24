import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export function useVisibleCards() {
  const [keys, setKeys] = useState(new Set());
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => sub.remove();
  }, []);
  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    const next = new Set(viewableItems.map(token => token.key));
    setKeys(previous => previous.size === next.size && [...next].every(key => previous.has(key))
      ? previous : next);
  }, []);
  return { visibleKeys: active ? keys : null, onViewableItemsChanged };
}

export default function TodayModes({ language, mode, onMode, compact, onCompact }) {
  const pt = language === 'pt';
  const labels = pt ? ['Todos', 'Pendentes', 'Foco'] : ['All', 'Pending', 'Focus'];
  return (
    <View style={s.row}>
      {['all', 'pending', 'focus'].map((key, index) => (
        <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: key === mode }}
          style={[s.button, mode === key && s.active]} onPress={() => onMode(key)}>
          <Text style={[s.label, mode === key && s.white]}>{labels[index]}</Text>
        </Pressable>
      ))}
      <Pressable style={s.icon} onPress={onCompact} accessibilityRole="switch"
        accessibilityState={{ checked: compact }}
        accessibilityLabel={pt ? 'Cartões compactos' : 'Compact cards'}>
        <Ionicons name={compact ? 'list-outline' : 'albums-outline'} size={21} color="#4938b8" />
      </Pressable>
    </View>
  );
}
const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 3, marginVertical: 4 },
  button: { minHeight: 48, flexGrow: 1, paddingHorizontal: 8, justifyContent: 'center', alignItems: 'center', borderRadius: 16 },
  active: { backgroundColor: '#4130aa' },
  label: { fontSize: 14, fontWeight: '600', color: '#443799' },
  white: { color: '#fff' },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});
