const fs = require('fs');
const { GoogleGenAI, Type } = require('@google/genai');
const { compareExtractedDocuments } = require('./mismatchComparator');

const SUPPORTED_LANGUAGES = new Set(['English', 'Hindi', 'Gujarati']);
const FALLBACK_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
];
const MAX_CHAT_HISTORY_ITEMS = 8;
const MAX_CHAT_ITEM_CHARS = 2000;

function getRequestTimeoutMs() {
  const parsed = Number(process.env.GEMINI_TIMEOUT_MS);
  if (Number.isFinite(parsed) && parsed >= 10000 && parsed <= 120000) {
    return parsed;
  }
  return 20000;
}

function getModelName() {
  return (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim();
}

function getCandidateModels() {
  const primary = getModelName();
  return [primary, ...FALLBACK_MODELS.filter((m) => m !== primary)];
}

function isRetryableModelError(error) {
  const status = Number(error?.status || error?.statusCode);
  const msg = String(error?.message || '');
  return (
    status === 404 ||
    status === 429 ||
    status === 503 ||
    status === 504 ||
    error?.name === 'AbortError' ||
    /UNAVAILABLE|DEADLINE_EXCEEDED|RESOURCE_EXHAUSTED|quota|rate limit|ETIMEDOUT|ECONNRESET|timeout|no longer available|not found|high demand/i.test(
      msg
    )
  );
}

async function generateWithFallback(ai, requestBuilder) {
  const candidates = getCandidateModels();
  const timeoutMs = getRequestTimeoutMs();
  let lastError = null;

  for (const model of candidates) {
    try {
      const request = requestBuilder(model);
      const existingConfig = request.config || {};
      const existingHttpOptions = existingConfig.httpOptions || {};
      request.config = {
        ...existingConfig,
        httpOptions: {
          ...existingHttpOptions,
          timeout: existingHttpOptions.timeout || timeoutMs,
        },
      };
      const response = await ai.models.generateContent(request);
      return { response, modelUsed: model };
    } catch (error) {
      lastError = error;
      if (!isRetryableModelError(error)) {
        throw error;
      }
    }
  }

  throw lastError;
}

function getApiKey() {
  return (process.env.GEMINI_API_KEY || '').trim();
}

function isGeminiConfigured() {
  const key = getApiKey();
  return Boolean(key && key !== 'your_gemini_api_key_here');
}

function createClient() {
  if (!isGeminiConfigured()) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Add your Gemini API key in the .env file and restart the server.'
    );
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({ apiKey: getApiKey() });
}

function normalizeLanguage(language) {
  if (SUPPORTED_LANGUAGES.has(language)) {
    return language;
  }
  return 'English';
}

function getLanguageInstruction(language) {
  switch (language) {
    case 'Hindi':
      return 'Write all user-facing text in simple, everyday Hindi (Devanagari script) that a student or first-time applicant can easily understand. Keep official form field names or document titles in parentheses if helpful.';
    case 'Gujarati':
      return 'Write all user-facing text in simple, everyday Gujarati (Gujarati script) that a student or first-time applicant can easily understand. Keep official form field names or document titles in parentheses if helpful.';
    default:
      return 'Write all user-facing text in simple, clear, everyday English suitable for a student or first-time applicant.';
  }
}

function sanitizeErrorText(text) {
  let clean = String(text || '');
  const activeKey = getApiKey();
  if (activeKey) {
    clean = clean.split(activeKey).join('[REDACTED]');
  }
  return clean
    .replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]')
    .replace(/AQ\.[0-9A-Za-z_.-]+/g, '[REDACTED]')
    .replace(/(x-goog-api-key\s*[:=]\s*)[^\s"',;]+/gi, '$1[REDACTED]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(key=)[^&\s"']+/gi, '$1[REDACTED]');
}

function sanitizeChatHistory(chatHistory) {
  if (!Array.isArray(chatHistory)) return [];
  return chatHistory
    .filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0
    )
    .slice(-MAX_CHAT_HISTORY_ITEMS)
    .map((item) => ({
      role: item.role,
      text: item.text.trim().slice(0, MAX_CHAT_ITEM_CHARS),
    }));
}

function mapGeminiError(error) {
  const rawMessage = sanitizeErrorText(error?.message || 'Unexpected Gemini API error.');
  const status = Number(error?.status || error?.statusCode) || 500;

  if (status === 503 && rawMessage.includes('GEMINI_API_KEY')) {
    return { statusCode: 503, message: rawMessage };
  }
  if (/API_KEY_INVALID|API key not valid|invalid.*api key|401|403/i.test(rawMessage)) {
    return {
      statusCode: 401,
      message:
        'The configured Gemini API key was rejected. Please verify GEMINI_API_KEY in your .env file.',
    };
  }
  if (/quota|rate limit|RESOURCE_EXHAUSTED|429/i.test(rawMessage)) {
    return {
      statusCode: 429,
      message:
        'Gemini API rate limit or free-tier quota reached. Please wait a moment and try again.',
    };
  }
  if (/\b404\b|not found|is not supported|no longer available/i.test(rawMessage) && /model/i.test(rawMessage)) {
    return {
      statusCode: 400,
      message: `The configured Gemini model "${getModelName()}" is unavailable. Check GEMINI_MODEL in your .env file.`,
    };
  }

  return {
    statusCode: status >= 400 && status < 600 ? status : 502,
    message: `Unable to process request with Gemini API: ${rawMessage}`,
  };
}

const ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    suggestedTitle: {
      type: Type.STRING,
      description: 'Short, descriptive title for this application form based on the document.',
    },
    documentType: {
      type: Type.STRING,
      description: 'Specific type of uploaded document (e.g., Scholarship Application Form, College Admission Form, Income Certificate Form).',
    },
    formPurpose: {
      type: Type.STRING,
      description: 'Plain-language explanation of the purpose of this form and who uses it.',
    },
    documentSummary: {
      type: Type.STRING,
      description: 'Simple overview of what the uploaded document contains.',
    },
    importantInformation: {
      type: Type.ARRAY,
      description: 'Key facts visible in the document (e.g., deadlines, fees, department, contact details).',
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          value: { type: Type.STRING },
        },
        required: ['label', 'value'],
      },
    },
    fieldExplanations: {
      type: Type.ARRAY,
      description: 'Difficult or important form fields explained simply along with what the user must enter.',
      items: {
        type: Type.OBJECT,
        properties: {
          fieldName: { type: Type.STRING },
          simpleExplanation: { type: Type.STRING },
          whatToEnter: { type: Type.STRING },
        },
        required: ['fieldName', 'simpleExplanation', 'whatToEnter'],
      },
    },
    requiredDocuments: {
      type: Type.ARRAY,
      description: 'Only documents explicitly mentioned as required or supporting in the uploaded form.',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          note: { type: Type.STRING },
          mandatory: { type: Type.BOOLEAN },
        },
        required: ['name', 'note', 'mandatory'],
      },
    },
    missingOrUnclearInfo: {
      type: Type.ARRAY,
      description: 'Missing details, unreadable areas, or official rules not shown in this document.',
      items: { type: Type.STRING },
    },
    helpfulNextSteps: {
      type: Type.ARRAY,
      description: 'Practical, accurate next steps for the applicant based on this document (such as gathering listed documents, completing sections carefully, and verifying official portal instructions).',
      items: { type: Type.STRING },
    },
    checklistItems: {
      type: Type.ARRAY,
      description: 'Actionable checklist items derived strictly from the uploaded document.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          category: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: ['title', 'category', 'description'],
      },
    },
    extractedContext: {
      type: Type.STRING,
      description: 'Comprehensive factual text summary of all visible sections, fields, numbers, dates, and instructions in the document for follow-up Q&A.',
    },
    disclaimer: {
      type: Type.STRING,
      description: 'Clear reminder in the selected language to verify details against official instructions and that FormSaathi AI does not submit applications.',
    },
  },
  required: [
    'suggestedTitle',
    'documentType',
    'formPurpose',
    'documentSummary',
    'importantInformation',
    'fieldExplanations',
    'requiredDocuments',
    'missingOrUnclearInfo',
    'helpfulNextSteps',
    'checklistItems',
    'extractedContext',
    'disclaimer',
  ],
};

const DOCUMENT_EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    documentType: {
      type: Type.STRING,
      description: 'Type of document (e.g., Marksheet, Income Certificate, Identity Summary), or "Not found".',
    },
    fullName: {
      type: Type.STRING,
      description: 'Applicant full name exactly as printed on this document, or "Not found".',
    },
    dateOfBirth: {
      type: Type.STRING,
      description: 'Date of birth exactly as printed on this document, or "Not found".',
    },
    parentOrGuardianName: {
      type: Type.STRING,
      description: "Father's, Mother's, or Guardian's name exactly as printed, or \"Not found\".",
    },
    address: {
      type: Type.STRING,
      description: 'Residential address if printed on this document, or "Not found".',
    },
    otherRelevantDetails: {
      type: Type.STRING,
      description: 'Non-sensitive application details (such as category, course, academic year, or board), or "Not found". Never include Aadhaar numbers, bank account numbers, or sensitive ID numbers.',
    },
    uncertainFields: {
      type: Type.ARRAY,
      description: 'Fields on this document that were blurry, smudged, cut off, or difficult to read reliably.',
      items: {
        type: Type.OBJECT,
        properties: {
          field: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['field', 'reason'],
      },
    },
  },
  required: [
    'documentType',
    'fullName',
    'dateOfBirth',
    'parentOrGuardianName',
    'address',
    'otherRelevantDetails',
    'uncertainFields',
  ],
};

async function analyzeDocument({ filePath, mimeType, originalName, category, language }) {
  const ai = createClient();
  const safeLanguage = normalizeLanguage(language);
  const fileBuffer = await fs.promises.readFile(filePath);
  const base64Data = fileBuffer.toString('base64');

  const systemInstruction = [
    'You are FormSaathi AI, an assistive document explainer built to help students and citizens understand scholarship, college admission, and government application forms.',
    getLanguageInstruction(safeLanguage),
    'CRITICAL ACCURACY RULES:',
    '1. Base your analysis strictly on the actual uploaded document.',
    '2. NEVER invent eligibility criteria, deadlines, fees, required documents, or official rules that are not present in the document.',
    '3. If the document does not list required documents, leave requiredDocuments empty and clearly note in missingOrUnclearInfo that required supporting documents were not listed in the uploaded file.',
    '4. If parts of the image or PDF are blurry, cut off, or not an application form, say so honestly in documentSummary and missingOrUnclearInfo.',
    '5. Never claim the application has been submitted or approved.',
  ].join('\n');

  const prompt = [
    `Selected Application Category: ${category || 'General Application'}`,
    `Uploaded File Name: ${originalName}`,
    `Preferred Output Language: ${safeLanguage}`,
    '',
    'Carefully read the uploaded document and produce a complete, beginner-friendly JSON breakdown:',
    '- Identify the documentType and formPurpose.',
    '- Extract important information actually stated in the document.',
    '- Explain difficult form fields in simple language and state clearly what information the applicant needs to enter.',
    '- List only the supporting documents explicitly mentioned as required or optional in the uploaded document.',
    '- Highlight missing, partial, or unclear information.',
    '- Provide helpfulNextSteps for the applicant without inventing official rules.',
    '- Generate a practical checklist strictly based on the uploaded document (do not assume generic documents unless mentioned in the document, though you may include form-completion tasks for sections visibly present on the form).',
    '- Provide extractedContext in clear factual detail so the user can ask follow-up questions later.',
  ].join('\n');

  try {
    const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                data: base64Data,
                mimeType,
              },
            },
          ],
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: ANALYSIS_SCHEMA,
        temperature: 0.2,
      },
    }));

    const text = response.text;
    if (!text) {
      throw new Error('Gemini returned an empty response for this document.');
    }

    const parsed = JSON.parse(text);
    return {
      ...parsed,
      language: safeLanguage,
      modelUsed,
    };
  } catch (error) {
    const mapped = mapGeminiError(error);
    const err = new Error(mapped.message);
    err.statusCode = mapped.statusCode;
    throw err;
  }
}

async function answerDocumentQuestion({
  question,
  language,
  category,
  applicationName,
  analysis,
  chatHistory,
}) {
  const ai = createClient();
  const safeLanguage = normalizeLanguage(language);

  const systemInstruction = [
    'You are FormSaathi AI, a patient and helpful assistant guiding students and citizens through application forms.',
    getLanguageInstruction(safeLanguage),
    'RULES:',
    '1. Answer using short, simple, easy-to-read sentences or bullet points.',
    '2. Rely strictly on the provided document analysis and extracted document context when answering questions about this specific form.',
    '3. If the user asks what a general term means (for example, "Income certificate kya hota hai?"), give a simple, accurate general explanation of what that document/term is, while reminding them to check their specific form/official portal for issuing authority rules.',
    '4. NEVER invent official eligibility rules, dates, income limits, or required documents that are not in the uploaded document context.',
    '5. If something is not mentioned in the uploaded document, state clearly: it is not shown in the uploaded document, and advise checking the official instructions.',
    '6. Never state or imply that the application has been submitted.',
  ].join('\n');

  const contextBlock = analysis
    ? JSON.stringify(
        {
          applicationName: applicationName || analysis.suggestedTitle,
          category: category || 'Application',
          documentType: analysis.documentType || analysis.formTypeAndPurpose,
          formPurpose: analysis.formPurpose || analysis.formTypeAndPurpose,
          documentSummary: analysis.documentSummary,
          importantInformation: analysis.importantInformation,
          fieldExplanations: analysis.fieldExplanations,
          requiredDocuments: analysis.requiredDocuments,
          missingOrUnclearInfo: analysis.missingOrUnclearInfo,
          helpfulNextSteps: analysis.helpfulNextSteps,
          extractedContext: analysis.extractedContext,
        },
        null,
        2
      )
    : 'No document has been uploaded yet for this session. Tell the user gently to upload their PDF or image form in the Document Upload tab for document-specific answers, while still answering general terminology questions honestly without inventing official rules.';

  const recentHistory = sanitizeChatHistory(chatHistory);
  const contents = [
    {
      role: 'user',
      parts: [
        {
          text: `Document Reference Context (do not invent details outside this when answering about the user's form):\n${contextBlock}`,
        },
      ],
    },
    {
      role: 'model',
      parts: [
        {
          text: 'Understood. I will answer strictly based on the uploaded document context in simple language and never invent official requirements.',
        },
      ],
    },
  ];

  for (const item of recentHistory) {
    if (!item || !item.text) continue;
    contents.push({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(item.text) }],
    });
  }

  contents.push({
    role: 'user',
    parts: [{ text: question }],
  });

  try {
    const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
      model,
      contents,
      config: {
        systemInstruction,
        temperature: 0.3,
      },
    }));

    const reply = response.text?.trim();
    if (!reply) {
      throw new Error('Gemini returned an empty reply.');
    }

    return {
      reply,
      language: safeLanguage,
      modelUsed,
    };
  } catch (error) {
    const mapped = mapGeminiError(error);
    const err = new Error(mapped.message);
    err.statusCode = mapped.statusCode;
    throw err;
  }
}

async function localizeAnalysis({ analysis, targetLanguage }) {
  const ai = createClient();
  const safeLanguage = normalizeLanguage(targetLanguage);

  const systemInstruction = [
    'You are FormSaathi AI.',
    getLanguageInstruction(safeLanguage),
    'Translate and simplify the provided JSON form analysis into the target language without adding, removing, or inventing any facts, eligibility rules, or requirements.',
    'Keep extractedContext accurate and factual.',
  ].join('\n');

  try {
    const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Localize this existing form analysis into ${safeLanguage} while preserving all facts:\n${JSON.stringify(analysis)}`,
            },
          ],
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: ANALYSIS_SCHEMA,
        temperature: 0.1,
      },
    }));

    const text = response.text;
    if (!text) {
      throw new Error('Gemini returned an empty response while updating language.');
    }

    return {
      ...JSON.parse(text),
      language: safeLanguage,
      modelUsed,
    };
  } catch (error) {
    const mapped = mapGeminiError(error);
    const err = new Error(mapped.message);
    err.statusCode = mapped.statusCode;
    throw err;
  }
}

async function extractSingleDocumentFields(ai, file) {
  const buffer = await fs.promises.readFile(file.path);
  const systemInstruction = [
    'You are an accurate OCR and structured field extractor for FormSaathi AI.',
    'STRICT EXTRACTION RULES:',
    '1. Extract ONLY text clearly visible in this single document.',
    '2. Preserve the EXACT spelling, punctuation, and date text shown on the document (do not auto-correct typos!).',
    '3. If a field is absent, unreadable, or not present in this document, output literally "Not found". Never guess missing values.',
    '4. PRIVACY RULE: NEVER extract or include Aadhaar numbers, bank account numbers, IFSC codes, PAN numbers, or sensitive government ID numbers in any field.',
    '5. If any extracted field is blurry, partially cut off, or hard to read, add an entry to uncertainFields explaining which field and why.',
  ].join('\n');

  const { response, modelUsed } = await generateWithFallback(ai, (model) => ({
    model,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: `Extract documentType, fullName, dateOfBirth, parentOrGuardianName, address, otherRelevantDetails, and uncertainFields from "${file.originalname}".`,
          },
          {
            inlineData: {
              data: buffer.toString('base64'),
              mimeType: file.mimetype,
            },
          },
        ],
      },
    ],
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: DOCUMENT_EXTRACTION_SCHEMA,
      temperature: 0,
    },
  }));

  const text = response.text;
  if (!text) {
    throw new Error(`Gemini returned an empty extraction response for "${file.originalname}".`);
  }

  const parsed = JSON.parse(text);
  const cleanField = (val) =>
    typeof val === 'string' && val.trim() ? val.trim() : 'Not found';

  return {
    extraction: {
      fileName: file.originalname,
      documentType: cleanField(parsed.documentType),
      fullName: cleanField(parsed.fullName),
      dateOfBirth: cleanField(parsed.dateOfBirth),
      parentOrGuardianName: cleanField(parsed.parentOrGuardianName),
      address: cleanField(parsed.address),
      otherRelevantDetails: cleanField(parsed.otherRelevantDetails),
      uncertainFields: Array.isArray(parsed.uncertainFields)
        ? parsed.uncertainFields
        : [],
    },
    modelUsed,
  };
}

async function detectDocumentMismatches({
  files,
  language,
}) {
  const ai = createClient();
  const safeLanguage = normalizeLanguage(language);

  if (!Array.isArray(files) || files.length < 2) {
    const err = new Error('Please upload at least 2 documents to compare.');
    err.statusCode = 400;
    throw err;
  }

  try {
    const results = [];
    for (const file of files) {
      results.push(await extractSingleDocumentFields(ai, file));
    }
    const extractedDocuments = results.map((r) => r.extraction);
    const modelsUsed = Array.from(new Set(results.map((r) => r.modelUsed)));

    // Perform all comparisons deterministically on the backend (not invented by AI).
    const comparison = compareExtractedDocuments(extractedDocuments, safeLanguage);

    return {
      ...comparison,
      language: safeLanguage,
      modelUsed: modelsUsed.join(', '),
      comparedAt: new Date().toISOString(),
    };
  } catch (error) {
    const mapped = mapGeminiError(error);
    const err = new Error(mapped.message);
    err.statusCode = mapped.statusCode;
    throw err;
  }
}

module.exports = {
  SUPPORTED_LANGUAGES,
  getModelName,
  isGeminiConfigured,
  sanitizeErrorText,
  sanitizeChatHistory,
  analyzeDocument,
  answerDocumentQuestion,
  localizeAnalysis,
  detectDocumentMismatches,
};
