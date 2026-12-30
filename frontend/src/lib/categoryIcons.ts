import {
  ArrowLeftRight,
  Banknote,
  Bike,
  BookOpen,
  Briefcase,
  Car,
  CreditCard,
  Film,
  Gift,
  GraduationCap,
  HandCoins,
  HardHat,
  Headphones,
  HeartHandshake,
  Home,
  Landmark,
  Laptop,
  PiggyBank,
  Plane,
  Receipt,
  Repeat,
  Scale,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tag,
  Target,
  TrendingUp,
  User,
  Utensils,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import type { AccountType, TransactionType } from "./types";

export interface IconBadgeStyle {
  icon: LucideIcon;
  bgClass: string;
  textClass: string;
}

// Low-saturation dual-mode tints (legible in both Light & Dark themes)
const TONE = {
  emerald: {
    bgClass: "bg-emerald-500/12 dark:bg-emerald-400/15",
    textClass: "text-emerald-700 dark:text-emerald-400",
  },
  amber: {
    bgClass: "bg-amber-500/12 dark:bg-amber-400/15",
    textClass: "text-amber-700 dark:text-amber-400",
  },
  sky: {
    bgClass: "bg-sky-500/12 dark:bg-sky-400/15",
    textClass: "text-sky-700 dark:text-sky-400",
  },
  rose: {
    bgClass: "bg-rose-500/12 dark:bg-rose-400/15",
    textClass: "text-rose-700 dark:text-rose-400",
  },
  violet: {
    bgClass: "bg-violet-500/12 dark:bg-violet-400/15",
    textClass: "text-violet-700 dark:text-violet-400",
  },
  teal: {
    bgClass: "bg-teal-500/12 dark:bg-teal-400/15",
    textClass: "text-teal-700 dark:text-teal-400",
  },
  orange: {
    bgClass: "bg-orange-500/12 dark:bg-orange-400/15",
    textClass: "text-orange-700 dark:text-orange-400",
  },
  indigo: {
    bgClass: "bg-indigo-500/12 dark:bg-indigo-400/15",
    textClass: "text-indigo-700 dark:text-indigo-400",
  },
  slate: {
    bgClass: "bg-slate-500/12 dark:bg-slate-400/15",
    textClass: "text-slate-700 dark:text-slate-300",
  },
} as const;

const CATEGORY_RULES: { keywords: string[]; icon: LucideIcon; tone: keyof typeof TONE }[] = [
  {
    keywords: ["food", "comida", "dining", "grocer", "coffee", "cafe", "restaurant", "almuerzo"],
    icon: Utensils,
    tone: "orange",
  },
  {
    keywords: ["transport", "uber", "taxi", "bus", "metro", "gas", "fuel", "gasolina", "parking"],
    icon: Car,
    tone: "sky",
  },
  {
    keywords: ["personal", "health", "salud", "gym", "barber", "hair", "beauty", "care"],
    icon: User,
    tone: "violet",
  },
  {
    keywords: ["gift", "regalo", "present", "donat"],
    icon: Gift,
    tone: "rose",
  },
  {
    keywords: ["subscrip", "stream", "netflix", "spotify", "icloud", "membership", "plan"],
    icon: Repeat,
    tone: "indigo",
  },
  {
    keywords: ["salary", "salario", "payroll", "wage", "paycheck", "nomina"],
    icon: Briefcase,
    tone: "emerald",
  },
  {
    keywords: ["tutor", "class", "teach", "monitor", "clase"],
    icon: BookOpen,
    tone: "teal",
  },
  {
    keywords: ["college", "favor", "universi", "study", "school", "tuition"],
    icon: GraduationCap,
    tone: "indigo",
  },
  {
    keywords: ["freelance", "client", "consult", "bonus", "dividend", "interest", "rendim"],
    icon: TrendingUp,
    tone: "emerald",
  },
  {
    keywords: ["transfer", "fx", "exchange", "conversion"],
    icon: ArrowLeftRight,
    tone: "sky",
  },
  {
    keywords: ["adjust", "ajuste", "reconcil", "correction"],
    icon: SlidersHorizontal,
    tone: "slate",
  },
  {
    keywords: ["rent", "arriendo", "housing", "home", "utilit", "internet", "electric", "water"],
    icon: Home,
    tone: "amber",
  },
  {
    keywords: ["shop", "cloth", "ropa", "compra", "store", "amazon", "gear"],
    icon: ShoppingBag,
    tone: "rose",
  },
  {
    keywords: ["entertain", "movie", "cine", "game", "concert", "fun", "ocio", "bar"],
    icon: Film,
    tone: "violet",
  },
  {
    keywords: ["travel", "viaje", "flight", "hotel", "trip", "vacation"],
    icon: Plane,
    tone: "sky",
  },
  {
    keywords: ["lend", "return", "loan", "prestamo", "debt", "borrow"],
    icon: HandCoins,
    tone: "amber",
  },
  {
    keywords: ["bill", "tax", "impuesto", "fee", "insurance", "seguro"],
    icon: Receipt,
    tone: "slate",
  },
];

export function getCategoryIconBadge(
  category: string | null | undefined,
  transactionType?: TransactionType,
): IconBadgeStyle {
  const normalized = (category ?? "").trim().toLowerCase();

  if (normalized) {
    for (const rule of CATEGORY_RULES) {
      if (rule.keywords.some((kw) => normalized.includes(kw))) {
        return { icon: rule.icon, ...TONE[rule.tone] };
      }
    }
  }

  // Fallback by transaction type when category is blank or unmatched (e.g. "Otros")
  if (transactionType === "Transfer") {
    return { icon: ArrowLeftRight, ...TONE.sky };
  }
  if (transactionType === "Lend") {
    return { icon: HandCoins, ...TONE.amber };
  }
  if (transactionType === "Return") {
    return { icon: HeartHandshake, ...TONE.emerald };
  }
  if (transactionType === "Income") {
    return { icon: TrendingUp, ...TONE.emerald };
  }
  return { icon: Tag, ...TONE.slate };
}

const ACCOUNT_TYPE_MAP: Record<AccountType, { icon: LucideIcon; tone: keyof typeof TONE }> = {
  Bank: { icon: Landmark, tone: "sky" },
  Savings: { icon: PiggyBank, tone: "emerald" },
  CDT: { icon: TrendingUp, tone: "teal" },
  Cash: { icon: Banknote, tone: "amber" },
  Receivable: { icon: HandCoins, tone: "indigo" },
  "Credit Card": { icon: CreditCard, tone: "rose" },
  Liability: { icon: Scale, tone: "orange" },
};

export function getAccountTypeIconBadge(accountType: AccountType | string): IconBadgeStyle {
  const match = ACCOUNT_TYPE_MAP[accountType as AccountType];
  if (match) {
    return { icon: match.icon, ...TONE[match.tone] };
  }
  return { icon: Wallet, ...TONE.slate };
}

const GOAL_RULES: { keywords: string[]; icon: LucideIcon; tone: keyof typeof TONE }[] = [
  {
    keywords: ["license", "licencia", "car", "carro", "auto", "drive", "conduc"],
    icon: Car,
    tone: "sky",
  },
  {
    keywords: ["phone", "iphone", "celular", "pixel", "samsung", "mobile"],
    icon: Smartphone,
    tone: "indigo",
  },
  {
    keywords: ["bud", "audio", "headphone", "airpod", "audifono", "earbud", "speaker"],
    icon: Headphones,
    tone: "violet",
  },
  {
    keywords: ["helmet", "casco"],
    icon: HardHat,
    tone: "amber",
  },
  {
    keywords: ["bike", "moto", "motor", "bici", "cycle"],
    icon: Bike,
    tone: "orange",
  },
  {
    keywords: ["tattoo", "tatuaje", "ink"],
    icon: Sparkles,
    tone: "rose",
  },
  {
    keywords: ["tablet", "ipad", "laptop", "macbook", "pc", "computer", "monitor"],
    icon: Laptop,
    tone: "teal",
  },
  {
    keywords: ["travel", "trip", "viaje", "flight", "vacation", "euro"],
    icon: Plane,
    tone: "sky",
  },
  {
    keywords: ["emergen", "fondo", "reserve", "safety", "buffer"],
    icon: ShieldCheck,
    tone: "emerald",
  },
];

export function getGoalIconBadge(goalName: string | null | undefined): IconBadgeStyle {
  const normalized = (goalName ?? "").trim().toLowerCase();
  if (normalized) {
    for (const rule of GOAL_RULES) {
      if (rule.keywords.some((kw) => normalized.includes(kw))) {
        return { icon: rule.icon, ...TONE[rule.tone] };
      }
    }
  }
  return { icon: Target, ...TONE.emerald };
}
