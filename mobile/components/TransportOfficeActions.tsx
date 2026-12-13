import { Phone, MessageCircle } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { api } from '../src/api';
import { useSettings } from '../src/settings';
import type { Institution } from '../src/types';
import { Card, Label, Muted } from './ui';

export default function TransportOfficeActions() {
  const { colors } = useSettings();
  const [office, setOffice] = useState<Institution['transportOffice'] | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    void api.institution().then((institution) => {
      if (!active) return;
      setOffice(institution.transportOffice);
      setLoadError(false);
    }).catch((error: unknown) => {
      console.error('Unable to load Transport Office contact details:', error);
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, []);

  const phone = office?.phone?.trim() ?? '';
  const validPhone = /^\+[1-9]\d{7,14}$/.test(phone);
  const callOffice = async () => {
    try {
      await Linking.openURL(`tel:${phone}`);
    } catch (error) {
      Alert.alert('Unable to call Transport Office', error instanceof Error ? error.message : 'The phone app could not be opened.');
    }
  };
  const messageOffice = async () => {
    try {
      await Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}`);
    } catch (error) {
      Alert.alert('Unable to open WhatsApp', error instanceof Error ? error.message : 'WhatsApp could not be opened.');
    }
  };

  return (
    <Card style={styles.card}>
      <View style={styles.copy}>
        <Label>{office?.name ?? 'Transport Office'}</Label>
        <Muted>{loadError
          ? 'Contact details could not be loaded.'
          : validPhone ? office?.service : 'Office phone / WhatsApp number has not been configured.'}</Muted>
      </View>
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Call Transport Office"
          disabled={!validPhone}
          onPress={() => void callOffice()}
          style={[styles.action, { backgroundColor: colors.primarySoft, opacity: validPhone ? 1 : 0.45 }]}
        >
          <Phone size={15} color={colors.primary} />
          <Text style={[styles.actionText, { color: colors.primary }]}>Call</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Message Transport Office on WhatsApp"
          disabled={!validPhone}
          onPress={() => void messageOffice()}
          style={[styles.action, { backgroundColor: colors.greenSoft, opacity: validPhone ? 1 : 0.45 }]}
        >
          <MessageCircle size={15} color={colors.green} />
          <Text style={[styles.actionText, { color: colors.green }]}>WhatsApp</Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  copy: { gap: 3 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { minHeight: 44, flex: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  actionText: { fontSize: 12, fontWeight: '900' },
});
