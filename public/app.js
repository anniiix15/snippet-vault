const API_URL = '/api/snippets';
const TOKEN_KEY = 'snippet_vault_token';

// App state
let authToken = localStorage.getItem(TOKEN_KEY) || '';
let currentUser = null;
let authMode = 'login'; // 'login' | 'register'
let allSnippets = [];
let activeLanguage = 'All';
let searchQuery = '';

// Auth DOM references
const authView = document.getElementById('auth-view');
const authCard = document.getElementById('auth-card');
const tabLogin = document.getElementById('tab-login');
const tabRegister = document.getElementById('tab-register');
const authForm = document.getElementById('auth-form');
const authUsername = document.getElementById('auth-username');
const authPassword = document.getElementById('auth-password');
const authSubmitBtn = document.getElementById('auth-submit-btn');
const authError = document.getElementById('auth-error');
const authHint = document.getElementById('auth-hint');
const typewriterEl = document.getElementById('typewriter-text');

// Vault DOM references
const vaultView = document.getElementById('vault-view');
const userDisplay = document.getElementById('user-display');
const logoutBtn = document.getElementById('logout-btn');
const snippetForm = document.getElementById('snippet-form');
const titleInput = document.getElementById('title');
const languageInput = document.getElementById('language');
const codeInput = document.getElementById('code');
const submitBtn = document.getElementById('submit-btn');
const formError = document.getElementById('form-error');
const searchInput = document.getElementById('search-input');
const filterButtons = document.querySelectorAll('.filter-btn');
const snippetsContainer = document.getElementById('snippets-container');
const emptyState = document.getElementById('empty-state');
const emptyStateSubtitle = document.getElementById('empty-state-subtitle');
const snippetCount = document.getElementById('snippet-count');

// Badge color mapping per language
const BADGE_CLASSES = {
  'C++': 'bg-sky-500/15 text-sky-300 ring-sky-500/30',
  'Python': 'bg-amber-500/15 text-amber-300 ring-amber-500/30',
  'JavaScript': 'bg-yellow-500/15 text-yellow-300 ring-yellow-500/30',
  'SQL': 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/30',
  'Other': 'bg-slate-500/15 text-slate-300 ring-slate-500/30',
};

// Dynamic rotating typewriter phrases on the login screen
const TYPEWRITER_PHRASES = [
  'Protected by your personal Login ID & password.',
  'Save algorithms, queries, and tricks in one place.',
  'Search, filter, and copy code in a single click.',
];

let phraseIndex = 0;
let charIndex = 0;
let isDeleting = false;

function runTypewriter() {
  if (!typewriterEl) return;
  const currentPhrase = TYPEWRITER_PHRASES[phraseIndex];

  if (isDeleting) {
    charIndex -= 1;
    typewriterEl.textContent = currentPhrase.slice(0, charIndex);
  } else {
    charIndex += 1;
    typewriterEl.textContent = currentPhrase.slice(0, charIndex);
  }

  let delay = isDeleting ? 28 : 48;

  if (!isDeleting && charIndex === currentPhrase.length) {
    isDeleting = true;
    delay = 1800; // Pause at end of phrase
  } else if (isDeleting && charIndex === 0) {
    isDeleting = false;
    phraseIndex = (phraseIndex + 1) % TYPEWRITER_PHRASES.length;
    delay = 350;
  }

  setTimeout(runTypewriter, delay);
}

// Helper for authenticated API calls
function authHeaders(extra = {}) {
  return {
    ...extra,
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  };
}

// Trigger a short CSS shake animation on errors
function triggerShake(el) {
  el.classList.remove('animate-shake');
  void el.offsetWidth; // Force reflow so animation can replay
  el.classList.add('animate-shake');
}

// Show or hide auth error message
function showAuthError(message) {
  if (!message) {
    authError.textContent = '';
    authError.classList.add('hidden');
    return;
  }
  authError.textContent = message;
  authError.classList.remove('hidden');
  triggerShake(authCard);
}

// Display or hide snippet form error message
function showError(message) {
  if (!message) {
    formError.textContent = '';
    formError.classList.add('hidden');
    return;
  }
  formError.textContent = message;
  formError.classList.remove('hidden');
}

// Switch between Login and Create Account tabs
function setAuthMode(mode) {
  authMode = mode;
  showAuthError('');

  const isLogin = mode === 'login';
  tabLogin.className = isLogin
    ? 'rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition-all duration-200'
    : 'rounded-lg px-3 py-2 text-sm font-semibold text-slate-400 transition-all duration-200 hover:text-white';
  tabRegister.className = !isLogin
    ? 'rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition-all duration-200'
    : 'rounded-lg px-3 py-2 text-sm font-semibold text-slate-400 transition-all duration-200 hover:text-white';

  authSubmitBtn.textContent = isLogin ? 'Sign In' : 'Create Account';
  authPassword.autocomplete = isLogin ? 'current-password' : 'new-password';
  authHint.innerHTML = isLogin
    ? 'New here? Switch to <span class="font-medium text-indigo-400">Create Account</span> to start your private vault.'
    : 'Already have an account? Switch back to <span class="font-medium text-indigo-400">Login</span>.';
}

// Toggle visible view between Auth screen and Vault dashboard
function showAuthView() {
  vaultView.classList.add('hidden');
  authView.classList.remove('hidden');
  allSnippets = [];
  snippetsContainer.innerHTML = '';
  authPassword.value = '';
}

function showVaultView(user) {
  currentUser = user;
  userDisplay.textContent = user.username;
  authView.classList.add('hidden');
  vaultView.classList.remove('hidden');
  updateFilterButtonStyles();
  loadSnippets();
}

// Save or clear session token in localStorage
function saveToken(token) {
  authToken = token;
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

// Handle Login / Create Account form submission
async function handleAuthSubmit(event) {
  event.preventDefault();
  showAuthError('');

  const username = authUsername.value.trim();
  const password = authPassword.value;

  if (!username || !password) {
    showAuthError('Please enter both your Login ID and password.');
    return;
  }

  const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
  authSubmitBtn.disabled = true;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Authentication failed.');
    }

    saveToken(data.token);
    authForm.reset();
    showVaultView(data.user);
  } catch (err) {
    showAuthError(err.message || 'Unable to connect to the server.');
  } finally {
    authSubmitBtn.disabled = false;
  }
}

// Restore session on page load if a saved token exists
async function restoreSession() {
  if (!authToken) {
    showAuthView();
    return;
  }

  try {
    const response = await fetch('/api/auth/me', {
      headers: authHeaders(),
    });
    if (!response.ok) {
      saveToken('');
      showAuthView();
      return;
    }
    const data = await response.json();
    showVaultView(data.user);
  } catch (err) {
    showAuthView();
  }
}

// Handle logout
async function handleLogout() {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: authHeaders(),
    });
  } catch (_) {
    // Clear local session even if request fails
  }
  saveToken('');
  currentUser = null;
  showAuthView();
}

// Style the active vs. inactive language filter buttons
function updateFilterButtonStyles() {
  filterButtons.forEach((btn) => {
    const isActive = btn.dataset.lang === activeLanguage;
    btn.className = isActive
      ? 'filter-btn rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-200 hover:scale-105 active:scale-95 bg-indigo-600 text-white shadow-sm shadow-indigo-500/30'
      : 'filter-btn rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-200 hover:scale-105 active:scale-95 bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white';
  });
}

// Animate the snippet count badge when the number changes
function updateSnippetCount(count) {
  if (snippetCount.textContent !== String(count)) {
    snippetCount.textContent = count;
    snippetCount.classList.remove('animate-count-pop');
    void snippetCount.offsetWidth;
    snippetCount.classList.add('animate-count-pop');
  }
}

// Copy code to clipboard with a fallback for older browsers
async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  document.body.removeChild(textarea);
}

// Format ISO timestamp into a readable short date
function formatDate(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

// Build a single animated snippet card element using safe DOM text assignment
function createSnippetCard(snippet, index) {
  const card = document.createElement('article');
  card.className = 'snippet-card snippet-card-enter overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/75 shadow-lg shadow-black/25 backdrop-blur-md';
  card.style.setProperty('--stagger', `${Math.min(index * 55, 330)}ms`);

  // Header row: title, language badge, and action buttons
  const header = document.createElement('div');
  header.className = 'flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5';

  const titleGroup = document.createElement('div');
  titleGroup.className = 'flex min-w-0 flex-wrap items-center gap-2.5';

  const titleEl = document.createElement('h3');
  titleEl.className = 'truncate text-base font-semibold text-white';
  titleEl.textContent = snippet.title;

  const badge = document.createElement('span');
  const badgeStyle = BADGE_CLASSES[snippet.language] || BADGE_CLASSES.Other;
  badge.className = `inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${badgeStyle}`;
  badge.textContent = snippet.language;

  titleGroup.append(titleEl, badge);

  const actions = document.createElement('div');
  actions.className = 'flex items-center gap-2';

  const dateEl = document.createElement('span');
  dateEl.className = 'mr-1 hidden text-xs text-slate-500 sm:inline';
  dateEl.textContent = formatDate(snippet.createdAt);

  // Copy button
  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-all duration-200 hover:scale-105 hover:border-slate-600 hover:bg-slate-700 hover:text-white active:scale-95';
  copyBtn.textContent = 'Copy';

  let copyTimeout;
  copyBtn.addEventListener('click', async () => {
    try {
      await copyTextToClipboard(snippet.code);
      copyBtn.textContent = 'Copied!';
      copyBtn.classList.add('border-emerald-500/50', 'bg-emerald-500/15', 'text-emerald-300', 'scale-105');
      clearTimeout(copyTimeout);
      copyTimeout = setTimeout(() => {
        copyBtn.textContent = 'Copy';
        copyBtn.classList.remove('border-emerald-500/50', 'bg-emerald-500/15', 'text-emerald-300', 'scale-105');
      }, 1500);
    } catch (err) {
      copyBtn.textContent = 'Failed';
      setTimeout(() => {
        copyBtn.textContent = 'Copy';
      }, 1500);
    }
  });

  // Delete button with smooth slide-out animation
  const deleteBtn = document.createElement('button');
  deleteBtn.type = 'button';
  deleteBtn.className = 'rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition-all duration-200 hover:scale-105 hover:bg-rose-500/20 hover:text-rose-200 active:scale-95';
  deleteBtn.textContent = 'Delete';
  deleteBtn.addEventListener('click', () => handleDeleteSnippet(snippet.id, deleteBtn, card));

  actions.append(dateEl, copyBtn, deleteBtn);
  header.append(titleGroup, actions);

  // Code block
  const pre = document.createElement('pre');
  pre.className = 'max-h-80 overflow-auto bg-slate-950/90 p-4 text-sm leading-relaxed text-slate-200';

  const codeEl = document.createElement('code');
  codeEl.className = 'font-mono';
  codeEl.textContent = snippet.code;

  pre.appendChild(codeEl);
  card.append(header, pre);
  return card;
}

// Render filtered snippets into the page
function renderSnippets() {
  const query = searchQuery.trim().toLowerCase();

  const filtered = allSnippets.filter((snippet) => {
    const matchesLang = activeLanguage === 'All' || snippet.language === activeLanguage;
    const matchesQuery =
      !query ||
      snippet.title.toLowerCase().includes(query) ||
      snippet.code.toLowerCase().includes(query);
    return matchesLang && matchesQuery;
  });

  updateSnippetCount(allSnippets.length);
  snippetsContainer.innerHTML = '';

  if (filtered.length === 0) {
    emptyState.classList.remove('hidden');
    emptyStateSubtitle.textContent =
      allSnippets.length === 0
        ? 'Add your first snippet above to get started.'
        : 'Try adjusting your search query or language filter.';
    return;
  }

  emptyState.classList.add('hidden');
  filtered.forEach((snippet, index) => {
    snippetsContainer.appendChild(createSnippetCard(snippet, index));
  });
}

// Fetch the logged-in user's snippets from GET /api/snippets
async function loadSnippets() {
  try {
    const response = await fetch(API_URL, {
      headers: authHeaders(),
    });
    if (response.status === 401) {
      saveToken('');
      showAuthView();
      return;
    }
    if (!response.ok) {
      throw new Error('Could not load snippets.');
    }
    allSnippets = await response.json();
    renderSnippets();
  } catch (err) {
    showError(err.message || 'Failed to connect to the server.');
  }
}

// Handle adding a new snippet via POST /api/snippets
async function handleAddSnippet(event) {
  event.preventDefault();
  showError('');

  const payload = {
    title: titleInput.value.trim(),
    language: languageInput.value,
    code: codeInput.value,
  };

  if (!payload.title || !payload.language || !payload.code.trim()) {
    showError('Please fill in the title, language, and code fields.');
    return;
  }

  submitBtn.disabled = true;

  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });

    if (response.status === 401) {
      saveToken('');
      showAuthView();
      return;
    }

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Failed to save snippet.');
    }

    snippetForm.reset();
    languageInput.value = payload.language; // Keep last chosen language selected
    await loadSnippets();
  } catch (err) {
    showError(err.message || 'Something went wrong while saving.');
  } finally {
    submitBtn.disabled = false;
  }
}

// Handle deleting a snippet via DELETE /api/snippets/:id
async function handleDeleteSnippet(id, buttonEl, cardEl) {
  buttonEl.disabled = true;

  try {
    const response = await fetch(`${API_URL}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });

    if (response.status === 401) {
      saveToken('');
      showAuthView();
      return;
    }

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to delete snippet.');
    }

    cardEl.classList.add('snippet-card-exit');
    await new Promise((resolve) => setTimeout(resolve, 260));
    allSnippets = allSnippets.filter((snippet) => snippet.id !== id);
    renderSnippets();
  } catch (err) {
    showError(err.message || 'Something went wrong while deleting.');
    buttonEl.disabled = false;
  }
}

// Event listeners
tabLogin.addEventListener('click', () => setAuthMode('login'));
tabRegister.addEventListener('click', () => setAuthMode('register'));
authForm.addEventListener('submit', handleAuthSubmit);
logoutBtn.addEventListener('click', handleLogout);
snippetForm.addEventListener('submit', handleAddSnippet);

searchInput.addEventListener('input', (event) => {
  searchQuery = event.target.value;
  renderSnippets();
});

filterButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    activeLanguage = btn.dataset.lang;
    updateFilterButtonStyles();
    renderSnippets();
  });
});

// Start dynamic text animation and check existing login session
runTypewriter();
restoreSession();
