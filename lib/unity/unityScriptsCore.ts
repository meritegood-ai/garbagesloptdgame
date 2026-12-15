export interface UnityScriptFile {
  path: string;
  folder: string;
  summary: string;
  code: string;
}

export const UNITY_SCRIPTS_CORE: UnityScriptFile[] = [
  {
    path: 'Core/EventBus.cs',
    folder: 'Core',
    summary: 'Zero-allocation strongly-typed C# EventBus decoupling all 5 core gameplay systems.',
    code: `using System;
using System.Collections.Generic;
using UnityEngine;

namespace IronhornPass.Core
{
    public interface IGameEvent { }

    public struct EnemySpawnedEvent : IGameEvent
    {
        public int EnemyId;
        public Data.EnemyArchetype Archetype;
        public int WaveNumber;
    }

    public struct EnemyKilledEvent : IGameEvent
    {
        public int EnemyId;
        public Data.EnemyArchetype Archetype;
        public int BountyGold;
        public bool KilledByCombo;
        public Vector3 WorldPosition;
    }

    public struct WaveStartedEvent : IGameEvent
    {
        public int WaveNumber;
        public int EarlyCallBonusGold;
    }

    public struct WaveClearedEvent : IGameEvent
    {
        public int WaveNumber;
        public int ClearBonusGold;
        public bool DropsRunestone;
    }

    public struct GateDamagedEvent : IGameEvent
    {
        public int Damage;
        public int RemainingLives;
        public Data.EnemyArchetype Archetype;
    }

    public struct TowerPlacedEvent : IGameEvent
    {
        public string TowerId;
        public string PadId;
        public Data.TowerArchetype Archetype;
        public int Cost;
    }

    public struct TowerUpgradedEvent : IGameEvent
    {
        public string TowerId;
        public int NewTier;
        public Data.TowerBranch Branch;
        public int Cost;
    }

    public struct ComboTriggeredEvent : IGameEvent
    {
        public Data.ComboType Combo;
        public int EnemyId;
        public float BonusDamage;
        public Vector3 WorldPosition;
    }

    public struct CrossfireTriggeredEvent : IGameEvent
    {
        public string TowerAId;
        public string TowerBId;
        public Vector3 PosA;
        public Vector3 PosB;
        public float BonusDamage;
    }

    public static class EventBus
    {
        private static readonly Dictionary<Type, Delegate> _handlers = new Dictionary<Type, Delegate>(32);

        public static void Subscribe<T>(Action<T> listener) where T : struct, IGameEvent
        {
            var type = typeof(T);
            if (_handlers.TryGetValue(type, out var existing))
                _handlers[type] = Delegate.Combine(existing, listener);
            else
                _handlers[type] = listener;
        }

        public static void Unsubscribe<T>(Action<T> listener) where T : struct, IGameEvent
        {
            var type = typeof(T);
            if (_handlers.TryGetValue(type, out var existing))
            {
                var current = Delegate.Remove(existing, listener);
                if (current == null) _handlers.Remove(type);
                else _handlers[type] = current;
            }
        }

        public static void Publish<T>(T evt) where T : struct, IGameEvent
        {
            if (_handlers.TryGetValue(typeof(T), out var del) && del is Action<T> action)
            {
                action.Invoke(evt);
            }
        }

        public static void Clear() => _handlers.Clear();
    }
}`,
  },
  {
    path: 'Data/GameConfigs.cs',
    folder: 'Data',
    summary: 'Data-driven ScriptableObject/JSON-compatible configs for Towers, Enemies, Waves, Runestones, and Pads.',
    code: `using System;
using System.Collections.Generic;
using UnityEngine;

namespace IronhornPass.Data
{
    public enum TowerArchetype { ElvenWatchtower, FrostRuneCairn, DwarvenTrebuchet, IronwoodBallista, WizardsBeacon }
    public enum TowerBranch { None, PathA, PathB }
    public enum TargetingPriority { First, Last, Strongest, Weakest, Closest, HighestArmor, SpecialWarded }
    public enum EnemyArchetype { GoblinSkirmisher, IroncladOrc, WraithWardedCultist, FellWyvern, BroodSpider, Broodling, DarkShaman, ArmoredSiegeTroll }
    public enum LaneId { PrimaryGround, NorthFlank, AerialCorridor }
    public enum PadCategory { PrimeJunction, Chokepoint, ElevatedOverlook, Standard }
    public enum ComboType { Shatter, StormBreak, FrostfireBurst, ArmorCrush }
    public enum RunestoneId { FrostEtchedRune, CatalystGem, SunderRune, PlunderSigil, FarSightCrystal }

    [Serializable]
    public class TowerTierStats
    {
        public string Name;
        public int Cost;
        public float Damage;
        public float AttacksPerSecond;
        public float Range;
        public float SplashRadius;
        public int ChainCount;
        public float AuraRadius;
        public float AuraFireRateBonus;
        public float AuraComboBonus;
        public string Description;
    }

    [Serializable]
    public class TowerConfig
    {
        public TowerArchetype Archetype;
        public string DisplayName;
        public string RoleTag;
        public bool CanHitGround;
        public bool CanHitAir;
        public TargetingPriority DefaultPriority;
        public Color PrimaryColor;
        public Color AccentColor;
        public TowerTierStats Tier1;
        public TowerTierStats Tier2;
        public TowerTierStats Tier3A;
        public TowerTierStats Tier3B;
    }

    [Serializable]
    public class EnemyConfig
    {
        public EnemyArchetype Archetype;
        public string DisplayName;
        public float MaxHp;
        public float FlatArmor;
        public float PercentArmor;
        public float MaxWard;
        public float WardRegenPerSec;
        public float MoveSpeed;
        public int BountyGold;
        public int LivesDamage;
        public bool IsAir;
        public bool IsElite;
        public bool IsBoss;
        public bool HealsNearby;
        public bool SplitsOnDeath;
        public float Scale;
        public Color PrimaryColor;
        public Color AccentColor;
    }

    [Serializable]
    public class WaveSpawnGroup
    {
        public EnemyArchetype Enemy;
        public LaneId Lane;
        public int Count;
        public float Interval;
        public float StartDelay;
    }

    [Serializable]
    public class WaveConfig
    {
        public int WaveNumber;
        public string Title;
        public int ClearBonusGold;
        public bool DropsRunestone;
        public float HpMultiplier;
        public List<WaveSpawnGroup> Groups = new List<WaveSpawnGroup>();
    }

    [Serializable]
    public class BuildPadDefinition
    {
        public string PadId;
        public string Label;
        public PadCategory Category;
        public Vector3 Position;
        public float RangeMultiplier;
        public List<string> AdjacentPadIds = new List<string>();
    }

    public static class BalanceDatabase
    {
        public const int StartingGold = 180;
        public const int StartingLives = 20;
        public const int TotalCampaignWaves = 12;
        public const float AdjacencyRadius = 6.2f;

        public static Dictionary<TowerArchetype, TowerConfig> Towers { get; private set; }
        public static Dictionary<EnemyArchetype, EnemyConfig> Enemies { get; private set; }
        public static List<WaveConfig> CampaignWaves { get; private set; }
        public static List<BuildPadDefinition> BuildPads { get; private set; }

        public static void Initialize()
        {
            BuildTowerTable();
            BuildEnemyTable();
            BuildWaveTable();
            BuildPadTable();
        }

        private static void BuildTowerTable()
        {
            Towers = new Dictionary<TowerArchetype, TowerConfig>
            {
                [TowerArchetype.ElvenWatchtower] = new TowerConfig
                {
                    Archetype = TowerArchetype.ElvenWatchtower, DisplayName = "Elven Watchtower",
                    RoleTag = "Rapid Single-Target · Ground & Air", CanHitGround = true, CanHitAir = true,
                    DefaultPriority = TargetingPriority.First, PrimaryColor = new Color(0.20f, 0.83f, 0.60f), AccentColor = new Color(0.65f, 0.95f, 0.82f),
                    Tier1 = new TowerTierStats { Name = "Elven Watchtower", Cost = 60, Damage = 12f, AttacksPerSecond = 2.0f, Range = 6.8f, Description = "Fast arrows; reliable anti-air." },
                    Tier2 = new TowerTierStats { Name = "Silverleaf Spire", Cost = 55, Damage = 18f, AttacksPerSecond = 2.4f, Range = 7.4f, Description = "Faster volley cadence." },
                    Tier3A = new TowerTierStats { Name = "Sunder Volley", Cost = 95, Damage = 22f, AttacksPerSecond = 2.8f, Range = 7.8f, Description = "Stacks Sundered (-3 flat armor, max 5, 4s)." },
                    Tier3B = new TowerTierStats { Name = "Trueflight Marksmen", Cost = 95, Damage = 28f, AttacksPerSecond = 2.5f, Range = 8.6f, Description = "+50% crit damage vs status-afflicted foes." }
                },
                [TowerArchetype.FrostRuneCairn] = new TowerConfig
                {
                    Archetype = TowerArchetype.FrostRuneCairn, DisplayName = "Frost-Rune Cairn",
                    RoleTag = "Crowd Control Primer · Ground Only", CanHitGround = true, CanHitAir = false,
                    DefaultPriority = TargetingPriority.Closest, PrimaryColor = new Color(0.22f, 0.74f, 0.97f), AccentColor = new Color(0.73f, 0.90f, 0.99f),
                    Tier1 = new TowerTierStats { Name = "Frost-Rune Cairn", Cost = 75, Damage = 10f, AttacksPerSecond = 0.75f, Range = 4.5f, SplashRadius = 4.5f, Description = "Base frost pulse applying Chilled (35% slow, 3s)." },
                    Tier2 = new TowerTierStats { Name = "Glacier Monolith", Cost = 65, Damage = 16f, AttacksPerSecond = 0.90f, Range = 5.0f, SplashRadius = 5.0f, Description = "Expanded pulse radius & 40% slow." },
                    Tier3A = new TowerTierStats { Name = "Rime Ward", Cost = 105, Damage = 20f, AttacksPerSecond = 1.00f, Range = 5.3f, SplashRadius = 5.3f, Description = "Leaves 4s frozen ground rune reapplying Chilled." },
                    Tier3B = new TowerTierStats { Name = "Brittle Frost", Cost = 105, Damage = 24f, AttacksPerSecond = 0.95f, Range = 5.3f, SplashRadius = 5.3f, Description = "Chilled foes take +25% damage from all sources." }
                },
                [TowerArchetype.DwarvenTrebuchet] = new TowerConfig
                {
                    Archetype = TowerArchetype.DwarvenTrebuchet, DisplayName = "Dwarven Trebuchet",
                    RoleTag = "Splash AoE Detonator · Ground Only", CanHitGround = true, CanHitAir = false,
                    DefaultPriority = TargetingPriority.First, PrimaryColor = new Color(0.96f, 0.62f, 0.04f), AccentColor = new Color(0.99f, 0.90f, 0.54f),
                    Tier1 = new TowerTierStats { Name = "Dwarven Trebuchet", Cost = 90, Damage = 36f, AttacksPerSecond = 0.55f, Range = 7.6f, SplashRadius = 2.6f, Description = "Arcing boulder splash; triggers Shatter." },
                    Tier2 = new TowerTierStats { Name = "Ironforge Bombard", Cost = 80, Damage = 58f, AttacksPerSecond = 0.62f, Range = 8.1f, SplashRadius = 2.9f, Description = "Heavier splash impact." },
                    Tier3A = new TowerTierStats { Name = "Pitch Pot", Cost = 120, Damage = 66f, AttacksPerSecond = 0.65f, Range = 8.3f, SplashRadius = 3.1f, Description = "Ignites blast area with Burning DoT (4s, ignores flat armor)." },
                    Tier3B = new TowerTierStats { Name = "Siege Quake", Cost = 125, Damage = 84f, AttacksPerSecond = 0.62f, Range = 8.3f, SplashRadius = 4.0f, Description = "+35% splash radius + 0.6s seismic micro-stun." }
                },
                [TowerArchetype.IronwoodBallista] = new TowerConfig
                {
                    Archetype = TowerArchetype.IronwoodBallista, DisplayName = "Ironwood Ballista",
                    RoleTag = "Heavy Sniper Detonator · Ground & Air", CanHitGround = true, CanHitAir = true,
                    DefaultPriority = TargetingPriority.HighestArmor, PrimaryColor = new Color(0.94f, 0.27f, 0.27f), AccentColor = new Color(0.99f, 0.79f, 0.79f),
                    Tier1 = new TowerTierStats { Name = "Ironwood Ballista", Cost = 110, Damage = 75f, AttacksPerSecond = 0.52f, Range = 9.2f, Description = "Massive single-hit bolt defeating flat armor." },
                    Tier2 = new TowerTierStats { Name = "Wyrmbone Scorpion", Cost = 95, Damage = 125f, AttacksPerSecond = 0.58f, Range = 9.8f, Description = "Long-range armor penetration." },
                    Tier3A = new TowerTierStats { Name = "Skewering Bolt", Cost = 135, Damage = 145f, AttacksPerSecond = 0.60f, Range = 10.4f, ChainCount = 4, Description = "Straight-line bolt piercing up to 4 targets." },
                    Tier3B = new TowerTierStats { Name = "Giantslayer", Cost = 140, Damage = 195f, AttacksPerSecond = 0.62f, Range = 10.8f, Description = "+40% vs Elites/Bosses & Skill Refresh on Upgrade." }
                },
                [TowerArchetype.WizardsBeacon] = new TowerConfig
                {
                    Archetype = TowerArchetype.WizardsBeacon, DisplayName = "Wizard's Beacon",
                    RoleTag = "Chain Lightning & Aura · Ground & Air", CanHitGround = true, CanHitAir = true,
                    DefaultPriority = TargetingPriority.SpecialWarded, PrimaryColor = new Color(0.65f, 0.55f, 0.98f), AccentColor = new Color(0.87f, 0.84f, 0.99f),
                    Tier1 = new TowerTierStats { Name = "Wizard's Beacon", Cost = 85, Damage = 20f, AttacksPerSecond = 0.95f, Range = 6.5f, ChainCount = 3, AuraRadius = 6.2f, AuraFireRateBonus = 0.08f, Description = "Chains 3 foes, 2x vs Dark Wards, +8% aura APS." },
                    Tier2 = new TowerTierStats { Name = "Arcane Obelisk", Cost = 75, Damage = 32f, AttacksPerSecond = 1.05f, Range = 7.0f, ChainCount = 3, AuraRadius = 6.2f, AuraFireRateBonus = 0.12f, AuraComboBonus = 0.10f, Description = "Stronger storm arcs & +12% aura APS." },
                    Tier3A = new TowerTierStats { Name = "Tempest Spire", Cost = 115, Damage = 44f, AttacksPerSecond = 1.15f, Range = 7.5f, ChainCount = 5, AuraRadius = 6.2f, AuraFireRateBonus = 0.12f, AuraComboBonus = 0.10f, Description = "+2 chain bounces & applies Jolted (+20% combo damage, 3s)." },
                    Tier3B = new TowerTierStats { Name = "Starlight Conclave", Cost = 115, Damage = 36f, AttacksPerSecond = 1.10f, Range = 7.5f, ChainCount = 3, AuraRadius = 6.5f, AuraFireRateBonus = 0.20f, AuraComboBonus = 0.25f, Description = "+20% APS & +25% combo detonation aura." }
                }
            };
        }

        private static void BuildEnemyTable()
        {
            Enemies = new Dictionary<EnemyArchetype, EnemyConfig>
            {
                [EnemyArchetype.GoblinSkirmisher] = new EnemyConfig { Archetype = EnemyArchetype.GoblinSkirmisher, DisplayName = "Goblin Skirmisher", MaxHp = 58f, FlatArmor = 0f, PercentArmor = 0f, MoveSpeed = 3.3f, BountyGold = 5, LivesDamage = 1, Scale = 0.72f, PrimaryColor = new Color(0.40f, 0.64f, 0.05f), AccentColor = new Color(0.75f, 0.95f, 0.39f) },
                [EnemyArchetype.IroncladOrc] = new EnemyConfig { Archetype = EnemyArchetype.IroncladOrc, DisplayName = "Ironclad Orc", MaxHp = 175f, FlatArmor = 9f, PercentArmor = 0.12f, MoveSpeed = 1.75f, BountyGold = 10, LivesDamage = 2, Scale = 1.05f, PrimaryColor = new Color(0.39f, 0.45f, 0.55f), AccentColor = new Color(0.80f, 0.84f, 0.88f) },
                [EnemyArchetype.WraithWardedCultist] = new EnemyConfig { Archetype = EnemyArchetype.WraithWardedCultist, DisplayName = "Wraith-Warded Cultist", MaxHp = 150f, FlatArmor = 2f, MaxWard = 130f, WardRegenPerSec = 8f, MoveSpeed = 2.15f, BountyGold = 14, LivesDamage = 2, IsElite = true, Scale = 0.96f, PrimaryColor = new Color(0.49f, 0.23f, 0.93f), AccentColor = new Color(0.77f, 0.71f, 0.99f) },
                [EnemyArchetype.FellWyvern] = new EnemyConfig { Archetype = EnemyArchetype.FellWyvern, DisplayName = "Fell Wyvern", MaxHp = 165f, FlatArmor = 3f, PercentArmor = 0.05f, MoveSpeed = 2.85f, BountyGold = 12, LivesDamage = 2, IsAir = true, Scale = 1.08f, PrimaryColor = new Color(0.86f, 0.15f, 0.15f), AccentColor = new Color(0.99f, 0.65f, 0.65f) },
                [EnemyArchetype.BroodSpider] = new EnemyConfig { Archetype = EnemyArchetype.BroodSpider, DisplayName = "Brood Spider", MaxHp = 210f, FlatArmor = 3f, MoveSpeed = 2.3f, BountyGold = 13, LivesDamage = 2, SplitsOnDeath = true, Scale = 1.02f, PrimaryColor = new Color(0.30f, 0.17f, 0.37f), AccentColor = new Color(0.91f, 0.47f, 0.98f) },
                [EnemyArchetype.Broodling] = new EnemyConfig { Archetype = EnemyArchetype.Broodling, DisplayName = "Broodling", MaxHp = 38f, MoveSpeed = 3.7f, BountyGold = 1, LivesDamage = 1, Scale = 0.52f, PrimaryColor = new Color(0.64f, 0.11f, 0.69f), AccentColor = new Color(0.96f, 0.82f, 0.99f) },
                [EnemyArchetype.DarkShaman] = new EnemyConfig { Archetype = EnemyArchetype.DarkShaman, DisplayName = "Dark Shaman", MaxHp = 265f, FlatArmor = 4f, PercentArmor = 0.08f, MaxWard = 70f, WardRegenPerSec = 4f, MoveSpeed = 1.95f, BountyGold = 18, LivesDamage = 3, IsElite = true, HealsNearby = true, Scale = 1.05f, PrimaryColor = new Color(0.06f, 0.46f, 0.43f), AccentColor = new Color(0.37f, 0.92f, 0.83f) },
                [EnemyArchetype.ArmoredSiegeTroll] = new EnemyConfig { Archetype = EnemyArchetype.ArmoredSiegeTroll, DisplayName = "Armored Siege Troll", MaxHp = 2850f, FlatArmor = 14f, PercentArmor = 0.25f, MaxWard = 750f, WardRegenPerSec = 18f, MoveSpeed = 1.25f, BountyGold = 150, LivesDamage = 10, IsElite = true, IsBoss = true, Scale = 1.75f, PrimaryColor = new Color(0.60f, 0.11f, 0.11f), AccentColor = new Color(0.98f, 0.75f, 0.14f) }
            };
        }

        private static void BuildWaveTable()
        {
            CampaignWaves = new List<WaveConfig>
            {
                MakeWave(1, "Ravine Scouts", 24, false, 1.00f, (EnemyArchetype.GoblinSkirmisher, LaneId.PrimaryGround, 10, 0.95f, 0f)),
                MakeWave(2, "Iron Vanguard", 29, false, 1.05f, (EnemyArchetype.IroncladOrc, LaneId.PrimaryGround, 5, 1.8f, 0f), (EnemyArchetype.GoblinSkirmisher, LaneId.PrimaryGround, 6, 0.75f, 5f)),
                MakeWave(3, "Hammer & Swarm", 32, false, 1.12f, (EnemyArchetype.GoblinSkirmisher, LaneId.PrimaryGround, 12, 0.6f, 0f), (EnemyArchetype.IroncladOrc, LaneId.PrimaryGround, 6, 1.4f, 3.2f)),
                MakeWave(4, "Wraith Covenant", 38, true, 1.20f, (EnemyArchetype.WraithWardedCultist, LaneId.PrimaryGround, 5, 1.85f, 0f), (EnemyArchetype.GoblinSkirmisher, LaneId.PrimaryGround, 10, 0.65f, 4f)),
                MakeWave(5, "Crag Flank & Fell Wings", 42, false, 1.28f, (EnemyArchetype.GoblinSkirmisher, LaneId.NorthFlank, 12, 0.65f, 0f), (EnemyArchetype.FellWyvern, LaneId.AerialCorridor, 5, 1.7f, 2.2f), (EnemyArchetype.IroncladOrc, LaneId.PrimaryGround, 5, 1.6f, 3f)),
                MakeWave(6, "Lull Before the Brood", 47, false, 1.32f, (EnemyArchetype.GoblinSkirmisher, LaneId.PrimaryGround, 14, 0.55f, 0f), (EnemyArchetype.IroncladOrc, LaneId.NorthFlank, 5, 1.7f, 2f)),
                MakeWave(7, "Brood Emergence", 50, false, 1.44f, (EnemyArchetype.BroodSpider, LaneId.PrimaryGround, 6, 1.55f, 0f), (EnemyArchetype.BroodSpider, LaneId.NorthFlank, 4, 1.8f, 3.5f)),
                MakeWave(8, "Sky & Ward Assault", 56, true, 1.90f, (EnemyArchetype.WraithWardedCultist, LaneId.PrimaryGround, 6, 1.45f, 0f), (EnemyArchetype.FellWyvern, LaneId.AerialCorridor, 7, 1.3f, 1.8f), (EnemyArchetype.IroncladOrc, LaneId.NorthFlank, 6, 1.5f, 4f)),
                MakeWave(9, "Blood-Rite Shamans", 60, false, 2.09f, (EnemyArchetype.IroncladOrc, LaneId.PrimaryGround, 8, 1.15f, 0f), (EnemyArchetype.DarkShaman, LaneId.PrimaryGround, 4, 2.3f, 1.2f), (EnemyArchetype.BroodSpider, LaneId.NorthFlank, 5, 1.45f, 4f)),
                MakeWave(10, "Ironhorn Crucible", 69, true, 2.33f, (EnemyArchetype.WraithWardedCultist, LaneId.NorthFlank, 6, 1.3f, 0f), (EnemyArchetype.DarkShaman, LaneId.PrimaryGround, 4, 2.1f, 1f), (EnemyArchetype.BroodSpider, LaneId.PrimaryGround, 6, 1.35f, 2.5f), (EnemyArchetype.FellWyvern, LaneId.AerialCorridor, 8, 1.1f, 3.5f)),
                MakeWave(11, "Vanguard of the Breaker", 79, false, 2.62f, (EnemyArchetype.IroncladOrc, LaneId.PrimaryGround, 10, 0.95f, 0f), (EnemyArchetype.WraithWardedCultist, LaneId.NorthFlank, 7, 1.2f, 1.5f), (EnemyArchetype.DarkShaman, LaneId.NorthFlank, 4, 2.0f, 2.8f), (EnemyArchetype.FellWyvern, LaneId.AerialCorridor, 8, 1.05f, 4.5f)),
                MakeWave(12, "The Siege Troll of Ironhorn", 113, false, 2.88f, (EnemyArchetype.ArmoredSiegeTroll, LaneId.PrimaryGround, 1, 1.0f, 1f), (EnemyArchetype.DarkShaman, LaneId.PrimaryGround, 4, 2.6f, 2.4f), (EnemyArchetype.WraithWardedCultist, LaneId.NorthFlank, 6, 1.5f, 4.5f), (EnemyArchetype.FellWyvern, LaneId.AerialCorridor, 7, 1.35f, 6f), (EnemyArchetype.BroodSpider, LaneId.PrimaryGround, 5, 1.6f, 9f))
            };
        }

        private static WaveConfig MakeWave(int num, string title, int bonus, bool drop, float hpMult, params (EnemyArchetype, LaneId, int, float, float)[] groups)
        {
            var cfg = new WaveConfig { WaveNumber = num, Title = title, ClearBonusGold = bonus, DropsRunestone = drop, HpMultiplier = hpMult };
            foreach (var g in groups)
                cfg.Groups.Add(new WaveSpawnGroup { Enemy = g.Item1, Lane = g.Item2, Count = g.Item3, Interval = g.Item4, StartDelay = g.Item5 });
            return cfg;
        }

        private static void BuildPadTable()
        {
            BuildPads = new List<BuildPadDefinition>
            {
                Pad("P1", "Hairpin Core", PadCategory.PrimeJunction, new Vector3(0.2f, 0f, 3.3f), 1.0f),
                Pad("P2", "Stone Junction", PadCategory.PrimeJunction, new Vector3(4.6f, 0f, -0.6f), 1.0f),
                Pad("P3", "West Bend Choke", PadCategory.Chokepoint, new Vector3(-4.6f, 0f, 1.8f), 1.0f),
                Pad("P4", "South Hairpin Rim", PadCategory.Chokepoint, new Vector3(-3.2f, 0f, 8.6f), 1.0f),
                Pad("P5", "North Merge Choke", PadCategory.Chokepoint, new Vector3(2.0f, 0f, -6.8f), 1.0f),
                Pad("P6", "East Curve Corner", PadCategory.Chokepoint, new Vector3(8.4f, 0f, -1.4f), 1.0f),
                Pad("P7", "Northwest Overlook", PadCategory.ElevatedOverlook, new Vector3(-5.2f, 1.5f, -5.6f), 1.15f),
                Pad("P8", "Northeast Overlook", PadCategory.ElevatedOverlook, new Vector3(8.2f, 1.5f, -6.2f), 1.15f),
                Pad("P9", "Ravine Guard South", PadCategory.Standard, new Vector3(-13.2f, 0f, -0.2f), 1.0f),
                Pad("P10", "Ravine Guard North", PadCategory.Standard, new Vector3(-11.4f, 0f, -6.2f), 1.0f),
                Pad("P11", "Southwest Shelf", PadCategory.Standard, new Vector3(-9.4f, 0f, 4.8f), 1.0f),
                Pad("P12", "Crag Pass Watch", PadCategory.Standard, new Vector3(1.4f, 0f, -10.8f), 1.0f),
                Pad("P13", "South Crossing", PadCategory.Standard, new Vector3(5.5f, 0f, 4.8f), 1.0f),
                Pad("P14", "Citadel North Flank", PadCategory.Standard, new Vector3(12.2f, 0f, -1.6f), 1.0f),
                Pad("P15", "Citadel South Flank", PadCategory.Standard, new Vector3(11.8f, 0f, 5.4f), 1.0f),
                Pad("P16", "Bastion Last Stand", PadCategory.Standard, new Vector3(14.6f, 0f, 3.4f), 1.0f)
            };

            foreach (var a in BuildPads)
            {
                foreach (var b in BuildPads)
                {
                    if (a.PadId == b.PadId) continue;
                    float dist = Vector2.Distance(new Vector2(a.Position.x, a.Position.z), new Vector2(b.Position.x, b.Position.z));
                    if (dist <= AdjacencyRadius) a.AdjacentPadIds.Add(b.PadId);
                }
            }
        }

        private static BuildPadDefinition Pad(string id, string label, PadCategory cat, Vector3 pos, float mult) =>
            new BuildPadDefinition { PadId = id, Label = label, Category = cat, Position = pos, RangeMultiplier = mult };

        public static WaveConfig GetWave(int waveNumber)
        {
            if (waveNumber >= 1 && waveNumber <= CampaignWaves.Count) return CampaignWaves[waveNumber - 1];
            int extra = waveNumber - CampaignWaves.Count;
            float hpMult = 2.4f * Mathf.Pow(1.13f, extra);
            var w = MakeWave(waveNumber, $"Endless Siege #{waveNumber}", 110 + extra * 12, waveNumber % 3 == 0, hpMult,
                (EnemyArchetype.IroncladOrc, LaneId.PrimaryGround, 8 + Mathf.Min(12, extra), 0.85f, 0f),
                (EnemyArchetype.WraithWardedCultist, LaneId.NorthFlank, 6 + Mathf.Min(10, extra), 1.1f, 1.5f),
                (EnemyArchetype.DarkShaman, LaneId.PrimaryGround, 3 + Mathf.Min(6, extra / 2), 2.0f, 2.5f),
                (EnemyArchetype.FellWyvern, LaneId.AerialCorridor, 6 + Mathf.Min(10, extra), 1.0f, 3.0f),
                (EnemyArchetype.BroodSpider, LaneId.NorthFlank, 5 + Mathf.Min(8, extra), 1.2f, 5.0f));
            if (waveNumber % 4 == 0)
                w.Groups.Insert(0, new WaveSpawnGroup { Enemy = EnemyArchetype.ArmoredSiegeTroll, Lane = LaneId.PrimaryGround, Count = 1, Interval = 4f, StartDelay = 0.5f });
            return w;
        }
    }
}`,
  },
  {
    path: 'Core/GameManager.cs',
    folder: 'Core',
    summary: 'Scene state machine (Planning/Combat/Victory/Defeat), tactical camera rig (RMB orbit, scroll zoom, WASD pan, R reset), and speed controls.',
    code: `using UnityEngine;

namespace IronhornPass.Core
{
    public enum GamePhase { Planning, Combat, Victory, Defeat }

    public class GameManager : MonoBehaviour
    {
        public static GameManager Instance { get; private set; }

        public GamePhase Phase { get; private set; } = GamePhase.Planning;
        public int Lives { get; private set; } = Data.BalanceDatabase.StartingLives;
        public float TimeScaleMultiplier { get; private set; } = 1f;
        public bool IsPaused { get; private set; }
        public bool AutoWave { get; set; }
        public bool IsEndlessMode { get; private set; }

        // Tactical camera controller parameters
        private Camera _cam;
        private Vector3 _targetPivot = new Vector3(0.4f, 0f, -0.4f);
        private Vector3 _currentPivot = new Vector3(0.4f, 0f, -0.4f);
        private float _yaw = 0f, _targetYaw = 0f;
        private float _pitch = 48f, _targetPitch = 48f;
        private float _distance = 30f, _targetDistance = 30f;

        private void Awake()
        {
            Instance = this;
            _cam = Camera.main;
            EventBus.Subscribe<GateDamagedEvent>(OnGateDamaged);
            EventBus.Subscribe<WaveClearedEvent>(OnWaveCleared);
        }

        private void OnDestroy()
        {
            EventBus.Unsubscribe<GateDamagedEvent>(OnGateDamaged);
            EventBus.Unsubscribe<WaveClearedEvent>(OnWaveCleared);
        }

        public void SetPhase(GamePhase phase) => Phase = phase;

        public void TogglePause()
        {
            IsPaused = !IsPaused;
            Time.timeScale = IsPaused ? 0f : TimeScaleMultiplier;
        }

        public void SetSpeed(float multiplier)
        {
            TimeScaleMultiplier = Mathf.Clamp(multiplier, 1f, 3f);
            if (!IsPaused) Time.timeScale = TimeScaleMultiplier;
        }

        public void ContinueEndless()
        {
            IsEndlessMode = true;
            Phase = GamePhase.Planning;
        }

        public void ResetCamera()
        {
            _targetPivot = new Vector3(0.4f, 0f, -0.4f);
            _targetYaw = 0f;
            _targetPitch = 48f;
            _targetDistance = 30f;
        }

        private void OnGateDamaged(GateDamagedEvent evt)
        {
            Lives = Mathf.Max(0, Lives - evt.Damage);
            if (Lives <= 0) Phase = GamePhase.Defeat;
        }

        private void OnWaveCleared(WaveClearedEvent evt)
        {
            if (!IsEndlessMode && evt.WaveNumber >= Data.BalanceDatabase.TotalCampaignWaves)
                Phase = GamePhase.Victory;
            else
                Phase = GamePhase.Planning;
        }

        private void Update()
        {
            HandleHotkeys();
            UpdateTacticalCamera(Time.unscaledDeltaTime);
        }

        private void HandleHotkeys()
        {
            if (Input.GetKeyDown(KeyCode.Space)) TogglePause();
            if (Input.GetKeyDown(KeyCode.Alpha1)) SetSpeed(1f);
            if (Input.GetKeyDown(KeyCode.Alpha2)) SetSpeed(2f);
            if (Input.GetKeyDown(KeyCode.Alpha3)) SetSpeed(3f);
            if (Input.GetKeyDown(KeyCode.R)) ResetCamera();
        }

        private void UpdateTacticalCamera(float dt)
        {
            if (_cam == null) return;

            // Right-click drag orbit
            if (Input.GetMouseButton(1))
            {
                _targetYaw += Input.GetAxis("Mouse X") * 3.8f;
                _targetPitch = Mathf.Clamp(_targetPitch - Input.GetAxis("Mouse Y") * 3.0f, 28f, 74f);
            }

            // Scroll wheel zoom
            float scroll = Input.GetAxis("Mouse ScrollWheel");
            if (Mathf.Abs(scroll) > 0.001f)
                _targetDistance = Mathf.Clamp(_targetDistance - scroll * 14f, 14f, 44f);

            // WASD tactical pan
            float h = Input.GetAxisRaw("Horizontal");
            float v = Input.GetAxisRaw("Vertical");
            if (Mathf.Abs(h) > 0.01f || Mathf.Abs(v) > 0.01f)
            {
                Quaternion yawRot = Quaternion.Euler(0f, _yaw, 0f);
                Vector3 move = yawRot * new Vector3(h, 0f, v);
                _targetPivot += move * (16f * dt);
                _targetPivot.x = Mathf.Clamp(_targetPivot.x, -14f, 14f);
                _targetPivot.z = Mathf.Clamp(_targetPivot.z, -10f, 10f);
            }

            float damp = 1f - Mathf.Exp(-10f * dt);
            _yaw = Mathf.Lerp(_yaw, _targetYaw, damp);
            _pitch = Mathf.Lerp(_pitch, _targetPitch, damp);
            _distance = Mathf.Lerp(_distance, _targetDistance, damp);
            _currentPivot = Vector3.Lerp(_currentPivot, _targetPivot, damp);

            Quaternion rot = Quaternion.Euler(_pitch, _yaw, 0f);
            _cam.transform.position = _currentPivot + rot * (Vector3.back * _distance);
            _cam.transform.LookAt(_currentPivot);
        }
    }
}`,
  },
  {
    path: 'Map/PathSystem.cs',
    folder: 'Map',
    summary: 'Piecewise waypoint spline evaluator for Primary Ground, North Crag Flank, and Aerial Corridor lanes.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Map
{
    public class PathSystem : MonoBehaviour
    {
        public static PathSystem Instance { get; private set; }

        private class LaneSpline
        {
            public Vector3[] Points;
            public float[] CumulativeLengths;
            public float TotalLength;
        }

        private readonly Dictionary<LaneId, LaneSpline> _lanes = new Dictionary<LaneId, LaneSpline>();

        private void Awake()
        {
            Instance = this;
            RegisterLane(LaneId.PrimaryGround, new[]
            {
                new Vector3(-18.5f, 0.15f, -3.0f), new Vector3(-10.5f, 0.15f, -3.0f),
                new Vector3(-6.2f, 0.15f, 5.8f),   new Vector3(-0.8f, 0.15f, 7.8f),
                new Vector3(2.4f, 0.15f, 2.0f),    new Vector3(-1.0f, 0.15f, -4.2f),
                new Vector3(5.0f, 0.15f, -4.2f),   new Vector3(9.8f, 0.15f, 2.8f),
                new Vector3(16.8f, 0.15f, 1.0f)
            });

            RegisterLane(LaneId.NorthFlank, new[]
            {
                new Vector3(4.2f, 0.15f, -13.5f), new Vector3(4.6f, 0.15f, -8.6f),
                new Vector3(5.0f, 0.15f, -4.2f),  new Vector3(9.8f, 0.15f, 2.8f),
                new Vector3(16.8f, 0.15f, 1.0f)
            });

            RegisterLane(LaneId.AerialCorridor, new[]
            {
                new Vector3(-15.5f, 4.3f, -11.0f), new Vector3(-4.0f, 4.3f, -5.4f),
                new Vector3(6.2f, 4.3f, -1.8f),    new Vector3(16.8f, 3.6f, 1.0f)
            });
        }

        private void RegisterLane(LaneId lane, Vector3[] pts)
        {
            var cum = new float[pts.Length];
            float total = 0f;
            for (int i = 1; i < pts.Length; i++)
            {
                total += Vector3.Distance(pts[i - 1], pts[i]);
                cum[i] = total;
            }
            _lanes[lane] = new LaneSpline { Points = pts, CumulativeLengths = cum, TotalLength = total };
        }

        public Vector3[] GetWaypoints(LaneId lane) => _lanes[lane].Points;
        public float GetTotalLength(LaneId lane) => _lanes[lane].TotalLength;

        public Vector3 SamplePosition(LaneId lane, float distance, out Vector3 forward)
        {
            var spline = _lanes[lane];
            if (distance <= 0f)
            {
                forward = (spline.Points[1] - spline.Points[0]).normalized;
                return spline.Points[0];
            }
            if (distance >= spline.TotalLength)
            {
                int last = spline.Points.Length - 1;
                forward = (spline.Points[last] - spline.Points[last - 1]).normalized;
                return spline.Points[last];
            }

            for (int i = 1; i < spline.CumulativeLengths.Length; i++)
            {
                if (distance <= spline.CumulativeLengths[i])
                {
                    float segStart = spline.CumulativeLengths[i - 1];
                    float segLen = spline.CumulativeLengths[i] - segStart;
                    float t = segLen > 0.0001f ? (distance - segStart) / segLen : 0f;
                    forward = (spline.Points[i] - spline.Points[i - 1]).normalized;
                    return Vector3.Lerp(spline.Points[i - 1], spline.Points[i], t);
                }
            }
            forward = Vector3.right;
            return spline.Points[spline.Points.Length - 1];
        }
    }
}`,
  },
  {
    path: 'Map/IronhornMapBuilder.cs',
    folder: 'Map',
    summary: 'Programmatically constructs Ironhorn Pass terrain, carved stone lanes, Citadel Gate, 16 strategic Build Pads, and animated flow arrows using URP primitives.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Map
{
    public class BuildPadView : MonoBehaviour
    {
        public BuildPadDefinition Definition;
        public Renderer RimRenderer;
        public bool IsOccupied;
    }

    public class IronhornMapBuilder : MonoBehaviour
    {
        public readonly Dictionary<string, BuildPadView> Pads = new Dictionary<string, BuildPadView>();
        private readonly Dictionary<LaneId, List<Transform>> _flowArrows = new Dictionary<LaneId, List<Transform>>();

        public static Shader UrpLit => Shader.Find("Universal Render Pipeline/Lit") ?? Shader.Find("Standard");

        public static Material MakeMat(Color color, float smoothness = 0.25f, float metallic = 0.1f, Color? emission = null)
        {
            var m = new Material(UrpLit);
            m.SetColor("_BaseColor", color);
            m.color = color;
            m.SetFloat("_Smoothness", smoothness);
            m.SetFloat("_Metallic", metallic);
            if (emission.HasValue)
            {
                m.EnableKeyword("_EMISSION");
                m.SetColor("_EmissionColor", emission.Value);
            }
            return m;
        }

        public void BuildArena()
        {
            // Highland terrain plateau
            var ground = GameObject.CreatePrimitive(PrimitiveType.Cube);
            ground.name = "IronhornPlateau";
            ground.transform.position = new Vector3(0f, -0.5f, 0f);
            ground.transform.localScale = new Vector3(64f, 1f, 48f);
            ground.GetComponent<Renderer>().material = MakeMat(new Color(0.15f, 0.20f, 0.17f), 0.1f);

            BuildRoadMesh(LaneId.PrimaryGround, 2.35f, new Color(0.45f, 0.48f, 0.54f));
            BuildRoadMesh(LaneId.NorthFlank, 2.05f, new Color(0.40f, 0.44f, 0.50f));
            BuildFlowArrows(LaneId.PrimaryGround, new Color(0.98f, 0.75f, 0.15f), 14);
            BuildFlowArrows(LaneId.NorthFlank, new Color(0.22f, 0.74f, 0.97f), 8);
            BuildFlowArrows(LaneId.AerialCorridor, new Color(0.96f, 0.35f, 0.35f), 8);

            BuildCitadelGate(new Vector3(18.5f, 0f, 1.0f));
            BuildSpawnGate(new Vector3(-19.2f, 0f, -3.0f), 90f, new Color(0.75f, 0.15f, 0.15f));
            BuildSpawnGate(new Vector3(4.2f, 0f, -14.2f), 0f, new Color(0.10f, 0.65f, 0.95f));

            foreach (var padDef in BalanceDatabase.BuildPads)
            {
                CreateBuildPad(padDef);
            }
        }

        private void BuildRoadMesh(LaneId lane, float width, Color tint)
        {
            var pts = PathSystem.Instance.GetWaypoints(lane);
            var mat = MakeMat(tint, 0.18f);
            for (int i = 0; i < pts.Length - 1; i++)
            {
                Vector3 a = pts[i], b = pts[i + 1];
                float len = Vector3.Distance(a, b);
                var seg = GameObject.CreatePrimitive(PrimitiveType.Cube);
                seg.name = $"{lane}_Seg_{i}";
                seg.transform.position = (a + b) * 0.5f + Vector3.up * 0.04f;
                seg.transform.rotation = Quaternion.LookRotation(b - a);
                seg.transform.localScale = new Vector3(width, 0.08f, len + width * 0.4f);
                seg.GetComponent<Renderer>().material = mat;
                Destroy(seg.GetComponent<Collider>());
            }
        }

        private void BuildFlowArrows(LaneId lane, Color color, int count)
        {
            var list = new List<Transform>();
            var mat = MakeMat(color, 0.4f, 0f, color * 1.4f);
            for (int i = 0; i < count; i++)
            {
                var arrow = GameObject.CreatePrimitive(PrimitiveType.Cube);
                arrow.name = $"FlowArrow_{lane}_{i}";
                arrow.transform.localScale = new Vector3(0.32f, 0.14f, 0.72f);
                arrow.GetComponent<Renderer>().material = mat;
                Destroy(arrow.GetComponent<Collider>());
                list.Add(arrow.transform);
            }
            _flowArrows[lane] = list;
        }

        private void BuildCitadelGate(Vector3 pos)
        {
            var root = new GameObject("CitadelGate").transform;
            root.position = pos;
            var stone = MakeMat(new Color(0.50f, 0.54f, 0.60f), 0.2f);
            var gold = MakeMat(new Color(0.92f, 0.70f, 0.05f), 0.7f, 0.85f);
            var timber = MakeMat(new Color(0.36f, 0.22f, 0.12f), 0.15f);

            foreach (float zOff in new[] { -2.6f, 2.6f })
            {
                var tower = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                tower.transform.SetParent(root, false);
                tower.transform.localPosition = new Vector3(0f, 3.0f, zOff);
                tower.transform.localScale = new Vector3(2.4f, 3.0f, 2.4f);
                tower.GetComponent<Renderer>().material = stone;

                var spire = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                spire.transform.SetParent(root, false);
                spire.transform.localPosition = new Vector3(0f, 6.4f, zOff);
                spire.transform.localScale = new Vector3(0.9f, 1.4f, 0.9f);
                spire.GetComponent<Renderer>().material = gold;
            }

            var arch = GameObject.CreatePrimitive(PrimitiveType.Cube);
            arch.transform.SetParent(root, false);
            arch.transform.localPosition = new Vector3(0f, 4.2f, 0f);
            arch.transform.localScale = new Vector3(2.4f, 1.8f, 4.4f);
            arch.GetComponent<Renderer>().material = stone;

            var gate = GameObject.CreatePrimitive(PrimitiveType.Cube);
            gate.transform.SetParent(root, false);
            gate.transform.localPosition = new Vector3(-0.6f, 1.6f, 0f);
            gate.transform.localScale = new Vector3(0.5f, 3.2f, 2.6f);
            gate.GetComponent<Renderer>().material = timber;
        }

        private void BuildSpawnGate(Vector3 pos, float rotY, Color glow)
        {
            var root = new GameObject("EnemyGate").transform;
            root.position = pos;
            root.rotation = Quaternion.Euler(0f, rotY, 0f);
            var dark = MakeMat(new Color(0.16f, 0.18f, 0.22f), 0.35f, 0.4f);
            var rune = MakeMat(glow, 0.6f, 0f, glow * 1.6f);

            foreach (float x in new[] { -1.7f, 1.7f })
            {
                var pillar = GameObject.CreatePrimitive(PrimitiveType.Cube);
                pillar.transform.SetParent(root, false);
                pillar.transform.localPosition = new Vector3(x, 1.9f, 0f);
                pillar.transform.localScale = new Vector3(0.9f, 3.8f, 1.0f);
                pillar.GetComponent<Renderer>().material = dark;
            }
            var lintel = GameObject.CreatePrimitive(PrimitiveType.Cube);
            lintel.transform.SetParent(root, false);
            lintel.transform.localPosition = new Vector3(0f, 3.8f, 0f);
            lintel.transform.localScale = new Vector3(4.5f, 0.8f, 1.1f);
            lintel.GetComponent<Renderer>().material = rune;
        }

        private void CreateBuildPad(BuildPadDefinition def)
        {
            var root = new GameObject($"Pad_{def.PadId}");
            root.transform.position = def.Position;

            if (def.Category == PadCategory.ElevatedOverlook)
            {
                var crag = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
                crag.transform.SetParent(root.transform, false);
                crag.transform.localPosition = new Vector3(0f, -def.Position.y * 0.5f, 0f);
                crag.transform.localScale = new Vector3(3.4f, def.Position.y * 0.5f, 3.4f);
                crag.GetComponent<Renderer>().material = MakeMat(new Color(0.27f, 0.30f, 0.35f), 0.15f);
            }

            Color rimCol = def.Category == PadCategory.PrimeJunction ? new Color(0.96f, 0.62f, 0.04f)
                : def.Category == PadCategory.Chokepoint ? new Color(0.22f, 0.74f, 0.97f)
                : def.Category == PadCategory.ElevatedOverlook ? new Color(0.98f, 0.75f, 0.14f)
                : new Color(0.58f, 0.64f, 0.72f);

            var plinth = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            plinth.transform.SetParent(root.transform, false);
            plinth.transform.localPosition = new Vector3(0f, 0.12f, 0f);
            plinth.transform.localScale = new Vector3(2.4f, 0.12f, 2.4f);
            plinth.GetComponent<Renderer>().material = MakeMat(rimCol * 0.6f, 0.3f, 0.25f, rimCol * 0.25f);

            var view = plinth.AddComponent<BuildPadView>();
            view.Definition = def;
            view.RimRenderer = plinth.GetComponent<Renderer>();
            Pads[def.PadId] = view;
        }

        private void Update()
        {
            bool showPlanning = Core.GameManager.Instance.Phase == Core.GamePhase.Planning;
            var nextWave = BalanceDatabase.GetWave(Enemies.WaveManager.Instance != null ? Enemies.WaveManager.Instance.CurrentWave : 1);
            var activeLanes = new HashSet<LaneId>();
            foreach (var g in nextWave.Groups) activeLanes.Add(g.Lane);

            foreach (var kv in _flowArrows)
            {
                bool active = showPlanning && activeLanes.Contains(kv.Key);
                float totalLen = PathSystem.Instance.GetTotalLength(kv.Key);
                for (int i = 0; i < kv.Value.Count; i++)
                {
                    var tr = kv.Value[i];
                    tr.gameObject.SetActive(active);
                    if (!active) continue;
                    float phase = ((float)i / kv.Value.Count + Time.unscaledTime * 0.16f) % 1f;
                    tr.position = PathSystem.Instance.SamplePosition(kv.Key, phase * totalLen, out var fwd) + Vector3.up * 0.35f;
                    tr.rotation = Quaternion.LookRotation(fwd);
                }
            }
        }
    }
}`,
  },
];
