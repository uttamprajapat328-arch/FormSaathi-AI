const fs = require('fs');
const path = require('path');

const SCHOLARSHIPS_PATH = path.join(
  __dirname,
  '..',
  'data',
  'gujaratScholarships.json'
);

function getScholarships() {
  const raw = fs.readFileSync(SCHOLARSHIPS_PATH, 'utf8');
  return JSON.parse(raw);
}

function toOptionalNumber(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function formatInr(amount) {
  return `Rs. ${Number(amount).toLocaleString('en-IN')}`;
}

function evaluateSingleScholarship(scheme, profile) {
  const rules = scheme.rules || {};
  const matchingReasons = [];
  const unmetConditions = [];
  const missingInformation = [];
  let forceNeedsVerification = false;

  // 1. Domicile / State check
  if (rules.requiresGujaratDomicile) {
    if (!profile.stateOfDomicile) {
      missingInformation.push('State of domicile is not specified.');
      forceNeedsVerification = true;
    } else if (profile.stateOfDomicile === 'Gujarat') {
      matchingReasons.push('Applicant is a Gujarat domicile/resident.');
    } else {
      unmetConditions.push('Requires permanent domicile/residence in Gujarat.');
    }
  } else {
    matchingReasons.push('Open to eligible students across India (including Gujarat).');
  }

  // 2. Social Category check
  if (Array.isArray(rules.allowedCategories)) {
    if (!profile.category) {
      missingInformation.push('Social category is not specified.');
      forceNeedsVerification = true;
    } else if (rules.allowedCategories.includes(profile.category)) {
      matchingReasons.push(`Category "${profile.category}" is covered under scheme rules.`);
    } else {
      unmetConditions.push(
        `Limited to categories: ${rules.allowedCategories.join(', ')} (profile is "${profile.category}").`
      );
    }
  }

  // 3. Gender check
  if (Array.isArray(rules.allowedGenders) && rules.allowedGenders.length < 3) {
    if (!profile.gender) {
      missingInformation.push('Gender is not specified.');
      forceNeedsVerification = true;
    } else if (rules.allowedGenders.includes(profile.gender)) {
      matchingReasons.push(`Gender "${profile.gender}" meets scheme requirement.`);
    } else {
      unmetConditions.push(`Restricted to ${rules.allowedGenders.join(' / ')} applicants.`);
    }
  }

  // 4. Course Level & Fresh vs Postgraduate rule
  if (Array.isArray(rules.allowedCourseLevels)) {
    if (!profile.courseLevel) {
      missingInformation.push('Course level is not specified.');
      forceNeedsVerification = true;
    } else if (rules.allowedCourseLevels.includes(profile.courseLevel)) {
      if (
        rules.freshOnlyUndergraduate &&
        profile.courseLevel === 'Postgraduate' &&
        profile.academicYear !== '2nd+ Year (Renewal)'
      ) {
        unmetConditions.push(
          'Fresh PM-USP CSSS awards are only for 1st-year Undergraduate Degree students; Postgraduate coverage applies only to existing UG CSSS renewals.'
        );
      } else {
        matchingReasons.push(`Course level "${profile.courseLevel}" is eligible.`);
      }
    } else {
      unmetConditions.push(
        `Applies to ${rules.allowedCourseLevels.join(', ')} courses (profile is "${profile.courseLevel}").`
      );
    }
  }

  // 5. Academic Year check
  if (Array.isArray(rules.allowedAcademicYears)) {
    if (!profile.academicYear) {
      missingInformation.push(
        'Current academic year (Fresh / Lateral Entry / Renewal) is not specified.'
      );
      forceNeedsVerification = true;
    } else if (rules.allowedAcademicYears.includes(profile.academicYear)) {
      matchingReasons.push(`Academic year "${profile.academicYear}" fits fresh application criteria.`);
    } else {
      unmetConditions.push(
        `Fresh applications require ${rules.allowedAcademicYears.join(' or ')} (verify renewal rules separately on official portal).`
      );
    }
  } else if (
    rules.renewalRequiresManualVerification &&
    profile.academicYear === '2nd+ Year (Renewal)'
  ) {
    missingInformation.push(
      'Renewal requires passing the previous academic year, attendance compliance, and prior-year selection/renewal verification on the official portal.'
    );
    forceNeedsVerification = true;
  }

  // 6. Technical / AICTE-approved check
  if (rules.requiresTechnicalAicte) {
    if (profile.isTechnicalAicte === 'Yes') {
      matchingReasons.push('Enrolled in an AICTE-approved technical course/institute.');
    } else if (profile.isTechnicalAicte === 'No') {
      unmetConditions.push(
        'Requires admission in an AICTE-approved technical degree or diploma course.'
      );
    } else {
      missingInformation.push(
        'Whether the course/college is AICTE-approved is not confirmed ("Not sure" or blank).'
      );
      forceNeedsVerification = true;
    }
  }

  // 7. Annual Family Income check (including Digital Gujarat higher-slab sub-scheme handling)
  if (rules.maxAnnualIncomeInr !== null && rules.maxAnnualIncomeInr !== undefined) {
    if (profile.annualFamilyIncome === null) {
      missingInformation.push(
        `Annual family income not provided (standard ceiling: ${formatInr(rules.maxAnnualIncomeInr)}).`
      );
      forceNeedsVerification = true;
    } else if (profile.annualFamilyIncome <= rules.maxAnnualIncomeInr) {
      matchingReasons.push(
        `Annual family income (${formatInr(profile.annualFamilyIncome)}) is within the ${formatInr(rules.maxAnnualIncomeInr)} limit.`
      );
    } else if (
      rules.extendedSlabMaxInr &&
      profile.annualFamilyIncome <= rules.extendedSlabMaxInr
    ) {
      missingInformation.push(
        `Income (${formatInr(profile.annualFamilyIncome)}) exceeds the standard ${formatInr(rules.maxAnnualIncomeInr)} ceiling; verify on digitalgujarat.gov.in whether a girl-student or higher-slab state sub-scheme (up to ${formatInr(rules.extendedSlabMaxInr)}) applies.`
      );
      forceNeedsVerification = true;
    } else {
      unmetConditions.push(
        `Annual family income (${formatInr(profile.annualFamilyIncome)}) exceeds the ${formatInr(rules.extendedSlabMaxInr || rules.maxAnnualIncomeInr)} limit.`
      );
    }
  }

  // 8. Academic Percentile / Percentage checks by course level
  if (profile.courseLevel === 'Diploma' && rules.minClass10Percentile !== null) {
    if (profile.class10Percentile === null) {
      missingInformation.push(
        `Class 10th percentile not provided (minimum required: ${rules.minClass10Percentile} percentile).`
      );
      forceNeedsVerification = true;
    } else if (profile.class10Percentile >= rules.minClass10Percentile) {
      matchingReasons.push(
        `Class 10th percentile (${profile.class10Percentile}) meets >= ${rules.minClass10Percentile} percentile requirement.`
      );
    } else {
      unmetConditions.push(
        `Class 10th percentile (${profile.class10Percentile}) is below ${rules.minClass10Percentile} percentile.`
      );
    }
  } else if (
    profile.courseLevel === 'Diploma-to-Degree (D2D)' &&
    rules.minDiplomaPercent !== null
  ) {
    if (profile.diplomaPercentage === null) {
      missingInformation.push(
        `Diploma percentage not provided (minimum required: ${rules.minDiplomaPercent}%).`
      );
      forceNeedsVerification = true;
    } else if (profile.diplomaPercentage >= rules.minDiplomaPercent) {
      matchingReasons.push(
        `Diploma percentage (${profile.diplomaPercentage}%) meets >= ${rules.minDiplomaPercent}% requirement.`
      );
    } else {
      unmetConditions.push(
        `Diploma percentage (${profile.diplomaPercentage}%) is below ${rules.minDiplomaPercent}%.`
      );
    }
  } else if (
    (profile.courseLevel === 'Undergraduate Degree' ||
      profile.courseLevel === 'Postgraduate' ||
      !profile.courseLevel) &&
    rules.minClass12Percentile !== null
  ) {
    if (profile.class12Percentile === null) {
      missingInformation.push(
        `Class 12th percentile not provided (minimum required: ${rules.minClass12Percentile} percentile).`
      );
      forceNeedsVerification = true;
    } else if (profile.class12Percentile >= rules.minClass12Percentile) {
      matchingReasons.push(
        `Class 12th percentile (${profile.class12Percentile}) meets >= ${rules.minClass12Percentile} percentile requirement.`
      );
    } else {
      unmetConditions.push(
        `Class 12th percentile (${profile.class12Percentile}) is below ${rules.minClass12Percentile} percentile.`
      );
    }
  }

  // 9. Unverified target-group condition (e.g. CMSS vulnerable/priority categories)
  if (rules.requiresManualTargetGroupCheck) {
    missingInformation.push(
      'This scheme requires belonging to a designated priority/vulnerable group and meeting merit seat cutoffs, which are not collected in this profile.'
    );
    forceNeedsVerification = true;
  }

  // Surface unverified session deadlines & portal notes clearly
  if (Array.isArray(scheme.unavailableInfo)) {
    scheme.unavailableInfo.forEach((note) => missingInformation.push(note));
  }

  let status = 'Needs Verification';
  if (unmetConditions.length > 0) {
    status = 'Likely Not Eligible';
  } else if (!forceNeedsVerification) {
    status = 'Likely Eligible';
  }

  return {
    id: scheme.id,
    name: scheme.name,
    authority: scheme.authority,
    officialUrl: scheme.officialUrl,
    sourceUrls: scheme.sourceUrls || [scheme.officialUrl],
    lastVerified: scheme.lastVerified,
    status,
    matchingReasons,
    unmetConditions,
    missingInformation,
    requiredDocuments: scheme.requiredDocuments || [],
  };
}

function evaluateEligibility(rawProfile = {}) {
  const profile = {
    stateOfDomicile: String(rawProfile.stateOfDomicile || '').trim(),
    courseLevel: String(rawProfile.courseLevel || '').trim(),
    isTechnicalAicte: String(rawProfile.isTechnicalAicte || '').trim(),
    academicYear: String(rawProfile.academicYear || '').trim(),
    category: String(rawProfile.category || '').trim(),
    gender: String(rawProfile.gender || '').trim(),
    annualFamilyIncome: toOptionalNumber(rawProfile.annualFamilyIncome),
    class12Percentile: toOptionalNumber(rawProfile.class12Percentile),
    class10Percentile: toOptionalNumber(rawProfile.class10Percentile),
    diplomaPercentage: toOptionalNumber(rawProfile.diplomaPercentage),
  };

  const scholarships = getScholarships();
  const results = scholarships.map((scheme) =>
    evaluateSingleScholarship(scheme, profile)
  );

  const summary = {
    totalChecked: results.length,
    likelyEligible: results.filter((r) => r.status === 'Likely Eligible').length,
    needsVerification: results.filter((r) => r.status === 'Needs Verification').length,
    likelyNotEligible: results.filter((r) => r.status === 'Likely Not Eligible').length,
  };

  return {
    profile,
    summary,
    results,
    evaluatedAt: new Date().toISOString(),
    disclaimer:
      'Deterministic rule check based on official scheme guidelines verified on 2026-12-17. This is guidance only, not official eligibility or guaranteed approval.',
  };
}

module.exports = {
  getScholarships,
  evaluateEligibility,
};
