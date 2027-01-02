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

interface SystemSeed {
  id: string;
  name: string;
  manufacturer: string;
  chipsets: string[];
  description: string;
}

const systemSeeds: SystemSeed[] = [
  {
    id: "snes_sdsp",
    name: "Super Nintendo",
    manufacturer: "Nintendo",
    chipsets: ["SPC700", "S-DSP"],
    description: "Verbatim S-DSP emulation in the SPC700 studio, with BRR-aware sample voices, echo, and eight-voice playback.",
  },
  {
    id: "nes_2a03",
    name: "Nintendo Entertainment System",
    manufacturer: "Nintendo",
    chipsets: ["2A03 APU"],
    description: "Original register-level 2A03 APU emulation with two pulse channels, triangle bass, noise, DMC, and the nonlinear NES mixer.",
  },
  {
    id: "gameboy_lr35902",
    name: "Game Boy",
    manufacturer: "Nintendo",
    chipsets: ["LR35902 APU"],
    description: "Original register-level DMG APU emulation with two pulse channels, a four-bit wave channel, noise, and stereo panning.",
  },
  {
    id: "genesis_ym2612",
    name: "Sega Genesis / Mega Drive",
    manufacturer: "Sega",
    chipsets: ["YM2612", "SN76489"],
    description: "Original four-operator FM engine with six FM channels plus the paired SN76489 square and noise voices.",
  },
  {
    id: "sms_sn76489",
    name: "Sega Master System",
    manufacturer: "Sega",
    chipsets: ["SN76489"],
    description: "Original SN76489 model with three square tone channels, clocked LFSR noise, and 16-step attenuation.",
  },
  {
    id: "pc_engine_huc6280",
    name: "PC Engine / TurboGrafx-16",
    manufacturer: "NEC",
    chipsets: ["HuC6280 PSG"],
    description: "Original HuC6280 PSG model with six five-bit wavetable channels, per-channel stereo balance, and noise mode.",
  },
  {
    id: "commodore_sid",
    name: "Commodore 64",
    manufacturer: "Commodore",
    chipsets: ["6581 / 8580 SID"],
    description: "Original 6581 SID model with three voices, ADSR envelopes, pulse/saw/triangle/noise waveforms, and a resonant filter.",
  },
  {
    id: "atari_pokey",
    name: "Atari 8-bit",
    manufacturer: "Atari",
    chipsets: ["POKEY"],
    description: "Original POKEY model with four clock-divided channels, pure tones, and polynomial distortion noise modes.",
  },
  {
    id: "ay38910",
    name: "MSX / ZX Spectrum",
    manufacturer: "General Instrument",
    chipsets: ["AY-3-8910"],
    description: "Original AY-3-8910 model with three square tone generators, a shared noise source, and a hardware envelope generator.",
  },
  {
    id: "arcade_ym2151",
    name: "Arcade FM",
    manufacturer: "Yamaha",
    chipsets: ["YM2151"],
    description: "Original YM2151-style FM engine with eight four-operator channels, eight algorithms, feedback, and stereo panning.",
  },
  {
    id: "gamegear_sn76489",
    name: "Sega Game Gear",
    manufacturer: "Sega",
    chipsets: ["SN76489"],
    description: "Original SN76489 stereo model with three square tone channels, clocked LFSR noise, and per-channel panning.",
  },
  {
    id: "ngpc_t6w28",
    name: "Neo Geo Pocket Color",
    manufacturer: "SNK",
    chipsets: ["T6W28"],
    description: "Original T6W28 model with three square tone channels, noise, and separate left/right attenuation for each voice.",
  },
  {
    id: "wonderswan_wsc",
    name: "Bandai WonderSwan / WonderSwan Color",
    manufacturer: "Bandai",
    chipsets: ["ASWAN"],
    description: "Original ASWAN model with four 32-step four-bit wavetable channels, per-channel stereo volume, and LFSR noise.",
  },
  {
    id: "lynx_mikey",
    name: "Atari Lynx",
    manufacturer: "Atari",
    chipsets: ["Mikey"],
    description: "Original Mikey model with four LFSR channels, selectable prescalers, rectangular and integrate output modes, and stereo panning.",
  },
  {
    id: "famicom_vrc6",
    name: "Famicom VRC6",
    manufacturer: "Konami",
    chipsets: ["VRC6"],
    description: "Original VRC6 expansion audio model with two pulse channels, eight duty cycles, and a 14-step sawtooth channel.",
  },
  {
    id: "atari_tia",
    name: "Atari 2600",
    manufacturer: "Atari",
    chipsets: ["TIA"],
    description: "Original TIA model with two channels of polynomial, noise, and divider waveforms at the 3.58 MHz audio clock.",
  },
];

interface PackSeed {
  id: string;
  name: string;
  description: string;
  game: string;
  systemId: string | null;
  systemName: string | null;
}

const packSeeds: PackSeed[] = [
  {
    id: "dlc_aurora",
    name: "Aurora Passage Pack",
    description: "Original rolling toms, glass chimes, and slowly opening northern synth textures.",
    game: "Cinematic Color",
    systemId: null,
    systemName: null,
  },
  {
    id: "dlc_ironwave",
    name: "Ironwave Pulse Pack",
    description: "Original driven basses, clipped kicks, and resonant metal percussion for night motion.",
    game: "Mechanical Pulse",
    systemId: null,
    systemName: null,
  },
  {
    id: "dlc_moonwell",
    name: "Moonwell Glass Pack",
    description: "Original watery toms, suspended bells, and breathable pad tones for quiet scenes.",
    game: "Dream Texture",
    systemId: null,
    systemName: null,
  },
  {
    id: "dlc_sunforge",
    name: "Sunforge Ensemble Pack",
    description: "Original hand percussion, warm plucks, and bright melodic accents for energetic cues.",
    game: "Sunlit Ensemble",
    systemId: null,
    systemName: null,
  },
  {
    id: "dlc_grandhall",
    name: "Grand Hall Brass Pack",
    description: "Original timpani, bold brass-style leads, and deep ceremonial low-end design.",
    game: "Dramatic Orchestra",
    systemId: null,
    systemName: null,
  },
  {
    id: "dlc_fogline",
    name: "Fogline Atmosphere Pack",
    description: "Original muted snares, windlike pads, and descending effects for shadowed spaces.",
    game: "Haunted Ambience",
    systemId: null,
    systemName: null,
  },
  {
    id: "dlc_mirrorbay",
    name: "Mirror Bay Sparkle Pack",
    description: "Original delicate hats, luminous bells, and compact plucks for reflective phrases.",
    game: "Crystal Coast",
    systemId: null,
    systemName: null,
  },
  {
    id: "dlc_rushlight",
    name: "Rushlight Arcade Pack",
    description: "Original rapid kicks, sharp hats, and kinetic effects for high-energy pattern work.",
    game: "Neon Sprint",
    systemId: null,
    systemName: null,
  },
];

/**
 * Every system and pack is available to everyone: there are no accounts, no
 * purchases and no locks. `baseIncluded` and `freeForNewUsers` stay in the
 * response so older clients keep working.
 */
export const retroSystems: RetroSystem[] = systemSeeds.map((seed) => ({
  ...seed,
  priceCents: 0,
  baseIncluded: true,
  soundPackId: `system_pack_${seed.id}`,
}));

const systemSoundPacks: SoundPack[] = retroSystems.map((system) => ({
  id: system.soundPackId,
  name: `${system.name} Sound Pack`,
  description: `Original ${system.chipsets.join(" + ")}-inspired patches designed for ${system.name}.`,
  game: `${system.name} Chip Set`,
  systemId: system.id,
  systemName: system.name,
  priceCents: null,
  freeForNewUsers: true,
  itemCount: 3,
}));

const originalSoundPacks: SoundPack[] = packSeeds.map((seed) => ({
  ...seed,
  priceCents: null,
  freeForNewUsers: true,
  itemCount: 3,
}));

export const soundPacks: SoundPack[] = [...originalSoundPacks, ...systemSoundPacks];

/** Every pack is free, so this list is the whole catalog. */
export const freeSoundPackIds = soundPacks.map((pack) => pack.id);

export function getSystem(systemId: string): RetroSystem | undefined {
  return retroSystems.find((system) => system.id === systemId);
}

export function getSoundPack(packId: string): SoundPack | undefined {
  return soundPacks.find((pack) => pack.id === packId);
}
