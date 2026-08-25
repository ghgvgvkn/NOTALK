// Navigation. Riders live in a bottom tab bar — the founder was explicit that
// it belongs at the bottom, in the thumb — and every flow that takes over the
// screen (booking, matching, the ride itself, the chauffeur side) is a stack
// pushed over it.

import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, DefaultTheme, useNavigation, useRoute } from '@react-navigation/native';
import * as Linking from 'expo-linking';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ThemeProvider, useTheme } from './src/components/index.ts';
import { Icon, type IconName } from './src/theme/icons.tsx';
import { layout, space } from './src/theme/tokens.ts';
import { greetingForHour } from './src/theme/colors.ts';

import { HomeScreen } from './src/screens/HomeScreen.tsx';
import { RideScreen } from './src/screens/RideScreen.tsx';
import { SignInScreen } from './src/screens/SignInScreen.tsx';
import { BookingScreen } from './src/screens/BookingScreen.tsx';
import { PricingScreen } from './src/screens/PricingScreen.tsx';
import { MatchingScreen } from './src/screens/MatchingScreen.tsx';
import { ReceiptScreen } from './src/screens/ReceiptScreen.tsx';
import { NightDriveScreen } from './src/screens/NightDriveScreen.tsx';
import { ChauffeurScreen } from './src/screens/ChauffeurScreen.tsx';
import { HistoryScreen } from './src/screens/HistoryScreen.tsx';
import { WalletScreen } from './src/screens/WalletScreen.tsx';
import { HelpScreen } from './src/screens/HelpScreen.tsx';
import { SettingsScreen } from './src/screens/SettingsScreen.tsx';
import { RideDetailScreen, RideNotFoundScreen } from './src/screens/RideDetailScreen.tsx';
import { findRide, type RideRecord } from './src/lib/rides.ts';
import { ApplyScreen } from './src/screens/driver/ApplyScreen.tsx';
import { MeetingScreen } from './src/screens/driver/MeetingScreen.tsx';
import { RequestsScreen } from './src/screens/driver/RequestsScreen.tsx';
import { DriverRideScreen } from './src/screens/driver/DriverRideScreen.tsx';
import { EarningsScreen } from './src/screens/driver/EarningsScreen.tsx';
import { HeatmapScreen } from './src/screens/driver/HeatmapScreen.tsx';

type Nav = { navigate: (r: string, p?: object) => void; goBack: () => void; popToTop?: () => void };
const useNav = () => useNavigation() as unknown as Nav;

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const TAB_ICON: Record<string, IconName> = {
  Home: 'home', Ride: 'wave', History: 'history', Wallet: 'wallet', Settings: 'settings',
};

/* ── rider tabs ─────────────────────────────────────────────────────────── */

function HomeTab() {
  const nav = useNav();
  return (
    <HomeScreen
      greeting={`${greetingForHour(new Date().getHours())}, Ahmed`}
      recents={['Home — Khalda', 'University', 'The Boulevard']}
      commute={{
        label: 'Your usual run to campus',
        from: 'Home — Khalda', to: 'University of Jordan', usualAt: '08:20',
      }}
      activeRide={null}
      chauffeursNearby={34}
      pickupEtaMin={3}
      weather={{ tempC: 21, headline: 'Warm tonight', advice: 'A T-shirt is enough — nothing heavy.' }}
      city={{ ridesNow: 23, wordsToday: 0, silenceRateToday: 97.8, quietestHour: '14:00' }}
      you={{ quietMinutes: 372, silentRides: 12, streak: 5, tier: 'Quieter', ridesToNextTier: 8 }}
      onBook={() => nav.navigate('Booking')}
      onRecent={() => nav.navigate('Booking')}
      onCommute={() => nav.navigate('Booking')}
      onResumeRide={() => nav.navigate('Rider', { screen: 'Ride' })}
      onNightDrive={() => nav.navigate('NightDrive')}
      onChauffeur={() => nav.navigate('Chauffeur')}
      onHistory={() => nav.navigate('Rider', { screen: 'History' })}
    />
  );
}

function RideTab() {
  const nav = useNav();
  return (
    <RideScreen
      from="Abdoun" to="Abdali" minutesLeft={11}
      silenceHeld="12:47" playlist="Midnight in Amman"
      speechEvents={0} riderMaySpeak
      onRequest={() => {}}
      onEmergency={() => nav.navigate('Help')}
      onArrive={() => nav.navigate('Receipt')}
    />
  );
}

function HistoryTab() {
  const nav = useNav();
  return <HistoryScreen onOpen={(r: RideRecord) => nav.navigate('RideDetail', { id: r.id })} />;
}

function SettingsTab() {
  const nav = useNav();
  return (
    <SettingsScreen
      onSignOut={() => nav.navigate('SignIn')}
      onWallet={() => nav.navigate('Wallet')}
      onHelp={() => nav.navigate('Help')}
      onDrive={() => nav.navigate('DriverApply')}
    />
  );
}

function RiderTabs() {
  const { c } = useTheme();
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarStyle: {
          height: layout.tabBarHeight + space[5],
          paddingTop: space[2],
          backgroundColor: c.background,
          borderTopColor: c.divider,
        },
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textTertiary,
        tabBarLabelStyle: { fontSize: 10, letterSpacing: 0.4 },
        tabBarIcon: ({ color, focused }) => (
          <Icon name={TAB_ICON[route.name] ?? 'home'} size={22}
            color={color} strokeWidth={focused ? 2 : 1.75} />
        ),
      })}
    >
      <Tab.Screen name="Home" component={HomeTab} />
      <Tab.Screen name="Ride" component={RideTab} />
      <Tab.Screen name="History" component={HistoryTab} />
      <Tab.Screen name="Wallet" component={WalletScreen} />
      <Tab.Screen name="Settings" component={SettingsTab} />
    </Tab.Navigator>
  );
}

/* ── stack screens ──────────────────────────────────────────────────────── */

function SignIn() {
  const nav = useNav();
  return (
    <SignInScreen
      onSignIn={() => nav.navigate('Rider')}
      onDriverSignIn={() => nav.navigate('DriverRequests')}
      onApply={() => nav.navigate('DriverApply')}
    />
  );
}

function Booking() {
  const nav = useNav();
  return <BookingScreen onQuote={() => nav.navigate('Pricing')} />;
}

function Pricing() {
  const nav = useNav();
  return <PricingScreen onBack={nav.goBack} onRequest={() => nav.navigate('Matching')} />;
}

function Matching() {
  const nav = useNav();
  return (
    <MatchingScreen
      onBack={nav.goBack}
      onStart={() => nav.navigate('Rider', { screen: 'Ride' })}
      onMessage={() => nav.navigate('Help')}
      onShare={() => nav.navigate('Help')}
    />
  );
}

function Receipt() {
  const nav = useNav();
  return <ReceiptScreen onDone={() => nav.navigate('Rider', { screen: 'Home' })} />;
}

function NightDrive() {
  const nav = useNav();
  return <NightDriveScreen onBack={nav.goBack} onStart={() => nav.navigate('Matching')} />;
}

function Chauffeur() {
  const nav = useNav();
  return <ChauffeurScreen onBack={nav.goBack} onFind={() => nav.navigate('Matching')} />;
}

function Help() {
  const nav = useNav();
  return <HelpScreen onEmergency={() => nav.goBack()} onChat={() => nav.goBack()} />;
}

/* ── chauffeur side ─────────────────────────────────────────────────────── */

function RideDetail() {
  const nav = useNav();
  const route = useRoute() as { params?: { id?: string } };
  const id = route.params?.id;
  const ride = findRide(id);
  // Falling back to "some other ride" would show one person another person's
  // silence report and fare — a stale push link is enough to trigger it.
  // A ride we cannot find has to say so.
  if (!ride) return <RideNotFoundScreen id={id} onBack={nav.goBack} />;
  return (
    <RideDetailScreen ride={ride} onBack={nav.goBack}
      onRideAgain={() => nav.navigate('Booking')} />
  );
}

function DriverApply() {
  const nav = useNav();
  return <ApplyScreen onBack={nav.goBack} onNext={() => nav.navigate('DriverMeeting')} />;
}

function DriverMeeting() {
  const nav = useNav();
  return <MeetingScreen onBack={nav.goBack} onConfirm={() => nav.navigate('DriverRequests')} />;
}

function DriverRequests() {
  const nav = useNav();
  return (
    <RequestsScreen
      onAccept={() => nav.navigate('DriverRide')}
      onEarnings={() => nav.navigate('DriverEarnings')}
      onHeatmap={() => nav.navigate('DriverHeatmap')}
    />
  );
}

function DriverRide() {
  const nav = useNav();
  return (
    <DriverRideScreen
      onComplete={() => nav.navigate('DriverEarnings')}
      onCancel={() => nav.navigate('DriverRequests')}
    />
  );
}

function DriverHeatmap() {
  const nav = useNav();
  return <HeatmapScreen onBack={nav.goBack} />;
}

function DriverEarnings() {
  const nav = useNav();
  return <EarningsScreen onBack={nav.goBack} />;
}

/* ── deep links ─────────────────────────────────────────────────────────── */

// Every screen is addressable. Push notifications already carry deep links
// (engine `notify/push.ts`), so this is the contract they land on.
const linking = {
  prefixes: [Linking.createURL('/'), 'notalk://'],
  config: {
    screens: {
      SignIn: 'signin',
      Rider: {
        path: '',
        screens: {
          Home: 'home', Ride: 'ride', History: 'history',
          Wallet: 'wallet', Settings: 'settings',
        },
      },
      Booking: 'booking',
      Pricing: 'pricing',
      Matching: 'matching',
      Receipt: 'receipt',
      NightDrive: 'night',
      Chauffeur: 'chauffeur',
      Help: 'help',
      RideDetail: 'ride/:id',
      DriverApply: 'drive/apply',
      DriverMeeting: 'drive/meeting',
      DriverRequests: 'drive/requests',
      DriverRide: 'drive/ride',
      DriverEarnings: 'drive/earnings',
      DriverHeatmap: 'drive/heatmap',
    },
  },
};

/* ── shell ──────────────────────────────────────────────────────────────── */

function Shell() {
  const { c, name } = useTheme();

  const navTheme = {
    ...DefaultTheme,
    dark: name === 'night',
    colors: {
      ...DefaultTheme.colors,
      background: c.background,
      card: c.background,
      text: c.textPrimary,
      border: c.divider,
      primary: c.accent,
    },
  };

  return (
    <NavigationContainer theme={navTheme} linking={linking}>
      <StatusBar style={name === 'night' ? 'light' : 'dark'} />
      <Stack.Navigator
        initialRouteName="SignIn"
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: c.background },
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="SignIn" component={SignIn} />
        <Stack.Screen name="Rider" component={RiderTabs} />
        <Stack.Screen name="Booking" component={Booking} />
        <Stack.Screen name="Pricing" component={Pricing} />
        <Stack.Screen name="Matching" component={Matching} />
        <Stack.Screen name="Receipt" component={Receipt}
          options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="NightDrive" component={NightDrive} />
        <Stack.Screen name="Chauffeur" component={Chauffeur} />
        <Stack.Screen name="Help" component={Help}
          options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="RideDetail" component={RideDetail} />
        <Stack.Screen name="DriverApply" component={DriverApply} />
        <Stack.Screen name="DriverMeeting" component={DriverMeeting} />
        <Stack.Screen name="DriverRequests" component={DriverRequests} />
        <Stack.Screen name="DriverRide" component={DriverRide} />
        <Stack.Screen name="DriverEarnings" component={DriverEarnings} />
        <Stack.Screen name="DriverHeatmap" component={DriverHeatmap} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider initial="auto">
        <Shell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
