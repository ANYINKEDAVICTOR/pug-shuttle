import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { api } from '../src/api';
import type { SupportTicket } from '../src/types';
import { useSettings } from '../src/settings';
import { Card, Label, Muted, PillButton } from './ui';

export default function SupportTicketForm({
  visible,
  onClose,
  busId,
}: {
  visible: boolean;
  onClose: () => void;
  busId?: string;
}) {
  const { colors } = useSettings();
  const [category, setCategory] = useState<SupportTicket['category']>('lost_item');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [feedback, setFeedback] = useState('');

  const submit = async () => {
    const text = description.trim();
    if (!text || busy) return;
    setBusy(true);
    setFeedback('');
    try {
      const metadata = `Bus: ${busId ?? 'Not provided'} · Reported: ${new Date().toISOString()}`;
      const descriptionWithMetadata = `${metadata}\n${text}`.slice(0, 500);
      await api.createSupportTicket(category, descriptionWithMetadata);
      setDescription('');
      setSubmitted(true);
      setFeedback('Report sent. The Transport Office has received your report.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Unable to send report. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setDescription('');
    setSubmitted(false);
    setFeedback('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <View style={styles.backdrop}>
        <Card style={styles.modal}>
          <View style={styles.heading}>
            <View style={styles.copy}><Label>Report a problem</Label><Muted>Visible to the campus Transport Office.</Muted></View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close problem report" onPress={close} style={styles.closeButton}><Text style={{ color: colors.muted, fontSize: 22 }}>×</Text></Pressable>
          </View>
          {!submitted ? (
            <>
              <View style={styles.categories}>
                {(['bus_late', 'overcrowded', 'driver_issue', 'lost_item', 'other'] as const).map((value) => {
                  const active = category === value;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setCategory(value)}
                      style={[styles.category, { backgroundColor: active ? colors.primary : colors.surfaceAlt }]}
                    >
                      <Text style={{ color: active ? colors.onPrimary : colors.text, fontSize: 11, fontWeight: '800' }}>
                        {value === 'lost_item' ? 'Lost item' : value === 'bus_late' ? 'Bus late' : value === 'overcrowded' ? 'Overcrowded' : value === 'driver_issue' ? 'Driver issue' : 'Other'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <TextInput
                accessibilityLabel="Describe the problem"
                value={description}
                onChangeText={(value) => setDescription(value.slice(0, 500))}
                placeholder={category === 'lost_item' ? 'Describe the item and where you may have left it' : 'Describe the shuttle or service issue'}
                placeholderTextColor={colors.muted}
                multiline
                maxLength={500}
                style={[styles.input, { backgroundColor: colors.surfaceAlt, borderColor: colors.border, color: colors.text }]}
              />
              <Muted>{description.length}/500 characters</Muted>
              {feedback ? <Muted style={{ color: colors.red }}>{feedback}</Muted> : null}
              <PillButton label={busy ? 'Sending…' : 'Send report'} onPress={() => void submit()} loading={busy} disabled={!description.trim()} />
            </>
          ) : (
            <>
              <Muted style={{ color: colors.green }}>{feedback}</Muted>
              <PillButton label="Done" onPress={close} tone="outline" />
            </>
          )}
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)', padding: 14 },
  modal: { gap: 14, paddingBottom: 22 },
  heading: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 3 },
  categories: { flexDirection: 'row', gap: 8 },
  category: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 120, borderWidth: 1, borderRadius: 14, padding: 12, textAlignVertical: 'top', fontSize: 13 },
});
