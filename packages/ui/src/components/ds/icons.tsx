// State icons for the status badge (spec 002, FR-019).
//
// Lucide supplies the ring and glyph shapes. It has no half-filled or three-quarter-filled
// circle, and no solid circle carrying a mark, so those are drawn here on Lucide's 24-unit grid:
// 2px stroke, round caps and joins, content inside a 2px inset.
import {
  Activity,
  ArrowUpCircle,
  Ban,
  BellOff,
  CalendarX,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleMinus,
  CirclePause,
  CircleX,
  Clock,
  FileText,
  FileX,
  GitCompareArrows,
  Hand,
  HardDrive,
  History,
  Hourglass,
  Lightbulb,
  LoaderCircle,
  Lock,
  LockOpen,
  Circle as LucideCircle,
  type LucideProps,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldQuestion,
  ShieldX,
  Siren,
  SkipForward,
  SquareX,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  UserCheck,
} from "lucide-react";
import type { IconKey } from "../../lib/states";

function Svg({ children, ...props }: LucideProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

/** A ring with its right half filled. */
export function HalfCircle(props: LucideProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 2a10 10 0 0 1 0 20z" fill="currentColor" />
    </Svg>
  );
}

/** A ring with three quarters filled, clockwise from twelve o'clock. */
export function ThreeQuarterCircle(props: LucideProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 12V2a10 10 0 1 1-10 10z" fill="currentColor" />
    </Svg>
  );
}

/** A solid disc. */
export function FilledCircle(props: LucideProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
    </Svg>
  );
}

/** A solid disc with a check cut out in the badge colour (`--mk`). */
export function FilledCheck(props: LucideProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path d="m8 12.5 3 3 5-6" style={{ stroke: "var(--mk)" }} />
    </Svg>
  );
}

/** A solid disc with a cross cut out in the badge colour (`--mk`). */
export function FilledX(props: LucideProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" fill="currentColor" />
      <path d="m15 9-6 6M9 9l6 6" style={{ stroke: "var(--mk)" }} />
    </Svg>
  );
}

const ICONS: Record<IconKey, React.ComponentType<LucideProps>> = {
  "Circle:filled": FilledCircle,
  "Circle:ring": LucideCircle,
  CirclePause,
  CircleHelp,
  CircleDashed,
  "CircleX:filled": FilledX,
  "CircleX:ring": CircleX,
  CircleX,
  CircleAlert,
  "CircleCheck:filled": FilledCheck,
  "CircleCheck:ring": CircleCheck,
  Hourglass,
  Ban,
  SkipForward,
  LoaderCircle,
  Lock,
  LockOpen,
  Clock,
  History,
  TriangleAlert,
  HalfCircle,
  ThreeQuarterCircle,
  FileX,
  ShieldX,
  ShieldQuestion,
  TrendingDown,
  CalendarX,
  Activity,
  BellOff,
  SquareX,
  CircleMinus,
  ArrowUpCircle,
  ShieldAlert,
  RotateCcw,
  Send,
  Hand,
  TrendingUp,
  HardDrive,
  FileText,
  Lightbulb,
  GitCompareArrows,
  Siren,
  UserCheck,
};

/** Draws the icon for a state-table key. The icon is decorative: the label carries the meaning. */
export function StateIcon({ icon, ...props }: LucideProps & { icon: IconKey }) {
  const Icon = ICONS[icon];
  return <Icon aria-hidden="true" {...props} />;
}
