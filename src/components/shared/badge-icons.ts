// ============================================================================
// Badge icon catalog — shared between the student achievements card and the
// teacher profile view so both sides render identical badge artwork.
// ============================================================================

import {
  Backpack,
  CalendarCheck2,
  Crosshair,
  Crown,
  Flame,
  Footprints,
  Medal,
  Target,
  Trophy,
  type LucideIcon,
} from "lucide-react";

export const BADGE_ICONS: Record<string, LucideIcon> = {
  "first-session": Footprints,
  "perfect-round": Target,
  "streak-3": Flame,
  "streak-7": CalendarCheck2,
  "correct-100": Medal,
  sharpshooter: Crosshair,
  "collector-50": Backpack,
  "mastered-1": Crown,
};

export function badgeIcon(id: string): LucideIcon {
  return BADGE_ICONS[id] ?? Trophy;
}
