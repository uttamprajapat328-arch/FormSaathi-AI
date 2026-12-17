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
    mismatchFiles: [],
    checklistFilter: 'all',
    appCategoryFilter: 'All',
    activeChatLanguage: 'English',
    pendingSuccessMessage: '',
    isUploading: false,
    isComparing: false,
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
    const validViews = [
      'dashboard',
      'upload',
      'mismatch',
      'eligibility',
      'readiness',
      'assistant',
      'checklist',
      'applications',
    ];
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
    } else if (state.currentView === 'mismatch') {
      renderMismatchView();
    } else if (state.currentView === 'eligibility') {
      renderEligibilityView();
    } else if (state.currentView === 'readiness') {
      renderReadinessView();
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

    if (app.mismatchReport) {
      const mList = Array.isArray(app.mismatchReport.mismatches)
        ? app.mismatchReport.mismatches
        : [];
      const mResolved = mList.filter(
        (m) => m.reviewStatus === 'Resolved' || Boolean(m.resolved)
      ).length;
      const mInfo = el(
        'div',
        'app-card-meta',
        mList.length > 0
          ? `Mismatch Check: ${mResolved} of ${mList.length} issues resolved`
          : 'Mismatch Check: No conflicts detected'
      );
      card.appendChild(mInfo);
    }

    const actions = el('div', 'app-card-actions');
    const reopenBtn = el('button', 'btn btn-primary btn-sm', 'Reopen & Continue');
    reopenBtn.type = 'button';
    reopenBtn.addEventListener('click', () => {
      Storage.setActiveApplicationId(app.id);
      state.activeChatLanguage = app.language || 'English';
      navigateTo(app.analysis ? 'assistant' : app.mismatchReport ? 'mismatch' : 'checklist');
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

  // Document Mismatch Detector
  function showMismatchError(message) {
    const box = $('#mismatch-error-box');
    if (!message) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    $('#mismatch-status-box').hidden = true;
    $('#mismatch-success-box').hidden = true;
    box.textContent = message;
    box.hidden = false;
  }

  function showMismatchSuccess(message) {
    const box = $('#mismatch-success-box');
    if (!message) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.textContent = message;
    box.hidden = false;
  }

  function renderMismatchFilesList() {
    const listEl = $('#mismatch-files-list');
    const clearBtn = $('#mismatch-clear-btn');
    const submitBtn = $('#mismatch-submit-btn');
    listEl.innerHTML = '';

    if (state.mismatchFiles.length === 0) {
      listEl.hidden = true;
      clearBtn.hidden = true;
      submitBtn.disabled = true;
      return;
    }

    listEl.hidden = false;
    clearBtn.hidden = false;
    submitBtn.disabled = state.mismatchFiles.length < 2 || state.isComparing;

    state.mismatchFiles.forEach((file, idx) => {
      const card = el('div', 'selected-file-card');
      const info = el('div', 'selected-file-info');
      const ext = file.name.split('.').pop()?.toUpperCase() || 'FILE';
      info.appendChild(el('div', 'file-badge', ext));

      const meta = el('div');
      meta.appendChild(el('div', 'selected-file-name', file.name));
      meta.appendChild(el('div', 'selected-file-size', formatBytes(file.size)));
      info.appendChild(meta);

      const removeBtn = el('button', 'btn btn-outline btn-sm', 'Remove');
      removeBtn.type = 'button';
      removeBtn.addEventListener('click', () => {
        state.mismatchFiles.splice(idx, 1);
        showMismatchError('');
        renderMismatchFilesList();
      });

      card.appendChild(info);
      card.appendChild(removeBtn);
      listEl.appendChild(card);
    });
  }

  function addMismatchFiles(fileList) {
    showMismatchError('');
    showMismatchSuccess('');
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    const errors = [];
    for (const file of incoming) {
      if (state.mismatchFiles.length >= 6) {
        errors.push('Maximum 6 documents can be compared at once.');
        break;
      }
      const err = validateSelectedFile(file);
      if (err) {
        errors.push(`${file.name}: ${err}`);
        continue;
      }
      const alreadyQueued = state.mismatchFiles.some(
        (existing) => existing.name === file.name && existing.size === file.size
      );
      if (!alreadyQueued) {
        state.mismatchFiles.push(file);
      }
    }

    $('#mismatch-file-input').value = '';
    renderMismatchFilesList();
    if (errors.length > 0) {
      showMismatchError(errors.join(' '));
    }
  }

  function isIssueResolved(item) {
    return item?.reviewStatus === 'Resolved' || Boolean(item?.resolved);
  }

  function renderMismatchReport(app) {
    const container = $('#mismatch-results');
    container.innerHTML = '';
    const report = app?.mismatchReport;

    if (!report) {
      return;
    }

    const mismatches = Array.isArray(report.mismatches) ? report.mismatches : [];
    const resolvedCount = mismatches.filter(isIssueResolved).length;

    // 1. Summary Card + Privacy Delete Control
    const summaryCard = el('div', 'card analysis-section');
    const summaryHeader = el('div', 'section-header-row');
    const summaryTitleWrap = el('div');
    summaryTitleWrap.appendChild(el('h3', '', 'Comparison Summary'));
    summaryTitleWrap.appendChild(
      el(
        'p',
        '',
        report.matchingSummary ||
          'Review the extracted fields and any flagged differences below.'
      )
    );
    summaryHeader.appendChild(summaryTitleWrap);

    const summaryRight = el('div', 'assistant-controls');
    if (mismatches.length > 0) {
      summaryRight.appendChild(
        el(
          'span',
          `status-badge ${resolvedCount === mismatches.length ? 'complete' : 'in-progress'}`,
          `${resolvedCount} of ${mismatches.length} resolved`
        )
      );
    } else {
      summaryRight.appendChild(
        el('span', 'status-badge complete', 'No Differences Found')
      );
    }

    const deleteReportBtn = el(
      'button',
      'btn btn-danger-outline btn-sm',
      'Delete Mismatch Report'
    );
    deleteReportBtn.type = 'button';
    deleteReportBtn.addEventListener('click', () => {
      if (
        window.confirm(
          'Delete saved mismatch results and extracted personal details from this application? Your application checklist and AI breakdown will stay intact.'
        )
      ) {
        delete app.mismatchReport;
        Storage.saveApplication(app);
        renderMismatchReport(app);
        renderSidebarActiveApp();
      }
    });
    summaryRight.appendChild(deleteReportBtn);
    summaryHeader.appendChild(summaryRight);

    summaryCard.appendChild(summaryHeader);
    container.appendChild(summaryCard);

    // 2. Detected Mismatches (Actual differences only — never missing fields)
    const mismatchesCard = el('div', 'card analysis-section');
    mismatchesCard.appendChild(el('h3', '', 'Detected Possible Mismatches'));

    if (mismatches.length === 0) {
      mismatchesCard.appendChild(
        el(
          'p',
          '',
          'No value differences or spelling conflicts were detected across the comparable fields of your uploaded documents. Check any Missing Fields or Uncertain OCR notes below before submitting.'
        )
      );
    } else {
      const list = el('div', 'mismatch-list');
      mismatches.forEach((item) => {
        const resolved = isIssueResolved(item);
        const card = el('div', `mismatch-card${resolved ? ' resolved' : ''}`);
        const top = el('div', 'mismatch-card-top');
        const left = el('div');

        const badges = el('div', 'mismatch-badges');
        const sevLabel =
          item.severity === 'high'
            ? 'Direct Difference'
            : 'Possible Spelling Variation';
        badges.appendChild(
          el(
            'span',
            `severity-badge ${resolved ? 'resolved' : item.severity || 'medium'}`,
            resolved ? 'Resolved' : 'Needs Review'
          )
        );
        if (!resolved) {
          badges.appendChild(
            el('span', `severity-badge ${item.severity || 'medium'}`, sevLabel)
          );
        }
        if (item.field) {
          badges.appendChild(el('span', 'checklist-tag', item.field));
        }
        if (item.uncertainOcrInvolved) {
          badges.appendChild(el('span', 'severity-badge info', 'Uncertain OCR Involved'));
        }
        left.appendChild(badges);
        left.appendChild(el('div', 'field-item-title', item.title || 'Potential Mismatch'));

        const resolveBtn = el(
          'button',
          `btn btn-sm ${resolved ? 'btn-outline' : 'btn-secondary'}`,
          resolved ? 'Mark as Needs Review' : 'Mark as Resolved'
        );
        resolveBtn.type = 'button';
        resolveBtn.addEventListener('click', () => {
          const nextResolved = !isIssueResolved(item);
          item.reviewStatus = nextResolved ? 'Resolved' : 'Needs Review';
          item.resolved = nextResolved;
          Storage.saveApplication(app);
          renderMismatchReport(app);
        });

        top.appendChild(left);
        top.appendChild(resolveBtn);
        card.appendChild(top);

        const valuesToDisplay =
          item.documentA && item.documentB
            ? [
                {
                  documentName: `Document A: ${item.documentA.fileName}`,
                  value: item.documentA.value,
                },
                {
                  documentName: `Document B: ${item.documentB.fileName}`,
                  value: item.documentB.value,
                },
              ]
            : Array.isArray(item.conflictingValues)
              ? item.conflictingValues
              : [];

        if (valuesToDisplay.length > 0) {
          const table = el('div', 'conflict-table');
          valuesToDisplay.forEach((cv) => {
            const cell = el('div', 'conflict-cell');
            cell.appendChild(el('div', 'conflict-doc-name', cv.documentName || 'Document'));
            cell.appendChild(el('div', 'conflict-doc-val', cv.value || 'Not found'));
            table.appendChild(cell);
          });
          card.appendChild(table);
        }

        if (item.explanation) {
          card.appendChild(el('div', 'mismatch-detail-block', item.explanation));
        }
        if (item.whyItMatters) {
          card.appendChild(
            el('div', 'mismatch-why-box', `Why this matters: ${item.whyItMatters}`)
          );
        }
        if (item.suggestedAction) {
          const actionDiv = el(
            'div',
            'mismatch-detail-block',
            `Suggested step: ${item.suggestedAction}`
          );
          actionDiv.style.marginTop = '8px';
          card.appendChild(actionDiv);
        }

        // Resolution Note input & Save button
        const noteRow = el('div', 'resolution-note-row');
        const noteInput = el('input');
        noteInput.type = 'text';
        noteInput.maxLength = 220;
        noteInput.placeholder =
          'Add a short resolution note (e.g., Spelling verified on original certificate)...';
        noteInput.value = item.resolutionNote || '';

        const saveNoteBtn = el('button', 'btn btn-outline btn-sm', 'Save Note');
        saveNoteBtn.type = 'button';

        const savedHint = el('div', 'note-saved-hint', 'Note saved.');
        savedHint.hidden = true;

        const persistNote = () => {
          item.resolutionNote = noteInput.value.trim();
          Storage.saveApplication(app);
          savedHint.hidden = false;
        };

        saveNoteBtn.addEventListener('click', persistNote);
        noteInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            persistNote();
          }
        });

        noteRow.appendChild(noteInput);
        noteRow.appendChild(saveNoteBtn);
        card.appendChild(noteRow);
        card.appendChild(savedHint);

        list.appendChild(card);
      });
      mismatchesCard.appendChild(list);
    }
    container.appendChild(mismatchesCard);

    // 3. Missing / Unavailable Fields & Uncertain OCR (Separated from Mismatches)
    const missingFields = Array.isArray(report.missingFields) ? report.missingFields : [];
    const uncertainList = Array.isArray(report.uncertainOcrResults)
      ? report.uncertainOcrResults
      : [];

    if (missingFields.length > 0 || uncertainList.length > 0) {
      const reviewInfoCard = el('div', 'card analysis-section');
      reviewInfoCard.appendChild(
        el('h3', '', 'Missing Fields & Uncertain OCR (Not Flagged as Mismatches)')
      );

      if (missingFields.length > 0) {
        const subTitle = el(
          'p',
          '',
          'Fields found in one document but marked "Not found" in another:'
        );
        subTitle.style.marginBottom = '8px';
        reviewInfoCard.appendChild(subTitle);

        const ul = el('ul', 'unclear-list');
        missingFields.forEach((mf) => {
          const presentDesc = (mf.presentIn || [])
            .map((p) => `${p.fileName} ("${p.value}")`)
            .join(', ');
          const missingDesc = (mf.missingIn || []).join(', ');
          ul.appendChild(
            el(
              'li',
              '',
              `${mf.field}: Present in ${presentDesc}; Not found in ${missingDesc}.`
            )
          );
        });
        reviewInfoCard.appendChild(ul);
      }

      if (uncertainList.length > 0) {
        const ocrTitle = el(
          'p',
          '',
          'Uncertain or partially readable OCR results:'
        );
        ocrTitle.style.marginTop = missingFields.length > 0 ? '14px' : '0';
        ocrTitle.style.marginBottom = '8px';
        reviewInfoCard.appendChild(ocrTitle);

        const ul = el('ul', 'unclear-list');
        uncertainList.forEach((u) => {
          ul.appendChild(
            el('li', '', `${u.fileName} (${u.field}): ${u.reason}`)
          );
        });
        reviewInfoCard.appendChild(ul);
      }

      container.appendChild(reviewInfoCard);
    }

    // 4. Extracted Details Per Document (Read-only, no Aadhaar/bank/ID numbers)
    const extractedDocs = Array.isArray(report.extractedDocuments)
      ? report.extractedDocuments
      : [];
    if (extractedDocs.length > 0) {
      const extCard = el('div', 'card analysis-section');
      extCard.appendChild(el('h3', '', 'Extracted Details by Document'));
      const grid = el('div', 'extracted-doc-grid');

      extractedDocs.forEach((doc) => {
        const docBox = el('div', 'extracted-doc-card');
        docBox.appendChild(
          el('h4', '', `${doc.fileName || 'Document'} (${doc.documentType || 'Not found'})`)
        );
        const rows = [
          ['Document Type', doc.documentType],
          ['Full Name', doc.fullName],
          ['Date of Birth', doc.dateOfBirth],
          ["Father's / Mother's Name", doc.parentOrGuardianName],
          ['Address', doc.address],
          ['Other Details', doc.otherRelevantDetails],
        ];
        const kvList = el('div', 'extracted-kv-list');
        rows.forEach(([label, val]) => {
          const row = el('div', 'extracted-kv-row');
          row.appendChild(el('span', '', label));
          row.appendChild(el('span', '', val || 'Not found'));
          kvList.appendChild(row);
        });
        docBox.appendChild(kvList);
        grid.appendChild(docBox);
      });
      extCard.appendChild(grid);
      container.appendChild(extCard);
    }
  }

  function renderMismatchView() {
    const app = getActiveApplication();
    const langSelect = $('#mismatch-language-select');
    langSelect.value = state.activeChatLanguage || app?.language || 'English';

    if (app) {
      $('#mismatch-app-subtitle').textContent = `Comparing documents for: ${app.name} (${app.category})`;
    } else {
      $('#mismatch-app-subtitle').textContent =
        'Upload 2 to 6 supporting documents (such as Aadhaar, Marksheet, Income or Caste Certificate) to compare names, dates of birth, and key details before applying.';
    }

    if (!state.isComparing) {
      $('#mismatch-status-box').hidden = true;
      $('#mismatch-error-box').hidden = true;
      $('#mismatch-success-box').hidden = true;
    }

    renderMismatchFilesList();
    renderMismatchReport(app);
  }

  async function handleMismatchSubmit(event) {
    event.preventDefault();
    if (state.isComparing) return;

    showMismatchError('');
    showMismatchSuccess('');
    $('#mismatch-status-box').hidden = true;

    if (state.mismatchFiles.length < 2) {
      showMismatchError('Please select at least 2 PDF, JPG, or PNG documents to compare.');
      return;
    }

    const language = $('#mismatch-language-select').value;
    state.isComparing = true;
    $('#mismatch-submit-btn').disabled = true;

    try {
      await loadHealthStatus();
      if (!state.geminiConfigured) {
        showMismatchError(
          'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in the backend .env file and restart the server.'
        );
        return;
      }

      $('#mismatch-status-box').hidden = false;

      let app = getActiveApplication();
      const result = await API.checkDocumentMismatches({
        files: state.mismatchFiles,
        language,
        applicationName: app?.name || '',
        category: app?.category || '',
      });

      if (!app) {
        app = {
          id: Storage.createId('app'),
          name: `Document Check (${result.files.map((f) => f.name).slice(0, 2).join(' + ')})`,
          category: 'Scholarship Forms',
          language,
          createdAt: new Date().toISOString(),
          analysis: null,
          checklist: [],
          chatHistory: [],
        };
      }

      app.mismatchReport = result.comparison;
      app.language = language;
      Storage.saveApplication(app);
      Storage.setActiveApplicationId(app.id);
      state.activeChatLanguage = language;

      state.mismatchFiles = [];
      renderMismatchFilesList();
      renderSidebarActiveApp();
      renderMismatchReport(app);
      showMismatchSuccess(
        'Documents compared successfully with Gemini AI. All temporary files were deleted from the server.'
      );
    } catch (error) {
      $('#mismatch-status-box').hidden = true;
      showMismatchError(
        error.message || 'Could not compare documents. Please try again.'
      );
    } finally {
      state.isComparing = false;
      $('#mismatch-status-box').hidden = true;
      $('#mismatch-submit-btn').disabled = state.mismatchFiles.length < 2;
    }
  }

  function wireDropzone(dropzoneEl, fileInputEl, browseBtnEl, onFilesSelected) {
    browseBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      fileInputEl.click();
    });

    dropzoneEl.addEventListener('click', () => fileInputEl.click());
    dropzoneEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInputEl.click();
      }
    });

    fileInputEl.addEventListener('change', (e) => {
      onFilesSelected(e.target.files);
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzoneEl.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      dropzoneEl.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzoneEl.classList.remove('dragover');
      });
    });

    dropzoneEl.addEventListener('drop', (e) => {
      onFilesSelected(e.dataTransfer?.files);
    });
  }

  // Phase 4: Scholarship Eligibility Checker
  function renderEligibilityResults(report) {
    const container = $('#eligibility-results');
    container.innerHTML = '';
    if (!report || !Array.isArray(report.results)) {
      return;
    }

    const summaryCard = el('div', 'card analysis-section');
    summaryCard.appendChild(el('h3', '', 'Eligibility Check Summary'));
    summaryCard.appendChild(
      el(
        'p',
        '',
        report.disclaimer ||
          'Deterministic rule check based on official guidelines. Always verify live deadlines on official portals.'
      )
    );
    const summaryRow = el('div', 'elig-summary-row');
    summaryRow.appendChild(
      el(
        'span',
        'status-badge complete',
        `Likely Eligible: ${report.summary?.likelyEligible ?? 0}`
      )
    );
    summaryRow.appendChild(
      el(
        'span',
        'status-badge in-progress',
        `Needs Verification: ${report.summary?.needsVerification ?? 0}`
      )
    );
    summaryRow.appendChild(
      el(
        'span',
        'status-badge draft',
        `Likely Not Eligible: ${report.summary?.likelyNotEligible ?? 0}`
      )
    );
    summaryCard.appendChild(summaryRow);
    container.appendChild(summaryCard);

    report.results.forEach((item) => {
      const card = el('div', 'card analysis-section');
      const top = el('div', 'mismatch-card-top');
      const left = el('div');
      left.appendChild(el('h3', '', item.name));
      left.appendChild(el('div', 'app-card-meta', item.authority || ''));

      let badgeClass = 'in-progress';
      if (item.status === 'Likely Eligible') badgeClass = 'complete';
      else if (item.status === 'Likely Not Eligible') badgeClass = 'draft';

      top.appendChild(left);
      top.appendChild(el('span', `status-badge ${badgeClass}`, item.status));
      card.appendChild(top);

      const listsGrid = el('div', 'elig-lists');

      const addSubList = (title, entries, emptyText) => {
        const sub = el('div', 'elig-subcard');
        sub.appendChild(el('h4', '', title));
        if (Array.isArray(entries) && entries.length > 0) {
          const ul = el('ul');
          entries.forEach((entry) => ul.appendChild(el('li', '', entry)));
          sub.appendChild(ul);
        } else {
          const p = el('p', '', emptyText);
          p.style.fontSize = '0.84rem';
          p.style.marginBottom = '0';
          sub.appendChild(p);
        }
        listsGrid.appendChild(sub);
      };

      addSubList('Matching Reasons', item.matchingReasons, 'None matched.');
      addSubList('Unmet Conditions', item.unmetConditions, 'No unmet hard conditions.');
      addSubList(
        'Missing / Unavailable Information',
        item.missingInformation,
        'None missing.'
      );
      addSubList(
        'Verified Required Documents',
        item.requiredDocuments,
        'Refer to official portal.'
      );

      card.appendChild(listsGrid);

      const footer = el('div', 'official-link-row');
      const link = document.createElement('a');
      link.href = item.officialUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = `Official Portal: ${item.officialUrl}`;
      footer.appendChild(link);
      footer.appendChild(
        el(
          'span',
          'app-card-meta',
          `Rules last verified: ${item.lastVerified || '2026-12-17'}`
        )
      );
      card.appendChild(footer);

      container.appendChild(card);
    });
  }

  function renderEligibilityView() {
    const app = getActiveApplication();
    $('#eligibility-error-box').hidden = true;
    $('#eligibility-success-box').hidden = true;

    if (app) {
      $('#eligibility-app-subtitle').textContent = `Checking Gujarat scholarship rules for: ${app.name}`;
    } else {
      $('#eligibility-app-subtitle').textContent =
        'Deterministic check against verified rules for Gujarat college students. No AI guesses are used.';
    }

    const p = app?.studentProfile;
    if (p) {
      $('#elig-domicile').value = p.stateOfDomicile || 'Gujarat';
      $('#elig-course').value = p.courseLevel || 'Undergraduate Degree';
      $('#elig-aicte').value = p.isTechnicalAicte || 'Not sure';
      $('#elig-year').value = p.academicYear || '1st Year (Fresh)';
      $('#elig-category').value = p.category || 'General / Open';
      $('#elig-gender').value = p.gender || 'Female';
      $('#elig-income').value = p.annualFamilyIncome ?? '';
      $('#elig-12th').value = p.class12Percentile ?? '';
      $('#elig-other-score').value =
        p.courseLevel === 'Diploma'
          ? p.class10Percentile ?? ''
          : p.courseLevel === 'Diploma-to-Degree (D2D)'
            ? p.diplomaPercentage ?? ''
            : p.class10Percentile ?? '';
    }

    renderEligibilityResults(app?.eligibilityReport || null);
  }

  async function handleEligibilitySubmit(event) {
    event.preventDefault();
    const errBox = $('#eligibility-error-box');
    const okBox = $('#eligibility-success-box');
    errBox.hidden = true;
    okBox.hidden = true;

    const courseLevel = $('#elig-course').value;
    const otherScoreRaw = $('#elig-other-score').value.trim();

    const profile = {
      stateOfDomicile: $('#elig-domicile').value,
      courseLevel,
      isTechnicalAicte: $('#elig-aicte').value,
      academicYear: $('#elig-year').value,
      category: $('#elig-category').value,
      gender: $('#elig-gender').value,
      annualFamilyIncome: $('#elig-income').value.trim(),
      class12Percentile: $('#elig-12th').value.trim(),
      class10Percentile: courseLevel === 'Diploma-to-Degree (D2D)' ? '' : otherScoreRaw,
      diplomaPercentage: courseLevel === 'Diploma-to-Degree (D2D)' ? otherScoreRaw : '',
    };

    const btn = $('#eligibility-submit-btn');
    btn.disabled = true;
    btn.textContent = 'Checking Rules...';

    try {
      const report = await API.checkScholarshipEligibility(profile);
      let app = getActiveApplication();
      if (!app) {
        app = {
          id: Storage.createId('app'),
          name: `Scholarship Eligibility (${profile.courseLevel})`,
          category: 'Scholarship Forms',
          language: state.activeChatLanguage || 'English',
          createdAt: new Date().toISOString(),
          analysis: null,
          checklist: [],
          chatHistory: [],
        };
      }
      app.studentProfile = profile;
      app.eligibilityReport = report;
      Storage.saveApplication(app);
      Storage.setActiveApplicationId(app.id);

      renderSidebarActiveApp();
      renderEligibilityResults(report);
      okBox.textContent =
        'Eligibility evaluated deterministically from verified official rules.';
      okBox.hidden = false;
    } catch (error) {
      errBox.textContent =
        error.message || 'Unable to check scholarship eligibility right now.';
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Check Scholarship Eligibility';
    }
  }

  function handleClearEligibility() {
    $('#eligibility-form').reset();
    $('#eligibility-error-box').hidden = true;
    $('#eligibility-success-box').hidden = true;
    const app = getActiveApplication();
    if (app) {
      delete app.studentProfile;
      delete app.eligibilityReport;
      Storage.saveApplication(app);
    }
    renderEligibilityResults(null);
  }

  // Phase 5: Application Readiness Report
  function computeReadinessData(app) {
    const checklist = Array.isArray(app?.checklist) ? app.checklist : [];
    const checklistTotal = checklist.length;
    const checklistCompleted = checklist.filter((c) => Boolean(c.completed)).length;
    const pendingChecklistItems = checklist.filter((c) => !c.completed);

    const mismatches = Array.isArray(app?.mismatchReport?.mismatches)
      ? app.mismatchReport.mismatches
      : [];
    const unresolvedMismatches = mismatches.filter((m) => !isIssueResolved(m));

    const criteria = [
      {
        label: 'Application Form Uploaded & Analyzed',
        done: Boolean(app?.analysis),
        pointsEarned: app?.analysis ? 1 : 0,
        pointsTotal: 1,
        nav: 'upload',
      },
      {
        label: 'Multi-Document Mismatch Check Run',
        done: Boolean(app?.mismatchReport),
        pointsEarned: app?.mismatchReport ? 1 : 0,
        pointsTotal: 1,
        nav: 'mismatch',
      },
      {
        label: 'All Detected Mismatches Resolved',
        done: Boolean(app?.mismatchReport) && unresolvedMismatches.length === 0,
        pointsEarned:
          Boolean(app?.mismatchReport) && unresolvedMismatches.length === 0 ? 1 : 0,
        pointsTotal: 1,
        nav: 'mismatch',
      },
      {
        label: 'Scholarship Eligibility Checked',
        done: Boolean(app?.eligibilityReport),
        pointsEarned: app?.eligibilityReport ? 1 : 0,
        pointsTotal: 1,
        nav: 'eligibility',
      },
      {
        label:
          checklistTotal > 0
            ? `Smart Checklist Items Completed (${checklistCompleted} of ${checklistTotal})`
            : 'Smart Checklist Items Completed (No checklist items yet)',
        done: checklistTotal > 0 && checklistCompleted === checklistTotal,
        pointsEarned: checklistCompleted,
        pointsTotal: Math.max(1, checklistTotal),
        nav: 'checklist',
      },
    ];

    const earned = criteria.reduce((sum, c) => sum + c.pointsEarned, 0);
    const total = criteria.reduce((sum, c) => sum + c.pointsTotal, 0);
    const percent = total > 0 ? Math.round((earned / total) * 100) : 0;

    return {
      earned,
      total,
      percent,
      criteria,
      pendingChecklistItems,
      mismatches,
      unresolvedMismatches,
    };
  }

  function renderReadinessView() {
    const container = $('#readiness-content');
    container.innerHTML = '';
    const app = getActiveApplication();

    if (!app) {
      $('#readiness-app-subtitle').textContent =
        'No active application selected yet.';
      const empty = el('div', 'card empty-state');
      empty.appendChild(el('h3', '', 'No Application Selected Yet'));
      empty.appendChild(
        el(
          'p',
          '',
          'Upload a form, run Mismatch Detector, or complete the Scholarship Eligibility Checker to generate your Application Readiness Report.'
        )
      );
      const btn = el('button', 'btn btn-primary', 'Start by Uploading a Form');
      btn.type = 'button';
      btn.addEventListener('click', () => navigateTo('upload'));
      empty.appendChild(btn);
      container.appendChild(empty);
      return;
    }

    $('#readiness-app-subtitle').textContent = `${app.name} • ${app.category}`;
    const data = computeReadinessData(app);

    // 1. Readiness Score & Criteria Card
    const scoreCard = el('div', 'card analysis-section');
    const scoreTop = el('div', 'progress-top');
    const scoreLeft = el('div');
    scoreLeft.appendChild(el('h3', '', 'Preparation Readiness Score'));
    scoreLeft.appendChild(
      el(
        'p',
        '',
        `Formula: (${data.earned} completed criteria / ${data.total} total criteria) × 100 = ${data.percent}% — Preparation indicator only, not official approval probability.`
      )
    );
    scoreTop.appendChild(scoreLeft);
    scoreTop.appendChild(el('span', 'progress-percent', `${data.percent}%`));
    scoreCard.appendChild(scoreTop);

    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    fill.style.width = `${data.percent}%`;
    track.appendChild(fill);
    scoreCard.appendChild(track);

    const critList = el('div', 'criteria-list');
    data.criteria.forEach((c) => {
      const row = el('div', 'criteria-row');
      row.appendChild(el('span', '', c.label));
      const right = el('div', 'assistant-controls');
      right.appendChild(
        el(
          'span',
          `status-badge ${c.done ? 'complete' : 'draft'}`,
          `${c.pointsEarned}/${c.pointsTotal} ${c.done ? 'Done' : 'Pending'}`
        )
      );
      if (!c.done) {
        const goBtn = el('button', 'btn btn-outline btn-sm', 'Open');
        goBtn.type = 'button';
        goBtn.addEventListener('click', () => navigateTo(c.nav));
        right.appendChild(goBtn);
      }
      row.appendChild(right);
      critList.appendChild(row);
    });
    scoreCard.appendChild(critList);
    container.appendChild(scoreCard);

    // 2. Uploaded & Analyzed Documents
    const docsCard = el('div', 'card analysis-section');
    docsCard.appendChild(el('h3', '', '1. Uploaded Documents Reviewed'));
    const uploadedUl = el('ul', 'unclear-list');
    if (app.fileName) {
      uploadedUl.appendChild(
        el('li', '', `Application Form Analyzed: ${app.fileName}`)
      );
    }
    const comparedDocs = Array.isArray(app.mismatchReport?.extractedDocuments)
      ? app.mismatchReport.extractedDocuments
      : [];
    comparedDocs.forEach((doc) => {
      uploadedUl.appendChild(
        el(
          'li',
          '',
          `Compared Document: ${doc.fileName} (${doc.documentType || 'Not found'})`
        )
      );
    });
    if (uploadedUl.children.length === 0) {
      docsCard.appendChild(
        el('p', '', 'No application form or comparison documents have been uploaded yet.')
      );
    } else {
      docsCard.appendChild(uploadedUl);
    }
    container.appendChild(docsCard);

    // 3. Missing Required Documents
    const missingCard = el('div', 'card analysis-section');
    missingCard.appendChild(el('h3', '', '2. Missing or Pending Required Documents'));
    if (data.pendingChecklistItems.length > 0) {
      const ul = el('ul', 'unclear-list');
      data.pendingChecklistItems.forEach((item) => {
        ul.appendChild(
          el(
            'li',
            '',
            `${item.title}${item.description ? ` — ${item.description}` : ''}`
          )
        );
      });
      missingCard.appendChild(ul);
    } else if (Array.isArray(app.checklist) && app.checklist.length > 0) {
      missingCard.appendChild(
        el('p', '', 'All items on your Smart Checklist are marked completed.')
      );
    } else {
      missingCard.appendChild(
        el(
          'p',
          '',
          'No Smart Checklist items exist yet. Upload your application form or add tasks in Smart Checklist.'
        )
      );
    }
    container.appendChild(missingCard);

    // 4. Document Mismatch Results & Unresolved Issues
    const mismatchCard = el('div', 'card analysis-section');
    mismatchCard.appendChild(
      el('h3', '', '3. Document Mismatch Results & Unresolved Issues')
    );
    if (!app.mismatchReport) {
      mismatchCard.appendChild(
        el(
          'p',
          '',
          'Multi-document mismatch detection has not been run yet for this application.'
        )
      );
    } else if (data.unresolvedMismatches.length === 0) {
      mismatchCard.appendChild(
        el(
          'p',
          '',
          data.mismatches.length === 0
            ? 'No differences were detected across your compared documents.'
            : `All ${data.mismatches.length} detected issue(s) have been marked as Resolved.`
        )
      );
    } else {
      const ul = el('ul', 'unclear-list');
      data.unresolvedMismatches.forEach((m) => {
        ul.appendChild(
          el(
            'li',
            '',
            `${m.field}: ${m.documentA?.fileName || 'Doc A'} ("${m.documentA?.value || ''}") vs ${m.documentB?.fileName || 'Doc B'} ("${m.documentB?.value || ''}") — Needs Review`
          )
        );
      });
      mismatchCard.appendChild(ul);
    }
    container.appendChild(mismatchCard);

    // 5. Scholarship Eligibility Result
    const eligCard = el('div', 'card analysis-section');
    eligCard.appendChild(el('h3', '', '4. Scholarship Eligibility Result'));
    if (!app.eligibilityReport || !Array.isArray(app.eligibilityReport.results)) {
      eligCard.appendChild(
        el(
          'p',
          '',
          'Scholarship Eligibility Checker has not been run for this application yet.'
        )
      );
    } else {
      const ul = el('ul', 'unclear-list');
      app.eligibilityReport.results.forEach((r) => {
        ul.appendChild(
          el('li', '', `${r.name}: ${r.status} (Official portal: ${r.officialUrl})`)
        );
      });
      eligCard.appendChild(ul);
    }
    container.appendChild(eligCard);

    // 6. Next Recommended Actions
    const nextCard = el('div', 'card analysis-section');
    nextCard.appendChild(el('h3', '', '5. Next Recommended Actions'));
    const nextActions = [];
    if (!app.analysis) {
      nextActions.push('Upload your application form PDF or photo in Upload Document.');
    }
    if (!app.mismatchReport) {
      nextActions.push(
        'Upload 2 or more supporting documents in Mismatch Detector to check spelling and DOB consistency.'
      );
    } else if (data.unresolvedMismatches.length > 0) {
      nextActions.push(
        `Review and resolve ${data.unresolvedMismatches.length} pending mismatch issue(s) in Mismatch Detector.`
      );
    }
    if (!app.eligibilityReport) {
      nextActions.push(
        'Complete your student profile in Eligibility Checker to review Gujarat & NSP scholarship criteria.'
      );
    }
    if (data.pendingChecklistItems.length > 0) {
      nextActions.push(
        `Gather and mark off the remaining ${data.pendingChecklistItems.length} item(s) in Smart Checklist.`
      );
    }
    nextActions.push(
      'Double-check live application deadlines and submit directly on the official government or college portal.'
    );

    const ol = el('ol', 'unclear-list');
    nextActions.forEach((step) => ol.appendChild(el('li', '', step)));
    nextCard.appendChild(ol);
    container.appendChild(nextCard);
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

    // Dropzone & file input (Single Document Upload)
    wireDropzone(
      $('#dropzone'),
      $('#file-input'),
      $('#browse-files-btn'),
      (files) => setSelectedFile(files?.[0] || null)
    );

    $('#remove-file-btn').addEventListener('click', () => setSelectedFile(null));
    $('#upload-form').addEventListener('submit', handleUploadSubmit);

    // Dropzone & file input (Multi-Document Mismatch Detector)
    wireDropzone(
      $('#mismatch-dropzone'),
      $('#mismatch-file-input'),
      $('#mismatch-browse-btn'),
      (files) => addMismatchFiles(files)
    );

    $('#mismatch-clear-btn').addEventListener('click', () => {
      state.mismatchFiles = [];
      showMismatchError('');
      showMismatchSuccess('');
      renderMismatchFilesList();
    });

    $('#mismatch-language-select').addEventListener('change', (e) => {
      state.activeChatLanguage = e.target.value;
    });

    $('#mismatch-form').addEventListener('submit', handleMismatchSubmit);

    // Phase 4: Eligibility Checker
    $('#eligibility-form').addEventListener('submit', handleEligibilitySubmit);
    $('#eligibility-clear-btn').addEventListener('click', handleClearEligibility);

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
