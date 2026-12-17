const COMPARABLE_FIELDS = [
  { key: 'fullName', label: 'Full Name' },
  { key: 'dateOfBirth', label: 'Date of Birth' },
  { key: 'parentOrGuardianName', label: "Father's / Mother's Name" },
  { key: 'address', label: 'Address' },
  { key: 'otherRelevantDetails', label: 'Other Relevant Details' },
];

const MISSING_TOKENS = new Set([
  '',
  'not found',
  'not shown',
  'n/a',
  'na',
  'none',
  'null',
  'unknown',
  'unavailable',
  '-',
  '—',
]);

const MONTHS = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function isMissingValue(value) {
  if (typeof value !== 'string') return true;
  const cleaned = value.trim().toLowerCase();
  return MISSING_TOKENS.has(cleaned);
}

function normalizeWhitespaceAndCase(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeDateString(value) {
  const cleaned = normalizeWhitespaceAndCase(value).replace(/,/g, ' ');
  if (!cleaned) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  let m = cleaned.match(/^(\d{4})[\/.\-\s](\d{1,2})[\/.\-\s](\d{1,2})$/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  m = cleaned.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (m) {
    const first = Number(m[1]);
    const second = Number(m[2]);
    const year = Number(m[3]);
    // Assume Indian DD/MM/YYYY unless second > 12 and first <= 12
    let day = first;
    let month = second;
    if (second > 12 && first <= 12) {
      month = first;
      day = second;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD Month YYYY (e.g., 14 May 2005)
  m = cleaned.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (m && MONTHS[m[2]]) {
    const day = Number(m[1]);
    const month = MONTHS[m[2]];
    const year = Number(m[3]);
    if (day >= 1 && day <= 31) {
      return `${year}-${month}-${String(day).padStart(2, '0')}`;
    }
  }

  return cleaned;
}

function normalizeFieldValue(fieldKey, value) {
  if (fieldKey === 'dateOfBirth') {
    return normalizeDateString(value);
  }
  return normalizeWhitespaceAndCase(value);
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

function isLikelySpellingVariation(fieldKey, normA, normB) {
  if (fieldKey === 'dateOfBirth') {
    return false;
  }
  if (!normA || !normB) return false;

  const alphaA = normA.replace(/[^a-z0-9]/g, '');
  const alphaB = normB.replace(/[^a-z0-9]/g, '');
  if (alphaA && alphaA === alphaB) {
    return true;
  }

  // Same first & last token with missing/added middle name or initial
  const tokensA = normA.split(' ').filter(Boolean);
  const tokensB = normB.split(' ').filter(Boolean);
  if (
    tokensA.length >= 2 &&
    tokensB.length >= 2 &&
    tokensA[0] === tokensB[0] &&
    tokensA[tokensA.length - 1] === tokensB[tokensB.length - 1]
  ) {
    return true;
  }

  // Small edit distance relative to string length (e.g., typo like Kumar vs Kumr)
  const maxLen = Math.max(normA.length, normB.length);
  const dist = levenshtein(normA, normB);
  return maxLen >= 4 && dist <= Math.max(3, Math.floor(maxLen * 0.3));
}

function buildLocalizedMessages(language, fieldLabel, docA, docB, isSpelling, uncertainInvolved) {
  if (language === 'Hindi') {
    return {
      title: isSpelling
        ? `${fieldLabel} में संभावित वर्तनी (Spelling) अंतर`
        : `${fieldLabel} में अंतर मिला`,
      explanation: isSpelling
        ? `"${docA.fileName}" (${docA.value}) और "${docB.fileName}" (${docB.value}) के बीच ${fieldLabel} की वर्तनी या मध्य नाम में अंतर दिख रहा है। कृपया स्वयं जांचें।`
        : `"${docA.fileName}" (${docA.value}) और "${docB.fileName}" (${docB.value}) में ${fieldLabel} अलग-अलग है।${uncertainInvolved ? ' (एक दस्तावेज़ में OCR/पढ़ने में अनिश्चितता भी दर्ज की गई है।)' : ''}`,
      whyItMatters:
        'छात्रवृत्ति, कॉलेज और सरकारी पोर्टल आवेदन सत्यापन के समय नाम, जन्मतिथि या माता-पिता के नाम का मिलान करते हैं; अंतर होने पर फॉर्म अटक सकता है।',
      suggestedAction:
        'अपने मूल दस्तावेज़ों की जांच करें और आवेदन जमा करने से पहले पोर्टल निर्देशों के अनुसार सही जानकारी या सुधार करवाएं।',
    };
  }

  if (language === 'Gujarati') {
    return {
      title: isSpelling
        ? `${fieldLabel} માં સંભવિત સ્પેલિંગ તફાવત`
        : `${fieldLabel} માં તફાવત મળ્યો`,
      explanation: isSpelling
        ? `"${docA.fileName}" (${docA.value}) અને "${docB.fileName}" (${docB.value}) વચ્ચે ${fieldLabel} ના સ્પેલિંગ અથવા મધ્યમ નામમાં તફાવત જણાય છે. કૃપા કરીને જાતે ચકાસો.`
        : `"${docA.fileName}" (${docA.value}) અને "${docB.fileName}" (${docB.value}) માં ${fieldLabel} અલગ છે.${uncertainInvolved ? ' (એક દસ્તાવેજમાં OCR વાંચન અનિશ્ચિત નોંધાયું છે.)' : ''}`,
      whyItMatters:
        'શિષ્યવૃત્તિ, કોલેજ અને સરકારી પોર્ટલ ચકાસણી દરમિયાન નામ, જન્મ તારીખ અને વાલીના નામની સરખામણી કરે છે; તફાવત હોય તો અરજી અટકી શકે છે.',
      suggestedAction:
        'મૂળ દસ્તાવેજો તપાસો અને અરજી કરતા પહેલા સત્તાવાર સૂચનાઓ મુજબ સુધારો અથવા સ્પષ્ટતા કરો.',
    };
  }

  return {
    title: isSpelling
      ? `Possible ${fieldLabel} Spelling Variation`
      : `${fieldLabel} Mismatch Detected`,
    explanation: isSpelling
      ? `"${docA.fileName}" shows "${docA.value}" while "${docB.fileName}" shows "${docB.value}". This looks like a spelling or middle-name difference that requires human review.`
      : `"${docA.fileName}" shows "${docA.value}" whereas "${docB.fileName}" shows "${docB.value}".${uncertainInvolved ? ' Note: OCR uncertainty was also flagged on at least one document for this field.' : ''}`,
    whyItMatters:
      'Scholarship, college admission, and government portals compare applicant names, dates of birth, and guardian details across documents; inconsistencies can delay verification.',
    suggestedAction:
      'Verify against your original official documents and check whether a correction or supporting affidavit is required before applying.',
  };
}

function getSummaryAndDisclaimer(language, mismatchesCount, matchingCount) {
  const disclaimer =
    'This tool identifies possible inconsistencies. It does not authenticate documents or guarantee official acceptance.';

  if (language === 'Hindi') {
    const matchingSummary =
      mismatchesCount === 0
        ? matchingCount > 0
          ? `तुलना किए गए ${matchingCount} मुख्य फ़ील्ड मेल खाते हैं और कोई बड़ा अंतर नहीं मिला। फिर भी अंतिम आवेदन से पहले मूल दस्तावेज़ जांचें।`
          : 'अपलोड किए गए दस्तावेज़ों में तुलना के लिए पर्याप्त साझा फ़ील्ड नहीं मिले। कृपया नीचे निकाली गई जानकारी और अनुपलब्ध फ़ील्ड देखें।'
        : `अपलोड किए गए दस्तावेज़ों में ${mismatchesCount} संभावित अंतर मिले हैं। कृपया प्रत्येक बिंदु की समीक्षा करें।`;
    return { matchingSummary, disclaimer };
  }

  if (language === 'Gujarati') {
    const matchingSummary =
      mismatchesCount === 0
        ? matchingCount > 0
          ? `સરખાવેલા ${matchingCount} મુખ્ય ફીલ્ડ સુસંગત જણાય છે અને કોઈ તફાવત મળ્યો નથી. છતાં અરજી પહેલાં મૂળ દસ્તાવેજો તપાસો.`
          : 'અપલોડ કરેલા દસ્તાવેજોમાં સરખામણી માટે પૂરતા સામાન્ય ફીલ્ડ મળ્યા નથી. નીચેની વિગતો અને ખૂટતા ફીલ્ડ તપાસો.'
        : `અપલોડ કરેલા દસ્તાવેજોમાં ${mismatchesCount} સંભવિત તફાવતો મળ્યા છે. કૃપા કરીને દરેક મુદ્દાની સમીક્ષા કરો.`;
    return { matchingSummary, disclaimer };
  }

  const matchingSummary =
    mismatchesCount === 0
      ? matchingCount > 0
        ? `All ${matchingCount} comparable field(s) across your documents matched cleanly after normalization. Please still verify your originals manually.`
        : 'Not enough shared fields were visible across the uploaded documents to compare directly. Review the extracted details and missing fields below.'
      : `Found ${mismatchesCount} possible inconsistency/inconsistencies across your uploaded documents. Review each item below and mark as Resolved or Needs Review.`;

  return { matchingSummary, disclaimer };
}

function hasUncertainField(doc, fieldKey, fieldLabel) {
  const list = Array.isArray(doc.uncertainFields) ? doc.uncertainFields : [];
  const normKey = fieldKey.toLowerCase();
  const normLabel = fieldLabel.toLowerCase();
  return list.some((item) => {
    const f = String(item?.field || '').toLowerCase();
    return f && (f.includes(normKey) || f.includes(normLabel) || normLabel.includes(f));
  });
}

function compareExtractedDocuments(extractedDocuments, language = 'English') {
  const mismatches = [];
  const matchingFields = [];
  const missingFields = [];
  const uncertainOcrResults = [];

  for (const doc of extractedDocuments) {
    const uncertainList = Array.isArray(doc.uncertainFields) ? doc.uncertainFields : [];
    for (const u of uncertainList) {
      if (u && (u.field || u.reason)) {
        uncertainOcrResults.push({
          fileName: doc.fileName,
          field: u.field || 'General',
          reason: u.reason || 'Text was partially blurry or unclear.',
        });
      }
    }
  }

  for (const { key, label } of COMPARABLE_FIELDS) {
    const present = [];
    const missing = [];

    for (const doc of extractedDocuments) {
      const rawVal = doc[key];
      if (isMissingValue(rawVal)) {
        missing.push(doc.fileName);
      } else {
        present.push({
          fileName: doc.fileName,
          value: String(rawVal).trim(),
          normalized: normalizeFieldValue(key, rawVal),
          uncertain: hasUncertainField(doc, key, label),
        });
      }
    }

    if (present.length > 0 && missing.length > 0) {
      missingFields.push({
        field: label,
        presentIn: present.map((p) => ({ fileName: p.fileName, value: p.value })),
        missingIn: missing,
      });
    }

    if (present.length < 2) {
      continue;
    }

    const distinctNormalized = Array.from(new Set(present.map((p) => p.normalized)));
    if (distinctNormalized.length <= 1) {
      matchingFields.push({
        field: label,
        value: present[0].value,
        documents: present.map((p) => p.fileName),
      });
      continue;
    }

    // Compare distinct pairs deterministically so Document A vs Document B values are explicit
    const seenPairs = new Set();
    for (let i = 0; i < present.length; i += 1) {
      for (let j = i + 1; j < present.length; j += 1) {
        const docA = present[i];
        const docB = present[j];
        if (docA.normalized === docB.normalized) continue;

        const pairKey = `${docA.normalized}|||${docB.normalized}`;
        const reverseKey = `${docB.normalized}|||${docA.normalized}`;
        if (seenPairs.has(pairKey) || seenPairs.has(reverseKey)) continue;
        seenPairs.add(pairKey);

        const isSpelling = isLikelySpellingVariation(
          key,
          docA.normalized,
          docB.normalized
        );
        const uncertainInvolved = Boolean(docA.uncertain || docB.uncertain);
        const localized = buildLocalizedMessages(
          language,
          label,
          docA,
          docB,
          isSpelling,
          uncertainInvolved
        );

        mismatches.push({
          id: `mismatch_${key}_${i}_${j}`,
          field: label,
          fieldKey: key,
          mismatchType: isSpelling ? 'spelling_variation' : 'value_conflict',
          severity: isSpelling ? 'medium' : 'high',
          uncertainOcrInvolved: uncertainInvolved,
          title: localized.title,
          documentA: { fileName: docA.fileName, value: docA.value },
          documentB: { fileName: docB.fileName, value: docB.value },
          conflictingValues: present.map((p) => ({
            documentName: p.fileName,
            value: p.value,
          })),
          explanation: localized.explanation,
          whyItMatters: localized.whyItMatters,
          suggestedAction: localized.suggestedAction,
          reviewStatus: 'Needs Review',
          resolutionNote: '',
        });
      }
    }
  }

  const { matchingSummary, disclaimer } = getSummaryAndDisclaimer(
    language,
    mismatches.length,
    matchingFields.length
  );

  return {
    matchingSummary,
    disclaimer,
    extractedDocuments,
    mismatches,
    matchingFields,
    missingFields,
    uncertainOcrResults,
  };
}

module.exports = {
  COMPARABLE_FIELDS,
  normalizeWhitespaceAndCase,
  normalizeDateString,
  isMissingValue,
  compareExtractedDocuments,
};
