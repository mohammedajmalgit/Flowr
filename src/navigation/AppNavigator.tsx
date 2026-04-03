import React from 'react';
import { useColorScheme } from 'react-native';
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
import { Colors } from '../theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

export function AppNavigator() {
  const scheme = useColorScheme() ?? 'light';
  const isDark = scheme === 'dark';
  const t = isDark ? Colors.dark : Colors.light;

  const navTheme = isDark
    ? { ...DarkTheme, colors: { ...DarkTheme.colors, background: t.bg, card: t.surface } }
    : { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: t.bg, card: t.card } };

  return (
    <NavigationContainer theme={navTheme}>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        <Stack.Screen name="MainTabs" component={TabNavigator} />
        <Stack.Screen
          name="Budget"
          component={BudgetScreen}
          options={{ headerShown: true, title: 'Budgets', headerBackTitle: '' }}
        />
        <Stack.Screen
          name="Split"
          component={SplitScreen}
          options={{ headerShown: true, title: 'Split & Payback', headerBackTitle: '' }}
        />
        <Stack.Screen
          name="Forecast"
          component={ForecastScreen}
          options={{ headerShown: true, title: 'Forecast', headerBackTitle: '' }}
        />
        <Stack.Screen
          name="Recurring"
          component={RecurringScreen}
          options={{ headerShown: true, title: 'Recurring & EMIs', headerBackTitle: '' }}
        />
        <Stack.Screen
          name="Reports"
          component={ReportsScreen}
          options={{ headerShown: true, title: 'Reports', headerBackTitle: '' }}
        />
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
      </Stack.Navigator>
    </NavigationContainer>
  );
}
