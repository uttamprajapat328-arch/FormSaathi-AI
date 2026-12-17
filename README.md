# FormSaathi AI

**Tagline:** Making Applications Simple, Accessible & Intelligent.  
**Team Name:** CODECATALYST

FormSaathi AI is an AI-powered application assistant that helps students and citizens understand scholarship forms, college admission forms, and government application forms. Users can upload a PDF or document image (JPG/PNG), read plain-language explanations in **English**, **Hindi**, or **Gujarati**, ask follow-up questions, and track a personalized document checklist.

---

## Features

- **Home / Dashboard:** Clean white-and-blue workspace with quick access to **Scholarship Forms**, **College Admission**, and **Government Forms**, plus recent applications.
- **Document Upload:** Drag-and-drop or browse PDF, JPG, and PNG files (with client and server validation, magic-byte checking, and automatic temporary file deletion right after AI analysis).
- **AI Document Assistant (Google Gemini API):**
  - Identifies **Document Type** and **Form Purpose**
  - Extracts **Important Information** visibly stated in the document
  - Explains **Important Fields** in simple language and tells you what to enter
  - Lists **Required Documents** mentioned in the form
  - Highlights **Missing or Unclear Information**
  - Suggests **Helpful Next Steps**
  - Interactive Q&A chat in **English**, **Hindi**, and **Gujarati**
- **Smart Checklist:** Auto-generated from the actual uploaded document, with interactive completion tracking, progress bar, Pending/Completed filters, and custom item creation/removal.
- **My Applications:** Persistent browser history (`localStorage`) so users can reopen and continue applications across refreshes without storing uploaded documents permanently on the server.

---

## Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **Backend:** Node.js, Express.js, Multer
- **AI Integration:** Official `@google/genai` SDK (`gemini-2.5-flash` by default, configurable via `.env`)

---

## Project Structure

```text
Formsathi_ai/
├── backend/
│   ├── middleware/
│   │   └── upload.js          # Multer upload config, type/size/magic-byte validation & temp file cleanup
│   ├── routes/
│   │   └── aiRoutes.js        # /api/health, /api/analyze, /api/chat, /api/localize
│   ├── services/
│   │   └── geminiService.js   # Official @google/genai integration & multi-language prompts
│   └── server.js              # Express server & static frontend serving
├── frontend/
│   ├── css/
│   │   └── styles.css         # White & Royal/Dark Blue responsive UI
│   ├── js/
│   │   ├── api.js             # Backend API client
│   │   ├── app.js             # UI navigation, upload, AI assistant, checklist, history
│   │   └── storage.js         # localStorage application & checklist persistence
│   └── index.html             # Main HTML5 application shell
├── .env.example               # Environment variable template
├── .gitignore
├── package.json
└── README.md
```

---

## Setup & Running Locally

### 1. Install dependencies
```bash
npm install
```

### 2. Configure your Gemini API key
1. Get a free Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Open the `.env` file in the project root (or copy `.env.example` to `.env`):
   ```env
   GEMINI_API_KEY=your_actual_gemini_api_key
   GEMINI_MODEL=gemini-2.5-flash
   PORT=3000
   MAX_FILE_SIZE_MB=10
   ```
3. Never commit `.env` or expose your API key in frontend code.

### 3. Start (or Restart) the Server
```bash
npm start
```
For development with auto-reload on file changes:
```bash
npm run dev
```
Then open `http://localhost:3000` in your browser.

---

## Privacy & Safety Notes

- Uploaded PDFs and images are stored only temporarily during Gemini processing and are **deleted immediately** from the server once analysis finishes.
- API keys are read strictly on the backend via environment variables (`process.env.GEMINI_API_KEY`).
- FormSaathi AI provides guidance based only on the uploaded document and does not officially submit applications. Always verify final requirements against official instructions.
