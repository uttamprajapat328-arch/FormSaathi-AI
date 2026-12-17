const path = require('path');
const express = require('express');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const aiRoutes = require('./routes/aiRoutes');
const { cleanupStaleUploads } = require('./middleware/upload');
const { sanitizeErrorText } = require('./services/geminiService');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// API routes
app.use('/api', aiRoutes);

// Serve static frontend files
app.use(express.static(FRONTEND_DIR));

// Fallback to index.html for frontend routes
app.use((req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'API endpoint not found.' });
  }
  return res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

// Global error handler
app.use((err, _req, res, _next) => {
  const safeMessage = sanitizeErrorText(err?.message || 'Internal server error.');
  console.error('Unhandled server error:', safeMessage);
  res.status(err.statusCode || 500).json({
    error: safeMessage,
  });
});

if (require.main === module) {
  cleanupStaleUploads().finally(() => {
    app.listen(PORT, () => {
      console.log(`FormSaathi AI server running at http://localhost:${PORT}`);
    });
  });
}

module.exports = app;
