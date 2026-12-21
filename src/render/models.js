// Loads glTF models (.glb files in models/) for drawing. The loader is three.js's own, from vendor/addons;
// it finds three.js through the import map in index.html.

const at = (p) => new URL(`../../${p}`, import.meta.url).href;
const cache = new Map();

/**
 * The model models/<id>.glb as a three.js object. Each call gets its own copy, so two trucks can share a
 * model. Rejects with an Error that says what to do when the file is missing or cannot be read.
 */
export function loadModel(id) {
  if (!cache.has(id)) {
    cache.set(id, import('three/addons/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(at(`models/${id}.glb`)))
      .then((gltf) => gltf.scene)
      .catch((e) => { cache.delete(id); console.warn(e); throw new Error(`The model models/${id}.glb could not be loaded. Check that the file is there and is a glTF Binary (.glb) export.`); }));
  }
  return cache.get(id).then((scene) => scene.clone(true));
}
