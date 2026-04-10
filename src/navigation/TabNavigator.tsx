import React from 'react';
import {
  View,
  TouchableOpacity,
  StyleSheet,
  Platform,
  useColorScheme,
  useWindowDimensions,
} from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, ListFilter, Wallet, MoreHorizontal, Plus } from 'lucide-react-native';

import { TabParamList } from './types';
import { Colors } from '../theme';
import DashboardScreen from '../screens/DashboardScreen';
import TransactionsScreen from '../screens/TransactionsScreen';
import AddTransactionScreen from '../screens/AddTransactionScreen';
import AccountsScreen from '../screens/AccountsScreen';
import MoreScreen from '../screens/MoreScreen';

const Tab = createBottomTabNavigator<TabParamList>();

function AddTabButton({ onPress }: BottomTabBarButtonProps) {
  return (
    <TouchableOpacity
      style={styles.addButtonWrapper}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View style={styles.addButtonCircle}>
        <Plus color="#FFFFFF" size={28} strokeWidth={2.5} />
      </View>
    </TouchableOpacity>
  );
}

const TABLET_BP = 600;
const MAX_W = 600;

export function TabNavigator() {
  const scheme = useColorScheme() ?? 'light';
  const isDark = scheme === 'dark';
  const t = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTablet = width >= TABLET_BP;

  const bottomInset = insets.bottom;
  const tabBarHeight = Platform.OS === 'ios' ? 50 + bottomInset : 56 + bottomInset;
  const tabBarPaddingBottom = Platform.OS === 'ios' ? bottomInset : bottomInset + 6;

  const tabBarWidth = isTablet ? Math.min(width, MAX_W) : undefined;

  const sceneStyle = isTablet
    ? { alignSelf: 'center' as const, width: tabBarWidth, flex: 1 }
    : {};

  return (
    <Tab.Navigator
      sceneContainerStyle={sceneStyle}
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: t.tabBar,
          borderTopColor: t.neuHighlightColor,
          borderTopWidth: 1,
          height: tabBarHeight,
          paddingBottom: tabBarPaddingBottom,
          paddingTop: 8,
          elevation: 8,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: -4 },
          shadowOpacity: 0.18,
          shadowRadius: 12,
          ...(isTablet ? { alignSelf: 'center' as const, width: tabBarWidth } : {}),
        },
        tabBarActiveTintColor: Colors.primary,
        tabBarInactiveTintColor: t.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '500' },
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          tabBarLabel: 'Home',
          tabBarIcon: ({ color }) => <Home color={color} size={22} strokeWidth={2} />,
        }}
      />
      <Tab.Screen
        name="Transactions"
        component={TransactionsScreen}
        options={{
          tabBarLabel: 'Transactions',
          tabBarIcon: ({ color }) => <ListFilter color={color} size={22} strokeWidth={2} />,
        }}
      />
      <Tab.Screen
        name="AddTransaction"
        component={AddTransactionScreen}
        options={{
          tabBarLabel: '',
          tabBarButton: (props) => <AddTabButton {...props} />,
        }}
      />
      <Tab.Screen
        name="Accounts"
        component={AccountsScreen}
        options={{
          tabBarLabel: 'Accounts',
          tabBarIcon: ({ color }) => <Wallet color={color} size={22} strokeWidth={2} />,
        }}
      />
      <Tab.Screen
        name="More"
        component={MoreScreen}
        options={{
          tabBarLabel: 'More',
          tabBarIcon: ({ color }) => <MoreHorizontal color={color} size={22} strokeWidth={2} />,
        }}
      />
    </Tab.Navigator>
  );
}

const styles = StyleSheet.create({
  addButtonWrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -24,
  },
  addButtonCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.25)',
    shadowColor: Colors.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 1,
    shadowRadius: 16,
    elevation: 12,
  },
});
