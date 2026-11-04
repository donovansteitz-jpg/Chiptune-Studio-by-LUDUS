export type ProductType = "system" | "sound_pack";

export interface RetroSystem {
  id: string;
  name: string;
  manufacturer: string;
  chipsets: string[];
  description: string;
  priceCents: number;
  baseIncluded: boolean;
  soundPackId: string;
}

export interface SoundPack {
  id: string;
  name: string;
  description: string;
  game: string;
  systemId: string | null;
  systemName: string | null;
  priceCents: number | null;
  freeForNewUsers: boolean;
  itemCount: number;
}

export const retroSystems: RetroSystem[] = [
  {
    id: "snes_sdsp",
    name: "Super Nintendo",
    manufacturer: "Nintendo",
    chipsets: ["SPC700", "S-DSP"],
    description: "The included SPC700 studio with BRR-aware S-DSP playback.",
    priceCents: 0,
    baseIncluded: true,
    soundPackId: "system_pack_snes_sdsp",
  },
  {
    id: "nes_2a03",
    name: "Nintendo Entertainment System",
    manufacturer: "Nintendo",
    chipsets: ["2A03 APU"],
    description: "Pulse, triangle, and noise voices shaped around the NES APU.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_nes_2a03",
  },
  {
    id: "gameboy_lr35902",
    name: "Game Boy",
    manufacturer: "Nintendo",
    chipsets: ["LR35902 APU"],
    description: "Two pulse channels, a wave channel, and the handheld noise unit.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_gameboy_lr35902",
  },
  {
    id: "genesis_ym2612",
    name: "Sega Genesis / Mega Drive",
    manufacturer: "Sega",
    chipsets: ["YM2612", "SN76489"],
    description: "Six-channel FM synthesis paired with three square voices and noise.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_genesis_ym2612",
  },
  {
    id: "sms_sn76489",
    name: "Sega Master System",
    manufacturer: "Sega",
    chipsets: ["SN76489"],
    description: "Three programmable tone channels and a clocked noise channel.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_sms_sn76489",
  },
  {
    id: "pc_engine_huc6280",
    name: "PC Engine / TurboGrafx-16",
    manufacturer: "NEC",
    chipsets: ["HuC6280 PSG"],
    description: "Six compact wavetable channels with per-channel stereo balance.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_pc_engine_huc6280",
  },
  {
    id: "commodore_sid",
    name: "Commodore 64",
    manufacturer: "Commodore",
    chipsets: ["6581 / 8580 SID"],
    description: "Three oscillator voices with pulse, saw, triangle, and noise forms.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_commodore_sid",
  },
  {
    id: "atari_pokey",
    name: "Atari 8-bit",
    manufacturer: "Atari",
    chipsets: ["POKEY"],
    description: "Four clock-divided voices with tonal and noise-oriented modes.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_atari_pokey",
  },
  {
    id: "ay38910",
    name: "MSX / ZX Spectrum",
    manufacturer: "General Instrument",
    chipsets: ["AY-3-8910"],
    description: "Three tone generators with a shared noise source and envelopes.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_ay38910",
  },
  {
    id: "arcade_ym2151",
    name: "Arcade FM",
    manufacturer: "Yamaha",
    chipsets: ["YM2151"],
    description: "Eight four-operator FM channels for original arcade-style patches.",
    priceCents: 599,
    baseIncluded: false,
    soundPackId: "system_pack_arcade_ym2151",
  },
];

const originalSoundPacks: SoundPack[] = [
  {
    id: "dlc_aurora",
    name: "Aurora Passage Pack",
    description: "Original rolling toms, glass chimes, and slowly opening northern synth textures.",
    game: "Cinematic Color",
    systemId: null,
    systemName: null,
    priceCents: null,
    freeForNewUsers: true,
    itemCount: 3,
  },
  {
    id: "dlc_ironwave",
    name: "Ironwave Pulse Pack",
    description: "Original driven basses, clipped kicks, and resonant metal percussion for night motion.",
    game: "Mechanical Pulse",
    systemId: null,
    systemName: null,
    priceCents: null,
    freeForNewUsers: true,
    itemCount: 3,
  },
  {
    id: "dlc_moonwell",
    name: "Moonwell Glass Pack",
    description: "Original watery toms, suspended bells, and breathable pad tones for quiet scenes.",
    game: "Dream Texture",
    systemId: null,
    systemName: null,
    priceCents: 299,
    freeForNewUsers: false,
    itemCount: 3,
  },
  {
    id: "dlc_sunforge",
    name: "Sunforge Ensemble Pack",
    description: "Original hand percussion, warm plucks, and bright melodic accents for energetic cues.",
    game: "Sunlit Ensemble",
    systemId: null,
    systemName: null,
    priceCents: 299,
    freeForNewUsers: false,
    itemCount: 3,
  },
  {
    id: "dlc_grandhall",
    name: "Grand Hall Brass Pack",
    description: "Original timpani, bold brass-style leads, and deep ceremonial low-end design.",
    game: "Dramatic Orchestra",
    systemId: null,
    systemName: null,
    priceCents: 299,
    freeForNewUsers: false,
    itemCount: 3,
  },
  {
    id: "dlc_fogline",
    name: "Fogline Atmosphere Pack",
    description: "Original muted snares, windlike pads, and descending effects for shadowed spaces.",
    game: "Haunted Ambience",
    systemId: null,
    systemName: null,
    priceCents: 299,
    freeForNewUsers: false,
    itemCount: 3,
  },
  {
    id: "dlc_mirrorbay",
    name: "Mirror Bay Sparkle Pack",
    description: "Original delicate hats, luminous bells, and compact plucks for reflective phrases.",
    game: "Crystal Coast",
    systemId: null,
    systemName: null,
    priceCents: 299,
    freeForNewUsers: false,
    itemCount: 3,
  },
  {
    id: "dlc_rushlight",
    name: "Rushlight Arcade Pack",
    description: "Original rapid kicks, sharp hats, and kinetic effects for high-energy pattern work.",
    game: "Neon Sprint",
    systemId: null,
    systemName: null,
    priceCents: 299,
    freeForNewUsers: false,
    itemCount: 3,
  },
];

const systemSoundPacks: SoundPack[] = retroSystems.map((system) => ({
  id: system.soundPackId,
  name: `${system.name} Sound Pack`,
  description: `Original ${system.chipsets.join(" + ")}-inspired patches designed for ${system.name}.`,
  game: `${system.name} Chip Set`,
  systemId: system.id,
  systemName: system.name,
  priceCents: 299,
  freeForNewUsers: false,
  itemCount: 3,
}));

export const soundPacks = [...originalSoundPacks, ...systemSoundPacks];
export const freeSoundPackIds = soundPacks
  .filter((pack) => pack.freeForNewUsers)
  .map((pack) => pack.id);

export function getCatalogProduct(
  productType: ProductType,
  productId: string,
): RetroSystem | SoundPack | undefined {
  return productType === "system"
    ? retroSystems.find((system) => system.id === productId)
    : soundPacks.find((pack) => pack.id === productId);
}

export function getSystem(systemId: string): RetroSystem | undefined {
  return retroSystems.find((system) => system.id === systemId);
}

export function getSoundPack(packId: string): SoundPack | undefined {
  return soundPacks.find((pack) => pack.id === packId);
}

export function isPurchasable(
  product: RetroSystem | SoundPack,
): boolean {
  if ("baseIncluded" in product) return !product.baseIncluded && product.priceCents > 0;
  return !product.freeForNewUsers && product.priceCents !== null && product.priceCents > 0;
}

export function productPriceCents(product: RetroSystem | SoundPack): number | null {
  return "baseIncluded" in product ? product.priceCents : product.priceCents;
}
