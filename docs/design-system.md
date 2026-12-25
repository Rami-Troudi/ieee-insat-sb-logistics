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

The font files are part of the site (`@fontsource` packages). Do not load them from Google: the security headers block it.

## Shape and components

- Buttons, navigation items and filter pills are fully rounded. Cards use `rounded-xl` (20px), banners `rounded-2xl` (24px), inputs `rounded-md` (12px).
- `Globe` is the site's globe as a decorative SVG. It turns slowly while it is on screen.
- `MetricPanel` / `Metric` is the site's "in numbers" panel. Set `alert` for a number that needs action.
- `PageHeading` starts every Board page.
- Amber (`--warning-*`) boxes mark something that waits for a person: a request for more time, a damaged unit.
- The statistics page uses tiles and one bar list in `bg-primary`, with the value written beside each bar.
- App icons in `public/icons` show the white emblem on the brand gradient. The `maskable` file keeps a wider margin because phones crop it.
- `.eyebrow` is the small pill above Board page titles.
- Equipment pictures are one set, drawn by `node scripts/draw-equipment.mjs`: a moonlit white object on the brand's night blue, the same in both themes. To add one, draw it there with the shared parts. Phones crop the picture to its middle square at 96 pixels, so use large shapes and no text.
- Printed QR labels keep their existing colours so they match the labels already on the equipment.
- Never distort or recolour the IEEE and branch logos; use the supplied blue or white file.

## Motion

Movement shows what is happening; it never makes anyone wait. Everything below stands still under `prefers-reduced-motion`.

- `Sky` draws the dark theme's stars. Each one brightens, fades and goes out at its own random pace, and a shooting star crosses every 6 to 17 seconds. It stops while the tab is hidden and is not drawn in the light theme, where the page glows drift instead.
- Pages fade in with `.page-enter`. Never animate `transform` on a wrapper around a page: it breaks fixed elements inside it.
- Cards in a list use `.reveal` with `style={order(index)}`; bars use `.grow-x` in the same way.
- `CountUp` counts numbers up to their value. `TimeLeft` is the running countdown to a pickup or a return.
- `flyToSelection` sends an item's picture to the selection icon (`data-selection-icon`).
- `.sheen` marks loading and a request the Board has not answered yet, `.pop` a counter that changed, `.arrived` a new card.
- Keep background movement cheap: the sky and the globe redraw 15 to 20 times a second, not 60.

## Live data

`useLiveChanges` asks `GET /api/v1/pulse` every 20 seconds while the page is visible. When the answer differs, `useLive()` goes up by one and the pages that depend on it reload their data. Add `live` to an effect's dependencies instead of writing another timer.

## Messages, forms and navigation

- `setNotice(text)` confirms and leaves after five seconds. `setNotice(text, "error")` stays until it is dismissed or the page changes, so use it in every `catch`.
- Choose dates with `DateTimeField`, never the browser's own date box. It offers quarter hours in Tunis time and refuses times before `after`.
- A wrong field says so under itself: `aria-invalid`, `aria-describedby`, and the message disappears once it is corrected.
- A dialog with a form does not close when someone taps beside it. Closing any dialog returns the focus to what opened it.
- The account form keeps what was typed for ten minutes in the tab (`src/lib/account-draft.ts`), never the code, because people leave it to read their mail.
- `usePageChange` gives each page its title and its place in the list after Back. Add new pages to its `TITLES`. Filters use `useUrlState`, so Back and a shared link keep them.

## Accessibility

1. Text contrast is at least 4.5:1 in both themes.
2. Main controls have a 44px touch target on phones.
3. `prefers-reduced-motion` disables animations.
4. Every focusable control shows a visible focus ring, and "Skip to content" is the first one.
5. A button's `aria-label` starts with the words it shows, because people who speak to their phone say what they see.
6. Text at twice its normal size still fits a phone. The rules are in `globals.css` under `max-width: 19.5rem`, and a browser test checks it.
7. Give a new CSS class a name that does not start with `text-` or `bg-`: `cn()` takes it for a colour and removes the real one.
