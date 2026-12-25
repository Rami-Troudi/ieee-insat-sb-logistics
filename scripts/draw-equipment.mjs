// Draws the equipment pictures in public/equipment as one set. Run: node scripts/draw-equipment.mjs
// Phones show the middle square at 96 pixels, so objects stay between x=110 and x=690, with large
// shapes and no text. Colours are the brand colours of src/styles/tokens.css.
import { writeFile } from "node:fs/promises";

const gradient = (id, stops, direction = 'x1="0" y1="0" x2="0" y2="1"') =>
  `<linearGradient id="${id}" ${direction}>${stops.map(([at, color]) => `<stop offset="${at}" stop-color="${color}"/>`).join("")}</linearGradient>`;
const light = (id, color, strength) =>
  `<radialGradient id="${id}"><stop offset="0" stop-color="${color}" stop-opacity="${strength}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;

const defs = [
  gradient(
    "sky",
    [
      [0, "#0a1262"],
      [0.55, "#0b18a8"],
      [1, "#1a1f9c"],
    ],
    'x1="0" y1="0" x2="0.6" y2="1"'
  ),
  gradient("body", [
    [0, "#ffffff"],
    [0.55, "#dbe2ff"],
    [1, "#a5b3fa"],
  ]),
  gradient("shade", [
    [0, "#93a2f5"],
    [1, "#5a62dc"],
  ]),
  gradient("dark", [
    [0, "#1a2278"],
    [1, "#070b38"],
  ]),
  gradient("azure", [
    [0, "#8cc4ff"],
    [1, "#2272ff"],
  ]),
  gradient(
    "screen",
    [
      [0, "#2272ff"],
      [0.5, "#1a2ad8"],
      [1, "#7560f9"],
    ],
    'x1="0" y1="0" x2="1" y2="1"'
  ),
  light("halo", "#4d8bff", 0.75),
  light("violet", "#7560f9", 0.7),
  light("ground", "#02041f", 0.75),
  light("shine", "#ffffff", 0.95),
].join("");

const star = (x, y, r, opacity = 0.9) =>
  `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="#fff" opacity="${opacity}"/>`;
const box = (x, y, width, height, r, fill, extra = "") =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${r}" fill="${fill}" ${extra}/>`;
const dot = (x, y, r, fill, extra = "") =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${extra}/>`;
const line = (d, color, width, extra = "") =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
/** A cable: a dark edge, the colour, and a thin light on top. */
const cable = (d, width = 24) =>
  line(d, "#0a0f52", width + 10) + line(d, "#5b8dff", width) + line(d, "#b7d0ff", width / 4);
const socket = (x, y, r) =>
  dot(x, y, r, "url(#shade)") +
  dot(x, y, r * 0.82, "url(#dark)") +
  dot(x - r * 0.34, y + r * 0.08, r * 0.13, "#b7c3ff") +
  dot(x + r * 0.34, y + r * 0.08, r * 0.13, "#b7c3ff") +
  dot(x, y - r * 0.42, r * 0.11, "#fff");
const shadow = (y, width) =>
  `<ellipse cx="400" cy="${y}" rx="${width}" ry="${width / 9}" fill="url(#ground)"/>`;

const picture = (object, stars) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs>${defs}</defs>` +
  box(0, 0, 800, 600, 0, "url(#sky)") +
  `<ellipse cx="640" cy="60" rx="330" ry="260" fill="url(#violet)" opacity=".55"/>` +
  `<ellipse cx="400" cy="300" rx="370" ry="290" fill="url(#halo)"/>` +
  `<g fill="none" stroke="#fff" stroke-width="2" opacity=".2"><ellipse cx="400" cy="300" rx="385" ry="150" transform="rotate(-18 400 300)"/><circle cx="400" cy="300" r="262"/></g>` +
  stars.map(([x, y, r]) => star(x, y, r)).join("") +
  object +
  `</svg>\n`;

/** The HDMI shape: wide, with the two lower corners cut. */
const hdmiShape = (x, y, width, height, cut, fill, extra = "") =>
  `<path d="M${x} ${y}H${x + width}V${y + height - cut}L${x + width - cut} ${y + height}H${x + cut}L${x} ${y + height - cut}Z" fill="${fill}" stroke="${fill}" stroke-width="14" stroke-linejoin="round" ${extra}/>`;

const pictures = {
  projecteur: picture(
    shadow(446, 270) +
      box(232, 398, 60, 38, 14, "url(#shade)") +
      box(508, 398, 60, 38, 14, "url(#shade)") +
      box(300, 176, 90, 40, 18, "url(#shade)") +
      box(160, 194, 480, 222, 54, "url(#body)") +
      [0, 1, 2, 3].map((i) => box(204, 248 + i * 34, 120, 15, 7.5, "#7d8df0")).join("") +
      dot(494, 305, 138, "url(#halo)") +
      dot(494, 305, 96, "url(#shade)") +
      dot(494, 305, 78, "url(#dark)") +
      dot(494, 305, 54, "url(#screen)") +
      dot(494, 305, 26, "url(#azure)") +
      dot(470, 280, 15, "#fff", 'opacity=".95"') +
      dot(362, 384, 9, "#2272ff"),
    [
      [176, 122, 26],
      [634, 148, 18],
      [690, 470, 14],
      [108, 420, 12],
    ]
  ),
  television: picture(
    shadow(482, 250) +
      `<path d="M352 424H448L464 472H336Z" fill="url(#shade)"/>` +
      box(272, 460, 256, 24, 12, "url(#body)") +
      box(134, 112, 532, 322, 36, "url(#body)") +
      box(156, 134, 488, 278, 20, "url(#dark)") +
      box(168, 146, 464, 254, 14, "url(#screen)") +
      `<path d="M168 330Q270 262 392 318T632 270V386Q632 400 618 400H182Q168 400 168 386Z" fill="#fff" opacity=".16"/>` +
      `<path d="M168 160Q168 146 182 146H352L250 400H182Q168 400 168 386Z" fill="#fff" opacity=".08"/>` +
      dot(400, 273, 58, "#fff", 'opacity=".95"') +
      `<path d="M384 244L428 273L384 302Z" fill="#1a2ad8" stroke="#1a2ad8" stroke-width="10" stroke-linejoin="round"/>`,
    [
      [92, 150, 20],
      [706, 110, 24],
      [112, 470, 14],
      [690, 492, 12],
    ]
  ),
  routeur: picture(
    shadow(464, 270) +
      line("M330 156Q400 96 470 156", "#8cc4ff", 16, 'opacity=".75"') +
      line("M360 196Q400 162 440 196", "#b7d8ff", 16) +
      dot(400, 232, 12, "#fff") +
      [
        [222, 184],
        [578, 616],
      ]
        .map(
          ([foot, tip]) =>
            line(`M${foot} 348L${tip} 160`, "#5a62dc", 40) +
            line(`M${foot} 348L${tip} 160`, "#dbe2ff", 26)
        )
        .join("") +
      box(214, 432, 70, 24, 12, "url(#shade)") +
      box(516, 432, 70, 24, 12, "url(#shade)") +
      box(146, 312, 508, 132, 56, "url(#body)") +
      box(182, 372, 436, 40, 20, "url(#dark)") +
      [0, 1, 2, 3].map((i) => dot(226 + i * 40, 392, 9, i === 3 ? "#a796ff" : "#8cc4ff")).join("") +
      box(500, 385, 84, 14, 7, "#5b8dff"),
    [
      [120, 250, 16],
      [676, 240, 22],
      [292, 92, 14],
      [560, 90, 12],
    ]
  ),
  hdmi: picture(
    shadow(496, 260) +
      cable("M300 330C300 520 470 520 470 380C470 200 590 170 590 262", 34) +
      // One end from the side
      `<path d="M546 494H634V446H546Z" fill="url(#azure)" stroke="#8cc4ff" stroke-width="8" stroke-linejoin="round"/>` +
      box(562, 262, 56, 60, 14, "url(#shade)") +
      box(526, 306, 128, 142, 28, "url(#body)") +
      box(556, 340, 68, 12, 6, "#7d8df0") +
      box(556, 366, 68, 12, 6, "#7d8df0") +
      // The other end from the front, where its shape is easy to recognise
      box(126, 146, 348, 204, 48, "url(#shade)") +
      box(126, 136, 348, 200, 48, "url(#body)") +
      hdmiShape(174, 186, 252, 100, 40, "#8cc4ff") +
      hdmiShape(188, 199, 224, 74, 32, "#0a0f52") +
      box(212, 218, 176, 22, 8, "#dbe2ff") +
      [0, 1, 2, 3, 4, 5, 6].map((i) => box(224 + i * 23, 224, 10, 16, 3, "#2272ff")).join(""),
    [
      [532, 110, 26],
      [186, 442, 22],
      [690, 200, 16],
      [384, 446, 12],
    ]
  ),
  multiprise: picture(
    shadow(470, 270) +
      `<g transform="rotate(-13 400 300)">` +
      cable("M170 300C90 300 96 372 150 398C204 424 214 470 170 500", 24) +
      box(150, 214, 520, 172, 50, "url(#shade)") +
      box(150, 204, 520, 166, 50, "url(#body)") +
      box(182, 242, 62, 92, 18, "url(#dark)") +
      box(192, 252, 42, 40, 12, "url(#azure)") +
      dot(213, 314, 7, "#7d8df0") +
      [326, 454, 582].map((x) => socket(x, 288, 54)).join("") +
      `</g>`,
    [
      [206, 128, 24],
      [640, 448, 20],
      [690, 120, 14],
      [330, 500, 12],
    ]
  ),
  rallonge: picture(
    shadow(500, 250) +
      line("M286 484L372 156M514 484L428 156", "#5a62dc", 34) +
      cable("M470 432C560 470 566 420 622 446", 22) +
      box(606, 418, 58, 58, 16, "url(#body)", 'transform="rotate(16 635 447)"') +
      line("M664 444L690 451M660 462L685 469", "#8cc4ff", 10) +
      dot(400, 304, 172, "url(#body)") +
      dot(400, 304, 150, "#0a0f52") +
      [138, 116, 94]
        .map(
          (r, i) =>
            `<circle cx="400" cy="304" r="${r}" fill="none" stroke="${["#2f6bff", "#5b8dff", "#2f6bff"][i]}" stroke-width="18"/>`
        )
        .join("") +
      dot(400, 304, 82, "url(#body)") +
      socket(400, 304, 56) +
      line("M348 136H452", "#ffffff", 40) +
      line("M348 142H452", "#a5b3fa", 14) +
      line("M246 488H326M474 488H554", "#dbe2ff", 26),
    [
      [166, 178, 26],
      [628, 178, 20],
      [150, 420, 14],
      [690, 330, 12],
    ]
  ),
  pointeur: picture(
    shadow(504, 200) +
      `<g transform="rotate(38 400 300)">` +
      `<path d="M388 104L396 -120H404L412 104Z" fill="#b7d8ff" opacity=".55"/>` +
      line("M400 104V-120", "#fff", 5) +
      box(368, 92, 64, 50, 14, "url(#azure)") +
      box(332, 126, 136, 386, 60, "url(#shade)") +
      box(326, 122, 136, 380, 60, "url(#body)") +
      dot(394, 206, 40, "url(#dark)") +
      dot(394, 206, 26, "url(#azure)") +
      box(358, 272, 72, 128, 30, "url(#dark)") +
      line("M378 312L394 296L410 312M378 360L394 376L410 360", "#dbe2ff", 10) +
      dot(394, 446, 10, "#7560f9") +
      `</g>`,
    [
      [198, 180, 24],
      [604, 420, 22],
      [150, 400, 12],
      [330, 96, 12],
    ]
  ),
  multimeter: picture(
    shadow(518, 210) +
      cable("M352 456C330 560 210 520 222 400C228 340 196 316 196 262", 16) +
      cable("M448 456C470 560 590 520 578 400C572 340 604 316 604 262", 16) +
      line("M196 250V170", "#dbe2ff", 26) +
      line("M196 160V124", "#8cc4ff", 9) +
      line("M604 250V170", "#a796ff", 26) +
      line("M604 160V124", "#8cc4ff", 9) +
      box(282, 84, 236, 414, 46, "url(#shade)") +
      box(282, 78, 236, 408, 46, "url(#body)") +
      box(310, 108, 180, 100, 20, "url(#dark)") +
      line("M340 134H366V182H340ZM408 134H434V182H408Z", "#8cc4ff", 10) +
      dot(387, 184, 6, "#8cc4ff") +
      line("M458 158H468", "#8cc4ff", 8) +
      dot(400, 316, 78, "url(#shade)") +
      dot(400, 316, 62, "url(#dark)") +
      line("M400 316L432 278", "#fff", 14) +
      [352, 400, 448].map((x, i) => dot(x, 444, 15, i === 2 ? "#7560f9" : "url(#dark)")).join(""),
    [
      [132, 420, 18],
      [676, 440, 22],
      [140, 90, 14],
      [690, 92, 18],
    ]
  ),
  // Shown for equipment without a picture of its own.
  fallback: picture(
    shadow(474, 270) +
      line("M318 204V164Q318 138 344 138H456Q482 138 482 164V204", "#5a62dc", 34) +
      line("M318 204V164Q318 138 344 138H456Q482 138 482 164V204", "#dbe2ff", 20) +
      box(150, 202, 500, 262, 50, "url(#shade)") +
      box(150, 194, 500, 256, 50, "url(#body)") +
      box(150, 288, 500, 14, 0, "#7d8df0") +
      box(226, 262, 56, 68, 16, "url(#dark)") +
      box(518, 262, 56, 68, 16, "url(#dark)") +
      dot(254, 306, 8, "#8cc4ff") +
      dot(546, 306, 8, "#8cc4ff") +
      dot(400, 322, 66, "url(#dark)") +
      star(400, 322, 48, 1),
    [
      [158, 130, 24],
      [640, 142, 18],
      [704, 420, 14],
      [96, 360, 12],
    ]
  ),
};

await Promise.all(
  Object.entries(pictures).map(([name, svg]) => writeFile(`public/equipment/${name}.svg`, svg))
);
console.log(`Drew ${Object.keys(pictures).length} pictures.`);
