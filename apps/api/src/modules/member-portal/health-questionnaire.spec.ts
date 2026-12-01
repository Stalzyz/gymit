import { describe, expect, it } from 'vitest';
import { validateHealthQuestionnaireAnswers } from './health-questionnaire';

const accepted = {
  emergency_contact_name: 'Emergency Contact',
  emergency_contact_phone: '+919876543210',
  medical_flags: [],
  confirm_responses: true,
  exercise_programme: true,
  notify_immediately: true,
  assumption_of_risk: true,
  assume_liability: true,
};

describe('health questionnaire validation', () => {
  it('accepts a complete low-risk submission', () => {
    expect(validateHealthQuestionnaireAnswers(accepted).riskFlag).toBe(false);
  });

  it('marks medical selections as a risk without blocking submission', () => {
    expect(
      validateHealthQuestionnaireAnswers({
        ...accepted,
        medical_flags: ['asthma'],
      }).riskFlag,
    ).toBe(true);
  });

  it('requires every consent statement', () => {
    expect(() =>
      validateHealthQuestionnaireAnswers({
        ...accepted,
        assume_liability: false,
      }),
    ).toThrow();
  });

  it('rejects unknown fields and medical values', () => {
    expect(() =>
      validateHealthQuestionnaireAnswers({ ...accepted, unexpected: 'value' }),
    ).toThrow();
    expect(() =>
      validateHealthQuestionnaireAnswers({ ...accepted, medical_flags: ['unknown'] }),
    ).toThrow();
  });
});
