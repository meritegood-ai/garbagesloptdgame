import {
  ComboType,
  EnemyArchetype,
  TowerArchetype,
  Vec3Data,
} from './types';

export interface GameEventMap {
  enemy_spawned: { enemyId: number; archetype: EnemyArchetype; wave: number };
  enemy_killed: {
    enemyId: number;
    archetype: EnemyArchetype;
    bountyGold: number;
    byCombo: boolean;
    position: Vec3Data;
  };
  wave_started: { wave: number; earlyBonus: number };
  wave_cleared: { wave: number; clearBonus: number; dropsRunestone: boolean };
  gate_damaged: { damage: number; remainingLives: number; archetype: EnemyArchetype };
  tower_placed: { towerId: string; padId: string; archetype: TowerArchetype; cost: number };
  tower_upgraded: { towerId: string; tier: number; branch: string; cost: number };
  tower_sold: { towerId: string; padId: string; refund: number };
  combo_triggered: {
    combo: ComboType;
    enemyId: number;
    bonusDamage: number;
    position: Vec3Data;
  };
  crossfire_triggered: {
    towerAId: string;
    towerBId: string;
    bonusDamage: number;
    posA: Vec3Data;
    posB: Vec3Data;
  };
}

type Handler<T> = (payload: T) => void;

export class TypedEventBus {
  private listeners = new Map<keyof GameEventMap, Set<Handler<never>>>();

  on<K extends keyof GameEventMap>(event: K, handler: Handler<GameEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as Handler<never>);
    return () => {
      set?.delete(handler as Handler<never>);
    };
  }

  emit<K extends keyof GameEventMap>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.forEach((handler) => (handler as Handler<GameEventMap[K]>)(payload));
  }

  clear(): void {
    this.listeners.clear();
  }
}
