const express = require('express');
const {
  MAX_FILE_SIZE_MB,
  uploadSingleDocument,
  uploadMultipleDocuments,
  validateMagicBytes,
  removeTempFile,
  removeTempFiles,
} = require('../middleware/upload');
const {
  SUPPORTED_LANGUAGES,
  getModelName,
  isGeminiConfigured,
  sanitizeChatHistory,
  analyzeDocument,
  answerDocumentQuestion,
  localizeAnalysis,
  detectDocumentMismatches,
} = require('../services/geminiService');
const {
  getScholarships,
  evaluateEligibility,
} = require('../services/eligibilityService');

const router = express.Router();

router.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'FormSaathi AI Backend',
    geminiConfigured: isGeminiConfigured(),
    model: getModelName(),
    maxFileSizeMb: MAX_FILE_SIZE_MB,
    supportedLanguages: Array.from(SUPPORTED_LANGUAGES),
  });
});

router.post('/analyze', uploadSingleDocument, async (req, res) => {
  const uploadedFile = req.file;

  if (!uploadedFile) {
    return res.status(400).json({
      error: 'Please choose a PDF, JPG, or PNG file to upload.',
    });
  }

  try {
    const validSignature = await validateMagicBytes(
      uploadedFile.path,
      uploadedFile.mimetype
    );
    if (!validSignature) {
      return res.status(400).json({
        error:
          'The uploaded file content does not match its file extension. Please upload a valid PDF, JPG, or PNG document.',
      });
    }

    const category = (req.body.category || 'Scholarship Forms').trim();
    const language = (req.body.language || 'English').trim();

    const analysis = await analyzeDocument({
      filePath: uploadedFile.path,
      mimeType: uploadedFile.mimetype,
      originalName: uploadedFile.originalname,
      category,
      language,
    });

    return res.json({
      file: {
        name: uploadedFile.originalname,
        size: uploadedFile.size,
        mimeType: uploadedFile.mimetype,
      },
      analysis,
    });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    return res.status(statusCode).json({
      error: error.message || 'Failed to analyze the uploaded document.',
    });
  } finally {
    // Do not store uploaded documents permanently; remove temporary file immediately.
    await removeTempFile(uploadedFile.path);
  }
});

router.post('/chat', async (req, res) => {
  const {
    question,
    language = 'English',
    category = '',
    applicationName = '',
    analysis = null,
    chatHistory = [],
  } = req.body || {};

  if (!question || typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({
      error: 'Please enter a question for the AI Assistant.',
    });
  }

  if (question.trim().length > 1500) {
    return res.status(400).json({
      error: 'Question is too long. Please keep it under 1500 characters.',
    });
  }

  if (chatHistory !== undefined && !Array.isArray(chatHistory)) {
    return res.status(400).json({
      error: 'Invalid chatHistory format. Expected an array.',
    });
  }

  const sanitizedHistory = sanitizeChatHistory(chatHistory);

  try {
    const result = await answerDocumentQuestion({
      question: question.trim(),
      language,
      category,
      applicationName,
      analysis,
      chatHistory: sanitizedHistory,
    });

    return res.json(result);
  } catch (error) {
    const statusCode = error.statusCode || 500;
    return res.status(statusCode).json({
      error: error.message || 'Unable to generate an answer right now.',
    });
  }
});

router.post('/localize', async (req, res) => {
  const { analysis, language = 'English' } = req.body || {};

  if (!analysis || typeof analysis !== 'object') {
    return res.status(400).json({
      error: 'Valid document analysis data is required to translate.',
    });
  }

  try {
    const localized = await localizeAnalysis({
      analysis,
      targetLanguage: language,
    });

    return res.json({ analysis: localized });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    return res.status(statusCode).json({
      error: error.message || 'Unable to translate the analysis.',
    });
  }
});

router.post('/mismatch-check', uploadMultipleDocuments, async (req, res) => {
  const uploadedFiles = Array.isArray(req.files) ? req.files : [];

  if (uploadedFiles.length < 2) {
    await removeTempFiles(uploadedFiles);
    return res.status(400).json({
      error: 'Please upload at least 2 PDF, JPG, or PNG documents to compare.',
    });
  }

  try {
    for (const file of uploadedFiles) {
      const validSignature = await validateMagicBytes(file.path, file.mimetype);
      if (!validSignature) {
        return res.status(400).json({
          error: `File "${file.originalname}" content does not match its extension. Please upload valid PDF, JPG, or PNG files.`,
        });
      }
    }

    const language = (req.body.language || 'English').trim();
    const applicationName = (req.body.applicationName || '').trim();
    const category = (req.body.category || '').trim();

    const comparison = await detectDocumentMismatches({
      files: uploadedFiles,
      language,
      applicationName,
      category,
    });

    return res.json({
      files: uploadedFiles.map((f) => ({
        name: f.originalname,
        size: f.size,
        mimeType: f.mimetype,
      })),
      comparison,
    });
  } catch (error) {
    const statusCode = error.statusCode || 500;
    return res.status(statusCode).json({
      error: error.message || 'Failed to compare the uploaded documents.',
    });
  } finally {
    // Never keep uploaded user documents permanently on the server.
    await removeTempFiles(uploadedFiles);
  }
});

router.get('/scholarships', (_req, res) => {
  try {
    return res.json({ scholarships: getScholarships() });
  } catch (error) {
    return res.status(500).json({
      error: error.message || 'Unable to load scholarship rules.',
    });
  }
});

router.post('/eligibility-check', (req, res) => {
  const profile = req.body;
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    return res.status(400).json({
      error: 'Valid student profile object is required.',
    });
  }

  for (const field of ['class12Percentile', 'class10Percentile', 'diplomaPercentage']) {
    const val = profile[field];
    if (val !== undefined && val !== null && val !== '') {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return res.status(400).json({
          error: `${field} must be a number between 0 and 100.`,
        });
      }
    }
  }

  if (
    profile.annualFamilyIncome !== undefined &&
    profile.annualFamilyIncome !== null &&
    profile.annualFamilyIncome !== ''
  ) {
    const inc = Number(profile.annualFamilyIncome);
    if (!Number.isFinite(inc) || inc < 0) {
      return res.status(400).json({
        error: 'annualFamilyIncome must be a valid non-negative number.',
      });
    }
  }

  try {
    const report = evaluateEligibility(profile);
    return res.json(report);
  } catch (error) {
    return res.status(500).json({
      error: error.message || 'Failed to evaluate scholarship eligibility.',
    });
  }
});

module.exports = router;
