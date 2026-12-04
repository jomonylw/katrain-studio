import {
  Crown,
  Flame,
  PartyPopper,
  PersonStanding,
  Ruler,
  Sprout,
  UserRound,
  VolumeX,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * Persona glyphs are stored as lucide icon names so the whole UI keeps one design language.
 * Unknown names fall back to a neutral avatar instead of an emoji.
 */
const PERSONA_ICONS: Record<string, LucideIcon> = {
  Sprout,
  Crown,
  Ruler,
  Flame,
  PartyPopper,
  PersonStanding,
  VolumeX,
};

export function personaIcon(name: string | undefined): LucideIcon {
  if (!name) return UserRound;
  return PERSONA_ICONS[name] ?? UserRound;
}

export function PersonaIcon({
  name,
  className,
  size = 14,
}: {
  name: string | undefined;
  className?: string;
  size?: number;
}) {
  const Icon = personaIcon(name);
  return <Icon className={cn("shrink-0", className)} size={size} strokeWidth={2} aria-hidden />;
}