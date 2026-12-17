(function () {
  const Storage = window.FormSaathiStorage;
  const API = window.FormSaathiAPI;

  const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'];
  const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

  const STARTER_PROMPTS = {
    English: [
      'What do I need to fill in this form?',
      'Which documents are required?',
      'What does an income certificate mean?',
    ],
    Hindi: [
      'Is form mein kya bharna hai?',
      'Mujhe kaunse documents chahiye?',
      'Income certificate kya hota hai?',
    ],
    Gujarati: [
      'Aa form ma shu bharvanu chhe?',
      'Mane kaya documents joishe?',
      'Income certificate shu hoy chhe?',
    ],
  };

  const state = {
    currentView: 'dashboard',
    maxFileSizeMb: 10,
    geminiConfigured: false,
    selectedFile: null,
    checklistFilter: 'all',
    appCategoryFilter: 'All',
    activeChatLanguage: 'English',
    pendingSuccessMessage: '',
    isUploading: false,
    isChatting: false,
  };

  // DOM helpers
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) {
      return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function formatDate(isoString) {
    if (!isoString) return 'Just now';
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return 'Recently';
    return d.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  function getActiveApplication() {
    const activeId = Storage.getActiveApplicationId();
    return Storage.getApplicationById(activeId);
  }

  // Navigation
  function navigateTo(viewName) {
    const validViews = ['dashboard', 'upload', 'assistant', 'checklist', 'applications'];
    const target = validViews.includes(viewName) ? viewName : 'dashboard';
    state.currentView = target;

    $$('.view').forEach((section) => {
      section.classList.toggle('active', section.id === `view-${target}`);
    });

    $$('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === target);
    });

    closeMobileSidebar();
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openMobileSidebar() {
    $('#sidebar').classList.add('open');
    $('#sidebar-backdrop').hidden = false;
    $('#mobile-menu-btn').setAttribute('aria-expanded', 'true');
  }

  function closeMobileSidebar() {
    $('#sidebar').classList.remove('open');
    $('#sidebar-backdrop').hidden = true;
    $('#mobile-menu-btn').setAttribute('aria-expanded', 'false');
  }

  function renderSidebarActiveApp() {
    const activeApp = getActiveApplication();
    const pill = $('#active-app-pill');
    if (!activeApp) {
      pill.hidden = true;
      return;
    }
    pill.hidden = false;
    $('#sidebar-active-title').textContent = activeApp.name;
    $('#sidebar-active-meta').textContent = `${activeApp.category} • ${activeApp.language || 'English'}`;
  }

  function renderCurrentView() {
    renderSidebarActiveApp();
    if (state.currentView === 'dashboard') {
      renderRecentApplications();
    } else if (state.currentView === 'upload') {
      if (!state.isUploading) {
        $('#upload-status-box').hidden = true;
        $('#upload-error-box').hidden = true;
        $('#upload-success-box').hidden = true;
        $('#analyze-submit-btn').disabled = !state.selectedFile;
      }
    } else if (state.currentView === 'assistant') {
      renderAssistantView();
    } else if (state.currentView === 'checklist') {
      renderChecklistView();
    } else if (state.currentView === 'applications') {
      renderApplicationsList();
    }
  }

  // Backend Health Check
  async function loadHealthStatus() {
    const dot = $('#api-status-dot');
    const text = $('#api-status-text');
    const warning = $('#config-warning-banner');

    try {
      const health = await API.checkHealth();
      state.maxFileSizeMb = Number(health.maxFileSizeMb) || 10;
      state.geminiConfigured = Boolean(health.geminiConfigured);
      $('#max-size-label').textContent = String(state.maxFileSizeMb);

      if (state.geminiConfigured) {
        dot.className = 'status-dot connected';
        text.textContent = `Gemini Connected (${health.model})`;
        warning.hidden = true;
      } else {
        dot.className = 'status-dot missing';
        text.textContent = 'Gemini API Key Missing';
        warning.hidden = false;
      }
    } catch {
      dot.className = 'status-dot missing';
      text.textContent = 'Backend unreachable';
    }
  }

  // Dashboard
  function renderApplicationCard(app) {
    const progress = Storage.computeProgress(app);
    const card = el('div', 'card app-card');

    const top = el('div', 'app-card-top');
    const titleWrap = el('div');
    titleWrap.appendChild(el('div', 'app-card-title', app.name));
    const metaParts = [app.category, formatDate(app.createdAt)];
    if (app.fileName) metaParts.push(app.fileName);
    titleWrap.appendChild(el('div', 'app-card-meta', metaParts.join(' • ')));

    let badgeClass = 'draft';
    if (progress.status === 'Checklist Complete') badgeClass = 'complete';
    else if (progress.status === 'In Progress') badgeClass = 'in-progress';

    const badge = el('span', `status-badge ${badgeClass}`, progress.status);
    top.appendChild(titleWrap);
    top.appendChild(badge);
    card.appendChild(top);

    const progressWrap = el('div');
    const progressMeta = el('div', 'app-card-meta');
    progressMeta.textContent =
      progress.total > 0
        ? `Checklist: ${progress.completed} of ${progress.total} completed (${progress.percent}%)`
        : 'Checklist: No items yet';
    progressWrap.appendChild(progressMeta);

    const track = el('div', 'progress-track');
    track.style.marginTop = '6px';
    const fill = el('div', 'progress-fill');
    fill.style.width = `${progress.percent}%`;
    track.appendChild(fill);
    progressWrap.appendChild(track);
    card.appendChild(progressWrap);

    const actions = el('div', 'app-card-actions');
    const reopenBtn = el('button', 'btn btn-primary btn-sm', 'Reopen & Continue');
    reopenBtn.type = 'button';
    reopenBtn.addEventListener('click', () => {
      Storage.setActiveApplicationId(app.id);
      state.activeChatLanguage = app.language || 'English';
      navigateTo(app.analysis ? 'assistant' : 'checklist');
    });

    const deleteBtn = el('button', 'btn btn-danger-outline btn-sm', 'Delete');
    deleteBtn.type = 'button';
    deleteBtn.addEventListener('click', () => {
      if (window.confirm(`Delete "${app.name}" from your saved history?`)) {
        Storage.deleteApplication(app.id);
        renderCurrentView();
      }
    });

    actions.appendChild(reopenBtn);
    actions.appendChild(deleteBtn);
    card.appendChild(actions);

    return card;
  }

  function renderRecentApplications() {
    const container = $('#recent-applications-list');
    container.innerHTML = '';
    const apps = Storage.getApplications().slice(0, 4);

    if (apps.length === 0) {
      const empty = el('div', 'card empty-state');
      empty.appendChild(el('h3', '', 'No Applications Yet'));
      empty.appendChild(
        el(
          'p',
          '',
          'Start a new application by picking a category above or uploading your scholarship, college admission, or government form.'
        )
      );
      const btn = el('button', 'btn btn-primary', 'Start New Application');
      btn.type = 'button';
      btn.addEventListener('click', () => navigateTo('upload'));
      empty.appendChild(btn);
      container.appendChild(empty);
      return;
    }

    apps.forEach((app) => container.appendChild(renderApplicationCard(app)));
  }

  function renderApplicationsList() {
    const container = $('#applications-list');
    container.innerHTML = '';

    const allApps = Storage.getApplications();
    const filtered =
      state.appCategoryFilter === 'All'
        ? allApps
        : allApps.filter((app) => app.category === state.appCategoryFilter);

    if (filtered.length === 0) {
      const empty = el('div', 'card empty-state');
      empty.appendChild(
        el(
          'h3',
          '',
          allApps.length === 0
            ? 'Your Application History is Empty'
            : `No Applications in "${state.appCategoryFilter}"`
        )
      );
      empty.appendChild(
        el(
          'p',
          '',
          'Once you upload and analyze a form, it will appear here so you can reopen it anytime—even after refreshing.'
        )
      );
      const btn = el('button', 'btn btn-primary', 'Upload a Form');
      btn.type = 'button';
      btn.addEventListener('click', () => navigateTo('upload'));
      empty.appendChild(btn);
      container.appendChild(empty);
      return;
    }

    filtered.forEach((app) => container.appendChild(renderApplicationCard(app)));
  }

  // Document Upload
  function showUploadError(message) {
    const box = $('#upload-error-box');
    if (!message) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    $('#upload-status-box').hidden = true;
    $('#upload-success-box').hidden = true;
    box.textContent = message;
    box.hidden = false;
  }

  function showUploadSuccess(message) {
    const box = $('#upload-success-box');
    if (!message) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.textContent = message;
    box.hidden = false;
  }

  function validateSelectedFile(file) {
    if (!file) return 'Please choose a file to upload.';
    const lowerName = (file.name || '').toLowerCase();
    const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    const hasAllowedMime = !file.type || ALLOWED_MIME_TYPES.includes(file.type);

    if (!hasAllowedExt || !hasAllowedMime) {
      return 'Unsupported file type. Only PDF, JPG, and PNG files are allowed.';
    }

    const maxBytes = state.maxFileSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      return `File is too large (${formatBytes(file.size)}). Maximum allowed size is ${state.maxFileSizeMb} MB.`;
    }

    if (file.size === 0) {
      return 'The selected file appears to be empty.';
    }

    return null;
  }

  function setSelectedFile(file) {
    showUploadError('');
    if (!file) {
      state.selectedFile = null;
      $('#selected-file-card').hidden = true;
      $('#analyze-submit-btn').disabled = true;
      $('#file-input').value = '';
      return;
    }

    const error = validateSelectedFile(file);
    if (error) {
      state.selectedFile = null;
      $('#selected-file-card').hidden = true;
      $('#analyze-submit-btn').disabled = true;
      $('#file-input').value = '';
      showUploadError(error);
      return;
    }

    state.selectedFile = file;
    const ext = file.name.split('.').pop()?.toUpperCase() || 'FILE';
    $('#selected-file-badge').textContent = ext;
    $('#selected-file-name').textContent = file.name;
    $('#selected-file-size').textContent = formatBytes(file.size);
    $('#selected-file-card').hidden = false;
    $('#analyze-submit-btn').disabled = false;
  }

  async function handleUploadSubmit(event) {
    event.preventDefault();
    if (state.isUploading) return;

    showUploadError('');
    showUploadSuccess('');
    $('#upload-status-box').hidden = true;

    if (!state.selectedFile) {
      showUploadError('Please select a PDF, JPG, or PNG file first.');
      return;
    }

    const category = $('#upload-category').value;
    const language = $('#upload-language').value;
    const customName = $('#upload-app-name').value.trim();

    state.isUploading = true;
    $('#analyze-submit-btn').disabled = true;

    try {
      await loadHealthStatus();
      if (!state.geminiConfigured) {
        showUploadError(
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in the backend .env file and restart the server.'
        );
        return;
      }

      $('#upload-status-box').hidden = false;
      $('#upload-status-title').textContent = 'Analyzing your document with Gemini AI...';
      $('#upload-status-detail').textContent =
        'Reading form fields, required documents, and preparing simple explanations.';

      const result = await API.analyzeDocument({
        file: state.selectedFile,
        category,
        language,
      });

      const analysis = result.analysis;
      const appId = Storage.createId('app');
      const finalName =
        customName ||
        analysis?.suggestedTitle ||
        `${category} (${result.file?.name || 'Uploaded Form'})`;

      const checklist = Array.isArray(analysis?.checklistItems)
        ? analysis.checklistItems.map((item) => ({
            id: Storage.createId('chk'),
            title: item.title || 'Checklist item',
            category: item.category || 'Document',
            description: item.description || '',
            completed: false,
          }))
        : [];

      const newApp = {
        id: appId,
        name: finalName,
        category,
        language,
        fileName: result.file?.name || state.selectedFile.name,
        fileSize: result.file?.size || state.selectedFile.size,
        createdAt: new Date().toISOString(),
        analysis,
        checklist,
        chatHistory: [
          {
            role: 'assistant',
            text:
              language === 'Hindi'
                ? `मैंने आपका दस्तावेज़ "${finalName}" पढ़ लिया है। आप मुझसे इस फॉर्म के किसी भी हिस्से या ज़रूरी दस्तावेज़ों के बारे में पूछ सकते हैं।`
                : language === 'Gujarati'
                  ? `મેં તમારો દસ્તાવેજ "${finalName}" વાંચી લીધો છે. તમે આ ફોર્મના કોઈપણ ભાગ અથવા જરૂરી દસ્તાવેજો વિશે પ્રશ્ન પૂછી શકો છો.`
                  : `I have read "${finalName}". You can review the form breakdown on the left or ask me any question about the fields and required documents.`,
          },
        ],
      };

      Storage.saveApplication(newApp);
      Storage.setActiveApplicationId(newApp.id);
      state.activeChatLanguage = language;
      state.pendingSuccessMessage =
        'Document analyzed successfully with Gemini AI. Your temporary file was deleted from the server.';

      // Clear upload form state after success
      $('#upload-app-name').value = '';
      setSelectedFile(null);

      navigateTo('assistant');
    } catch (error) {
      $('#upload-status-box').hidden = true;
      showUploadError(
        error.message || 'Could not analyze the document. Please try again.'
      );
    } finally {
      state.isUploading = false;
      $('#upload-status-box').hidden = true;
      $('#analyze-submit-btn').disabled = !state.selectedFile;
    }
  }

  // AI Assistant & Document Breakdown
  function updateStarterPrompts(language) {
    const prompts = STARTER_PROMPTS[language] || STARTER_PROMPTS.English;
    const container = $('#starter-prompts');
    container.innerHTML = '';
    prompts.forEach((promptText) => {
      const chip = el('button', 'prompt-chip', promptText);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        $('#chat-input').value = promptText;
        $('#chat-form').dispatchEvent(new Event('submit', { cancelable: true }));
      });
      container.appendChild(chip);
    });
  }

  function renderAnalysisBreakdown(app) {
    const container = $('#analysis-content');
    container.innerHTML = '';

    if (!app || !app.analysis) {
      return;
    }

    const a = app.analysis;

    // 1. Document Type & Form Purpose
    const summaryCard = el('div', 'card analysis-section');
    summaryCard.appendChild(el('h3', '', '1. Document Type & Form Purpose'));
    const typeAndPurposeGrid = el('div', 'kv-grid');
    const docTypeBox = el('div', 'kv-item');
    docTypeBox.appendChild(el('div', 'kv-label', 'Document Type'));
    docTypeBox.appendChild(
      el('div', 'kv-value', a.documentType || a.formTypeAndPurpose || 'Not specified in document')
    );
    const purposeBox = el('div', 'kv-item');
    purposeBox.appendChild(el('div', 'kv-label', 'Form Purpose'));
    purposeBox.appendChild(
      el('div', 'kv-value', a.formPurpose || a.formTypeAndPurpose || 'Not specified in document')
    );
    typeAndPurposeGrid.appendChild(docTypeBox);
    typeAndPurposeGrid.appendChild(purposeBox);
    summaryCard.appendChild(typeAndPurposeGrid);

    if (a.documentSummary) {
      const sumP = el('p', '', a.documentSummary);
      sumP.style.marginTop = '12px';
      summaryCard.appendChild(sumP);
    }
    container.appendChild(summaryCard);

    // 2. Important Information
    const infoCard = el('div', 'card analysis-section');
    infoCard.appendChild(el('h3', '', '2. Important Information Extracted'));
    if (Array.isArray(a.importantInformation) && a.importantInformation.length > 0) {
      const kvGrid = el('div', 'kv-grid');
      a.importantInformation.forEach((item) => {
        const kv = el('div', 'kv-item');
        kv.appendChild(el('div', 'kv-label', item.label || 'Detail'));
        kv.appendChild(el('div', 'kv-value', item.value || '—'));
        kvGrid.appendChild(kv);
      });
      infoCard.appendChild(kvGrid);
    } else {
      infoCard.appendChild(
        el('p', '', 'No specific dates, fees, or helpline details were found in this uploaded file.')
      );
    }
    container.appendChild(infoCard);

    // 3. Field Explanations
    const fieldsCard = el('div', 'card analysis-section');
    fieldsCard.appendChild(el('h3', '', '3. Form Fields Explained Simply'));
    if (Array.isArray(a.fieldExplanations) && a.fieldExplanations.length > 0) {
      const list = el('div', 'field-list');
      a.fieldExplanations.forEach((field) => {
        const item = el('div', 'field-item');
        item.appendChild(el('div', 'field-item-title', field.fieldName || 'Field'));
        item.appendChild(el('div', 'field-item-explain', field.simpleExplanation || ''));
        item.appendChild(
          el('div', 'field-item-enter', `What to enter: ${field.whatToEnter || ''}`)
        );
        list.appendChild(item);
      });
      fieldsCard.appendChild(list);
    } else {
      fieldsCard.appendChild(
        el('p', '', 'No specific form fields could be extracted from this document.')
      );
    }
    container.appendChild(fieldsCard);

    // 4. Required Documents
    const docsCard = el('div', 'card analysis-section');
    docsCard.appendChild(el('h3', '', '4. Required Documents Mentioned'));
    if (Array.isArray(a.requiredDocuments) && a.requiredDocuments.length > 0) {
      const ul = el('ul', 'doc-req-list');
      a.requiredDocuments.forEach((doc) => {
        const li = el('li');
        const strong = el('strong', '', doc.name || 'Document');
        li.appendChild(strong);
        li.appendChild(
          el('span', 'doc-badge', doc.mandatory ? 'Required' : 'Optional / Conditional')
        );
        if (doc.note) {
          li.appendChild(document.createTextNode(` — ${doc.note}`));
        }
        ul.appendChild(li);
      });
      docsCard.appendChild(ul);
    } else {
      docsCard.appendChild(
        el(
          'p',
          '',
          'This uploaded page did not explicitly list supporting documents. Check the official instructions page before submitting.'
        )
      );
    }
    container.appendChild(docsCard);

    // 5. Missing or Unclear Information
    if (Array.isArray(a.missingOrUnclearInfo) && a.missingOrUnclearInfo.length > 0) {
      const unclearCard = el('div', 'card analysis-section');
      unclearCard.appendChild(el('h3', '', '5. Missing or Unclear Information'));
      const ul = el('ul', 'unclear-list');
      a.missingOrUnclearInfo.forEach((note) => {
        ul.appendChild(el('li', '', note));
      });
      unclearCard.appendChild(ul);
      container.appendChild(unclearCard);
    }

    // 6. Helpful Next Steps
    if (Array.isArray(a.helpfulNextSteps) && a.helpfulNextSteps.length > 0) {
      const stepsCard = el('div', 'card analysis-section');
      stepsCard.appendChild(el('h3', '', '6. Helpful Next Steps'));
      const ol = el('ol', 'unclear-list');
      a.helpfulNextSteps.forEach((step) => {
        ol.appendChild(el('li', '', step));
      });
      stepsCard.appendChild(ol);
      container.appendChild(stepsCard);
    }
  }

  function renderChatMessages(app) {
    const box = $('#chat-messages');
    box.innerHTML = '';

    const messages = Array.isArray(app?.chatHistory) ? app.chatHistory : [];
    if (messages.length === 0) {
      box.appendChild(
        el(
          'div',
          'chat-bubble assistant',
          'Hello! Ask any question about your uploaded form, difficult terms, or required documents.'
        )
      );
      return;
    }

    messages.forEach((msg) => {
      const bubble = el(
        'div',
        `chat-bubble ${msg.role === 'user' ? 'user' : 'assistant'}`,
        msg.text
      );
      box.appendChild(bubble);
    });

    box.scrollTop = box.scrollHeight;
  }

  function renderAssistantView() {
    const app = getActiveApplication();
    const langSelect = $('#assistant-language-select');
    const selectedLang = state.activeChatLanguage || app?.language || 'English';
    langSelect.value = selectedLang;
    $('#chat-language-badge').textContent = selectedLang;
    updateStarterPrompts(selectedLang);

    $('#analysis-error-banner').hidden = true;
    $('#chat-error-banner').hidden = true;
    const successBanner = $('#analysis-success-banner');
    if (state.pendingSuccessMessage) {
      successBanner.textContent = state.pendingSuccessMessage;
      successBanner.hidden = false;
      state.pendingSuccessMessage = '';
    } else {
      successBanner.hidden = true;
      successBanner.textContent = '';
    }

    if (!app || !app.analysis) {
      $('#assistant-app-subtitle').textContent =
        'No active document selected. Upload a form or ask a general question.';
      $('#assistant-empty-state').hidden = false;
      $('#analysis-content').innerHTML = '';
      $('#translate-analysis-btn').hidden = true;
      renderChatMessages(app);
      return;
    }

    $('#assistant-empty-state').hidden = true;
    $('#assistant-app-subtitle').textContent = `${app.name} • ${app.category} • File: ${app.fileName || 'Document'}`;

    const needsTranslation =
      app.analysis.language && app.analysis.language !== selectedLang;
    $('#translate-analysis-btn').hidden = !needsTranslation;
    $('#translate-analysis-btn').textContent = `Translate Breakdown to ${selectedLang}`;

    renderAnalysisBreakdown(app);
    renderChatMessages(app);
  }

  async function handleTranslateAnalysis() {
    const app = getActiveApplication();
    if (!app || !app.analysis) return;

    const targetLanguage = $('#assistant-language-select').value;
    $('#analysis-error-banner').hidden = true;
    $('#analysis-loading-banner').hidden = false;
    $('#translate-analysis-btn').disabled = true;

    try {
      const res = await API.localizeAnalysis({
        analysis: app.analysis,
        language: targetLanguage,
      });

      app.analysis = res.analysis;
      app.language = targetLanguage;
      Storage.saveApplication(app);
      state.pendingSuccessMessage = `Document breakdown translated to ${targetLanguage}.`;
      renderAssistantView();
      renderSidebarActiveApp();
    } catch (error) {
      const errBox = $('#analysis-error-banner');
      errBox.textContent = error.message || 'Unable to translate breakdown right now.';
      errBox.hidden = false;
    } finally {
      $('#analysis-loading-banner').hidden = true;
      $('#translate-analysis-btn').disabled = false;
    }
  }

  async function handleChatSubmit(event) {
    event.preventDefault();
    if (state.isChatting) return;

    const input = $('#chat-input');
    const question = input.value.trim();
    const errBox = $('#chat-error-banner');
    errBox.hidden = true;

    if (!question) return;

    await loadHealthStatus();
    if (!state.geminiConfigured) {
      errBox.textContent =
        'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in the backend .env file and restart the server.';
      errBox.hidden = false;
      return;
    }

    let app = getActiveApplication();
    const language = $('#assistant-language-select').value;

    if (!app) {
      app = {
        id: Storage.createId('app'),
        name: 'General Form Inquiry',
        category: 'Government Forms',
        language,
        createdAt: new Date().toISOString(),
        analysis: null,
        checklist: [],
        chatHistory: [],
      };
      Storage.saveApplication(app);
      Storage.setActiveApplicationId(app.id);
      renderSidebarActiveApp();
    }

    app.chatHistory = Array.isArray(app.chatHistory) ? app.chatHistory : [];
    app.chatHistory.push({ role: 'user', text: question });
    Storage.saveApplication(app);
    input.value = '';
    renderChatMessages(app);

    state.isChatting = true;
    $('#chat-send-btn').disabled = true;
    $('#chat-send-btn').textContent = 'Thinking...';

    const loadingBubble = el('div', 'chat-bubble assistant', 'Reading your form details...');
    $('#chat-messages').appendChild(loadingBubble);
    $('#chat-messages').scrollTop = $('#chat-messages').scrollHeight;

    try {
      const result = await API.sendChatMessage({
        question,
        language,
        category: app.category,
        applicationName: app.name,
        analysis: app.analysis,
        chatHistory: app.chatHistory.slice(0, -1),
      });

      app.chatHistory.push({ role: 'assistant', text: result.reply });
      app.language = language;
      Storage.saveApplication(app);
      renderChatMessages(app);
    } catch (error) {
      loadingBubble.remove();
      errBox.textContent =
        error.message || 'Unable to reach Gemini AI. Please verify your API key and connection.';
      errBox.hidden = false;
    } finally {
      state.isChatting = false;
      $('#chat-send-btn').disabled = false;
      $('#chat-send-btn').textContent = 'Send';
    }
  }

  // Smart Checklist
  function renderChecklistView() {
    const app = getActiveApplication();
    const container = $('#checklist-items-container');
    container.innerHTML = '';

    if (!app) {
      $('#checklist-app-subtitle').textContent =
        'No active application yet. Upload a form to generate a personalized checklist, or add custom items below.';
    } else {
      $('#checklist-app-subtitle').textContent = `${app.name} • ${app.category}`;
    }

    const items = Array.isArray(app?.checklist) ? app.checklist : [];
    const progress = Storage.computeProgress(app);

    $('#checklist-progress-label').textContent = `${progress.completed} of ${progress.total} completed`;
    const pendingCount = progress.total - progress.completed;
    $('#checklist-pending-label').textContent =
      progress.total === 0
        ? 'No checklist items yet'
        : pendingCount === 0
          ? 'All tasks completed!'
          : `${pendingCount} pending`;
    $('#checklist-percent').textContent = `${progress.percent}%`;
    $('#checklist-progress-fill').style.width = `${progress.percent}%`;
    $('#checklist-progress-track').setAttribute('aria-valuenow', String(progress.percent));

    const filtered = items.filter((item) => {
      if (state.checklistFilter === 'pending') return !item.completed;
      if (state.checklistFilter === 'completed') return Boolean(item.completed);
      return true;
    });

    if (filtered.length === 0) {
      const empty = el('div', 'empty-state');
      empty.appendChild(
        el(
          'h3',
          '',
          items.length === 0 ? 'No Checklist Items Yet' : `No ${state.checklistFilter} items`
        )
      );
      empty.appendChild(
        el(
          'p',
          '',
          items.length === 0
            ? 'Upload a document so Gemini AI can generate a checklist from your actual form, or add your own task above.'
            : 'Switch filters or add a new checklist item above.'
        )
      );
      container.appendChild(empty);
      return;
    }

    filtered.forEach((item) => {
      const row = el('div', `checklist-row${item.completed ? ' completed' : ''}`);
      const left = el('label', 'checklist-left');

      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.checked = Boolean(item.completed);
      checkbox.addEventListener('change', () => {
        item.completed = checkbox.checked;
        Storage.saveApplication(app);
        renderChecklistView();
      });

      const body = el('div');
      body.appendChild(el('div', 'checklist-title', item.title));
      if (item.description) {
        body.appendChild(el('div', 'checklist-desc', item.description));
      }
      if (item.category) {
        body.appendChild(el('span', 'checklist-tag', item.category));
      }

      left.appendChild(checkbox);
      left.appendChild(body);

      const removeBtn = el('button', 'btn btn-outline btn-sm', 'Remove');
      removeBtn.type = 'button';
      removeBtn.addEventListener('click', () => {
        app.checklist = app.checklist.filter((c) => c.id !== item.id);
        Storage.saveApplication(app);
        renderChecklistView();
      });

      row.appendChild(left);
      row.appendChild(removeBtn);
      container.appendChild(row);
    });
  }

  function handleAddChecklistItem(event) {
    event.preventDefault();
    const titleInput = $('#new-checklist-title');
    const descInput = $('#new-checklist-desc');
    const title = titleInput.value.trim();
    const description = descInput.value.trim();

    if (!title) return;

    let app = getActiveApplication();
    if (!app) {
      app = {
        id: Storage.createId('app'),
        name: 'My Custom Application Checklist',
        category: 'Scholarship Forms',
        language: 'English',
        createdAt: new Date().toISOString(),
        analysis: null,
        checklist: [],
        chatHistory: [],
      };
      Storage.setActiveApplicationId(app.id);
    }

    app.checklist = Array.isArray(app.checklist) ? app.checklist : [];
    app.checklist.push({
      id: Storage.createId('chk'),
      title,
      category: 'Custom',
      description,
      completed: false,
    });

    Storage.saveApplication(app);
    titleInput.value = '';
    descInput.value = '';
    renderSidebarActiveApp();
    renderChecklistView();
  }

  // Event Wiring
  function initEvents() {
    // Navigation buttons
    $$('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.nav));
    });

    $('#dashboard-start-btn').addEventListener('click', () => navigateTo('upload'));

    // Category cards on dashboard
    $$('.category-card').forEach((card) => {
      const openCategory = () => {
        const cat = card.dataset.category;
        $('#upload-category').value = cat;
        navigateTo('upload');
      };
      card.addEventListener('click', openCategory);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCategory();
        }
      });
    });

    // Mobile sidebar toggle
    $('#mobile-menu-btn').addEventListener('click', openMobileSidebar);
    $('#sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    // Dropzone & file input
    const dropzone = $('#dropzone');
    const fileInput = $('#file-input');

    $('#browse-files-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      fileInput.click();
    });

    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });

    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0] || null;
      setSelectedFile(file);
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
      });
    });

    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0] || null;
      setSelectedFile(file);
    });

    $('#remove-file-btn').addEventListener('click', () => setSelectedFile(null));
    $('#upload-form').addEventListener('submit', handleUploadSubmit);

    // Assistant language & chat
    $('#assistant-language-select').addEventListener('change', (e) => {
      state.activeChatLanguage = e.target.value;
      renderAssistantView();
    });

    $('#translate-analysis-btn').addEventListener('click', handleTranslateAnalysis);
    $('#chat-form').addEventListener('submit', handleChatSubmit);

    // Checklist filters & add item
    $$('[data-checklist-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.checklistFilter = btn.dataset.checklistFilter;
        $$('[data-checklist-filter]').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        renderChecklistView();
      });
    });

    $('#add-checklist-form').addEventListener('submit', handleAddChecklistItem);

    // Applications category filter
    $$('[data-app-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.appCategoryFilter = btn.dataset.appFilter;
        $$('[data-app-filter]').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        renderApplicationsList();
      });
    });
  }

  function init() {
    const active = getActiveApplication();
    if (active?.language) {
      state.activeChatLanguage = active.language;
    }
    initEvents();
    loadHealthStatus();
    renderCurrentView();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
