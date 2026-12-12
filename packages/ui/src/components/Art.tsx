import obsidianShieldRing from '../../assets/obsidian/shield-ring.webp';
import obsidianShieldLock from '../../assets/obsidian/shield-lock.webp';
import obsidianShieldSmall from '../../assets/obsidian/shield-small.webp';
import obsidianKey from '../../assets/obsidian/key.webp';
import obsidianGift from '../../assets/obsidian/gift.webp';
import lunarKeyStone from '../../assets/lunar/key-stone.webp';
import lunarPod from '../../assets/lunar/pod-lock.webp';
import lunarShieldSmall from '../../assets/lunar/shield-small.webp';
import lunarShieldCheck from '../../assets/lunar/shield-check.webp';
import lunarKey from '../../assets/lunar/key.webp';
import lunarGift from '../../assets/lunar/gift.webp';

/** Theme-specific renderings of the same object (cropped from the original concept boards). */
const ART = {
  hero: { obsidian: obsidianShieldRing, lunar: lunarKeyStone, alt: 'Security object' },
  vault: { obsidian: obsidianShieldLock, lunar: lunarPod, alt: 'Locked vault' },
  shield: { obsidian: obsidianShieldSmall, lunar: lunarShieldSmall, alt: 'Shield' },
  shieldCheck: { obsidian: obsidianShieldSmall, lunar: lunarShieldCheck, alt: 'Verified shield' },
  key: { obsidian: obsidianKey, lunar: lunarKey, alt: 'Emergency key' },
  gift: { obsidian: obsidianGift, lunar: lunarGift, alt: 'Gift' },
} as const;

export type ArtName = keyof typeof ART;

/**
 * Both renderings are in the DOM; CSS shows the one for the active theme, so a theme switch is an
 * instant crossfade with no reload. Decorative: hidden from assistive tech unless `label` is given.
 */
export function Art({ name, width, className = '', float = false, label }: { name: ArtName; width: number; className?: string; float?: boolean; label?: string }) {
  const a = ART[name];
  return (
    <span className={`art hero-object ${float ? 'anim-float' : ''} ${className}`} style={{ width }} aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}>
      <img className="art-obsidian" src={a.obsidian} alt="" loading="lazy" decoding="async" draggable={false} />
      <img className="art-lunar" src={a.lunar} alt="" loading="lazy" decoding="async" draggable={false} />
    </span>
  );
}
