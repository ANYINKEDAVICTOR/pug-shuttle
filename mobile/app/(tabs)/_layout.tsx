import { Tabs } from 'expo-router';
import { BusFront, Clock3, Map, MapPin, UserRound } from 'lucide-react-native';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSettings } from '../../src/settings';

export default function TabLayout() {
  const { colors } = useSettings();
  const insets = useSafeAreaInsets();
  const tabIcons = {
    index: BusFront,
    map: Map,
    stops: MapPin,
    history: Clock3,
    profile: UserRound,
  } as const;

  return (
    <Tabs
      screenOptions={({ route }) => {
        const Icon = tabIcons[route.name as keyof typeof tabIcons];
        return {
          headerShown: false,
          tabBarShowLabel: true,
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.muted,
          tabBarLabelStyle: styles.label,
          tabBarStyle: {
            ...styles.bar,
            backgroundColor: colors.tabSurface,
            borderColor: colors.border,
            bottom: Math.max(insets.bottom, 12) + 10,
            shadowColor: colors.shadow,
          },
          tabBarIcon: ({ color, focused }) => (
            <View style={[styles.iconWrap, focused && styles.activeIcon, focused && { backgroundColor: colors.primary, shadowColor: colors.shadow }]}>
              <Icon color={focused ? colors.onPrimary : color} size={19} strokeWidth={focused ? 2.4 : 2} />
            </View>
          ),
        };
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="map" options={{ title: 'Map' }} />
      <Tabs.Screen name="stops" options={{ title: 'Stops' }} />
      <Tabs.Screen name="history" options={{ title: 'History' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 18,
    right: 18,
    height: 74,
    paddingTop: 8,
    paddingBottom: Platform.OS === 'ios' ? 8 : 6,
    borderRadius: 24,
    borderTopWidth: 1,
    borderWidth: 1,
    elevation: 12,
    shadowOpacity: 0.12,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeIcon: {
    marginTop: -13,
    elevation: 8,
    shadowOpacity: 0.26,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 5 },
  },
  label: { fontSize: 10, fontWeight: '700', marginTop: 1 },
});
