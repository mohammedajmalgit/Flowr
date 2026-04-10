import React, { useContext } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { RootStackParamList } from './types';
import { TabNavigator } from './TabNavigator';
import BudgetScreen from '../screens/BudgetScreen';
import SplitScreen from '../screens/SplitScreen';
import ForecastScreen from '../screens/ForecastScreen';
import RecurringScreen from '../screens/RecurringScreen';
import ReportsScreen from '../screens/ReportsScreen';
import CategoriesScreen from '../screens/CategoriesScreen';
import CustodyScreen from '../screens/CustodyScreen';
import PeopleScreen from '../screens/PeopleScreen';
import TripScreen from '../screens/TripScreen';
import { Colors } from '../theme';
import { SettingsContext } from '../context/SettingsContext';

const Stack = createNativeStackNavigator<RootStackParamList>();

const TABLET_BP = 600;
const MAX_W = 600;

export function AppNavigator() {
  const scheme = useColorScheme() ?? 'light';
  const { theme } = useContext(SettingsContext);
  const isDark = theme === 'system' ? scheme === 'dark' : theme === 'dark';
  const t = isDark ? Colors.dark : Colors.light;
  const { width } = useWindowDimensions();
  const tabletW = width >= TABLET_BP ? Math.min(width, MAX_W) : undefined;

  const navTheme = isDark
    ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: t.bg, card: t.surface } }
    : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: t.bg, card: t.card } };

  const sceneStyle = tabletW
    ? { backgroundColor: t.bg, alignSelf: 'center' as const, width: tabletW }
    : { backgroundColor: t.bg };

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: sceneStyle,
        }}
      >
        <Stack.Screen name="MainTabs" component={TabNavigator} />
        <Stack.Screen name="Budget" component={BudgetScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Split" component={SplitScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Forecast" component={ForecastScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Recurring" component={RecurringScreen} options={{ headerShown: false }} />
        <Stack.Screen name="Reports" component={ReportsScreen} options={{ headerShown: false }} />
        <Stack.Screen
          name="Categories"
          component={CategoriesScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Custody"
          component={CustodyScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen name="Trip" component={TripScreen} options={{ headerShown: false }} />
        <Stack.Screen name="People" component={PeopleScreen} options={{ headerShown: false }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
