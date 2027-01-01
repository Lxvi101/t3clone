// Redraws every picture in overlay/ that shows the logo. Only needed after changing the logo.
// Usage: npm install --no-save @resvg/resvg-js@2.6.2 && node scripts/icons.mjs <t3code checkout>
// Needs ImageMagick. The checkout supplies the sky behind the logo on the iPhone's launch screen.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { markPaths } from "./mark.mjs";

const checkout = process.argv[2];
if (!checkout) throw new Error("Usage: node scripts/icons.mjs <t3code checkout>");
const overlay = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "overlay");
const prod = join(overlay, "assets/prod");
const temporary = mkdtempSync(join(tmpdir(), "icons-"));

const top = "#3d4249";
const bottom = "#0d0e10";
const follower = "#8b96a3";

/** Apple's rounded square, which has no visible start to its curve. */
const tile = (() => {
  const side = (value) => (100 + 100 * Math.sign(value) * Math.abs(value) ** 0.4).toFixed(2);
  const points = Array.from({ length: 360 }, (_, index) => {
    const angle = (index / 180) * Math.PI;
    return `${side(Math.cos(angle))} ${side(Math.sin(angle))}`;
  });
  return `M${points.join("L")}Z`;
})();

const mark = (width, back = follower) => {
  const [leader, ...others] = markPaths(100, 100, width);
  return `<path d="${others.join("")}" fill="${back}"/><path d="${leader}" fill="#fff"/>`;
};

/** `margin` is the empty space around the icon, in the icon's own 200 units. */
const icon = ({ rounded = true, margin = 0, width = 138, back } = {}) => `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-margin} ${-margin} ${200 + 2 * margin} ${200 + 2 * margin}">
  <defs>
    <linearGradient id="fill" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
    <linearGradient id="rim" x2=".5" y2="1"><stop stop-color="#fff" stop-opacity=".6"/><stop offset=".45" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".34"/></linearGradient>
    <clipPath id="tile"><path d="${tile}"/></clipPath>
  </defs>
  ${
    rounded
      ? `<path d="${tile}" fill="url(#fill)"/><path d="${tile}" fill="none" stroke="url(#rim)" stroke-width="4" clip-path="url(#tile)"/>`
      : `<rect width="200" height="200" fill="url(#fill)"/>`
  }
  ${mark(width, back)}
</svg>`;

const png = (svg, size) => new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
// Small ones need a larger, brighter logo to stay readable.
const sized = (size) => png(icon(size <= 32 ? { width: 160, back: "#b4bdc8" } : {}), size);
const magick = (...args) => execFileSync("magick", args);

function ico(file, sizes) {
  const images = sizes.map((size) => {
    const path = join(temporary, `${size}.png`);
    writeFileSync(path, sized(size));
    return path;
  });
  magick(...images, join(prod, file));
}

for (const size of [16, 32]) writeFileSync(join(prod, `t3-black-web-favicon-${size}x${size}.png`), sized(size));
for (const size of [192, 512]) writeFileSync(join(prod, `t3-black-web-icon-${size}x${size}.png`), sized(size));
ico("t3-black-web-favicon.ico", [48, 32, 16]);
ico("t3-black-windows.ico", [256, 128, 64, 48, 32, 16]);
writeFileSync(join(prod, "black-universal-1024.png"), png(icon(), 1024));
// The Mac's icon grid: 824 of 1024 pixels.
writeFileSync(join(prod, "black-macos-1024.png"), png(icon({ margin: (200 * 100) / 824 }), 1024));
// The iPhone rounds these itself and shows transparency as black.
for (const [file, size] of [["black-ios-1024.png", 1024], ["t3-black-web-apple-touch-180.png", 180]]) {
  const path = join(temporary, file);
  writeFileSync(path, png(icon({ rounded: false }), size));
  magick(path, "-alpha", "off", `PNG24:${join(prod, file)}`);
}

// Icon Composer, for the iPhone's light, dark and tinted icons.
const channel = (hex) => [1, 3, 5].map((at) => (Number.parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(5)).join(",");
writeFileSync(
  join(prod, "app-icon.icon/Assets/text.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 200 200">${mark(138)}</svg>\n`,
);
writeFileSync(
  join(prod, "app-icon.icon/icon.json"),
  `${JSON.stringify(
    {
      fill: { "linear-gradient": [`srgb:${channel(top)},1.00000`, `srgb:${channel(bottom)},1.00000`] },
      groups: [
        {
          layers: [{ "image-name": "text.svg", name: "Mark", position: { scale: 1, "translation-in-points": [0, 0] } }],
          shadow: { kind: "neutral", opacity: 0.5 },
          translucency: { enabled: false, value: 0.5 },
        },
      ],
      "supported-platforms": { circles: ["watchOS"], squares: "shared" },
    },
    null,
    2,
  )}\n`,
);

// The iPhone's launch screen, and the same logo for the welcome animation that starts from it.
// Positions are from upstream's packages/client-runtime/src/welcomeMotion.ts, at 3x.
const mobile = "apps/mobile/assets";
for (const folder of ["splash", "welcome-motion/light"]) mkdirSync(join(overlay, mobile, folder), { recursive: true });
for (const { theme, folder, background, from, to, back } of [
  { theme: "light", folder: "welcome-motion/light", background: "#ffffff", from: "#3a3f46", to: "#0d0e10", back: "#8b96a3" },
  { theme: "dark", folder: "welcome-motion", background: "#000000", from: "#ffffff", to: "#c3dbf6", back: "#6f8fb5" },
]) {
  const [leader, ...others] = markPaths(210, 162, 300);
  const art = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 324"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><path d="${others.join("")}" fill="${back}"/><path d="${leader}" fill="url(#a)"/></svg>`;
  const logo = join(overlay, mobile, folder, "mark.png");
  writeFileSync(logo, png(art, 420));

  // Upstream's launch screen with its logo covered by the sky behind it, then ours on top.
  const sky = join(temporary, `${theme}.png`);
  magick("-size", "1920x1140", `xc:${background}`, "(", join(checkout, mobile, folder, "horizon.jpg"), "-resize", "1920x1140!",
    "-alpha", "set", "-channel", "A", "-evaluate", "set", "28%", "+channel", ")", "-geometry", "+0+96", "-composite",
    "-crop", "420x324+750+342", "+repage", sky);
  magick(join(checkout, mobile, "splash", `welcome-${theme}.png`), sky, "-geometry", "+750+342", "-composite",
    logo, "-geometry", "+750+342", "-composite", "-alpha", "off", `PNG24:${join(overlay, mobile, "splash", `welcome-${theme}.png`)}`);
}
