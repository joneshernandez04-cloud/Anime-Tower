import type { ComponentType, SVGProps } from 'react';
import { WarningDiamond } from 'pixelarticons/react/WarningDiamond.js';
import { ArrowDown } from 'pixelarticons/react/ArrowDown.js';
import { ArrowLeft } from 'pixelarticons/react/ArrowLeft.js';
import { ArrowRight } from 'pixelarticons/react/ArrowRight.js';
import { ArrowUp } from 'pixelarticons/react/ArrowUp.js';
import { ChartBarBig } from 'pixelarticons/react/ChartBarBig.js';
import { Check } from 'pixelarticons/react/Check.js';
import { ChevronDown } from 'pixelarticons/react/ChevronDown.js';
import { ChevronLeft } from 'pixelarticons/react/ChevronLeft.js';
import { ChevronRight } from 'pixelarticons/react/ChevronRight.js';
import { ChevronUp } from 'pixelarticons/react/ChevronUp.js';
import { CircleQuestion } from 'pixelarticons/react/CircleQuestion.js';
import { Clock } from 'pixelarticons/react/Clock.js';
import { Close } from 'pixelarticons/react/Close.js';
import { Coins } from 'pixelarticons/react/Coins.js';
import { Copy } from 'pixelarticons/react/Copy.js';
import { Crown } from 'pixelarticons/react/Crown.js';
import { Pencil } from 'pixelarticons/react/Pencil.js';
import { Eye } from 'pixelarticons/react/Eye.js';
import { Gamepad } from 'pixelarticons/react/Gamepad.js';
import { Gear } from 'pixelarticons/react/Gear.js';
import { Gift } from 'pixelarticons/react/Gift.js';
import { Globe } from 'pixelarticons/react/Globe.js';
import { Heart } from 'pixelarticons/react/Heart.js';
import { Home } from 'pixelarticons/react/Home.js';
import { InfoBox } from 'pixelarticons/react/InfoBox.js';
import { Link } from 'pixelarticons/react/Link.js';
import { Lock } from 'pixelarticons/react/Lock.js';
import { Login } from 'pixelarticons/react/Login.js';
import { Logout } from 'pixelarticons/react/Logout.js';
import { MessageText } from 'pixelarticons/react/MessageText.js';
import { Minus } from 'pixelarticons/react/Minus.js';
import { Music } from 'pixelarticons/react/Music.js';
import { Play } from 'pixelarticons/react/Play.js';
import { Plus } from 'pixelarticons/react/Plus.js';
import { Reload } from 'pixelarticons/react/Reload.js';
import { Search } from 'pixelarticons/react/Search.js';
import { SettingsCog } from 'pixelarticons/react/SettingsCog.js';
import { Shield } from 'pixelarticons/react/Shield.js';
import { Sliders } from 'pixelarticons/react/Sliders.js';
import { Sparkles } from 'pixelarticons/react/Sparkles.js';
import { Star } from 'pixelarticons/react/Star.js';
import { Sword } from 'pixelarticons/react/Sword.js';
import { Trash } from 'pixelarticons/react/Trash.js';
import { Trophy } from 'pixelarticons/react/Trophy.js';
import { Unlock } from 'pixelarticons/react/Unlock.js';
import { User } from 'pixelarticons/react/User.js';
import { UserPlus } from 'pixelarticons/react/UserPlus.js';
import { Users } from 'pixelarticons/react/Users.js';
import { Volume2 } from 'pixelarticons/react/Volume2.js';
import { VolumeX } from 'pixelarticons/react/VolumeX.js';
import { Wifi } from 'pixelarticons/react/Wifi.js';
import { Zap } from 'pixelarticons/react/Zap.js';

type SvgIconComponent = ComponentType<SVGProps<SVGSVGElement>>;

const PIXEL_UI_ICON_MAP = {
  alert: WarningDiamond,
  'arrow-down': ArrowDown,
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'arrow-up': ArrowUp,
  chart: ChartBarBig,
  chat: MessageText,
  check: Check,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  clock: Clock,
  close: Close,
  coins: Coins,
  copy: Copy,
  crown: Crown,
  edit: Pencil,
  eye: Eye,
  gamepad: Gamepad,
  gear: Gear,
  gift: Gift,
  globe: Globe,
  heart: Heart,
  help: CircleQuestion,
  home: Home,
  info: InfoBox,
  link: Link,
  lock: Lock,
  login: Login,
  logout: Logout,
  minus: Minus,
  music: Music,
  play: Play,
  plus: Plus,
  reload: Reload,
  search: Search,
  settings: SettingsCog,
  shield: Shield,
  sliders: Sliders,
  sparkles: Sparkles,
  star: Star,
  sword: Sword,
  trash: Trash,
  trophy: Trophy,
  unlock: Unlock,
  user: User,
  'user-plus': UserPlus,
  users: Users,
  'volume-on': Volume2,
  'volume-off': VolumeX,
  wifi: Wifi,
  zap: Zap,
} satisfies Record<string, SvgIconComponent>;

export type PixelUiIconName = keyof typeof PIXEL_UI_ICON_MAP;
export type PixelUiIconSize = 16 | 20 | 24;

export interface PixelUiIconProps {
  name: PixelUiIconName;
  size?: PixelUiIconSize;
  className?: string;
  label?: string;
}

export function PixelUiIcon({
  name,
  size = 20,
  className = '',
  label,
}: PixelUiIconProps) {
  const Icon = PIXEL_UI_ICON_MAP[name];

  return (
    <Icon
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className={`inline-block shrink-0 ${className}`.trim()}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  );
}
