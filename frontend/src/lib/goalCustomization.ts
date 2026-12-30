import {
  Bike,
  Briefcase,
  Camera,
  Car,
  Coffee,
  Compass,
  Dumbbell,
  Flame,
  Gamepad2,
  Gift,
  GraduationCap,
  Headphones,
  Heart,
  Home,
  Landmark,
  Laptop,
  Luggage,
  Music,
  PiggyBank,
  Plane,
  Shield,
  Shirt,
  Smartphone,
  Sparkles,
  Tablet,
  Target,
  Wallet,
  Watch,
  type LucideIcon,
} from "lucide-react";

export const GOAL_ICON_SLUGS = [
  "target",
  "plane",
  "luggage",
  "bike",
  "car",
  "smartphone",
  "laptop",
  "tablet",
  "headphones",
  "watch",
  "sparkles",
  "home",
  "graduation-cap",
  "shield",
  "music",
  "dumbbell",
  "heart",
  "gift",
  "briefcase",
  "camera",
  "gamepad-2",
  "wallet",
  "landmark",
  "shirt",
  "coffee",
  "flame",
  "compass",
  "piggy-bank",
] as const;

export type GoalIconSlug = (typeof GOAL_ICON_SLUGS)[number];

export const GOAL_COLOR_SLUGS = [
  "emerald",
  "amber",
  "slate",
  "indigo",
  "terracotta",
  "sage",
  "plum",
  "graphite",
] as const;

export type GoalColorSlug = (typeof GOAL_COLOR_SLUGS)[number];

export interface GoalIconOption {
  slug: GoalIconSlug;
  label: string;
  icon: LucideIcon;
}

export const GOAL_ICONS: readonly GoalIconOption[] = [
  { slug: "target", label: "Target", icon: Target },
  { slug: "plane", label: "Travel", icon: Plane },
  { slug: "luggage", label: "Luggage", icon: Luggage },
  { slug: "bike", label: "Bike / Moto", icon: Bike },
  { slug: "car", label: "Car", icon: Car },
  { slug: "smartphone", label: "Phone", icon: Smartphone },
  { slug: "laptop", label: "Laptop", icon: Laptop },
  { slug: "tablet", label: "Tablet", icon: Tablet },
  { slug: "headphones", label: "Audio", icon: Headphones },
  { slug: "watch", label: "Watch", icon: Watch },
  { slug: "sparkles", label: "Personal", icon: Sparkles },
  { slug: "home", label: "Home", icon: Home },
  { slug: "graduation-cap", label: "Education", icon: GraduationCap },
  { slug: "shield", label: "Protection", icon: Shield },
  { slug: "music", label: "Music", icon: Music },
  { slug: "dumbbell", label: "Fitness", icon: Dumbbell },
  { slug: "heart", label: "Health", icon: Heart },
  { slug: "gift", label: "Gift", icon: Gift },
  { slug: "briefcase", label: "Career", icon: Briefcase },
  { slug: "camera", label: "Camera", icon: Camera },
  { slug: "gamepad-2", label: "Gaming", icon: Gamepad2 },
  { slug: "wallet", label: "Wallet", icon: Wallet },
  { slug: "landmark", label: "Reserve", icon: Landmark },
  { slug: "shirt", label: "Wardrobe", icon: Shirt },
  { slug: "coffee", label: "Lifestyle", icon: Coffee },
  { slug: "flame", label: "Passion", icon: Flame },
  { slug: "compass", label: "Adventure", icon: Compass },
  { slug: "piggy-bank", label: "Savings", icon: PiggyBank },
] as const;

export const GOAL_ICON_MAP: Record<GoalIconSlug, GoalIconOption> = Object.fromEntries(
  GOAL_ICONS.map((item) => [item.slug, item]),
) as Record<GoalIconSlug, GoalIconOption>;

export interface GoalColorTokens {
  slug: GoalColorSlug;
  label: string;
  swatchClass: string;
  bgClass: string;
  textClass: string;
  accentBarClass: string;
  arcStrokeClass: string;
  tipFillClass: string;
  glowFillClass: string;
}

export const GOAL_COLORS: readonly GoalColorTokens[] = [
  {
    slug: "emerald",
    label: "Emerald",
    swatchClass: "bg-[#07895d] dark:bg-[#22b07d]",
    bgClass: "bg-[#07895d]/12 dark:bg-[#22b07d]/15",
    textClass: "text-[#06744f] dark:text-[#34c792]",
    accentBarClass: "bg-[#07895d] dark:bg-[#22b07d]",
    arcStrokeClass: "stroke-[#07895d] dark:stroke-[#22b07d]",
    tipFillClass: "fill-[#07895d] dark:fill-[#34c792]",
    glowFillClass: "fill-[#07895d]/22 dark:fill-[#22b07d]/28",
  },
  {
    slug: "amber",
    label: "Amber",
    swatchClass: "bg-[#b37c24] dark:bg-[#d8a54e]",
    bgClass: "bg-[#b37c24]/12 dark:bg-[#d8a54e]/15",
    textClass: "text-[#946418] dark:text-[#e2b464]",
    accentBarClass: "bg-[#b37c24] dark:bg-[#d8a54e]",
    arcStrokeClass: "stroke-[#b37c24] dark:stroke-[#d8a54e]",
    tipFillClass: "fill-[#b37c24] dark:fill-[#e2b464]",
    glowFillClass: "fill-[#b37c24]/22 dark:fill-[#d8a54e]/28",
  },
  {
    slug: "slate",
    label: "Slate",
    swatchClass: "bg-[#4a7298] dark:bg-[#6a95bd]",
    bgClass: "bg-[#4a7298]/12 dark:bg-[#6a95bd]/16",
    textClass: "text-[#3d6082] dark:text-[#7fa8cf]",
    accentBarClass: "bg-[#4a7298] dark:bg-[#6a95bd]",
    arcStrokeClass: "stroke-[#4a7298] dark:stroke-[#6a95bd]",
    tipFillClass: "fill-[#4a7298] dark:fill-[#7fa8cf]",
    glowFillClass: "fill-[#4a7298]/22 dark:fill-[#6a95bd]/28",
  },
  {
    slug: "indigo",
    label: "Indigo",
    swatchClass: "bg-[#5e6499] dark:bg-[#7f86c2]",
    bgClass: "bg-[#5e6499]/12 dark:bg-[#7f86c2]/16",
    textClass: "text-[#4e5485] dark:text-[#989fd6]",
    accentBarClass: "bg-[#5e6499] dark:bg-[#7f86c2]",
    arcStrokeClass: "stroke-[#5e6499] dark:stroke-[#7f86c2]",
    tipFillClass: "fill-[#5e6499] dark:fill-[#989fd6]",
    glowFillClass: "fill-[#5e6499]/22 dark:fill-[#7f86c2]/28",
  },
  {
    slug: "terracotta",
    label: "Terracotta",
    swatchClass: "bg-[#b0644c] dark:bg-[#cc7c63]",
    bgClass: "bg-[#b0644c]/12 dark:bg-[#cc7c63]/16",
    textClass: "text-[#96523d] dark:text-[#db9179]",
    accentBarClass: "bg-[#b0644c] dark:bg-[#cc7c63]",
    arcStrokeClass: "stroke-[#b0644c] dark:stroke-[#cc7c63]",
    tipFillClass: "fill-[#b0644c] dark:fill-[#db9179]",
    glowFillClass: "fill-[#b0644c]/22 dark:fill-[#cc7c63]/28",
  },
  {
    slug: "sage",
    label: "Sage",
    swatchClass: "bg-[#527d6b] dark:bg-[#6fa08b]",
    bgClass: "bg-[#527d6b]/12 dark:bg-[#6fa08b]/16",
    textClass: "text-[#426959] dark:text-[#86b5a1]",
    accentBarClass: "bg-[#527d6b] dark:bg-[#6fa08b]",
    arcStrokeClass: "stroke-[#527d6b] dark:stroke-[#6fa08b]",
    tipFillClass: "fill-[#527d6b] dark:fill-[#86b5a1]",
    glowFillClass: "fill-[#527d6b]/22 dark:fill-[#6fa08b]/28",
  },
  {
    slug: "plum",
    label: "Plum",
    swatchClass: "bg-[#875a78] dark:bg-[#b07d9f]",
    bgClass: "bg-[#875a78]/12 dark:bg-[#b07d9f]/16",
    textClass: "text-[#704863] dark:text-[#c494b4]",
    accentBarClass: "bg-[#875a78] dark:bg-[#b07d9f]",
    arcStrokeClass: "stroke-[#875a78] dark:stroke-[#b07d9f]",
    tipFillClass: "fill-[#875a78] dark:fill-[#c494b4]",
    glowFillClass: "fill-[#875a78]/22 dark:fill-[#b07d9f]/28",
  },
  {
    slug: "graphite",
    label: "Graphite",
    swatchClass: "bg-[#566066] dark:bg-[#829099]",
    bgClass: "bg-[#566066]/12 dark:bg-[#829099]/18",
    textClass: "text-[#464f54] dark:text-[#9eaab3]",
    accentBarClass: "bg-[#566066] dark:bg-[#829099]",
    arcStrokeClass: "stroke-[#566066] dark:stroke-[#829099]",
    tipFillClass: "fill-[#566066] dark:fill-[#9eaab3]",
    glowFillClass: "fill-[#566066]/22 dark:fill-[#829099]/28",
  },
] as const;

export const GOAL_COLOR_MAP: Record<GoalColorSlug, GoalColorTokens> = Object.fromEntries(
  GOAL_COLORS.map((item) => [item.slug, item]),
) as Record<GoalColorSlug, GoalColorTokens>;

export function isValidGoalIcon(slug: string | null | undefined): slug is GoalIconSlug {
  return Boolean(slug && slug in GOAL_ICON_MAP);
}

export function isValidGoalColor(slug: string | null | undefined): slug is GoalColorSlug {
  return Boolean(slug && slug in GOAL_COLOR_MAP);
}

function normalizeKeywordText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

interface KeywordRule {
  keywords: string[];
  icon: GoalIconSlug;
  color: GoalColorSlug;
}

const KEYWORD_RULES: readonly KeywordRule[] = [
  {
    keywords: ["bag", "maleta", "luggage", "mochila", "backpack", "equipaje"],
    icon: "luggage",
    color: "slate",
  },
  {
    keywords: ["trip", "viaje", "europe", "europa", "vuelo", "vacaciones", "flight", "travel"],
    icon: "plane",
    color: "slate",
  },
  {
    keywords: ["helmet", "casco"],
    icon: "shield",
    color: "amber",
  },
  {
    keywords: ["bike", "moto", "apache", "soat", "bici", "cycle", "scooter"],
    icon: "bike",
    color: "amber",
  },
  {
    keywords: ["license", "licencia", "car", "carro", "auto", "conduc", "drive"],
    icon: "car",
    color: "emerald",
  },
  {
    keywords: ["buds", "airpods", "headphones", "audifonos", "audio", "earbud", "speaker"],
    icon: "headphones",
    color: "indigo",
  },
  {
    keywords: ["tab", "ipad", "tablet"],
    icon: "tablet",
    color: "emerald",
  },
  {
    keywords: ["phone", "cel", "iphone", "galaxy", "s24", "s25", "pixel", "samsung", "mobile"],
    icon: "smartphone",
    color: "indigo",
  },
  {
    keywords: ["laptop", "pc", "macbook", "computer", "monitor", "setup"],
    icon: "laptop",
    color: "slate",
  },
  {
    keywords: ["watch", "reloj", "garmin"],
    icon: "watch",
    color: "graphite",
  },
  {
    keywords: ["tattoo", "tatuaje", "ink"],
    icon: "sparkles",
    color: "plum",
  },
  {
    keywords: ["guitar", "guitarra", "piano", "music", "musica", "concert", "concierto"],
    icon: "music",
    color: "terracotta",
  },
  {
    keywords: ["gym", "entren", "workout", "fitness", "deporte"],
    icon: "dumbbell",
    color: "sage",
  },
  {
    keywords: ["house", "casa", "apto", "apartamento", "rent", "arriendo", "home", "hogar"],
    icon: "home",
    color: "sage",
  },
  {
    keywords: ["uni", "curso", "study", "estudio", "college", "maestria", "diplomado", "tuition"],
    icon: "graduation-cap",
    color: "slate",
  },
  {
    keywords: ["emergen", "fondo", "reserve", "safety", "buffer", "seguro"],
    icon: "shield",
    color: "emerald",
  },
  {
    keywords: ["camera", "camara", "lente", "photo", "foto"],
    icon: "camera",
    color: "graphite",
  },
  {
    keywords: ["game", "juego", "ps5", "switch", "xbox", "console", "consola"],
    icon: "gamepad-2",
    color: "indigo",
  },
  {
    keywords: ["gift", "regalo", "cumple", "boda", "wedding", "anniversary"],
    icon: "gift",
    color: "terracotta",
  },
  {
    keywords: ["health", "salud", "medic", "dental", "ortodoncia"],
    icon: "heart",
    color: "terracotta",
  },
  {
    keywords: ["ropa", "cloth", "jacket", "chaqueta", "shoes", "zapatos", "tenis"],
    icon: "shirt",
    color: "plum",
  },
  {
    keywords: ["coffee", "cafe", "espresso"],
    icon: "coffee",
    color: "terracotta",
  },
  {
    keywords: ["ahorro", "saving", "piggy", "alcancia"],
    icon: "piggy-bank",
    color: "emerald",
  },
];

export interface GoalAppearanceSuggestion {
  icon: GoalIconSlug;
  color: GoalColorSlug;
}

export function suggestGoalAppearance(name: string): GoalAppearanceSuggestion {
  const normalized = normalizeKeywordText(name);
  if (normalized) {
    for (const rule of KEYWORD_RULES) {
      if (rule.keywords.some((kw) => normalized.includes(kw))) {
        return { icon: rule.icon, color: rule.color };
      }
    }
  }
  return { icon: "target", color: "emerald" };
}

export interface ResolvedGoalAppearance {
  iconSlug: GoalIconSlug;
  colorSlug: GoalColorSlug;
  icon: LucideIcon;
  color: GoalColorTokens;
  isAutoIcon: boolean;
  isAutoColor: boolean;
}

export function resolveGoalAppearance(goal: {
  name: string;
  icon?: string | null;
  color?: string | null;
}): ResolvedGoalAppearance {
  const suggested = suggestGoalAppearance(goal.name);
  const rawIcon = (goal.icon ?? "").trim().toLowerCase();
  const rawColor = (goal.color ?? "").trim().toLowerCase();

  const hasCustomIcon = isValidGoalIcon(rawIcon);
  const hasCustomColor = isValidGoalColor(rawColor);

  const iconSlug: GoalIconSlug = hasCustomIcon ? rawIcon : suggested.icon;
  const colorSlug: GoalColorSlug = hasCustomColor ? rawColor : suggested.color;

  return {
    iconSlug,
    colorSlug,
    icon: GOAL_ICON_MAP[iconSlug].icon,
    color: GOAL_COLOR_MAP[colorSlug],
    isAutoIcon: !hasCustomIcon,
    isAutoColor: !hasCustomColor,
  };
}
