import {
  Box,
  ClipboardCheck,
  Eye,
  Globe,
  HardDrive,
  type LucideIcon,
  ScrollText,
  Server,
  Settings,
} from "lucide-react";
import type { ViewIcon } from "~/lib/views";

const GLYPHS: Record<ViewIcon, LucideIcon> = {
  estate: Globe,
  node: Server,
  vm: Box,
  backups: HardDrive,
  plans: ClipboardCheck,
  audit: ScrollText,
  settings: Settings,
  view: Eye,
};

/** The glyph of a view's icon id (lib/views.ts keeps ids as strings so it needs no UI import). */
export function ViewGlyph({ icon, className }: { icon: ViewIcon; className?: string }) {
  const Glyph = GLYPHS[icon] ?? Eye;
  return <Glyph aria-hidden="true" className={className ?? "size-4"} />;
}
