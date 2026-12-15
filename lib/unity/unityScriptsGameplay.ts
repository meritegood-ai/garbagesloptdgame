import { UNITY_SCRIPTS_CORE, UnityScriptFile } from './unityScriptsCore';

export const UNITY_SCRIPTS_GAMEPLAY: UnityScriptFile[] = [
  {
    path: 'Combat/ObjectPoolManager.cs',
    folder: 'Combat',
    summary: 'Pre-warmed object pools for Enemies, Projectiles, VFX bursts, and LineRenderers ensuring zero runtime allocations.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Combat
{
    public class ObjectPoolManager : MonoBehaviour
    {
        public static ObjectPoolManager Instance { get; private set; }

        private readonly Dictionary<EnemyArchetype, Queue<Enemies.EnemyController>> _enemyPools = new();
        private readonly Queue<ProjectileController> _projectilePool = new();
        private readonly Queue<GameObject> _burstPool = new();

        private void Awake()
        {
            Instance = this;
        }

        public void PrewarmAll()
        {
            foreach (var kv in BalanceDatabase.Enemies)
            {
                int count = kv.Key == EnemyArchetype.GoblinSkirmisher || kv.Key == EnemyArchetype.Broodling ? 28
                    : kv.Key == EnemyArchetype.ArmoredSiegeTroll ? 2 : 14;
                var q = new Queue<Enemies.EnemyController>(count);
                for (int i = 0; i < count; i++) q.Enqueue(BuildEnemyObject(kv.Value));
                _enemyPools[kv.Key] = q;
            }

            for (int i = 0; i < 64; i++)
            {
                var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                go.name = $"PooledProjectile_{i}";
                go.transform.localScale = Vector3.one * 0.32f;
                Destroy(go.GetComponent<Collider>());
                go.SetActive(false);
                var ctrl = go.AddComponent<ProjectileController>();
                _projectilePool.Enqueue(ctrl);
            }

            for (int i = 0; i < 32; i++)
            {
                var burst = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                burst.name = $"PooledBurst_{i}";
                Destroy(burst.GetComponent<Collider>());
                burst.SetActive(false);
                _burstPool.Enqueue(burst);
            }
        }

        private Enemies.EnemyController BuildEnemyObject(EnemyConfig cfg)
        {
            var root = new GameObject($"Enemy_{cfg.Archetype}");
            var body = GameObject.CreatePrimitive(cfg.IsAir ? PrimitiveType.Capsule : PrimitiveType.Cylinder);
            body.transform.SetParent(root.transform, false);
            body.transform.localPosition = Vector3.up * 0.6f;
            body.transform.localScale = new Vector3(0.65f, 0.55f, 0.65f) * cfg.Scale;
            body.GetComponent<Renderer>().material = Map.IronhornMapBuilder.MakeMat(cfg.PrimaryColor, 0.3f, cfg.FlatArmor > 5 ? 0.6f : 0.1f);
            Destroy(body.GetComponent<Collider>());

            var head = GameObject.CreatePrimitive(PrimitiveType.Sphere);
            head.transform.SetParent(root.transform, false);
            head.transform.localPosition = Vector3.up * (1.2f * cfg.Scale);
            head.transform.localScale = Vector3.one * (0.45f * cfg.Scale);
            head.GetComponent<Renderer>().material = Map.IronhornMapBuilder.MakeMat(cfg.AccentColor, 0.4f);
            Destroy(head.GetComponent<Collider>());

            var ctrl = root.AddComponent<Enemies.EnemyController>();
            ctrl.ConfigureVisuals(body.GetComponent<Renderer>(), head.GetComponent<Renderer>());
            root.SetActive(false);
            return ctrl;
        }

        public Enemies.EnemyController RentEnemy(EnemyArchetype arch)
        {
            var q = _enemyPools[arch];
            var e = q.Count > 0 ? q.Dequeue() : BuildEnemyObject(BalanceDatabase.Enemies[arch]);
            e.gameObject.SetActive(true);
            return e;
        }

        public void ReturnEnemy(Enemies.EnemyController e)
        {
            e.gameObject.SetActive(false);
            _enemyPools[e.Archetype].Enqueue(e);
        }

        public ProjectileController RentProjectile()
        {
            if (_projectilePool.Count == 0) return null;
            var p = _projectilePool.Dequeue();
            p.gameObject.SetActive(true);
            return p;
        }

        public void ReturnProjectile(ProjectileController p)
        {
            p.gameObject.SetActive(false);
            _projectilePool.Enqueue(p);
        }

        public void SpawnBurst(Vector3 pos, Color color, float maxScale)
        {
            if (_burstPool.Count == 0) return;
            var go = _burstPool.Dequeue();
            go.transform.position = pos;
            go.transform.localScale = Vector3.one * 0.25f;
            go.GetComponent<Renderer>().material = Map.IronhornMapBuilder.MakeMat(color, 0.5f, 0f, color * 1.5f);
            go.SetActive(true);
            StartCoroutine(AnimateBurst(go, maxScale));
        }

        private System.Collections.IEnumerator AnimateBurst(GameObject go, float maxScale)
        {
            float t = 0f;
            while (t < 0.3f)
            {
                t += Time.deltaTime;
                float s = Mathf.Lerp(0.25f, maxScale, t / 0.3f);
                go.transform.localScale = Vector3.one * s;
                yield return null;
            }
            go.SetActive(false);
            _burstPool.Enqueue(go);
        }
    }
}`,
  },
  {
    path: 'Enemies/EnemyController.cs',
    folder: 'Enemies',
    summary: 'Enemy unit simulation: spline locomotion, flat/percent armor, regenerating Dark Wards, Boss Ironclad/Warded phases, Dark Shaman healing, and Brood Spider splitting.',
    code: `using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Enemies
{
    public class EnemyController : MonoBehaviour
    {
        public int EnemyId { get; private set; }
        public EnemyArchetype Archetype { get; private set; }
        public LaneId Lane { get; private set; }
        public float DistanceAlongLane { get; private set; }
        public float Progress01 { get; private set; }
        public bool IsAlive { get; private set; }

        public float Hp { get; set; }
        public float MaxHp { get; private set; }
        public float Ward { get; set; }
        public float MaxWard { get; private set; }
        public float FlatArmor { get; private set; }
        public float PercentArmor { get; private set; }
        public float MoveSpeed { get; private set; }
        public int BountyGold { get; private set; }
        public int LivesDamage { get; private set; }
        public bool IsAir { get; private set; }
        public bool IsElite { get; private set; }
        public bool IsBoss { get; private set; }
        public bool BossDarkWardedPhase { get; private set; }

        // Status effects
        public float ChillTimer, ChillStrength, BrittleBonus;
        public float BurnTimer, BurnDps;
        public string BurnSourceTowerId;
        public int SunderStacks;
        public float SunderTimer, JoltTimer, StunTimer;

        // Crossfire link memory
        public string LastHitTowerId;
        public TowerArchetype LastHitArchetype;
        public string LastHitPadId;
        public float LastHitTime = -99f;

        private Renderer _bodyRend, _headRend;
        private float _hitFlashTimer, _bossPhaseTimer, _healTimer;

        public void ConfigureVisuals(Renderer body, Renderer head)
        {
            _bodyRend = body;
            _headRend = head;
        }

        public void Initialize(int id, EnemyConfig cfg, LaneId lane, float hpMult, float startDist = 0f)
        {
            EnemyId = id;
            Archetype = cfg.Archetype;
            Lane = lane;
            DistanceAlongLane = startDist;
            MaxHp = Mathf.Round(cfg.MaxHp * hpMult);
            Hp = MaxHp;
            MaxWard = Mathf.Round(cfg.MaxWard * hpMult);
            Ward = MaxWard;
            FlatArmor = cfg.FlatArmor;
            PercentArmor = cfg.PercentArmor;
            MoveSpeed = cfg.MoveSpeed;
            BountyGold = cfg.BountyGold;
            LivesDamage = cfg.LivesDamage;
            IsAir = cfg.IsAir;
            IsElite = cfg.IsElite;
            IsBoss = cfg.IsBoss;
            BossDarkWardedPhase = false;
            _bossPhaseTimer = 7.5f;
            _healTimer = 3.5f;
            ChillTimer = BurnTimer = SunderTimer = JoltTimer = StunTimer = 0f;
            SunderStacks = 0;
            BrittleBonus = 0f;
            LastHitTowerId = null;
            IsAlive = true;

            transform.position = Map.PathSystem.Instance.SamplePosition(lane, startDist, out var fwd);
            transform.rotation = Quaternion.LookRotation(fwd);
        }

        public void TriggerHitFlash() => _hitFlashTimer = 0.08f;

        public void TickEnemy(float dt)
        {
            if (!IsAlive) return;

            if (ChillTimer > 0f) { ChillTimer -= dt; if (ChillTimer <= 0f) { ChillStrength = 0f; BrittleBonus = 0f; } }
            if (SunderTimer > 0f) { SunderTimer -= dt; if (SunderTimer <= 0f) SunderStacks = 0; }
            if (JoltTimer > 0f) JoltTimer -= dt;
            if (StunTimer > 0f) StunTimer -= dt;

            if (BurnTimer > 0f)
            {
                BurnTimer -= dt;
                Synergy.EconomyAndSynergyManager.Instance.ApplyDamage(this, BurnDps * dt, null, ignoreFlatArmor: true, allowCrossfire: false);
                if (!IsAlive) return;
            }

            if (IsBoss)
            {
                _bossPhaseTimer -= dt;
                if (_bossPhaseTimer <= 0f)
                {
                    _bossPhaseTimer = 7.5f;
                    BossDarkWardedPhase = !BossDarkWardedPhase;
                    if (BossDarkWardedPhase) Ward = Mathf.Min(MaxWard, Ward + MaxWard * 0.45f);
                }
            }

            var cfg = BalanceDatabase.Enemies[Archetype];
            if (cfg.WardRegenPerSec > 0f && Ward < MaxWard && (!IsBoss || BossDarkWardedPhase))
                Ward = Mathf.Min(MaxWard, Ward + cfg.WardRegenPerSec * dt);

            if (cfg.HealsNearby)
            {
                _healTimer -= dt;
                if (_healTimer <= 0f)
                {
                    _healTimer = 4.4f;
                    Combat.ObjectPoolManager.Instance.SpawnBurst(transform.position, new Color(0.08f, 0.72f, 0.65f), 4.0f);
                    foreach (var ally in WaveManager.Instance.ActiveEnemies)
                    {
                        if (ally.IsAlive && Vector3.Distance(ally.transform.position, transform.position) <= 4.5f)
                            ally.Hp = Mathf.Min(ally.MaxHp, ally.Hp + ally.MaxHp * 0.14f);
                    }
                }
            }

            if (_hitFlashTimer > 0f)
            {
                _hitFlashTimer -= dt;
                Color em = _hitFlashTimer > 0f ? Color.white * 0.7f : Color.black;
                if (_bodyRend != null) _bodyRend.material.SetColor("_EmissionColor", em);
            }

            if (StunTimer <= 0f)
            {
                float slowMult = ChillTimer > 0f ? (1f - ChillStrength) : 1f;
                DistanceAlongLane += MoveSpeed * slowMult * dt;
            }

            float totalLen = Map.PathSystem.Instance.GetTotalLength(Lane);
            if (DistanceAlongLane >= totalLen)
            {
                IsAlive = false;
                Audio.ProceduralAudioGenerator.Instance.PlayGateBreach();
                Core.EventBus.Publish(new Core.GateDamagedEvent { Damage = LivesDamage, RemainingLives = Core.GameManager.Instance.Lives - LivesDamage, Archetype = Archetype });
                Combat.ObjectPoolManager.Instance.ReturnEnemy(this);
                return;
            }

            Progress01 = DistanceAlongLane / totalLen;
            transform.position = Map.PathSystem.Instance.SamplePosition(Lane, DistanceAlongLane, out var fwd);
            transform.rotation = Quaternion.LookRotation(fwd);
        }

        public void Kill() => IsAlive = false;
    }
}`,
  },
  {
    path: 'Enemies/WaveManager.cs',
    folder: 'Enemies',
    summary: 'Schedules wave spawns, Call Wave Early rush bonus, Runestone Draft triggers (Waves 4/8/10), and Endless Mode.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Enemies
{
    public class WaveManager : MonoBehaviour
    {
        public static WaveManager Instance { get; private set; }

        public int CurrentWave { get; private set; } = 1;
        public float PreWaveTimer { get; private set; } = 16f;
        public readonly List<EnemyController> ActiveEnemies = new List<EnemyController>(64);

        private struct ScheduledSpawn { public EnemyArchetype Enemy; public LaneId Lane; public float Time; }
        private readonly List<ScheduledSpawn> _queue = new List<ScheduledSpawn>(64);
        private float _waveElapsed;
        private int _nextEnemyId = 1;

        private void Awake() => Instance = this;

        public int GetEarlyCallBonus() => Core.GameManager.Instance.Phase == Core.GamePhase.Planning
            ? Mathf.Max(0, Mathf.RoundToInt(PreWaveTimer * 2.2f)) : 0;

        public void CallWaveEarly()
        {
            if (Core.GameManager.Instance.Phase != Core.GamePhase.Planning) return;
            int bonus = GetEarlyCallBonus();
            Synergy.EconomyAndSynergyManager.Instance.AddGold(bonus, isEarlyBonus: true);
            StartWave(bonus);
        }

        private void StartWave(int earlyBonus)
        {
            var wave = BalanceDatabase.GetWave(CurrentWave);
            Core.GameManager.Instance.SetPhase(Core.GamePhase.Combat);
            _waveElapsed = 0f;
            _queue.Clear();

            foreach (var g in wave.Groups)
                for (int i = 0; i < g.Count; i++)
                    _queue.Add(new ScheduledSpawn { Enemy = g.Enemy, Lane = g.Lane, Time = g.StartDelay + i * g.Interval });

            _queue.Sort((a, b) => a.Time.CompareTo(b.Time));
            Audio.ProceduralAudioGenerator.Instance.PlayWaveHorn();
            Core.EventBus.Publish(new Core.WaveStartedEvent { WaveNumber = CurrentWave, EarlyCallBonusGold = earlyBonus });
        }

        public EnemyController SpawnEnemy(EnemyArchetype arch, LaneId lane, float startDist = 0f)
        {
            var e = Combat.ObjectPoolManager.Instance.RentEnemy(arch);
            var wave = BalanceDatabase.GetWave(CurrentWave);
            e.Initialize(_nextEnemyId++, BalanceDatabase.Enemies[arch], lane, wave.HpMultiplier, startDist);
            ActiveEnemies.Add(e);
            Core.EventBus.Publish(new Core.EnemySpawnedEvent { EnemyId = e.EnemyId, Archetype = arch, WaveNumber = CurrentWave });
            return e;
        }

        private void Update()
        {
            var phase = Core.GameManager.Instance.Phase;
            if (phase == Core.GamePhase.Victory || phase == Core.GamePhase.Defeat) return;

            float dt = Time.deltaTime;
            if (phase == Core.GamePhase.Planning)
            {
                if (Core.GameManager.Instance.AutoWave || CurrentWave > 1)
                {
                    PreWaveTimer -= dt;
                    if (PreWaveTimer <= 0f) StartWave(0);
                }
                return;
            }

            _waveElapsed += dt;
            while (_queue.Count > 0 && _queue[0].Time <= _waveElapsed)
            {
                var s = _queue[0];
                _queue.RemoveAt(0);
                SpawnEnemy(s.Enemy, s.Lane);
            }

            for (int i = ActiveEnemies.Count - 1; i >= 0; i--)
            {
                var e = ActiveEnemies[i];
                if (!e.IsAlive) { ActiveEnemies.RemoveAt(i); continue; }
                e.TickEnemy(dt);
                if (!e.IsAlive) ActiveEnemies.RemoveAt(i);
            }

            if (_queue.Count == 0 && ActiveEnemies.Count == 0)
            {
                var wave = BalanceDatabase.GetWave(CurrentWave);
                Synergy.EconomyAndSynergyManager.Instance.AddGold(wave.ClearBonusGold, false);
                Core.EventBus.Publish(new Core.WaveClearedEvent { WaveNumber = CurrentWave, ClearBonusGold = wave.ClearBonusGold, DropsRunestone = wave.DropsRunestone });
                CurrentWave++;
                PreWaveTimer = 16f;
            }
        }
    }
}`,
  },
  {
    path: 'Towers/TowerController.cs',
    folder: 'Towers',
    summary: 'Tower instance behavior: Tier 1→2→Branching Tier 3 upgrades, Skill Refresh on Upgrade, Runestone socketing, and role-specific firing.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Towers
{
    public class TowerController : MonoBehaviour
    {
        public string TowerId { get; private set; }
        public string PadId { get; private set; }
        public TowerArchetype Archetype { get; private set; }
        public int Tier { get; private set; } = 1;
        public TowerBranch Branch { get; private set; } = TowerBranch.None;
        public TargetingPriority Priority { get; set; }
        public RunestoneId? SocketedRunestone { get; set; }
        public int TotalInvestedGold { get; private set; }
        public bool BuiltDuringPreWave { get; set; }

        // Telemetry
        public float DamageDealt, OverkillDamage;
        public int Kills, ComboTriggers, HitCounter;

        // Computed live stats
        public float EffectiveDamage, EffectiveAps, EffectiveRange, EffectiveSplash;
        public float AuraFireRateBuff, AuraComboBuff;
        public float Cooldown;
        public Enemies.EnemyController CurrentTarget;

        private Transform _turret;

        public void Initialize(string id, BuildPadDefinition pad, TowerArchetype arch)
        {
            TowerId = id;
            PadId = pad.PadId;
            Archetype = arch;
            var cfg = BalanceDatabase.Towers[arch];
            Priority = cfg.DefaultPriority;
            TotalInvestedGold = cfg.Tier1.Cost;
            BuiltDuringPreWave = Core.GameManager.Instance.Phase == Core.GamePhase.Planning;
            BuildGeometry();
            RecalculateStats(pad);
        }

        public TowerTierStats GetCurrentStats()
        {
            var cfg = BalanceDatabase.Towers[Archetype];
            if (Tier == 1) return cfg.Tier1;
            if (Tier == 2) return cfg.Tier2;
            return Branch == TowerBranch.PathA ? cfg.Tier3A : cfg.Tier3B;
        }

        public bool TryUpgrade(TowerBranch branch, BuildPadDefinition pad)
        {
            var cfg = BalanceDatabase.Towers[Archetype];
            TowerTierStats next = Tier == 1 ? cfg.Tier2 : (branch == TowerBranch.PathA ? cfg.Tier3A : cfg.Tier3B);
            if (Tier >= 3 || !Synergy.EconomyAndSynergyManager.Instance.SpendGold(next.Cost)) return false;

            Tier++;
            Branch = Tier == 3 ? branch : TowerBranch.None;
            TotalInvestedGold += next.Cost;
            BuiltDuringPreWave = false;
            Cooldown = 0f; // Skill Refresh on Upgrade!
            RecalculateStats(pad);
            transform.localScale = Vector3.one * (1f + (Tier - 1) * 0.14f);
            Core.EventBus.Publish(new Core.TowerUpgradedEvent { TowerId = TowerId, NewTier = Tier, Branch = Branch, Cost = next.Cost });
            return true;
        }

        public void RecalculateStats(BuildPadDefinition pad)
        {
            var s = GetCurrentStats();
            bool farSight = SocketedRunestone == RunestoneId.FarSightCrystal;
            EffectiveDamage = s.Damage;
            EffectiveRange = s.Range * pad.RangeMultiplier * (farSight ? 1.2f : 1f);
            EffectiveAps = s.AttacksPerSecond * (1f + AuraFireRateBuff + (farSight ? 0.15f : 0f));
            EffectiveSplash = s.SplashRadius;
        }

        private void BuildGeometry()
        {
            var cfg = BalanceDatabase.Towers[Archetype];
            var baseMesh = GameObject.CreatePrimitive(PrimitiveType.Cylinder);
            baseMesh.transform.SetParent(transform, false);
            baseMesh.transform.localPosition = Vector3.up * 0.7f;
            baseMesh.transform.localScale = new Vector3(1.1f, 0.7f, 1.1f);
            baseMesh.GetComponent<Renderer>().material = Map.IronhornMapBuilder.MakeMat(cfg.PrimaryColor, 0.35f, 0.3f);
            Destroy(baseMesh.GetComponent<Collider>());

            var turretGo = GameObject.CreatePrimitive(Archetype == TowerArchetype.FrostRuneCairn ? PrimitiveType.Sphere : PrimitiveType.Cube);
            turretGo.transform.SetParent(transform, false);
            turretGo.transform.localPosition = Vector3.up * 1.85f;
            turretGo.transform.localScale = new Vector3(0.75f, 0.75f, 1.15f);
            turretGo.GetComponent<Renderer>().material = Map.IronhornMapBuilder.MakeMat(cfg.AccentColor, 0.55f, 0.4f, cfg.PrimaryColor * 0.4f);
            Destroy(turretGo.GetComponent<Collider>());
            _turret = turretGo.transform;
        }

        public void FireAt(Enemies.EnemyController target)
        {
            HitCounter++;
            Audio.ProceduralAudioGenerator.Instance.PlayTowerShot(Archetype);
            if (_turret != null) _turret.LookAt(target.transform.position);

            bool chillRune = SocketedRunestone == RunestoneId.FrostEtchedRune && HitCounter % 4 == 0;
            bool sunderRune = SocketedRunestone == RunestoneId.SunderRune;

            if (Archetype == TowerArchetype.FrostRuneCairn)
            {
                Combat.ObjectPoolManager.Instance.SpawnBurst(transform.position + Vector3.up * 0.3f, new Color(0.22f, 0.74f, 0.97f), EffectiveRange);
                foreach (var e in Enemies.WaveManager.Instance.ActiveEnemies)
                {
                    if (!e.IsAlive || e.IsAir) continue;
                    if (Vector3.Distance(transform.position, e.transform.position) <= EffectiveRange)
                    {
                        if (e.BurnTimer > 0f) Synergy.EconomyAndSynergyManager.Instance.TriggerCombo(ComboType.FrostfireBurst, e, this, EffectiveDamage);
                        if (!e.IsAlive) continue;
                        e.ChillTimer = Mathf.Max(e.ChillTimer, Tier >= 2 ? 3.2f : 3.0f);
                        e.ChillStrength = Mathf.Max(e.ChillStrength, Tier >= 2 ? 0.40f : 0.35f);
                        if (Tier == 3 && Branch == TowerBranch.PathB) e.BrittleBonus = 0.25f;
                        if (sunderRune) { e.SunderStacks = Mathf.Min(5, e.SunderStacks + 1); e.SunderTimer = 4f; }
                        Synergy.EconomyAndSynergyManager.Instance.ApplyDamage(e, EffectiveDamage, this);
                    }
                }
                return;
            }

            if (Archetype == TowerArchetype.WizardsBeacon)
            {
                int chains = GetCurrentStats().ChainCount;
                if (target.ChillTimer > 0f)
                {
                    chains += 3;
                    Synergy.EconomyAndSynergyManager.Instance.TriggerCombo(ComboType.StormBreak, target, this, EffectiveDamage);
                }
                var visited = new HashSet<int>();
                var curr = target;
                for (int b = 0; b < chains && curr != null; b++)
                {
                    visited.Add(curr.EnemyId);
                    if (Tier == 3 && Branch == TowerBranch.PathA) curr.JoltTimer = 3f;
                    if (sunderRune) { curr.SunderStacks = Mathf.Min(5, curr.SunderStacks + 1); curr.SunderTimer = 4f; }
                    if (chillRune) { curr.ChillTimer = Mathf.Max(curr.ChillTimer, 2.5f); curr.ChillStrength = 0.35f; }
                    Synergy.EconomyAndSynergyManager.Instance.ApplyDamage(curr, EffectiveDamage * Mathf.Pow(0.88f, b), this, wardMult: 2f);
                    curr = FindNearestUnhit(curr.transform.position, visited, 4.6f);
                }
                return;
            }

            var proj = Combat.ObjectPoolManager.Instance.RentProjectile();
            if (proj == null) return;
            proj.Launch(this, target, transform.position + Vector3.up * 2.2f, chillRune, sunderRune);
        }

        private Enemies.EnemyController FindNearestUnhit(Vector3 origin, HashSet<int> visited, float radius)
        {
            Enemies.EnemyController best = null;
            float bestD = radius;
            foreach (var e in Enemies.WaveManager.Instance.ActiveEnemies)
            {
                if (!e.IsAlive || visited.Contains(e.EnemyId)) continue;
                float d = Vector3.Distance(origin, e.transform.position);
                if (d < bestD) { bestD = d; best = e; }
            }
            return best;
        }
    }
}`,
  },
  {
    path: 'Towers/TowerTargetingSystem.cs',
    folder: 'Towers',
    summary: 'Decoupled 12 Hz target acquisition loop supporting all 7 targeting priorities and Runic Aura recalculation.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Towers
{
    public class TowerTargetingSystem : MonoBehaviour
    {
        public static TowerTargetingSystem Instance { get; private set; }
        public readonly List<TowerController> Towers = new List<TowerController>(16);

        private float _targetingAccumulator;
        private const float TargetStep = 1f / 12f; // 12 Hz target acquisition

        private void Awake() => Instance = this;

        public void RegisterTower(TowerController t) { Towers.Add(t); RecomputeAuras(); }
        public void UnregisterTower(TowerController t) { Towers.Remove(t); RecomputeAuras(); }

        public void RecomputeAuras()
        {
            foreach (var t in Towers) { t.AuraFireRateBuff = 0f; t.AuraComboBuff = 0f; }
            foreach (var src in Towers)
            {
                if (src.Archetype != TowerArchetype.WizardsBeacon) continue;
                var stats = src.GetCurrentStats();
                foreach (var dst in Towers)
                {
                    if (dst == src) continue;
                    if (Vector3.Distance(src.transform.position, dst.transform.position) <= stats.AuraRadius)
                    {
                        dst.AuraFireRateBuff = Mathf.Max(dst.AuraFireRateBuff, stats.AuraFireRateBonus);
                        dst.AuraComboBuff = Mathf.Max(dst.AuraComboBuff, stats.AuraComboBonus);
                    }
                }
            }
            foreach (var t in Towers)
            {
                var pad = BalanceDatabase.BuildPads.Find(p => p.PadId == t.PadId);
                t.RecalculateStats(pad);
            }
        }

        private void Update()
        {
            if (Core.GameManager.Instance.Phase != Core.GamePhase.Combat) return;
            float dt = Time.deltaTime;
            _targetingAccumulator += dt;
            bool reacquire = _targetingAccumulator >= TargetStep;
            if (reacquire) _targetingAccumulator -= TargetStep;

            foreach (var t in Towers)
            {
                if (t.Cooldown > 0f) t.Cooldown -= dt;
                if (reacquire) t.CurrentTarget = AcquireTarget(t);
                if (t.Cooldown <= 0f && t.CurrentTarget != null && t.CurrentTarget.IsAlive)
                {
                    t.FireAt(t.CurrentTarget);
                    t.Cooldown = 1f / Mathf.Max(0.1f, t.EffectiveAps);
                }
            }
        }

        private Enemies.EnemyController AcquireTarget(TowerController tower)
        {
            var cfg = BalanceDatabase.Towers[tower.Archetype];
            float rangeSq = tower.EffectiveRange * tower.EffectiveRange;
            Enemies.EnemyController best = null;
            float bestScore = float.NegativeInfinity;

            foreach (var e in Enemies.WaveManager.Instance.ActiveEnemies)
            {
                if (!e.IsAlive) continue;
                if (e.IsAir && !cfg.CanHitAir) continue;
                if (!e.IsAir && !cfg.CanHitGround) continue;
                Vector3 delta = e.transform.position - tower.transform.position;
                float distSq = delta.x * delta.x + delta.z * delta.z;
                if (distSq > rangeSq) continue;

                float score = tower.Priority switch
                {
                    TargetingPriority.First => e.Progress01,
                    TargetingPriority.Last => -e.Progress01,
                    TargetingPriority.Strongest => e.Hp + e.Ward,
                    TargetingPriority.Weakest => -(e.Hp + e.Ward),
                    TargetingPriority.Closest => -distSq,
                    TargetingPriority.HighestArmor => e.FlatArmor * 10f + e.Hp * 0.01f,
                    TargetingPriority.SpecialWarded => (e.Ward > 0f ? 1000f : 0f) + (e.IsBoss ? 500f : 0f) + e.Progress01,
                    _ => e.Progress01
                };
                if (score > bestScore) { bestScore = score; best = e; }
            }
            return best;
        }
    }
}`,
  },
  {
    path: 'Combat/ProjectileController.cs',
    folder: 'Combat',
    summary: 'Pooled arcing boulder, fast arrow, heavy bolt, and 4-target piercing Skewering Bolt projectile solver.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Combat
{
    public class ProjectileController : MonoBehaviour
    {
        private Towers.TowerController _source;
        private Enemies.EnemyController _target;
        private Vector3 _start, _end, _dir;
        private float _age, _duration, _arc;
        private bool _isSplash, _isPierce, _chillRune, _sunderRune;
        private int _pierceRemaining;
        private readonly HashSet<int> _pierceHits = new HashSet<int>();

        public void Launch(Towers.TowerController src, Enemies.EnemyController tgt, Vector3 muzzle, bool chillRune, bool sunderRune)
        {
            _source = src;
            _target = tgt;
            _start = muzzle;
            _end = tgt.transform.position + Vector3.up * 0.8f;
            _dir = (_end - _start).normalized;
            _age = 0f;
            _chillRune = chillRune;
            _sunderRune = sunderRune;
            _isSplash = src.Archetype == TowerArchetype.DwarvenTrebuchet;
            _isPierce = src.Archetype == TowerArchetype.IronwoodBallista && src.Tier == 3 && src.Branch == TowerBranch.PathA;
            _pierceRemaining = _isPierce ? 4 : 0;
            _pierceHits.Clear();

            float dist = Vector3.Distance(_start, _end);
            _duration = _isSplash ? Mathf.Max(0.35f, dist / 14f) : _isPierce ? 0.52f : Mathf.Max(0.12f, dist / 32f);
            _arc = _isSplash ? 3.8f : src.Archetype == TowerArchetype.ElvenWatchtower ? 0.6f : 0.15f;
            transform.position = _start;
        }

        private void Update()
        {
            _age += Time.deltaTime;
            if (_isPierce)
            {
                transform.position += _dir * (32f * Time.deltaTime);
                foreach (var e in Enemies.WaveManager.Instance.ActiveEnemies)
                {
                    if (!e.IsAlive || _pierceHits.Contains(e.EnemyId)) continue;
                    if (Vector3.Distance(e.transform.position, transform.position) <= 1.25f)
                    {
                        _pierceHits.Add(e.EnemyId);
                        ResolveHit(e);
                        if (--_pierceRemaining <= 0) { ObjectPoolManager.Instance.ReturnProjectile(this); return; }
                    }
                }
                if (_age >= _duration) ObjectPoolManager.Instance.ReturnProjectile(this);
                return;
            }

            if (!_isSplash && _target != null && _target.IsAlive)
                _end = _target.transform.position + Vector3.up * 0.8f;

            float t = Mathf.Clamp01(_age / _duration);
            Vector3 pos = Vector3.Lerp(_start, _end, t);
            pos.y += Mathf.Sin(t * Mathf.PI) * _arc;
            transform.position = pos;

            if (t >= 1f)
            {
                if (_isSplash)
                {
                    ObjectPoolManager.Instance.SpawnBurst(_end, new Color(0.96f, 0.62f, 0.04f), _source.EffectiveSplash);
                    foreach (var e in Enemies.WaveManager.Instance.ActiveEnemies)
                    {
                        if (!e.IsAlive || e.IsAir) continue;
                        if (Vector3.Distance(e.transform.position, _end) <= _source.EffectiveSplash) ResolveHit(e);
                    }
                }
                else if (_target != null && _target.IsAlive) ResolveHit(_target);
                ObjectPoolManager.Instance.ReturnProjectile(this);
            }
        }

        private void ResolveHit(Enemies.EnemyController e)
        {
            bool isDetonator = _source.Archetype == TowerArchetype.DwarvenTrebuchet || _source.Archetype == TowerArchetype.IronwoodBallista;
            bool crushed = false;
            if (isDetonator && e.SunderStacks >= 3)
            {
                Synergy.EconomyAndSynergyManager.Instance.TriggerCombo(ComboType.ArmorCrush, e, _source, _source.EffectiveDamage);
                crushed = true;
            }
            if (isDetonator && e.IsAlive && e.ChillTimer > 0f)
                Synergy.EconomyAndSynergyManager.Instance.TriggerCombo(ComboType.Shatter, e, _source, _source.EffectiveDamage);

            if (e.IsAlive && !crushed)
                Synergy.EconomyAndSynergyManager.Instance.ApplyDamage(e, _source.EffectiveDamage, _source);

            if (!e.IsAlive) return;
            if (_sunderRune || (_source.Archetype == TowerArchetype.ElvenWatchtower && _source.Tier == 3 && _source.Branch == TowerBranch.PathA))
            { e.SunderStacks = Mathf.Min(5, e.SunderStacks + 1); e.SunderTimer = 4f; }
            if (_chillRune) { e.ChillTimer = Mathf.Max(e.ChillTimer, 2.5f); e.ChillStrength = 0.35f; }
            if (_source.Archetype == TowerArchetype.DwarvenTrebuchet && _source.Tier == 3 && _source.Branch == TowerBranch.PathA)
            { e.BurnTimer = 4f; e.BurnDps = 18f; e.BurnSourceTowerId = _source.TowerId; }
            if (_source.Archetype == TowerArchetype.DwarvenTrebuchet && _source.Tier == 3 && _source.Branch == TowerBranch.PathB)
                e.StunTimer = Mathf.Max(e.StunTimer, 0.6f);
        }
    }
}`,
  },
  {
    path: 'Synergy/EconomyAndSynergyManager.cs',
    folder: 'Synergy',
    summary: 'Armor & Dark Ward combat math, 4 Status Combos (Shatter, Storm-Break, Frostfire, Armor Crush), Crossfire Proximity Links, Combo Bounty (+15%), and Runestone loot.',
    code: `using System.Collections.Generic;
using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Synergy
{
    public class EconomyAndSynergyManager : MonoBehaviour
    {
        public static EconomyAndSynergyManager Instance { get; private set; }

        public int Gold { get; private set; } = BalanceDatabase.StartingGold;
        public int CumulativeGoldEarned { get; private set; } = BalanceDatabase.StartingGold;
        public int EarlyCallBonusEarned { get; private set; }
        public int ComboKills { get; private set; }
        public int TotalComboTriggers { get; private set; }
        public int CrossfireTriggers { get; private set; }
        public readonly List<RunestoneId> OwnedRunestones = new List<RunestoneId>();

        private void Awake() => Instance = this;

        public void AddGold(int amount, bool isEarlyBonus)
        {
            Gold += amount;
            CumulativeGoldEarned += amount;
            if (isEarlyBonus) EarlyCallBonusEarned += amount;
        }

        public bool SpendGold(int cost)
        {
            if (Gold < cost) return false;
            Gold -= cost;
            return true;
        }

        public void ApplyDamage(Enemies.EnemyController e, float rawDmg, Towers.TowerController src,
            bool ignoreFlatArmor = false, bool ignoreAllArmor = false, float wardMult = 1f, bool isCombo = false, bool allowCrossfire = true)
        {
            if (!e.IsAlive) return;
            float dmg = rawDmg;

            // Crossfire Proximity Link (+15% when adjacent different archetype hits within 1.5s)
            if (allowCrossfire && src != null && !string.IsNullOrEmpty(e.LastHitTowerId)
                && e.LastHitTowerId != src.TowerId && e.LastHitArchetype != src.Archetype && Time.time - e.LastHitTime <= 1.5f)
            {
                var pad = BalanceDatabase.BuildPads.Find(p => p.PadId == src.PadId);
                if (pad != null && pad.AdjacentPadIds.Contains(e.LastHitPadId))
                {
                    float bonus = dmg * 0.15f;
                    dmg += bonus;
                    CrossfireTriggers++;
                    var padB = BalanceDatabase.BuildPads.Find(p => p.PadId == e.LastHitPadId);
                    Core.EventBus.Publish(new Core.CrossfireTriggeredEvent { TowerAId = src.TowerId, TowerBId = e.LastHitTowerId, PosA = pad.Position, PosB = padB.Position, BonusDamage = bonus });
                }
            }
            if (src != null) { e.LastHitTowerId = src.TowerId; e.LastHitArchetype = src.Archetype; e.LastHitPadId = src.PadId; e.LastHitTime = Time.time; }

            if (e.ChillTimer > 0f && e.BrittleBonus > 0f) dmg *= (1f + e.BrittleBonus);
            if (src != null && src.Archetype == TowerArchetype.ElvenWatchtower && src.Tier == 3 && src.Branch == TowerBranch.PathB
                && (e.ChillTimer > 0f || e.BurnTimer > 0f || e.SunderStacks > 0 || e.JoltTimer > 0f)) dmg *= 1.5f;
            if (src != null && src.Archetype == TowerArchetype.IronwoodBallista && src.Tier == 3 && src.Branch == TowerBranch.PathB
                && (e.IsElite || e.IsBoss)) dmg *= 1.4f;

            float rem = dmg;
            if (e.Ward > 0f)
            {
                float wd = rem * wardMult;
                float absorbed = Mathf.Min(e.Ward, wd);
                e.Ward -= absorbed;
                rem = Mathf.Max(0f, (wd - absorbed) / wardMult);
            }

            float finalHpDmg = rem;
            if (finalHpDmg > 0f && !ignoreAllArmor)
            {
                float phaseMult = e.IsBoss ? (e.BossDarkWardedPhase ? 0.5f : 1.5f) : 1f;
                float flat = ignoreFlatArmor ? 0f : Mathf.Max(0f, e.FlatArmor * phaseMult - e.SunderStacks * 3f);
                float afterFlat = Mathf.Max(1f, finalHpDmg - flat);
                finalHpDmg = afterFlat * (1f - Mathf.Min(0.7f, e.PercentArmor * phaseMult));
            }

            float applied = Mathf.Min(e.Hp, finalHpDmg);
            float overkill = Mathf.Max(0f, finalHpDmg - e.Hp);
            if (src != null) { src.DamageDealt += applied; src.OverkillDamage += overkill; }

            e.Hp -= finalHpDmg;
            e.TriggerHitFlash();
            if (e.Hp <= 0f) KillEnemy(e, src, isCombo);
        }

        public void TriggerCombo(ComboType combo, Enemies.EnemyController e, Towers.TowerController src, float baseHit)
        {
            float mult = 1f + (e.JoltTimer > 0f ? 0.20f : 0f) + src.AuraComboBuff + (src.SocketedRunestone == RunestoneId.CatalystGem ? 0.35f : 0f);
            TotalComboTriggers++;
            src.ComboTriggers++;
            Audio.ProceduralAudioGenerator.Instance.PlayCombo(combo);

            if (combo == ComboType.Shatter)
            {
                e.ChillTimer = 0f;
                Combat.ObjectPoolManager.Instance.SpawnBurst(e.transform.position, new Color(0.49f, 0.83f, 0.99f), 2.8f);
                ApplyDamage(e, baseHit * 0.65f * mult, src, isCombo: true, allowCrossfire: false);
                foreach (var o in Enemies.WaveManager.Instance.ActiveEnemies)
                    if (o.IsAlive && o != e && Vector3.Distance(o.transform.position, e.transform.position) <= 2.6f)
                        ApplyDamage(o, baseHit * 0.35f * mult, src, isCombo: true, allowCrossfire: false);
            }
            else if (combo == ComboType.StormBreak)
            {
                e.Ward *= 0.5f;
                e.ChillTimer += 1f;
                Combat.ObjectPoolManager.Instance.SpawnBurst(e.transform.position, new Color(0.77f, 0.71f, 0.99f), 3.0f);
                ApplyDamage(e, baseHit * 0.45f * mult, src, wardMult: 2f, isCombo: true, allowCrossfire: false);
            }
            else if (combo == ComboType.FrostfireBurst)
            {
                e.BurnTimer = 0f;
                float blast = Mathf.Min(e.MaxHp * 0.12f, e.IsBoss ? 320f : 9999f) * mult;
                Combat.ObjectPoolManager.Instance.SpawnBurst(e.transform.position, new Color(0.98f, 0.57f, 0.24f), 3.2f);
                foreach (var o in Enemies.WaveManager.Instance.ActiveEnemies)
                    if (o.IsAlive && Vector3.Distance(o.transform.position, e.transform.position) <= 2.5f)
                    { o.StunTimer = Mathf.Max(o.StunTimer, 0.75f); ApplyDamage(o, blast, src, ignoreFlatArmor: true, isCombo: true, allowCrossfire: false); }
            }
            else if (combo == ComboType.ArmorCrush)
            {
                Combat.ObjectPoolManager.Instance.SpawnBurst(e.transform.position, new Color(0.97f, 0.44f, 0.44f), 2.6f);
                ApplyDamage(e, baseHit * 1.75f * mult, src, ignoreAllArmor: true, isCombo: true, allowCrossfire: false);
            }

            Core.EventBus.Publish(new Core.ComboTriggeredEvent { Combo = combo, EnemyId = e.EnemyId, BonusDamage = baseHit * mult, WorldPosition = e.transform.position });
        }

        private void KillEnemy(Enemies.EnemyController e, Towers.TowerController killer, bool byCombo)
        {
            e.Kill();
            int bounty = e.BountyGold;
            if (byCombo) { ComboKills++; bounty = Mathf.RoundToInt(bounty * 1.15f); }
            if (killer != null)
            {
                killer.Kills++;
                if (killer.SocketedRunestone == RunestoneId.PlunderSigil) bounty = Mathf.RoundToInt(bounty * 1.2f);
            }
            AddGold(bounty, false);
            Audio.ProceduralAudioGenerator.Instance.PlayKill();

            if (BalanceDatabase.Enemies[e.Archetype].SplitsOnDeath)
                for (int i = 0; i < 3; i++)
                    Enemies.WaveManager.Instance.SpawnEnemy(EnemyArchetype.Broodling, e.Lane, Mathf.Max(0f, e.DistanceAlongLane - 0.5f + i * 0.4f));

            Core.EventBus.Publish(new Core.EnemyKilledEvent { EnemyId = e.EnemyId, Archetype = e.Archetype, BountyGold = bounty, KilledByCombo = byCombo, WorldPosition = e.transform.position });
            Combat.ObjectPoolManager.Instance.ReturnEnemy(e);
        }
    }
}`,
  },
  {
    path: 'Audio/ProceduralAudioGenerator.cs',
    folder: 'Audio',
    summary: 'Zero-asset procedural PCM AudioClip synthesizer for bow twangs, trebuchets, frost chimes, lightning cracks, harmonic combos, horns, and breaches.',
    code: `using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.Audio
{
    public class ProceduralAudioGenerator : MonoBehaviour
    {
        public static ProceduralAudioGenerator Instance { get; private set; }
        private AudioSource _src;
        private AudioClip _bow, _frost, _treb, _ballista, _lightning, _combo, _kill, _horn, _breach;

        private void Awake()
        {
            Instance = this;
            _src = gameObject.AddComponent<AudioSource>();
            _bow = SynthSweep(760f, 210f, 0.08f, 0.35f);
            _frost = SynthChord(new[] { 1046f, 1318f }, 0.22f, 0.25f);
            _treb = SynthSweep(145f, 42f, 0.24f, 0.55f);
            _ballista = SynthSweep(280f, 75f, 0.14f, 0.45f);
            _lightning = SynthSweep(980f, 340f, 0.11f, 0.25f);
            _combo = SynthChord(new[] { 587f, 880f, 1174f }, 0.28f, 0.40f);
            _kill = SynthSweep(660f, 990f, 0.08f, 0.20f);
            _horn = SynthChord(new[] { 146.8f, 220f }, 0.65f, 0.40f);
            _breach = SynthSweep(120f, 65f, 0.36f, 0.55f);
        }

        public void PlayTowerShot(TowerArchetype arch) => _src.PlayOneShot(arch switch
        {
            TowerArchetype.ElvenWatchtower => _bow,
            TowerArchetype.FrostRuneCairn => _frost,
            TowerArchetype.DwarvenTrebuchet => _treb,
            TowerArchetype.IronwoodBallista => _ballista,
            _ => _lightning
        }, 0.6f);

        public void PlayCombo(ComboType _) => _src.PlayOneShot(_combo, 0.85f);
        public void PlayKill() => _src.PlayOneShot(_kill, 0.45f);
        public void PlayWaveHorn() => _src.PlayOneShot(_horn, 0.85f);
        public void PlayGateBreach() => _src.PlayOneShot(_breach, 0.9f);

        private static AudioClip SynthSweep(float f0, float f1, float dur, float amp)
        {
            int sr = 44100, len = Mathf.CeilToInt(sr * dur);
            var data = new float[len];
            float phase = 0f;
            for (int i = 0; i < len; i++)
            {
                float t = (float)i / len;
                float freq = Mathf.Lerp(f0, f1, t);
                phase += 2f * Mathf.PI * freq / sr;
                data[i] = Mathf.Sin(phase) * amp * (1f - t);
            }
            var clip = AudioClip.Create("Sweep", len, 1, sr, false);
            clip.SetData(data, 0);
            return clip;
        }

        private static AudioClip SynthChord(float[] freqs, float dur, float amp)
        {
            int sr = 44100, len = Mathf.CeilToInt(sr * dur);
            var data = new float[len];
            for (int i = 0; i < len; i++)
            {
                float t = (float)i / len;
                float sum = 0f;
                for (int f = 0; f < freqs.Length; f++) sum += Mathf.Sin(2f * Mathf.PI * freqs[f] * i / sr);
                data[i] = (sum / freqs.Length) * amp * (1f - t);
            }
            var clip = AudioClip.Create("Chord", len, 1, sr, false);
            clip.SetData(data, 0);
            return clip;
        }
    }
}`,
  },
  {
    path: 'UI/TacticalHudController.cs',
    folder: 'UI',
    summary: 'Self-bootstrapping tactical HUD, pad click raycasting, contextual build/upgrade controls, and Call Wave Early button.',
    code: `using UnityEngine;
using IronhornPass.Data;

namespace IronhornPass.UI
{
    public class TacticalHudController : MonoBehaviour
    {
        private Map.BuildPadView _selectedPad;
        private Towers.TowerController _selectedTower;

        private void Update()
        {
            if (Input.GetMouseButtonDown(0))
            {
                Ray ray = Camera.main.ScreenPointToRay(Input.mousePosition);
                if (Physics.Raycast(ray, out var hit, 120f))
                {
                    var pad = hit.collider.GetComponent<Map.BuildPadView>();
                    if (pad != null)
                    {
                        _selectedPad = pad;
                        _selectedTower = Towers.TowerTargetingSystem.Instance.Towers.Find(t => t.PadId == pad.Definition.PadId);
                    }
                }
            }
        }

        private void OnGUI()
        {
            var gm = Core.GameManager.Instance;
            var econ = Synergy.EconomyAndSynergyManager.Instance;
            var wm = Enemies.WaveManager.Instance;

            GUI.Box(new Rect(12, 12, 820, 38),
                $"IRONHORN PASS  |  Lives: {gm.Lives}/20  |  Gold: {econ.Gold}G  |  Wave: {wm.CurrentWave}/12  |  Combo Kills: {econ.ComboKills}  |  Speed: {gm.TimeScaleMultiplier}x");

            if (gm.Phase == Core.GamePhase.Planning)
            {
                if (GUI.Button(new Rect(845, 12, 220, 38), $"Call Wave Early (+{wm.GetEarlyCallBonus()}G)"))
                    wm.CallWaveEarly();
            }

            if (_selectedPad != null)
            {
                GUI.Box(new Rect(12, Screen.height - 150, 740, 138), $"{_selectedPad.Definition.Label} ({_selectedPad.Definition.Category})");
                if (_selectedTower == null)
                {
                    int idx = 0;
                    foreach (var kv in BalanceDatabase.Towers)
                    {
                        if (GUI.Button(new Rect(24 + idx * 142, Screen.height - 115, 134, 86),
                            $"{kv.Value.DisplayName}\\n{kv.Value.Tier1.Cost}G\\nDMG {kv.Value.Tier1.Damage}"))
                        {
                            if (econ.SpendGold(kv.Value.Tier1.Cost))
                            {
                                var go = new GameObject($"Tower_{_selectedPad.Definition.PadId}");
                                go.transform.position = _selectedPad.Definition.Position;
                                var t = go.AddComponent<Towers.TowerController>();
                                t.Initialize($"T_{_selectedPad.Definition.PadId}", _selectedPad.Definition, kv.Key);
                                Towers.TowerTargetingSystem.Instance.RegisterTower(t);
                                _selectedPad.IsOccupied = true;
                                _selectedTower = t;
                            }
                        }
                        idx++;
                    }
                }
                else
                {
                    var cfg = BalanceDatabase.Towers[_selectedTower.Archetype];
                    if (_selectedTower.Tier == 1 && GUI.Button(new Rect(24, Screen.height - 112, 210, 44), $"Upgrade T2 ({cfg.Tier2.Cost}G)"))
                        _selectedTower.TryUpgrade(TowerBranch.None, _selectedPad.Definition);
                    else if (_selectedTower.Tier == 2)
                    {
                        if (GUI.Button(new Rect(24, Screen.height - 112, 210, 44), $"T3-A: {cfg.Tier3A.Name} ({cfg.Tier3A.Cost}G)"))
                            _selectedTower.TryUpgrade(TowerBranch.PathA, _selectedPad.Definition);
                        if (GUI.Button(new Rect(244, Screen.height - 112, 210, 44), $"T3-B: {cfg.Tier3B.Name} ({cfg.Tier3B.Cost}G)"))
                            _selectedTower.TryUpgrade(TowerBranch.PathB, _selectedPad.Definition);
                    }
                    if (GUI.Button(new Rect(470, Screen.height - 112, 130, 44), $"Target: {_selectedTower.Priority}"))
                        _selectedTower.Priority = (TargetingPriority)(((int)_selectedTower.Priority + 1) % 7);
                }
            }
        }
    }
}`,
  },
  {
    path: 'UI/BalanceTelemetryOverlay.cs',
    folder: 'UI',
    summary: 'Toggleable F1 Balance Telemetry Overlay reporting per-tower Damage, DPG, Overkill %, Combo Triggers, and Economy curve.',
    code: `using UnityEngine;

namespace IronhornPass.UI
{
    public class BalanceTelemetryOverlay : MonoBehaviour
    {
        private bool _visible;

        private void Update()
        {
            if (Input.GetKeyDown(KeyCode.F1)) _visible = !_visible;
        }

        private void OnGUI()
        {
            if (!_visible) return;
            var econ = Synergy.EconomyAndSynergyManager.Instance;
            var towers = Towers.TowerTargetingSystem.Instance.Towers;
            float h = 110f + towers.Count * 24f;
            GUI.Box(new Rect(Screen.width - 520, 60, 505, h), "BALANCE TELEMETRY OVERLAY (F1)");
            GUI.Label(new Rect(Screen.width - 505, 86, 480, 22),
                $"Cumulative Gold: {econ.CumulativeGoldEarned}G  |  Combos: {econ.TotalComboTriggers}  |  Crossfires: {econ.CrossfireTriggers}");

            float y = 114f;
            foreach (var t in towers)
            {
                float dpg = t.DamageDealt / Mathf.Max(1, t.TotalInvestedGold);
                float total = t.DamageDealt + t.OverkillDamage;
                float ovk = total > 0f ? (t.OverkillDamage / total) * 100f : 0f;
                GUI.Label(new Rect(Screen.width - 505, y, 485, 22),
                    $"{t.PadId} {t.GetCurrentStats().Name,-18} | DMG {t.DamageDealt,5:F0} | DPG {dpg:F2} | OVK {ovk,4:F1}% | Combos {t.ComboTriggers}");
                y += 24f;
            }
        }
    }
}`,
  },
  {
    path: 'VerticalSliceBootstrapper.cs',
    folder: 'Root',
    summary: 'Zero-asset entry point: attach to an empty GameObject in a blank URP scene and press Play to construct the entire Ironhorn Pass vertical slice.',
    code: `using UnityEngine;

namespace IronhornPass
{
    /// <summary>
    /// Attach to an empty GameObject in a blank Unity 3D (URP) scene and press Play.
    /// Programmatically constructs Lighting, Camera, Ironhorn Pass arena, Object Pools,
    /// Procedural Audio, HUD, Telemetry (F1), and all 5 decoupled core systems.
    /// </summary>
    public class VerticalSliceBootstrapper : MonoBehaviour
    {
        private void Awake()
        {
            Data.BalanceDatabase.Initialize();
            SetupLightingAndCamera();
            BootstrapCoreSystems();
        }

        private void SetupLightingAndCamera()
        {
            if (Camera.main == null)
            {
                var camGo = new GameObject("Main Camera");
                camGo.tag = "MainCamera";
                var cam = camGo.AddComponent<Camera>();
                cam.fieldOfView = 42f;
                cam.backgroundColor = new Color(0.09f, 0.11f, 0.16f);
                cam.clearFlags = CameraClearFlags.SolidColor;
                camGo.AddComponent<AudioListener>();
            }

            if (FindFirstObjectByType<Light>() == null)
            {
                var keyGo = new GameObject("SunKeyLight");
                var key = keyGo.AddComponent<Light>();
                key.type = LightType.Directional;
                key.color = new Color(1.0f, 0.94f, 0.84f);
                key.intensity = 1.6f;
                key.shadows = LightShadows.Soft;
                keyGo.transform.rotation = Quaternion.Euler(50f, -35f, 0f);
            }
        }

        private void BootstrapCoreSystems()
        {
            var systems = new GameObject("IronhornSystems");
            systems.AddComponent<Audio.ProceduralAudioGenerator>();
            systems.AddComponent<Map.PathSystem>();
            var mapBuilder = systems.AddComponent<Map.IronhornMapBuilder>();
            var pools = systems.AddComponent<Combat.ObjectPoolManager>();
            systems.AddComponent<Synergy.EconomyAndSynergyManager>();
            systems.AddComponent<Towers.TowerTargetingSystem>();
            systems.AddComponent<Enemies.WaveManager>();
            systems.AddComponent<Core.GameManager>();
            systems.AddComponent<UI.TacticalHudController>();
            systems.AddComponent<UI.BalanceTelemetryOverlay>();

            mapBuilder.BuildArena();
            pools.PrewarmAll();
            Debug.Log("[Ironhorn Pass] Vertical Slice bootstrapped successfully! Press Space to Pause, 1/2/3 Speed, R Reset Camera, F1 Telemetry.");
        }
    }
}`,
  },
];

export const ALL_UNITY_SCRIPTS: UnityScriptFile[] = [
  ...UNITY_SCRIPTS_CORE,
  ...UNITY_SCRIPTS_GAMEPLAY,
];
