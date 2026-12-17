(function (global) {
  const APPS_KEY = 'formsaathi_applications_v1';
  const ACTIVE_ID_KEY = 'formsaathi_active_app_id_v1';

  function safeParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function getApplications() {
    const list = safeParse(localStorage.getItem(APPS_KEY), []);
    if (!Array.isArray(list)) return [];
    return list.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
  }

  function saveAllApplications(list) {
    localStorage.setItem(APPS_KEY, JSON.stringify(list));
  }

  function getApplicationById(id) {
    if (!id) return null;
    return getApplications().find((item) => item.id === id) || null;
  }

  function saveApplication(app) {
    const list = getApplications();
    const index = list.findIndex((item) => item.id === app.id);
    const updated = {
      ...app,
      updatedAt: new Date().toISOString(),
    };
    if (index >= 0) {
      list[index] = updated;
    } else {
      list.unshift(updated);
    }
    saveAllApplications(list);
    return updated;
  }

  function deleteApplication(id) {
    const list = getApplications().filter((item) => item.id !== id);
    saveAllApplications(list);
    if (getActiveApplicationId() === id) {
      setActiveApplicationId(list[0]?.id || '');
    }
    return list;
  }

  function getActiveApplicationId() {
    return localStorage.getItem(ACTIVE_ID_KEY) || '';
  }

  function setActiveApplicationId(id) {
    if (id) {
      localStorage.setItem(ACTIVE_ID_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_ID_KEY);
    }
  }

  function computeProgress(app) {
    const items = Array.isArray(app?.checklist) ? app.checklist : [];
    const total = items.length;
    const completed = items.filter((item) => Boolean(item.completed)).length;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    let status = 'Needs Analysis';
    if (app?.analysis) {
      status = total > 0 && completed === total ? 'Checklist Complete' : 'In Progress';
    } else if (total > 0) {
      status = completed === total ? 'Checklist Complete' : 'In Progress';
    }
    return { total, completed, percent, status };
  }

  function createId(prefix = 'app') {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `${prefix}_${window.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  global.FormSaathiStorage = {
    getApplications,
    getApplicationById,
    saveApplication,
    deleteApplication,
    getActiveApplicationId,
    setActiveApplicationId,
    computeProgress,
    createId,
  };
})(window);
