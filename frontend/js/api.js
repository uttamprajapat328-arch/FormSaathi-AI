(function (global) {
  async function parseResponse(response) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const message =
        payload?.error ||
        `Request failed with status ${response.status}. Please try again.`;
      throw new Error(message);
    }

    return payload;
  }

  async function checkHealth() {
    const res = await fetch('/api/health');
    return parseResponse(res);
  }

  async function analyzeDocument({ file, category, language }) {
    const formData = new FormData();
    formData.append('document', file);
    formData.append('category', category);
    formData.append('language', language);

    const res = await fetch('/api/analyze', {
      method: 'POST',
      body: formData,
    });
    return parseResponse(res);
  }

  async function sendChatMessage({
    question,
    language,
    category,
    applicationName,
    analysis,
    chatHistory,
  }) {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        language,
        category,
        applicationName,
        analysis,
        chatHistory,
      }),
    });
    return parseResponse(res);
  }

  async function localizeAnalysis({ analysis, language }) {
    const res = await fetch('/api/localize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ analysis, language }),
    });
    return parseResponse(res);
  }

  async function checkDocumentMismatches({
    files,
    language,
    applicationName,
    category,
  }) {
    const formData = new FormData();
    files.forEach((file) => formData.append('documents', file));
    formData.append('language', language);
    if (applicationName) formData.append('applicationName', applicationName);
    if (category) formData.append('category', category);

    const res = await fetch('/api/mismatch-check', {
      method: 'POST',
      body: formData,
    });
    return parseResponse(res);
  }

  async function checkScholarshipEligibility(profile) {
    const res = await fetch('/api/eligibility-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    });
    return parseResponse(res);
  }

  global.FormSaathiAPI = {
    checkHealth,
    analyzeDocument,
    sendChatMessage,
    localizeAnalysis,
    checkDocumentMismatches,
    checkScholarshipEligibility,
  };
})(window);
