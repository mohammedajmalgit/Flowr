/**
 * CategoryIcon — renders a Lucide icon by stored name string.
 * Falls back to a <Text> rendering for legacy emoji values stored in DB.
 */
import React from 'react';
import { Text } from 'react-native';
import {
  Utensils, Car, ShoppingBag, Film, Activity, FileText, BookOpen, Plane, Home,
  Briefcase, Laptop, TrendingUp, Gift, Coffee, Music, Gamepad2, Shirt, Dumbbell,
  Baby, Dog, Fuel, Wifi, Phone, Zap, Droplets, Bus, ShoppingCart, Wine, Scissors,
  Wrench, Tv, Headphones, PiggyBank, Wallet, Heart, Star, Tag, CircleDollarSign,
  Landmark, Banknote, Smartphone, CreditCard, Settings, Target, RefreshCw, BarChart2,
  Users, Scale, Globe, Flame, Building2, MapPin, Clock, Umbrella, Package,
  type LucideProps,
} from 'lucide-react-native';

type IconComponent = React.ComponentType<LucideProps>;

const ICON_MAP: Record<string, IconComponent> = {
  utensils: Utensils,
  car: Car,
  'shopping-bag': ShoppingBag,
  film: Film,
  activity: Activity,
  'file-text': FileText,
  'book-open': BookOpen,
  plane: Plane,
  home: Home,
  briefcase: Briefcase,
  laptop: Laptop,
  'trending-up': TrendingUp,
  gift: Gift,
  coffee: Coffee,
  music: Music,
  'gamepad-2': Gamepad2,
  shirt: Shirt,
  dumbbell: Dumbbell,
  baby: Baby,
  dog: Dog,
  fuel: Fuel,
  wifi: Wifi,
  phone: Phone,
  zap: Zap,
  droplets: Droplets,
  bus: Bus,
  'shopping-cart': ShoppingCart,
  wine: Wine,
  scissors: Scissors,
  wrench: Wrench,
  tv: Tv,
  headphones: Headphones,
  'piggy-bank': PiggyBank,
  wallet: Wallet,
  heart: Heart,
  star: Star,
  tag: Tag,
  'circle-dollar-sign': CircleDollarSign,
  landmark: Landmark,
  banknote: Banknote,
  smartphone: Smartphone,
  'credit-card': CreditCard,
  settings: Settings,
  target: Target,
  'refresh-cw': RefreshCw,
  'bar-chart-2': BarChart2,
  users: Users,
  scale: Scale,
  globe: Globe,
  flame: Flame,
  'building-2': Building2,
  'map-pin': MapPin,
  clock: Clock,
  umbrella: Umbrella,
  package: Package,
};

/** Full list shown in the category icon picker */
export const CATEGORY_ICON_LIST: { name: string; label: string }[] = [
  { name: 'utensils', label: 'Food' },
  { name: 'car', label: 'Car' },
  { name: 'shopping-bag', label: 'Shop' },
  { name: 'film', label: 'Film' },
  { name: 'activity', label: 'Health' },
  { name: 'file-text', label: 'Bills' },
  { name: 'book-open', label: 'Study' },
  { name: 'plane', label: 'Travel' },
  { name: 'home', label: 'Home' },
  { name: 'circle-dollar-sign', label: 'Other' },
  { name: 'briefcase', label: 'Work' },
  { name: 'laptop', label: 'Tech' },
  { name: 'trending-up', label: 'Invest' },
  { name: 'gift', label: 'Gift' },
  { name: 'coffee', label: 'Cafe' },
  { name: 'music', label: 'Music' },
  { name: 'gamepad-2', label: 'Games' },
  { name: 'shirt', label: 'Clothes' },
  { name: 'dumbbell', label: 'Gym' },
  { name: 'baby', label: 'Kids' },
  { name: 'dog', label: 'Pets' },
  { name: 'fuel', label: 'Fuel' },
  { name: 'wifi', label: 'Internet' },
  { name: 'phone', label: 'Phone' },
  { name: 'zap', label: 'Electric' },
  { name: 'droplets', label: 'Water' },
  { name: 'bus', label: 'Transit' },
  { name: 'shopping-cart', label: 'Grocery' },
  { name: 'wine', label: 'Dining' },
  { name: 'scissors', label: 'Beauty' },
  { name: 'wrench', label: 'Repair' },
  { name: 'tv', label: 'Media' },
  { name: 'headphones', label: 'Audio' },
  { name: 'piggy-bank', label: 'Savings' },
  { name: 'wallet', label: 'Wallet' },
  { name: 'heart', label: 'Care' },
  { name: 'star', label: 'Other' },
  { name: 'globe', label: 'Subs' },
  { name: 'umbrella', label: 'Insure' },
  { name: 'package', label: 'Package' },
];

interface Props {
  name: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
  style?: object;
}

/** Renders a Lucide icon by name. Falls back to emoji text for legacy values. */
export function CategoryIcon({ name, size = 20, color = '#8A8AA0', strokeWidth = 2, style }: Props) {
  const IconComp = ICON_MAP[name];
  if (!IconComp) {
    // Legacy emoji fallback
    return <Text style={[{ fontSize: size * 0.85, lineHeight: size + 2 }, style as any]}>{name}</Text>;
  }
  return <IconComp size={size} color={color} strokeWidth={strokeWidth} style={style as any} />;
}
