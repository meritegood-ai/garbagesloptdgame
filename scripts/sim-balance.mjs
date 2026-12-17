#!/usr/bin/env node
/**
 * Headless Monte Carlo Balance Simulator for Ironhorn Pass (Level 2: Shattered Causeway).
 * Zero Three.js, zero DOM, zero browser. Pure deterministic simulation.
 *
 * Usage: node scripts/sim-balance.mjs --level 2 --runs 100
 */

import fs from 'node:fs';
import path from 'node:path';

function loadLevel2ConfigOverrides() {
  const cfgPath = path.resolve(process.cwd(), 'lib/game/configs.ts');
  const src = fs.readFileSync(cfgPath, 'utf8');
  const start = src.indexOf('LEVEL 2: SHATTERED CAUSEWAY');
  const end = src.indexOf('LEVEL 3:', start);
  const block = start >= 0 ? src.slice(start, end > start ? end : undefined) : src;
  const overrides = new Map();
  const re = /waveNumber:\s*(\d+),[\s\S]*?clearBonusGold:\s*(\d+),[\s\S]*?hpMultiplier:\s*([\d.]+)/g;
  let m;
  while ((m = re.exec(block)) !== null) {
    overrides.set(Number(m[1]), {
      clearBonusGold: Number(m[2]),
      hpMultiplier: Number(m[3]),
    });
  }
  return overrides;
}

const L2_CONFIG_OVERRIDES = loadLevel2ConfigOverrides();

function parseArgs(argv) {
  let level = 2;
  let runs = 100;
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--level' && argv[i + 1]) level = Number(argv[++i]);
    if (argv[i] === '--runs' && argv[i + 1]) runs = Number(argv[++i]);
  }
  return { level, runs };
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Level 2 (Shattered Causeway) baseline parameters
const STARTING_GOLD = 220;
const STARTING_LIVES = 20;
const LANE_LENGTH = 54.0;

const TOWERS = {
  elven: { cost: 70, dps: 22, range: 9.5, slow: 0, splash: 0, up2: 110, up3: 185 },
  frost: { cost: 85, dps: 10, range: 7.5, slow: 0.35, splash: 3.5, up2: 120, up3: 195 },
  trebuchet: { cost: 125, dps: 34, range: 13.0, slow: 0, splash: 3.2, up2: 165, up3: 260 },
  ballista: { cost: 105, dps: 30, range: 11.5, slow: 0, splash: 0, up2: 145, up3: 230 },
  beacon: { cost: 115, dps: 28, range: 9.0, slow: 0, splash: 2.0, up2: 155, up3: 245 },
};

const PADS = [
  { id: 0, coverage: 0.32, isBridge: false },
  { id: 1, coverage: 0.38, isBridge: false },
  { id: 2, coverage: 0.55, isBridge: true },
  { id: 3, coverage: 0.62, isBridge: true },
  { id: 4, coverage: 0.60, isBridge: true },
  { id: 5, coverage: 0.52, isBridge: true },
  { id: 6, coverage: 0.44, isBridge: false },
  { id: 7, coverage: 0.46, isBridge: false },
  { id: 8, coverage: 0.36, isBridge: false },
  { id: 9, coverage: 0.34, isBridge: false },
];

const WAVES = [
  { wave: 1, count: 10, hp: 75, speed: 3.2, bounty: 12, livesDmg: 1 },
  { wave: 2, count: 14, hp: 95, speed: 3.4, bounty: 12, livesDmg: 1 },
  { wave: 3, count: 16, hp: 135, speed: 3.1, bounty: 14, livesDmg: 1 },
  { wave: 4, count: 18, hp: 170, speed: 3.3, bounty: 15, livesDmg: 1 },
  { wave: 5, count: 20, hp: 230, speed: 2.9, bounty: 16, livesDmg: 2 },
  { wave: 6, count: 22, hp: 290, speed: 3.2, bounty: 17, livesDmg: 2 },
  { wave: 7, count: 24, hp: 360, speed: 3.4, bounty: 18, livesDmg: 2 },
  { wave: 8, count: 26, hp: 460, speed: 3.0, bounty: 20, livesDmg: 2 },
  { wave: 9, count: 28, hp: 580, speed: 3.2, bounty: 22, livesDmg: 3 },
  { wave: 10, count: 30, hp: 740, speed: 3.1, bounty: 24, livesDmg: 3 },
  { wave: 11, count: 32, hp: 920, speed: 3.3, bounty: 26, livesDmg: 3 },
  { wave: 12, count: 36, hp: 1250, speed: 3.0, bounty: 30, livesDmg: 4 },
];

const BASE_L2_HP_MULT = {
  1: 1.0,
  2: 1.05,
  3: 1.12,
  4: 1.2,
  5: 1.28,
  6: 1.34,
  7: 1.45,
  8: 1.9,
  9: 2.09,
  10: 2.33,
  11: 2.62,
  12: 2.45,
};

for (const w of WAVES) {
  const ov = L2_CONFIG_OVERRIDES.get(w.wave);
  if (ov) {
    const baseMult = BASE_L2_HP_MULT[w.wave] || 1;
    w.hp = Math.round(w.hp * (ov.hpMultiplier / baseMult));
    w.clearBonusGold = ov.clearBonusGold;
  }
}

console.log(
  'Loaded CAUSEWAY_WAVES W6-W12:',
  WAVES.filter((w) => w.wave >= 6).map((w) => ({
    wave: w.wave,
    clearBonusGold: w.clearBonusGold,
    hpMultiplier: L2_CONFIG_OVERRIDES.get(w.wave)?.hpMultiplier,
  })),
);

function simulateRun(botType, seed) {
  const rng = mulberry32(seed);
  let gold = STARTING_GOLD;
  let lives = STARTING_LIVES;
  let peakMidWaveGold = gold;
  let lossWave = null;
  let peakLeakWave = 0;
  let peakLeakDmg = 0;

  const placed = []; // { padIdx, type, tier }

  const actBot = (waveNum) => {
    if (botType === 'afk') {
      if (placed.length < 2 && gold >= TOWERS.elven.cost) {
        const padIdx = placed.length;
        gold -= TOWERS.elven.cost;
        placed.push({ padIdx, type: 'elven', tier: 1 });
      }
      return;
    }

    if (botType === 'casual') {
      // Casual bot spends available gold on towers or upgrades without hoarding
      let guard = 0;
      while (guard++ < 12) {
        const used = new Set(placed.map((p) => p.padIdx));
        const avail = PADS.filter((p) => !used.has(p.id));
        if (avail.length > 0 && gold >= 70 && (placed.length < 7 || rng() < 0.5)) {
          const pick = avail[Math.floor(rng() * avail.length)];
          const type =
            gold >= 125 && rng() < 0.35
              ? 'trebuchet'
              : gold >= 115 && rng() < 0.4
                ? 'beacon'
                : gold >= 85 && rng() < 0.35
                  ? 'frost'
                  : 'elven';
          const cost = TOWERS[type].cost;
          if (gold >= cost) {
            gold -= cost;
            placed.push({ padIdx: pick.id, type, tier: 1 });
            continue;
          }
        }
        const upgradable = placed.filter((p) => {
          const cost = p.tier === 1 ? TOWERS[p.type].up2 : TOWERS[p.type].up3;
          return p.tier < 3 && gold >= cost;
        });
        if (upgradable.length > 0) {
          const t = upgradable[Math.floor(rng() * upgradable.length)];
          const cost = t.tier === 1 ? TOWERS[t.type].up2 : TOWERS[t.type].up3;
          gold -= cost;
          t.tier++;
          continue;
        }
        break;
      }
      return;
    }

    // Optimal bot: prioritizes high-coverage bridge chokepoints, slow+DPS synergy, and upgrades on curve
    let guard = 0;
    while (guard++ < 10) {
      const used = new Set(placed.map((p) => p.padIdx));
      const avail = PADS.filter((p) => !used.has(p.id)).sort((a, b) => b.coverage - a.coverage);
      const hasFrost = placed.some((p) => p.type === 'frost');

      if (!hasFrost && avail.length > 0 && gold >= TOWERS.frost.cost) {
        gold -= TOWERS.frost.cost;
        placed.push({ padIdx: avail[0].id, type: 'frost', tier: 1 });
        continue;
      }
      if (placed.length < PADS.length && avail.length > 0) {
        const type = waveNum >= 4 && gold >= TOWERS.trebuchet.cost ? 'trebuchet' : gold >= TOWERS.ballista.cost ? 'ballista' : 'elven';
        const cost = TOWERS[type].cost;
        if (gold >= cost) {
          gold -= cost;
          placed.push({ padIdx: avail[0].id, type, tier: 1 });
          continue;
        }
      }
      const upgradable = placed
        .filter((p) => p.tier < 3)
        .sort((a, b) => PADS[b.padIdx].coverage - PADS[a.padIdx].coverage);
      if (upgradable.length > 0) {
        const t = upgradable[0];
        const cost = t.tier === 1 ? TOWERS[t.type].up2 : TOWERS[t.type].up3;
        if (gold >= cost) {
          gold -= cost;
          t.tier++;
          continue;
        }
      }
      break;
    }
  };

  for (const w of WAVES) {
    actBot(w.wave);
    if (gold > peakMidWaveGold) peakMidWaveGold = gold;

    // Compute effective wave DPS with per-enemy AoE/splash density scaling & combo bursts
    let totalDps = 0;
    let maxSlow = 0;
    let hasFrost = false;
    let hasBurst = false;
    const densityFactor = Math.min(3.5, 1.0 + (w.count / 10) * 0.45);
    for (const p of placed) {
      const cfg = TOWERS[p.type];
      const tierMult = p.tier === 1 ? 1.0 : p.tier === 2 ? 1.75 : 2.85;
      const cov = PADS[p.padIdx].coverage;
      const splashMult = cfg.splash > 0 ? 1.0 + (cfg.splash / 3.5) * (densityFactor - 1.0) : 1.0;
      totalDps += cfg.dps * tierMult * cov * splashMult;
      if (cfg.slow > 0) {
        hasFrost = true;
        maxSlow = Math.max(maxSlow, cfg.slow * (p.tier >= 2 ? 1.2 : 1.0));
      }
      if (p.type === 'trebuchet' || p.type === 'beacon') hasBurst = true;
    }
    if (hasFrost && hasBurst) {
      totalDps *= 1.18 + 0.08 * (densityFactor - 1.0); // SHATTER! / STORM-BREAK! AoE synergy
    }

    const effectiveSpeed = w.speed * (1 - Math.min(0.55, maxSlow));
    const transitTime = LANE_LENGTH / effectiveSpeed;
    const waveDuration = transitTime + w.count * 0.55;
    const waveTotalHp = w.count * w.hp;
    const damageDealt = totalDps * waveDuration * (0.92 + rng() * 0.16);

    const leakRatio = Math.max(0, 1 - damageDealt / waveTotalHp);
    const leakedCount = Math.round(w.count * leakRatio);
    const killedCount = w.count - leakedCount;
    gold += killedCount * w.bounty + (w.clearBonusGold ?? 35 + w.wave * 5);

    const gateDmg = leakedCount * w.livesDmg;
    if (gateDmg > peakLeakDmg) {
      peakLeakDmg = gateDmg;
      peakLeakWave = w.wave;
    }
    if (gateDmg > 0) {
      lives = Math.max(0, lives - gateDmg);
      if (lives === 0 && lossWave === null) {
        lossWave = w.wave;
        break;
      }
    }
  }

  return {
    won: lives > 0,
    finalLives: lives,
    lossWave,
    peakMidWaveGold,
    postWaveGold: gold,
    peakLeakWave,
  };
}

function summarize(botType, runs) {
  let wins = 0;
  let totalLives = 0;
  let minLives = Infinity;
  let maxLives = -Infinity;
  let totalPeakGold = 0;
  let totalEndGold = 0;
  const lossWaves = new Map();
  const leakWaves = new Map();

  for (let i = 0; i < runs; i++) {
    const res = simulateRun(botType, 1000 + i * 37);
    if (res.won) wins++;
    totalLives += res.finalLives;
    if (res.finalLives < minLives) minLives = res.finalLives;
    if (res.finalLives > maxLives) maxLives = res.finalLives;
    totalPeakGold += res.peakMidWaveGold;
    totalEndGold += res.postWaveGold;
    if (res.lossWave !== null) {
      lossWaves.set(res.lossWave, (lossWaves.get(res.lossWave) || 0) + 1);
    }
    if (res.peakLeakWave > 0) {
      leakWaves.set(res.peakLeakWave, (leakWaves.get(res.peakLeakWave) || 0) + 1);
    }
  }

  const topKey = (m) => {
    let bestK = '-';
    let bestV = 0;
    for (const [k, v] of m.entries()) {
      if (v > bestV) {
        bestV = v;
        bestK = `W${k}`;
      }
    }
    return bestK;
  };

  return {
    bot: botType,
    winRatePct: Number(((wins / runs) * 100).toFixed(1)),
    avgLives: Number((totalLives / runs).toFixed(1)),
    minLives,
    maxLives,
    commonLossWave: topKey(lossWaves),
    avgMidWaveGold: Math.round(totalPeakGold / runs),
    avgPostWaveGold: Math.round(totalEndGold / runs),
    peakLeakWave: topKey(leakWaves),
  };
}

const { level, runs } = parseArgs(process.argv);
if (level !== 2) {
  console.error(`Only --level 2 is currently modeled (got ${level})`);
  process.exit(1);
}

const results = ['afk', 'casual', 'optimal'].map((b) => summarize(b, runs));
console.log(`\n=== Level 2 (Shattered Causeway) Monte Carlo Balance (${runs} runs/bot) ===`);
console.table(results);

const casual = results.find((r) => r.bot === 'casual');
const optimal = results.find((r) => r.bot === 'optimal');
const anomalies = [];
if (casual && (casual.winRatePct < 40 || casual.winRatePct > 60)) {
  anomalies.push(`Casual win rate (${casual.winRatePct}%) is outside 40-60% target band.`);
}
if (optimal && optimal.winRatePct < 90) {
  anomalies.push(`Optimal win rate (${optimal.winRatePct}%) is below 90%.`);
}
if (optimal && optimal.minLives === STARTING_LIVES) {
  anomalies.push(`Optimal bot finishes at 100% HP (${STARTING_LIVES}/${STARTING_LIVES}) effortlessly.`);
}
console.log('\nFlagged Anomalies:', anomalies.length ? anomalies : ['None']);
