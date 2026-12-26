#!/usr/bin/env node
// Prompts for CONCEPT images of each product (internal review only), and a small generator.
//
//   npm run images:prompts                 writes docs/image-prompts.md from the data below
//   npm run images:generate -- --dry-run   shows what would be requested, sends nothing
//   npm run images:generate -- --only tappo-haurio,guko --kind photo
//   npm run images:references              saves the real product photos from ascenso.it as references
//   npm run images:generate -- --kind photo --referenced --force   redoes the photos that have a reference
//
// The Google AI Studio key is read from the file named by GEMINI_API_KEY_FILE in .env (a text file that
// holds only the key, kept outside the project), or from GEMINI_API_KEY. It is never printed.
//
// A real image is never replaced; an existing draft (placeholder or earlier AI image) only with --force.
// Generated files are saved as src/assets/products/<slug>.<kind>.draft.png: the ".draft" part gives
// them a "draft" badge on the site and keeps them out of the public build (PUBLIC_INDEXABLE=true).
// A reference photo of the real product in scripts/reference/<slug>.jpg (or .png) is sent with the
// prompt when present: that is what makes the result look like the real item.
import { readFileSync, writeFileSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { parse } from 'yaml';

export const tools = {
  pro: { name: 'Nano Banana Pro (Google Gemini 3 Pro Image)', model: 'gemini-3-pro-image', where: 'Gemini app or Google AI Studio; API' },
  flash: { name: 'Nano Banana 2 (Google Gemini 3.1 Flash Image)', model: 'gemini-3.1-flash-image', where: 'Gemini app or Google AI Studio; API' },
  recraft: { name: 'Recraft V4.1 Vector', model: null, where: 'recraft.ai (exports editable SVG)' },
};

export const style = {
  photo:
    'Studio product photograph for a laboratory supplies catalogue. Seamless warm off-white background (#F6F6F3), soft diffused light from the upper left, gentle contact shadow. Sharp focus across the whole product, true-to-life rubber texture, neutral colour balance, slight three-quarter view, product filling about 70% of the frame. No text, no logos, no labels, no hands, no extra props unless stated. 4:3 landscape.',
  reference:
    'Use the attached photo as the exact reference for the product itself: keep its material, colour, surface texture and proportions exactly as shown. Arrange it as described below; only the arrangement, lighting, background and framing may differ from the photo.',
  illustration:
    'Technical line illustration in the manner of a scientific instrument catalogue. Even dark ink outlines (#14171F) on off-white paper with a faint 5 mm grid; flat fills limited to cream (#F4EEDF), terracotta red (#C23B1E) and teal (#0E7C86); parallel hatching on cut rubber sections; no gradients, no shadows. No text, numbers or dimension figures. Orthographic or gentle isometric view. 4:3 landscape.',
};

const coil = (what) => `A loose coil of ${what}, lying flat on the table like a coiled hose with about five turns, seen from above at 45 degrees; the free cut end rests in front and shows the round hollow bore and wall thickness.`;
const section = (what) => `${what}: a short straight length in side view next to its circular cross-section, the cut wall hatched.`;

// photoTool / illoTool: which generator suits the job. "pro" where the shape must match a reference or a
// labelled diagram is wanted; "flash" for simple single objects; "recraft" for clean vector drawings.
export const prompts = {
  'tubo-lattice': { photoTool: 'flash', illoTool: 'recraft', photo: coil('thin-walled natural latex laboratory tubing, translucent straw-amber, soft and slightly glossy'), illustration: section('Thin-walled latex tubing') },
  'tubo-orange': { photoTool: 'flash', illoTool: 'recraft', photo: coil('orange natural rubber laboratory tubing with a smooth matte surface'), illustration: section('Smooth rubber tubing, filled terracotta') },
  'tubo-anas-105': { photoTool: 'flash', illoTool: 'recraft', photo: coil('beige natural rubber laboratory tubing with a smooth outer surface') + ' A second, thicker-walled vacuum length lies beside it.', illustration: section('Rubber tubing in two wall thicknesses, a thin-walled one and a thick-walled vacuum one') },
  'tubo-anas-107': { photoTool: 'pro', illoTool: 'recraft', photo: coil('beige natural rubber laboratory tubing whose outer surface carries a fine woven cloth-impression texture') + ' A thick-walled vacuum version of the same tubing lies beside it.', illustration: section('Wrapped-sheet rubber tubing, the cross-section drawn as fine concentric layers') + ' Beside it, the same tubing pushed onto a glass hose barb.' },
  'tubo-anas-110': { photoTool: 'flash', illoTool: 'recraft', photo: 'A loose coil of beige natural rubber pressure tubing with a fine fabric-textured (cloth-impression) outer surface, lying flat on the table like a coiled hose with about four turns, seen from above at 45 degrees; the free cut end rests in front, showing a thick wall with a thin ring of textile cord embedded in it around the round hollow bore.', illustration: section('Reinforced rubber pressure tubing with a textile cord layer inside the wall') },
  'tubo-carbo': { photoTool: 'flash', illoTool: 'recraft', photo: 'A loose coil of gas hose with a finely ribbed blue rubber cover, lying flat on the table like a coiled hose with about four turns, seen from above at 45 degrees; the free cut end rests in front and shows a black inner liner, a thin ring of textile reinforcement and the blue outer cover around the round hollow bore.', illustration: section('Three-layer gas hose: inner liner, textile braid, ribbed cover') },
  'tubo-silikone-hw55-platinico': { photoTool: 'pro', illoTool: 'recraft', photo: coil('crystal-clear platinum-cured silicone laboratory tubing, highly transparent') + ' Place it on a pale grey surface so the clear tubing stays visible.', illustration: section('Clear silicone tubing in two wall thicknesses, drawn in outline only') },
  'tubo-silikone-hw55-perossidico': { photoTool: 'flash', illoTool: 'pro', photo: coil('translucent silicone laboratory tubing with a smooth surface'), illustration: 'Silicone tubing running through the roller head of a generic peristaltic pump, seen from the front: three rollers on a rotor squeezing the tubing against a curved track. No brand, no markings.' },
  'tubo-sil-food': { photoTool: 'flash', illoTool: 'recraft', photo: 'A loose coil of slightly milky translucent silicone pressure hose with a white criss-cross textile braid visible inside its wall, lying flat on the table like a coiled garden hose with about four turns, seen from above at 45 degrees; the free cut end rests in front and shows the round hollow bore.', illustration: section('Braid-reinforced clear hose, the diamond braid pattern showing through the wall') },
  'tubo-viton-hw39': { photoTool: 'flash', illoTool: 'recraft', photo: coil('black fluoroelastomer laboratory tubing, dense with a satin surface'), illustration: section('Black rubber tubing, the wall filled solid dark') },
  'tubo-cold': { photoTool: 'pro', illoTool: 'recraft', photo: 'A short length of silicone tubing inside a thick dark foam insulation jacket, as used on cryostat lines; the cut end shows the small inner tube surrounded by the foam.', illustration: section('Insulated tubing: a small inner tube inside a thick foam jacket, the foam drawn with a dotted texture') },
  'tubo-grey': { photoTool: 'flash', illoTool: 'recraft', photo: coil('black EPDM rubber laboratory tubing with a smooth matte surface'), illustration: section('Smooth rubber tubing in two wall thicknesses, thin and vacuum') },
  'tubo-neoprene-r': { photoTool: 'flash', illoTool: 'recraft', photo: 'Two loose coils of neoprene laboratory tubing lying flat side by side on the table, one orange and one black, each like a small coiled hose with about four turns, seen from above at 45 degrees; each has its free cut end in front showing the round hollow bore.', illustration: section('Smooth rubber tubing, one filled terracotta and one filled dark') },
  'tubo-cristallo': { photoTool: 'flash', illoTool: 'recraft', photo: coil('clear flexible PVC tubing') + ' Place it on a pale grey surface so the clear tubing stays visible.', illustration: section('Clear single-layer tubing, drawn in outline only') },
  'tubo-rt-100': { photoTool: 'flash', illoTool: 'recraft', photo: 'A loose coil of clear PVC pressure hose with a white criss-cross textile braid visible inside its transparent wall, lying flat on the table like a coiled garden hose with about four turns, seen from above at 45 degrees; the free cut end rests in front and shows the round hollow bore.', illustration: section('Braid-reinforced clear hose, the diamond braid pattern showing through the wall') },
  'tubo-ptfe': { photoTool: 'flash', illoTool: 'recraft', photo: 'Milky-white semi-rigid PTFE tubing: one loose coil of thin white tubing lying flat on the table, and in front of it three short straight cut pieces of white tube of different diameters laid side by side in a row, their open ends towards the camera.', illustration: section('Thin-walled semi-rigid tubing in three diameters') },

  'tappi-conici': { photoTool: 'pro', illoTool: 'recraft', photo: 'A row of solid rubber laboratory stoppers (bungs for flasks and test tubes) in graduated sizes from very small to large. Each is a short, squat truncated cone, like a wine cork made of rubber: flat top, flat bottom, about as tall as it is wide, slightly wider at the top than at the bottom. Colours: brick-red rubber, white rubber, translucent amber gum rubber, black neoprene and translucent silicone. Two of the red stoppers have one round hole bored vertically through the centre and one red stopper has two holes.', illustration: 'Three conical stoppers in side view with hatched cross-sections: solid, one central hole, two holes. Beside them a row of plain conical stoppers increasing in size.' },
  'tappo-haurio': { photoTool: 'pro', illoTool: 'pro', photo: 'A grey natural-rubber laboratory stopper shaped as a flat round disc with a short tapered collar rising from its centre and a hole through the collar. Second view in the same frame: the disc resting flat on the mouth of an ordinary round-bottom glass flask, with the stem of a glass filter funnel passing through the collar.', illustration: 'Cross-section through the centre of a round-bottom flask neck with a flat rubber disc stopper lying on its rim; the disc has a central tapered collar gripping the stem of a glass funnel. Rubber hatched and filled terracotta, glass in outline. Three small empty callout circles with thin leader lines pointing to funnel, stopper and flask.' },
  'tappi-rovesciabili': { photoTool: 'pro', illoTool: 'pro', photo: 'Rubber septum sleeve stoppers for laboratory glassware (turn-over stoppers): each is a short cylindrical plug with a thin flexible tubular skirt above it. Three stand upright with the skirt up, and one is fitted in the mouth of a glass test tube with its skirt folded down over the outside of the rim. Two materials: translucent white silicone and amber pure gum rubber.', illustration: 'Two cross-sections of a sleeve stopper on a glass tube: first with the skirt standing up, then with the skirt folded down over the rim of the tube. Rubber hatched, glass in outline, a curved arrow showing the fold.' },
  'tappi-vials': { photoTool: 'pro', illoTool: 'pro', photo: 'A small group of grey rubber stoppers for injection vials lying on the table, each about 2 cm wide: some are plain round plugs with a flat flanged top, others are freeze-drying stoppers with two slotted legs. Beside them lie a few plain aluminium crimp caps and aluminium caps with a tear-off centre. Two small clear glass injection vials stand behind, one open and one closed with a grey stopper and a crimped aluminium cap. Everything in true small scale relative to the vials.', illustration: 'Exploded view on one vertical axis: glass vial, grey rubber stopper with slotted legs, aluminium crimp seal. Beside it the assembled, crimped vial in cross-section.' },
  'tappi-enologici': { photoTool: 'pro', illoTool: 'pro', photo: 'Translucent silicone conical bungs for wine barrels in three sizes, each a squat truncated cone; one has a small glass ball seated in its top acting as a fermentation valve. A corner of an oak barrel with its bunghole is softly visible behind.', illustration: 'Cross-section of a conical silicone bung seated in the bunghole of a barrel stave, with a ball resting in a seat at the top as a one-way valve; small arrows show gas escaping upwards.' },

  'lastra-butil-teflonata': { photoTool: 'flash', illoTool: 'recraft', photo: 'A red butyl rubber sheet faced on one side with a thin, slightly glossy pale PTFE film; one corner is curled over to show both faces. The rest of the roll lies behind.', illustration: 'A thin two-layer sheet with one corner lifted: a thick layer filled terracotta and a very thin top film in outline.' },
  'lastra-viton-hw39': { photoTool: 'flash', illoTool: 'recraft', photo: 'A square sheet of black fluoroelastomer rubber, 1 mm thick, lying flat with one edge gently lifted to show how thin and flexible it is.', illustration: 'A thin square sheet in isometric view with one corner lifted, filled dark.' },
  'lastra-silikone-hw55': { photoTool: 'flash', illoTool: 'recraft', photo: 'A neat stack of six square translucent silicone rubber sheets (flat flexible mats) of increasing thickness, from 1 mm to 10 mm, laid flat on top of each other and slightly offset like steps so that every edge is visible; milky-white translucent rubber with a matte surface, on a pale grey table.', illustration: 'A stepped stack of rectangular sheets of increasing thickness in isometric view, outline only.' },

  'pompetta-3-valvole': { photoTool: 'pro', illoTool: 'recraft', photo: 'A classic three-valve rubber safety pipette filler attached to a glass pipette, lying diagonally on the table: a round red rubber bulb about the size of a golf ball; a short rubber neck on top of the bulb with one small bead valve; a longer red rubber stem below the bulb with a second bead valve and a small side branch carrying the third valve; the end of the stem is pushed onto the top of a long, thin, straight glass graduated pipette.', illustration: 'A three-valve pipette filler on a pipette in side view, the bulb filled terracotta, three small empty callout circles at the valves.' },
  'perette': { photoTool: 'flash', illoTool: 'recraft', photo: 'A red rubber laboratory bulb, pear-shaped, with a short neck and a small hole at the tip.', illustration: 'A pear-shaped rubber bulb in side view with a hatched half cross-section.' },
  'contagocce': { photoTool: 'flash', illoTool: 'recraft', photo: 'Five small natural latex dropper bulbs (rubber teats for dropper pipettes) resting on the table, each olive-shaped and about 3 cm long, rounded and closed at the top with an open collar at the bottom, straw-amber and slightly translucent. Beside them lies a short glass dropper pipette with a drawn-out tip, with a sixth teat fitted on its top end.', illustration: 'A dropper teat on a glass pipette in side view, with one drop falling.' },
  'monopalle': { photoTool: 'pro', illoTool: 'recraft', photo: 'A red rubber hand bulb (single-ball bellows pump) lying on its side: an oval red rubber ball with a small metal valve at one end and a short length of orange rubber tubing attached to its outlet at the other end.', illustration: 'A rubber hand bulb with an end valve and a short outlet tube in side view, an arrow showing the direction of air flow.' },
  'polverizzatori': { photoTool: 'pro', illoTool: 'recraft', photo: 'A classic red rubber double-bulb atomiser pump (hand bellows as used on old perfume sprayers and laboratory sprayers), lying on the table in a gentle curve: an oval red rubber hand bulb with a small metal valve at its free end, joined by a short red rubber tube to a second, round red reservoir bulb enclosed in a fine protective net, followed by a longer thin red rubber outlet tube.', illustration: 'A double-bulb atomiser pump in side view, the second bulb drawn with a net pattern, arrows showing air flow.' },
  'palloni': { photoTool: 'pro', illoTool: 'recraft', photo: 'An empty, deflated gas-sampling balloon made of natural latex, lying completely flat and limp on the table like an uninflated party balloon but larger: a flat, round, straw-coloured thin rubber bladder with a short narrow neck at one side, slightly wrinkled, with a matte powdered surface.', illustration: 'A round gas-sampling balloon with a short neck connected by tubing to a glass stopcock, outline with a cream fill.' },
  'guko': { photoTool: 'pro', illoTool: 'pro', photo: 'A set of seven conical rubber filter-adapter rings in graduated sizes, the smaller ones nested inside the larger, with two standing separately. Colour as in the reference photo.', illustration: 'Cross-section of a conical rubber ring seated in the mouth of a filter flask and holding a filter funnel; beside it seven rings of increasing size in a row. Rubber hatched and filled terracotta, glass in outline.' },
  'sostegni': { photoTool: 'pro', illoTool: 'pro', photo: 'A black rubber support ring for round-bottom laboratory flasks: a short, thick-walled cylindrical ring of matte black rubber, open in the middle, standing flat on the table. A clear round-bottom glass flask rests in the ring, tilted to one side. Two more rings of other diameters stand beside it.', illustration: 'A rubber support ring for round-bottom flasks in vertical cross-section: a short thick-walled ring standing on a surface, with a round-bottom glass flask resting in its opening, slightly tilted. Rubber hatched and filled dark, glass in outline. Beside it the same ring seen from above, as two concentric circles.' },
  'hand-grip': { photoTool: 'pro', illoTool: 'recraft', photo: 'A single silicone heat-protection hand grip for handling hot laboratory glassware: a flexible two-lobed pinch mitt made of thick silicone rubber with a nubbed non-slip surface, standing on its own. Only the one object in the frame.', illustration: 'A protective grip holding the neck of a hot flask, small wavy lines above the flask to suggest heat.' },
  'adesivo-sigillante-732': { photoTool: 'flash', illoTool: 'recraft', photo: 'A plain white, completely unbranded soft metal squeeze tube of silicone sealant (like a large toothpaste tube, crimped flat at the bottom end) with a white tapered plastic nozzle screwed on, lying on its side. Next to it, a short straight bead of clear glossy sealant squeezed onto a small rectangular glass plate.', illustration: 'A plain squeeze tube laying a bead of sealant along a glass joint.' },
  'pinza-chiudi-vials': { photoTool: 'pro', illoTool: 'recraft', photo: 'A hand crimper for aluminium vial seals: a pliers-style hand tool with two long plain steel handles and, at the front, a cylindrical steel crimping head (a round jaw cup that fits down over the cap of a vial). It lies on the table next to a small clear glass injection vial closed with a grey rubber stopper and a crimped aluminium cap.', illustration: 'Hand crimping pliers closing an aluminium seal on a vial, side view.' },
};

function products() {
  return readdirSync('src/content/products').map((f) => {
    const d = parse(readFileSync(`src/content/products/${f}`, 'utf8'));
    return { slug: f.replace('.yaml', ''), name: d.name, family: d.family, order: d.order };
  }).sort((a, b) => a.order - b.order);
}

function reference(slug) {
  for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
    const file = `scripts/reference/${slug}.${ext}`;
    if (existsSync(file)) return { file, mime: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` };
  }
  return null;
}

// The key itself, or the first line of the file GEMINI_API_KEY_FILE points to ("~/" = home folder).
// Keeping the key in a file outside the project means it is never copied into the repository folder.
function apiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY.trim();
  const file = process.env.GEMINI_API_KEY_FILE?.trim().replace(/^~(?=\/)/, homedir());
  if (!file) return '';
  if (!existsSync(file)) { console.error(`GEMINI_API_KEY_FILE points to a file that is not there: ${file}`); process.exit(1); }
  const line = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map((x) => x.trim()).find(Boolean) ?? '';
  const key = line.replace(/^[A-Za-z_]+\s*[=:]\s*/, '').replace(/^["']|["']$/g, '');
  if (!key || /\s/.test(key)) { console.error(`The file in GEMINI_API_KEY_FILE should hold only the key on its first line: ${file}`); process.exit(1); }
  return key;
}

export function fullPrompt(slug, kind, withReference) {
  const p = prompts[slug];
  if (kind === 'photo') return [style.photo, withReference ? style.reference : '', `Subject: ${p.photo}`].filter(Boolean).join('\n\n');
  return [style.illustration, `Subject: ${p.illustration}`].join('\n\n');
}

function list() {
  const all = products();
  const missing = all.filter((p) => !prompts[p.slug]).map((p) => p.slug);
  const lines = [
    '# Concept images: generator and prompt for each product',
    '',
    '_Generated by `npm run images:prompts` from `scripts/image-prompts.mjs`. Edit the prompts there, not here._',
    '',
    'These prompts are for **concept images for internal review**. Save results as `src/assets/products/<slug>.photo.draft.png` or `<slug>.illustration.draft.png`: the site shows them with a "draft" badge and leaves them out of the public build. For the published site use real photographs, or drawings checked against the real item.',
    '',
    '## How to get a faithful result',
    '',
    '1. **Start from a photo of the real product.** A text prompt alone invents a plausible object, not Ascenso\'s. Attach the current catalogue photo (or a phone photo on a plain background) and use the photo prompt with the reference sentence. Put the file in `scripts/reference/<slug>.jpg` and the generator script sends it automatically.',
    '2. Make the photo first, then the illustration from the approved photo (attach it and ask for the drawing in the illustration style).',
    '3. Do not ask the model for dimensions, item codes or printed text: it makes them up. Dimension drawings need a person.',
    '',
    '## Two ways to make the images',
    '',
    '**By hand, no setup.** Open the generator named under the product (the Gemini app or Google AI Studio for photos, recraft.ai for line drawings). Attach the photo of the real product, then paste the photo style block, the reference sentence and the product\'s `Subject:` line. Save the result in `src/assets/products/` as `<slug>.photo.draft.png` or `<slug>.illustration.draft.png` (PNG, JPG or WebP; export Recraft drawings as PNG and keep the SVG). `npm run dev` shows it on the product page.',
    '',
    '**In a batch, with a Google AI Studio API key.** From the project folder:',
    '',
    '```bash',
    'cp .env.example .env                                          # once: then set GEMINI_API_KEY_FILE to the text file that holds your key',
    'npm run images:references                                     # saves the real product photos from the current ascenso.it in scripts/reference/',
    'npm run images:generate -- --kind photo --referenced --force  # redoes every photo that has such a reference',
    'cp ~/Pictures/haurio.jpg scripts/reference/tappo-haurio.jpg   # or your own photo of an item, named by slug',
    'npm run images:generate -- --dry-run                          # lists what would be requested, sends nothing',
    'npm run images:generate -- --only tappo-haurio,guko --kind photo',
    'npm run images:generate                                       # every image that is still missing',
    '```',
    '',
    'Options: `--only slug,slug`, `--kind photo|illustration`, `--referenced` (only products with a photo in `scripts/reference/`), `--model <id>`, `--force` (replace existing drafts, including the three placeholders; real images are never replaced). The key comes from Google AI Studio (aistudio.google.com/apikey) and is best kept in a text file outside the project, named in `.env` as `GEMINI_API_KEY_FILE` (the script reads its first line and never prints it); a Google Workspace Gemini licence does not include API use, and these image models have no free tier, so the key\'s project needs billing. Checked 25 Dec 2026: about $0.13 per image on Nano Banana Pro and $0.07 on Nano Banana 2 at the 1K size the script asks for. The batch script sends every prompt to a Gemini image model, including the ones this page recommends Recraft for, and it has not been run against the live service yet: try one product first.',
    '',
    '## Recommended generators',
    '',
    '| Key | Generator | Use it for | Where |',
    '|---|---|---|---|',
    `| pro | ${tools.pro.name}, model \`${tools.pro.model}\` | Photos that must match a reference; cross-sections and in-use diagrams | ${tools.pro.where} |`,
    `| flash | ${tools.flash.name}, model \`${tools.flash.model}\` | Simple single-object photos in volume (cheaper, faster) | ${tools.flash.where} |`,
    `| recraft | ${tools.recraft.name} | Clean line drawings as editable SVG, in one consistent style | ${tools.recraft.where} |`,
    '',
    'Model names and IDs were checked in December 2026; check for newer ones before a big batch.',
    '',
    '## Shared style blocks',
    '',
    '**Photo style**', '', '```text', style.photo, '```', '',
    '**Reference sentence** (add when a photo of the real product is attached)', '', '```text', style.reference, '```', '',
    '**Illustration style**', '', '```text', style.illustration, '```', '',
    '## Prompts by product',
    '',
    'Full prompt = style block + (reference sentence) + "Subject: …".',
    '',
  ];
  for (const p of all) {
    const d = prompts[p.slug];
    if (!d) continue;
    lines.push(`### ${p.name} (\`${p.slug}\`)`, '',
      `- **Photo** with **${tools[d.photoTool].name}**`, '', '```text', `Subject: ${d.photo}`, '```', '',
      `- **Illustration** with **${tools[d.illoTool].name}**`, '', '```text', `Subject: ${d.illustration}`, '```', '');
  }
  if (missing.length) lines.push('## Products without a prompt yet', '', ...missing.map((s) => `- \`${s}\``), '');
  writeFileSync('docs/image-prompts.md', lines.join('\n'));
  console.log(`docs/image-prompts.md written: ${all.length - missing.length} products${missing.length ? `, ${missing.length} without a prompt (${missing.join(', ')})` : ''}`);
}

// How the 4:3 / 1K output is asked for. Google has written these settings in more than one way, so the
// request goes out in the current form first and, only when the service rejects the settings themselves
// (HTTP 400 naming them, which costs nothing), in the older forms. The form that works is remembered.
const outputForms = [
  { name: 'responseFormat', config: { responseFormat: { image: { aspectRatio: 'ASPECT_RATIO_FOUR_BY_THREE', imageSize: 'IMAGE_SIZE_ONE_K' } } } },
  { name: 'imageConfig', config: { imageConfig: { aspectRatio: '4:3', imageSize: '1K' } } },
  { name: 'no size settings', config: {} },
];
let formIndex = 0;
const renamed = {}; // model id -> the id the service answered to (some models are listed with a "-preview" ending)

async function ask(api, key, wanted, parts, fixedModel) {
  let model = renamed[wanted] ?? wanted;
  for (let attempt = 0; attempt < 6; attempt++) {
    const form = outputForms[formIndex];
    const body = { contents: [{ parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...form.config } };
    let res;
    try {
      res = await fetch(`${api}/v1/models/${model}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
    } catch (err) {
      return { failed: `could not reach the service (${err.cause?.code ?? err.message})` };
    }
    const json = await res.json().catch(() => ({}));
    const message = String(json.error?.message ?? '');
    if (res.status === 400 && /response_?format|image_?config|aspect_?ratio|image_?size/i.test(message) && formIndex < outputForms.length - 1) {
      console.log(`note: the service did not accept the "${form.name}" settings, trying "${outputForms[formIndex + 1].name}"`);
      formIndex++;
      continue;
    }
    if (res.status === 404 && !fixedModel && !model.endsWith('-preview')) {
      console.log(`note: model ${model} not found, trying ${model}-preview`);
      model = `${model}-preview`;
      continue;
    }
    const image = json.candidates?.[0]?.content?.parts?.map((x) => x.inlineData ?? x.inline_data).find((x) => x?.data);
    if (!res.ok || !image) return { failed: `${res.status} ${JSON.stringify(json.error ?? json).slice(0, 700)}` };
    if (model !== wanted) renamed[wanted] = model;
    return { image };
  }
  return { failed: 'the service kept rejecting the request' };
}

async function generate(args) {
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  const dry = args.includes('--dry-run');
  const force = args.includes('--force');
  const referenced = args.includes('--referenced'); // only products that have a photo in scripts/reference/
  const only = opt('only')?.split(',');
  const kinds = opt('kind') ? [opt('kind')] : ['photo', 'illustration'];
  const key = dry ? '' : apiKey();
  const api = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com'; // override only for tests
  if (!dry && !key) { console.error('No Google AI Studio key found. In .env set GEMINI_API_KEY_FILE to the path of a text file that holds only the key (or GEMINI_API_KEY to the key itself). Use --dry-run to preview without a key.'); process.exit(1); }
  const dir = 'src/assets/products';
  for (const p of products()) {
    if (!prompts[p.slug] || (only && !only.includes(p.slug))) continue;
    for (const kind of kinds) {
      // What is already there for this product and kind: a real image is never touched; a draft
      // (placeholder or earlier AI image) is replaced only with --force.
      if (referenced && !reference(p.slug)) continue;
      const existing = readdirSync(dir).filter((f) => f.startsWith(`${p.slug}.${kind}.`));
      const drafts = existing.filter((f) => f.includes('.draft.'));
      if (existing.length > drafts.length) { console.log(`skip  ${p.slug} ${kind}: a real image is already there (${existing.find((f) => !drafts.includes(f))})`); continue; }
      if (drafts.length && !force) { console.log(`skip  ${p.slug} ${kind}: draft ${drafts[0]} exists, add --force to replace it`); continue; }
      // A few prompts say "as in the reference photo": those are never sent without one, so no shape is invented.
      const needsRef = /reference photo/i.test(prompts[p.slug][kind]);
      const ref = kind === 'photo' || needsRef ? reference(p.slug) : null;
      if (needsRef && !ref) { console.log(`skip  ${p.slug} ${kind}: this prompt needs a photo of the real product, save one as scripts/reference/${p.slug}.jpg`); continue; }
      const tool = prompts[p.slug][kind === 'photo' ? 'photoTool' : 'illoTool'];
      const model = opt('model') || tools[tool === 'recraft' ? 'pro' : tool].model;
      const parts = [{ text: fullPrompt(p.slug, kind, Boolean(ref)) }];
      if (ref) parts.push({ inline_data: { mime_type: ref.mime, data: readFileSync(ref.file).toString('base64') } });
      const note = `${ref ? `with reference ${ref.file}` : 'no reference photo'}${drafts.length ? `, replacing ${drafts.join(', ')}` : ''}`;
      if (dry) { console.log(`would ask ${model} for ${p.slug} ${kind} (${note})`); continue; }
      const reply = await ask(api, key, model, parts, Boolean(opt('model')));
      if (reply.failed) { console.error(`FAILED ${p.slug} ${kind}: ${reply.failed}`); continue; }
      const { image } = reply;
      const ext = { 'image/jpeg': 'jpg', 'image/webp': 'webp' }[image.mimeType ?? image.mime_type] ?? 'png';
      const out = `${dir}/${p.slug}.${kind}.draft.${ext}`;
      for (const old of drafts) unlinkSync(`${dir}/${old}`);
      writeFileSync(out, Buffer.from(image.data, 'base64'));
      console.log(`saved ${out} (${note})`);
    }
  }
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'list') list();
else if (command === 'generate') await generate(rest);
else console.log('Usage: node scripts/image-prompts.mjs list | generate [--only slug,slug] [--kind photo|illustration] [--referenced] [--model id] [--force] [--dry-run]');
