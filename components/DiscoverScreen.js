import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { translations } from '../constants/i18n';

export default function DiscoverScreen({ language = 'en', onOpenNotes, onOpenMetrics, onReview, onReflect, hasReflection, widgetCount }) {
  const pt = language === 'pt';
  const t = (translations[language] ?? translations.en).discover;

  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.heading}>{pt ? 'Explorar' : 'Discover'}</Text>
        <Pressable accessibilityRole="button" onPress={onReflect}
          style={({ pressed }) => [styles.hero, pressed && styles.cardPressed]}>
          <Ionicons name="sunny-outline" color="#fbd99a" size={30} />
          <Text style={styles.question}>{pt ? 'Como foi seu dia?' : 'How was your day?'}</Text>
          <Text style={styles.cta}>{hasReflection
            ? (pt ? 'Rever reflexão de hoje' : "Review today's reflection")
            : (pt ? 'Registrar uma reflexão' : 'Add a reflection')}  →</Text>
        </Pressable>
        {[
          ['stats-chart-outline', pt ? 'Revisão da semana' : 'Weekly review',
            pt ? 'Compare períodos e abra um dia da agenda' : 'Compare periods and explore a day', onReview],
          ['document-text-outline', t.notesCard,
            pt ? 'Organize ideias e registros das tarefas' : 'Organize ideas and task entries', onOpenNotes],
          ['analytics-outline', t.metricsCard, widgetCount
            ? (pt ? 'Indicadores salvos · ' : 'Saved widgets · ') + widgetCount
            : (pt ? 'Crie seu primeiro indicador' : 'Create your first widget'), onOpenMetrics],
        ].map(([icon, title, detail, action]) => (
          <Pressable key={icon} onPress={action} accessibilityRole="button"
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
            <View style={styles.icon}><Ionicons name={icon} size={22} color="#4938b8" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{title}</Text>
              <Text style={styles.detail}>{detail}</Text>
            </View>
            <Ionicons name="chevron-forward" color="#706c8c" size={18} />
          </Pressable>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f6f6fc' },
  heading: { fontSize: 28, color: '#201d38', fontWeight: '700' },
  content: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 130, gap: 14 },
  hero: { padding: 22, borderRadius: 24, backgroundColor: '#4130aa', gap: 10 },
  question: { color: 'white', fontSize: 23, fontWeight: '700' },
  cta: { color: '#eeeaff', fontSize: 15, fontWeight: '600' },
  detail: { color: '#606277', marginTop: 4, fontSize: 14 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 88,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e3e5ee',
    backgroundColor: '#ffffff',
    shadowColor: '#1a1a2e',
    shadowOpacity: 0.07,
    shadowRadius: 7,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  cardPressed: {
    opacity: 0.75,
  },
  icon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: '#ebe8ff',
  },
  cardTitle: {
    lineHeight: 22,
    fontSize: 15,
    fontWeight: '700',
    color: '#1a1a2e',
  },
});
