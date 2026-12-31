// One icon set for HQ: Lucide, the same as the main app. Icons are decorative here (aria-hidden), so every
// use sits beside a text label or inside a control with an aria-label.
import {
  BookOpen, Clapperboard, LayoutDashboard, Menu, MessageCircle, Monitor, PanelLeft, Sunrise, Workflow,
  Activity, ArrowDownToLine, ArrowUpRight, BadgeIndianRupee, BellRing, Building2, CalendarDays, ChartColumn, ChartNoAxesColumn, ChartPie,
  Check, ChevronRight, CircleCheck, ClipboardCheck, ClipboardList, Clock, Coins, Copy, CreditCard, Eye, Facebook, FileText, Film, Filter, Flame,
  FlaskConical, Gauge, Globe, HandCoins, History, Inbox, Instagram, LifeBuoy, Link, ListChecks, LogOut, Magnet, Mail, Megaphone, MessageSquare,
  Moon, Package, PackageCheck, Pencil, Plug, Plus, Receipt, RefreshCw, Repeat, Save, Search, Send, Settings2, ShoppingBag, ShoppingCart, Sparkles,
  Star, Store, Sun, Trash2, TriangleAlert, UserMinus, UserPlus, Users, Video, Wallet, X, Youtube, type LucideIcon,
} from "lucide-react";

const ICONS = {
  // navigation and shell
  pulse: Activity, store: Store, portfolio: ChartPie, marketing: Megaphone, reports: FileText, search: Search, refresh: RefreshCw,
  sun: Sun, moon: Moon, signout: LogOut, arrow: ChevronRight, check: Check, external: ArrowUpRight, close: X,
  dashboard: LayoutDashboard, workflow: Workflow, menu: Menu, panel: PanelLeft, system: Monitor,
  // actions
  download: ArrowDownToLine, save: Save, add: Plus, edit: Pencil, view: Eye, copy: Copy, trash: Trash2, send: Send, link: Link, verify: CircleCheck,
  // subjects
  profit: BadgeIndianRupee, inbox: Inbox, coins: Coins, flame: Flame, churn: UserMinus, cart: ShoppingCart, warning: TriangleAlert, card: CreditCard,
  support: LifeBuoy, funnel: Filter, globe: Globe, magnet: Magnet, building: Building2, repeat: Repeat, calendar: CalendarDays, receipt: Receipt,
  wallet: Wallet, bag: ShoppingBag, orders: ClipboardList, delivery: PackageCheck, users: Users, signup: UserPlus, product: Package, star: Star,
  message: MessageSquare, mail: Mail, banner: Megaphone, bell: BellRing, history: History, brief: ClipboardList, preview: Eye, idea: Sparkles,
  budget: HandCoins, pilot: FlaskConical, gauge: Gauge, analytics: ChartNoAxesColumn, bars: ChartColumn, approve: ClipboardCheck, film: Film,
  studio: Video, plug: Plug, clock: Clock, settings: Settings2, whatsapp: MessageCircle, book: BookOpen, sunrise: Sunrise, reel: Clapperboard, checklist: ListChecks,
  // platforms
  youtube: Youtube, instagram: Instagram, facebook: Facebook,
} satisfies Record<string, LucideIcon>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const Glyph = ICONS[name];
  return <Glyph className="icon" size={size} strokeWidth={1.75} aria-hidden="true" />;
}

/** Icon for a publishing channel or account, such as "youtube_shorts" or "instagram". */
export function PlatformIcon({ of, size = 16 }: { of: string; size?: number }) {
  const name = (["youtube", "instagram", "facebook"] as const).find((p) => of.startsWith(p));
  return name ? <Icon name={name} size={size} /> : null;
}
