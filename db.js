export const DBService = (() => {
  const DB_NAME = 'PDFStudioDB';
  const DB_VERSION = 1;
  let db = null;
  let memoryFallback = false;
  const memProjects = new Map();
  const memPhotos = new Map();

  async function init() {
    if (db || memoryFallback) return !memoryFallback;
    try {
      db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const database = e.target.result;
          if (!database.objectStoreNames.contains('projects')) {
            database.createObjectStore('projects', { keyPath: 'id' });
          }
          if (!database.objectStoreNames.contains('photos')) {
            const photoStore = database.createObjectStore('photos', { keyPath: 'id' });
            photoStore.createIndex('projectId', 'projectId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return true;
    } catch {
      memoryFallback = true;
      return false;
    }
  }

  function tx(storeName, mode = 'readonly') {
    return db.transaction(storeName, mode).objectStore(storeName);
  }

  async function getAllProjects() {
    await init();
    if (memoryFallback) return Array.from(memProjects.values()).sort((a, b) => b.updatedAt - a.updatedAt);
    return new Promise((resolve, reject) => {
      const req = tx('projects').getAll();
      req.onsuccess = () => resolve((req.result || []).sort((a, b) => b.updatedAt - a.updatedAt));
      req.onerror = () => reject(req.error);
    });
  }

  async function saveProject(project) {
    await init();
    project.updatedAt = Date.now();
    if (memoryFallback) { memProjects.set(project.id, project); return; }
    return new Promise((resolve, reject) => {
      const req = tx('projects', 'readwrite').put(project);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteProject(projectId) {
    await init();
    if (memoryFallback) {
      memProjects.delete(projectId);
      for (const [pid, p] of memPhotos.entries()) {
        if (p.projectId === projectId) memPhotos.delete(pid);
      }
      return;
    }
    const photos = await getPhotosByProject(projectId);
    await Promise.all(photos.map(p => deletePhoto(p.id)));
    return new Promise((resolve, reject) => {
      const req = tx('projects', 'readwrite').delete(projectId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function getPhotosByProject(projectId) {
    await init();
    if (memoryFallback) {
      return Array.from(memPhotos.values())
        .filter(p => p.projectId === projectId)
        .sort((a, b) => a.order - b.order);
    }
    return new Promise((resolve, reject) => {
      const idx = tx('photos').index('projectId');
      const req = idx.getAll(projectId);
      req.onsuccess = () => resolve((req.result || []).sort((a, b) => a.order - b.order));
      req.onerror = () => reject(req.error);
    });
  }

  async function savePhoto(photo) {
    await init();
    if (memoryFallback) { memPhotos.set(photo.id, photo); return; }
    return new Promise((resolve, reject) => {
      const req = tx('photos', 'readwrite').put(photo);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function deletePhoto(photoId) {
    await init();
    if (memoryFallback) { memPhotos.delete(photoId); return; }
    return new Promise((resolve, reject) => {
      const req = tx('photos', 'readwrite').delete(photoId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  return { init, getAllProjects, saveProject, deleteProject, getPhotosByProject, savePhoto, deletePhoto };
})();
