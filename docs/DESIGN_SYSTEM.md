# Design system

Two semantic themes, one component hierarchy. Themes are CSS custom-property sets on
`<html data-theme="…">`, so switching never remounts React, never touches the router, and never clears
forms (OTP, payment drafts, recovery state). This is verified in the E2E test.

| Token | Obsidian Vault | Lunar Finance |
|---|---|---|
| `--bg` | `#080B0D` | `#F4F3ED` |
| `--surface` | `#13191D` | `#FDFCF8` |
| `--elevated` | `#1D2729` | `#E7EFE6` |
| `--accent` | `#52E5AA` | `#145C43` |
| `--fg` | `#F2F7F5` | `#14251D` |
| `--muted` | `#9AA9A4` | `#64746A` |
| `--border` | `#293633` | `#DCE3D9` |

**Materials**

- *Obsidian Vault:* graphite surfaces, emerald glow on the balance card, mint primary buttons with dark ink,
  and metallic art with drop shadow plus a faint green light.
- *Lunar Finance:* ivory and jade, soft studio shadows, forest-green primary buttons, a mint balance-card
  gradient, and ceramic art.

**Typography:** Manrope Variable (self-hosted via @fontsource), tabular figures for every amount.

**Artwork:** the original concept-board renderings, cropped by `scripts/extract-artwork.mjs` into
`packages/ui/assets/{obsidian,lunar}/*.webp`:

- shield with orbit ring / ceramic key on stone (hero)
- shield with lock / ceramic pod (vault)
- small shields
- gift
- key

Both versions of each image sit in the DOM, and CSS shows the active one, so a theme switch is a crossfade.
There is no 3D runtime (as the lean blueprint specifies).

**Motion**

- Float, sheen, rise and pop animations.
- A light stream while a payment is pending on chain.
- A drawn check mark *only after* on-chain confirmation.

All of it is disabled by `prefers-reduced-motion`.

**Layout**

- Desktop: persistent sidebar with Home, Send, Receive, Safety Centre, Activity, Notifications, Settings and Help.
- Mobile: bottom navigation with a centre Send button and safe-area insets.
- Onboarding: a split brand story plus a focused panel. On mobile, only the panel is shown.

**Accessibility**

- 44–48 px touch targets and visible focus rings.
- Status is never conveyed by colour alone: there is always an icon and text.
- `aria-live` on balances, processing and test codes; screen-reader labels on icon buttons.
- Plain-language errors; INR is always shown with the asset name and the fixed-rate disclosure.

**Copy rules:** "Backup access", "Check your backup", "Daily limit", "New phone request". Technical terms
(UserOperation, EntryPoint, P-256) appear only under *Advanced*.
