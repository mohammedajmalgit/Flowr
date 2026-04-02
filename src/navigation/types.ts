import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';

export type TabParamList = {
  Dashboard: undefined;
  Transactions: undefined;
  AddTransaction: undefined;
  Accounts: undefined;
  More: undefined;
};

export type RootStackParamList = {
  MainTabs: undefined;
  Budget: undefined;
  Split: undefined;
  Forecast: undefined;
  Recurring: undefined;
  Reports: undefined;
  Categories: undefined;
};

export type MainTabNav = CompositeNavigationProp<
  BottomTabNavigationProp<TabParamList>,
  NativeStackNavigationProp<RootStackParamList>
>;
