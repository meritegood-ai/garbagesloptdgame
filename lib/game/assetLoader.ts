import * as THREE from 'three';

/**
 * Scaffolded asset loader for future drop-in `.glb`/`.gltf` models and PBR textures
 * under `public/assets/`. Currently operates in offline procedural mode without
 * blocking execution when external files are absent.
 */
export interface CachedPbrTextureSet {
  albedo?: THREE.Texture;
  normal?: THREE.Texture;
  roughness?: THREE.Texture;
  ao?: THREE.Texture;
}

class AssetLoaderCache {
  private readonly textureCache = new Map<string, THREE.Texture>();
  private readonly loader = new THREE.TextureLoader();

  public loadTexture(url: string, isAlbedo = false): THREE.Texture {
    const existing = this.textureCache.get(url);
    if (existing) return existing;

    const tex = this.loader.load(url);
    tex.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    this.textureCache.set(url, tex);
    return tex;
  }

  public disposeAll(): void {
    this.textureCache.forEach((tex) => tex.dispose());
    this.textureCache.clear();
  }
}

export const assetLoader = new AssetLoaderCache();
