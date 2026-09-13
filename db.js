/* IndexedDB wrapper for the wardrobe.
 * Stores:
 *   items   - clothing items (metadata + photo/thumbnail blobs)
 *   outfits - named groups of item ids
 */
const DB_NAME = 'wardrobe';
const DB_VERSION = 1;

const DB = (() => {
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('items')) {
          const items = db.createObjectStore('items', { keyPath: 'id' });
          items.createIndex('category', 'category', { unique: false });
          items.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('outfits')) {
          const outfits = db.createObjectStore('outfits', { keyPath: 'id' });
          outfits.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function tx(store, mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let result;
      try {
        result = fn(s);
      } catch (err) {
        reject(err);
        return;
      }
      t.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function getAll(store) {
    return tx(store, 'readonly', (s) => s.getAll());
  }
  function get(store, id) {
    return tx(store, 'readonly', (s) => s.get(id));
  }
  function put(store, value) {
    return tx(store, 'readwrite', (s) => s.put(value)).then(() => value);
  }
  function remove(store, id) {
    return tx(store, 'readwrite', (s) => s.delete(id));
  }
  function clear(store) {
    return tx(store, 'readwrite', (s) => s.clear());
  }

  return {
    items: {
      all: () => getAll('items'),
      get: (id) => get('items', id),
      put: (item) => put('items', item),
      remove: (id) => remove('items', id),
      clear: () => clear('items'),
    },
    outfits: {
      all: () => getAll('outfits'),
      get: (id) => get('outfits', id),
      put: (o) => put('outfits', o),
      remove: (id) => remove('outfits', id),
      clear: () => clear('outfits'),
    },
  };
})();
