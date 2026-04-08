import React, { useEffect, useState } from 'react';
import { View, Image, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppNavigator } from './src/navigation/AppNavigator';
import { SettingsProvider } from './src/context/SettingsContext';
import { initDb } from './src/db/client';
import { seedDefaultCategories } from './src/db/seed';
import { Colors } from './src/theme';

export default function App() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      await initDb();
      await seedDefaultCategories();
      setReady(true);
    })();
  }, []);

  if (!ready) {
    return (
      <View style={styles.splash}>
        <Image
          source={require('./src/assets/flowr_logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <ActivityIndicator
          color={Colors.primary}
          size="small"
          style={styles.spinner}
        />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <SettingsProvider>
        <AppNavigator />
      </SettingsProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: Colors.dark.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logo: {
    width: 140,
    height: 140,
    tintColor: Colors.primary,
  },
  spinner: {
    marginTop: 32,
  },
});
