import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { CompositeNavigationProp } from '@react-navigation/native';

export type EditTxParams = {
  id: string;
  type: string;
  amount: number;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  date: number; // timestamp ms
  notes: string | null;
  tags: string | null;
  receiptUri: string | null;
};

export type TabParamList = {
  Dashboard: undefined;
  Transactions: undefined;
  AddTransaction: { edit?: EditTxParams; preset?: 'transfer' } | undefined;
  Accounts: undefined;
  More: undefined;
};

export type SplitFromTxParams = {
  existingTxId: string;
  existingAmount: number;
  existingAccountId: string;
  existingDesc: string | null;
};

export type RootStackParamList = {
  MainTabs: undefined;
  Budget: undefined;
  Split: SplitFromTxParams | undefined;
  Custody: undefined;
  Forecast: undefined;
  Recurring: undefined;
  Reports: undefined;
  Categories: undefined;
  Trip: undefined;
  People: undefined;
};

export type MainTabNav = CompositeNavigationProp<
  BottomTabNavigationProp<TabParamList>,
  NativeStackNavigationProp<RootStackParamList>
>;
