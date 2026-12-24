# IEEE INSAT SB Equipment Reservations — Design System

The platform uses the visual identity of the branch site, [insat.ieee.tn](https://insat.ieee.tn), adapted to a working tool: decoration stays in banners and backgrounds, and lists, forms and tables stay plain.

Tokens live in [`src/styles/tokens.css`](../src/styles/tokens.css) and are exposed through `tailwind.config.js`. Use tokens in components, not hex values.

## Themes

- Dark is the default, as on the branch site. The sun/moon button switches theme (on phones it is in the user menu once signed in). The choice is saved in the browser under `sb-theme`.
- `.dark` on `<html>` activates the dark tokens. Add `.light` to an element that must stay light, such as a QR code or a printable label.
- `src/lib/theme.ts` owns the switch.

## Colours

| Token              | Value     | Use                                          |
| :----------------- | :-------- | :------------------------------------------- |
| `--electric`       | `#070fdd` | Main brand colour, light-theme primary       |
| `--azure`          | `#2272ff` | Brand highlight                              |
| `--cobalt`         | `#033ebe` | Gradient end                                 |
| `--violet-soft`    | `#7560f9` | Accent glow                                  |
| `--periwinkle`     | `#b7c3ff` | Accents on dark surfaces, scanner frame      |
| `--brand-950`      | `#050a33` | Board sidebar and scanner surface            |
| `--gradient-brand` | gradient  | Main buttons and the active navigation item  |
| `--gradient-mesh`  | gradient  | Catalogue banner and dashboard numbers panel |

`bg-primary`, `bg-secondary` and `bg-destructive` are fills for white text. `text-primary`, `text-secondary` and `text-destructive` map to separate tokens that become lighter in the dark theme.

## Reservation states

Each state has background, text and border tokens for both themes.

| State                                  | Tokens         |
| :------------------------------------- | :------------- |
| Pending, cancelled, expired            | `--neutral-*`  |
| Approved                               | `--info-*`     |
| Borrowed                               | `--borrowed-*` |
| Returned, completed, available         | `--success-*`  |
| Due soon, partly returned, maintenance | `--warning-*`  |
| Overdue, declined, damaged, lost       | `--danger-*`   |

Calendar events use solid colours with white text; they are defined in `src/components/BoardCalendar.tsx` next to the legend.

## Typography

- **Outfit** (`font-display`): headings and large numbers.
- **DM Sans** (`font-sans`): everything else.
- **Yellowtail** (`font-script`): only the "Grow Into Legacy" line in the catalogue banner.

## Shape and components

- Buttons, navigation items and filter pills are fully rounded. Cards use `rounded-xl` (20px), banners `rounded-2xl` (24px), inputs `rounded-md` (12px).
- `Globe` is the site's globe as a static decorative SVG.
- `MetricPanel` / `Metric` is the site's "in numbers" panel. Set `alert` for a number that needs action.
- `.eyebrow` is the small pill above Board page titles.
- Printed QR labels keep their existing colours so they match the labels already on the equipment.
- Never distort or recolour the IEEE and branch logos; use the supplied blue or white file.

## Accessibility

1. Text contrast is at least 4.5:1 in both themes.
2. Main controls have a 44px touch target on phones.
3. `prefers-reduced-motion` disables animations.
4. Every focusable control shows a visible focus ring.
