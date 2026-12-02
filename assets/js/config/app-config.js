// Multi-Tenant Golf App Configuration
// Centralized configuration for the multi-tenant golf app

const AppConfig = {
  // Single Supabase Edge Function URL for all societies
  apiUrl: "https://yzyipxvlsoxfphwobfkb.functions.supabase.co/golfapp-api",

  /** sessionStorage key prefix for cached society row (stable data, cache survives navigation in same tab) */
  societyCacheKeyPrefix: 'thegolfapp_society_',

  /** localStorage key for the last society that loaded successfully (used by utils/pwa.js to reopen the installed app on it) */
  lastSocietyKey: 'thegolfapp_last_society',

  currentSocietyId: null,
  currentSociety: null,

  rememberSociety: function() {
    try {
      if (this.currentSocietyId && typeof localStorage !== 'undefined') {
        localStorage.setItem(this.lastSocietyKey, this.currentSocietyId);
      }
    } catch (e) {}
  },

  /**
   * Parse society ID from URL path
   * Expected format: /theGolfApp/<society-id>/ or /theGolfApp/<society-id>/index.html
   * @returns {string|null} Society ID or null if not found
   */
  parseSocietyIdFromPath: function() {
    const path = window.location.pathname;
    
    // Reserved folder names that should not be treated as society IDs
    const reservedFolders = ['admin', 'assets', 'docs', 'backend'];
    
    // Remove leading/trailing slashes and split
    const parts = path.replace(/^\/+|\/+$/g, '').split('/');
    
    // Look for 'theGolfApp' in the path
    const appIndex = parts.indexOf('theGolfApp');
    if (appIndex >= 0 && appIndex < parts.length - 1) {
      // Next part after 'theGolfApp' is the society ID
      const societyId = parts[appIndex + 1];
      // Filter out common file names and reserved folders
      if (societyId && !societyId.match(/\.(html|js|css|json)$/i) && !reservedFolders.includes(societyId.toLowerCase())) {
        return societyId.toLowerCase();
      }
    }
    
    // Fallback: check if path is directly /theGolfApp/<society-id>
    if (parts.length >= 2 && parts[parts.length - 2] === 'theGolfApp') {
      const societyId = parts[parts.length - 1];
      if (societyId && !societyId.match(/\.(html|js|css|json)$/i) && !reservedFolders.includes(societyId.toLowerCase())) {
        return societyId.toLowerCase();
      }
    }
    
    return null;
  },
  
  /**
   * Parse society ID from query string (?societyId=xxx or ?sociietyId=xxx)
   * @returns {string|null}
   */
  parseSocietyIdFromQuery: function() {
    const params = new URLSearchParams(window.location.search || '');
    return params.get('societyId') || params.get('sociietyId') || null;
  },

  /**
   * Initialize app config - parse society ID and load society metadata
   * @returns {Promise<void>}
   */
  init: async function() {
    // Reserved values that must never be used as a society ID (e.g. URL path segments)
    const reservedIds = ['admin', 'assets', 'docs', 'backend'];

    // Parse society ID from URL path first, then from query string
    this.currentSocietyId = this.parseSocietyIdFromPath();
    if (!this.currentSocietyId) {
      this.currentSocietyId = this.parseSocietyIdFromQuery();
    }
    if (this.currentSocietyId) {
      this.currentSocietyId = this.currentSocietyId.trim().toLowerCase();
      // Never treat reserved folder names as a society ID (fixes /theGolfApp/admin/... being read as societyId=admin)
      if (reservedIds.includes(this.currentSocietyId)) {
        this.currentSocietyId = null;
      }
    }

    if (!this.currentSocietyId) {
      const path = (window.location.pathname || '').toLowerCase();
      if (path.indexOf('thegolfapp') !== -1) {
        console.warn('No society ID found in URL path');
      }
      return;
    }

    // Already in memory for this society
    if (this.currentSociety && String(this.currentSociety.societyId || '').toLowerCase() === this.currentSocietyId) {
      return;
    }

    // Try cache first (sessionStorage – survives navigation, cleared when tab closes)
    const cacheKey = this.societyCacheKeyPrefix + this.currentSocietyId;
    try {
      const cached = typeof sessionStorage !== 'undefined' && sessionStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && parsed.societyId) {
          this.currentSociety = parsed;
          this.rememberSociety();
          return;
        }
      }
    } catch (e) {
      // Invalid or missing cache – fetch below
    }

    // Load society metadata (use ApiClient when available so read uses fast published-sheet path)
    try {
      let result;
      if (typeof ApiClient !== 'undefined' && ApiClient.get) {
        result = await ApiClient.get({ action: 'getSociety' });
      } else {
        const response = await fetch(`${this.apiUrl}?action=getSociety&societyId=${encodeURIComponent(this.currentSocietyId)}`);
        result = await response.json();
      }
      if (result && result.success && result.society) {
        this.currentSociety = result.society;
        this.rememberSociety();
        try {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem(cacheKey, JSON.stringify(this.currentSociety));
          }
        } catch (e) {}
      } else {
        this.currentSociety = null;
      }
    } catch (error) {
      console.error('Error loading society:', error);
      this.currentSociety = null;
    }
  },
  
  /**
   * Get the current society ID
   * @returns {string|null}
   */
  getSocietyId: function() {
    return this.currentSocietyId;
  },
  
  /**
   * Get the current society name
   * @returns {string}
   */
  getSocietyName: function() {
    return this.currentSociety ? this.currentSociety.societyName : 'Golf Society';
  }
};

// Initialize on load
if (typeof window !== 'undefined') {
  AppConfig.init();
}
