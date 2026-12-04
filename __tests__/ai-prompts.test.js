process.env.NODE_ENV = 'test';

// Mock firebase deps to prevent initializeApp side effects
jest.mock('firebase-admin', () => ({
  initializeApp: jest.fn(),
}));
jest.mock('firebase-admin/firestore', () => ({
  getFirestore: jest.fn(() => ({ collection: jest.fn() })),
  FieldValue: { increment: jest.fn(), serverTimestamp: jest.fn() },
}));
jest.mock('firebase-functions/v1', () => ({
  https: { onRequest: jest.fn() },
  runWith: jest.fn(() => ({ https: { onRequest: jest.fn() } })),
  config: jest.fn(() => ({})),
  pubsub: {
    schedule: jest.fn(() => ({
      timeZone: jest.fn(() => ({
        onRun: jest.fn(),
      })),
    })),
  },
}));

const { AI_PROMPTS } = require('../functions/index.js').__testing;

describe('AI_PROMPTS dispatch table', () => {
  const EXPECTED_KEYS = [
    'summarizer',
    'email-writer',
    'bio-generator',
    'product-description',
    'code-explainer',
    'meta-description',
    'ai-detector',
    'hardship-letter',
    'appeal-letter',
    'custody-document',
    'caregiver-report',
    'budget-planner',
    'resume-bullets',
    'tweet-generator',
    'paraphraser',
    'linkedin-post',
    'cold-email',
    'job-description',
    'press-release',
    'seo-title',
    'voice-writer',
    'child-support-calculator',
    'spousal-support-calculator',
    'med-administration-log',
    'behavioral-log',
    'insurance-denial-appeal',
    'landlord-tenant-letter',
    'payment-demand-letter',
    'ai-unemployment-appeal-letter',
    'ai-unemployment-hearing-prep-coach',
    'ai-eviction-notice-response-letter',
    'ai-irs-installment-agreement-letter',
    'ai-irs-offer-in-compromise-letter',
    'ai-irs-penalty-abatement-letter',
    'ai-ssdi-appeal-letter',
    'ai-performance-review-rebuttal-letter',
    'ai-irs-tax-debt-case-companion',
    'sap-appeal-letter',
    'utility-shutoff-letter',
    'cover-letter-generator',
    'resignation-letter-generator',
    'thesis-statement-generator',
    'business-name-generator',
    'dating-profile-writer',
    'wedding-vow-generator',
    'interview-answer-coach',
    'performance-review-writer',
    'obituary-writer',
    'eulogy-writer',
    'self-evaluation-writer',
    'meeting-notes-summarizer',
    'wedding-speech-writer',
    'poem-generator',
    'wedding-hashtag-generator',
    'icebreaker-generator',
    'toast-generator',
    'salary-negotiation-email-writer',
    'bedtime-story-generator',
    'letter-of-recommendation-writer',
    'baby-name-generator',
    'personal-statement-writer',
    'dream-interpreter',
    'apology-letter-generator',
    'complaint-letter-generator',
    'promotion-request-letter-writer',
    'rental-application-letter-writer',
    'roommate-agreement-builder',
    'jury-duty-letter-writer',
    'farewell-message-generator',
    'thank-you-note-generator',
    'condolence-message-generator',
    'study-plan-generator',
    'ai-logic-model-builder',
    'ai-medicare-advantage-medigap-explainer',
    'ai-medicare-decision-companion',
    'ai-rent-increase-negotiation-letter',
    'ai-severance-negotiation-letter',
    'ai-immigration-hardship-waiver-letter',
    'ai-pip-response-letter',
    'ai-fmla-request-letter',
    'ai-traffic-court-mitigation-letter',
    'ai-tenant-case-companion',
    'ai-grant-application-writer',
    'ai-rental-application-companion',
    'ai-goodwill-letter-writer',
    'ai-workplace-accommodation-companion',
    'ai-exit-interview-prep-coach',
    'ai-lemon-law-demand-letter',
    'ai-snap-benefits-appeal-letter',
    'ai-small-claims-court-prep-coach',
    'ai-ssdi-alj-hearing-prep-coach',
    'ai-workers-comp-hearing-prep-coach',
    'ai-debt-collection-defense-prep-coach',
    'ai-wage-garnishment-defense-prep-coach',
    'ai-military-discharge-upgrade-packet-builder',
    'ai-va-disability-board-hearing-prep-coach',
    'ai-immigration-court-hearing-prep-coach',
    'ai-special-education-due-process-hearing-prep-coach',
    'ai-borrower-defense-application-helper',
    'ai-student-loan-default-exit-planner',
    'ai-sf-86-questionnaire-prep-assistant',
    'ai-snap-recertification-prep-assistant',
    'ai-court-fee-waiver-packet-helper',
    'ai-fafsa-prep-assistant',
    'ai-bankruptcy-341-meeting-prep-coach',
    'ai-medicaid-renewal-prep-assistant',
    'ai-small-business-year-end-planner',
  ];

  const PARAM_DRIVEN_KEYS = ['child-support-calculator', 'spousal-support-calculator'];

  test('has exactly 107 keys', () => {
    expect(Object.keys(AI_PROMPTS).sort()).toEqual(EXPECTED_KEYS.sort());
  });

  describe.each(EXPECTED_KEYS)('tool: %s', toolId => {
    test('has gemini-3.1-pro-preview model', () => {
      expect(AI_PROMPTS[toolId].model).toBe('gemini-3.1-pro-preview');
    });
    test('build is a function', () => {
      expect(typeof AI_PROMPTS[toolId].build).toBe('function');
    });
    test('build interpolates input into prompt', () => {
      const prompt = AI_PROMPTS[toolId].build('TEST_INPUT_42', {});
      expect(typeof prompt).toBe('string');
      expect(prompt.length).toBeGreaterThan(50);
      if (!PARAM_DRIVEN_KEYS.includes(toolId)) {
        expect(prompt).toContain('TEST_INPUT_42');
      }
    });
  });

  test('does not describe a lump-sum OIC as a one-payment offer', () => {
    const prompt = AI_PROMPTS['ai-irs-offer-in-compromise-letter'].build('TEST_INPUT_42', {
      mode: 'lump-sum',
    });
    expect(prompt).toContain('Do not call it a one-payment offer');
    expect(prompt).not.toContain('proposes paying the offered amount in one payment');
  });

  test('requires the validated periodic OIC term in the request framing', () => {
    const prompt = AI_PROMPTS['ai-irs-offer-in-compromise-letter'].build('TEST_INPUT_42', {
      mode: 'periodic-payment',
    });
    expect(prompt).toContain('validated 6-to-24-month term');
  });

  test('supports all 4 modes in ai-workplace-accommodation-companion', () => {
    const planPrompt = AI_PROMPTS['ai-workplace-accommodation-companion'].build('TEST_INPUT_42', {
      mode: 'interactive-plan',
    });
    const reqPrompt = AI_PROMPTS['ai-workplace-accommodation-companion'].build('TEST_INPUT_42', {
      mode: 'accommodation-request',
    });
    const docPrompt = AI_PROMPTS['ai-workplace-accommodation-companion'].build('TEST_INPUT_42', {
      mode: 'provider-checklist',
    });
    const packPrompt = AI_PROMPTS['ai-workplace-accommodation-companion'].build('TEST_INPUT_42', {
      mode: 'complete-packet',
    });
    expect(planPrompt).toContain('INTERACTIVE PROCESS PLAN');
    expect(reqPrompt).toContain('Option A (primary) and Option B (alternative)');
    expect(docPrompt).toContain('DOCTOR DOCUMENTATION SHEET');
    expect(packPrompt).toContain('ACCOMMODATION CASE PACKET');
  });
});
