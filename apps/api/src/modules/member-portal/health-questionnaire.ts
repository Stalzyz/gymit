import { BadRequestException } from '@nestjs/common';

export const HEALTH_QUESTIONNAIRE_VERSION = 1;

export const HEALTH_QUESTIONNAIRE_FIELDS = [
  {
    key: 'emergency_contact_name',
    label: 'Emergency contact name',
    type: 'text',
    required: true,
  },
  {
    key: 'emergency_contact_phone',
    label: 'Emergency contact phone',
    type: 'phone',
    required: true,
  },
  {
    key: 'allergies_or_health_considerations',
    label: 'Allergies or other special health considerations',
    type: 'textarea',
    required: false,
  },
  {
    key: 'medical_flags',
    label: 'Health screening concerns',
    type: 'multi-select',
    required: false,
    options: [
      ['reason_not_exercise', 'A reason I should not exercise or increase physical activity'],
      ['recovering', 'Recovering from an illness, injury or operation'],
      ['pregnant', 'Pregnant'],
      ['not_active', 'Not used to being physically active'],
      ['asthma', 'Asthma'],
      ['doctor_heart', 'A doctor has advised restrictions because of a heart condition'],
      ['pain_chest', 'Chest pain during physical activity'],
      ['recent_chest_pain', 'Recent chest pain while not exercising'],
      ['bone_joint_problems', 'Bone or joint problems worsened by activity'],
      ['medication_blood_heart', 'Medication for blood pressure or a heart condition'],
      ['other_reasons', 'Another reason to avoid physical activity'],
    ].map(([value, label]) => ({ value, label })),
  },
  {
    key: 'confirm_responses',
    label: 'I confirm that my responses are accurate',
    type: 'checkbox',
    required: true,
  },
  {
    key: 'exercise_programme',
    label: 'I will seek professional advice about safe exercise if I have health concerns',
    type: 'checkbox',
    required: true,
  },
  {
    key: 'notify_immediately',
    label: 'I will notify the gym immediately if my health changes',
    type: 'checkbox',
    required: true,
  },
  {
    key: 'assumption_of_risk',
    label: 'I understand and accept the risks of participating in physical activity',
    type: 'checkbox',
    required: true,
  },
  {
    key: 'assume_liability',
    label: 'I understand that I should consult a doctor if I am in doubt',
    type: 'checkbox',
    required: true,
  },
] as const;

const medicalFlagValues = new Set(
  (HEALTH_QUESTIONNAIRE_FIELDS.find((field) => field.key === 'medical_flags')?.options ?? [])
    .map((option) => option.value),
);

const requiredCheckboxes = HEALTH_QUESTIONNAIRE_FIELDS
  .filter((field) => field.required && field.type === 'checkbox')
  .map((field) => field.key);

export type HealthQuestionnaireAnswers = Record<string, unknown>;

export function validateHealthQuestionnaireAnswers(
  answers: HealthQuestionnaireAnswers,
): { answers: HealthQuestionnaireAnswers; riskFlag: boolean } {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    throw new BadRequestException({
      code: 'HEALTH_QUESTIONNAIRE_INVALID',
      message: 'Questionnaire answers must be an object',
    });
  }

  const allowedKeys = new Set<string>(HEALTH_QUESTIONNAIRE_FIELDS.map((field) => field.key));
  for (const key of Object.keys(answers)) {
    if (!allowedKeys.has(key)) {
      throw new BadRequestException({
        code: 'HEALTH_QUESTIONNAIRE_INVALID',
        message: `Unknown questionnaire field: ${key}`,
      });
    }
  }

  for (const key of requiredCheckboxes) {
    if (answers[key] !== true) {
      throw new BadRequestException({
        code: 'HEALTH_QUESTIONNAIRE_CONSENT_REQUIRED',
        message: 'All required health and consent statements must be accepted',
      });
    }
  }

  const medicalFlags = answers.medical_flags;
  if (
    medicalFlags !== undefined &&
    (!Array.isArray(medicalFlags) ||
      medicalFlags.some((value) => typeof value !== 'string' || !medicalFlagValues.has(value)))
  ) {
    throw new BadRequestException({
      code: 'HEALTH_QUESTIONNAIRE_INVALID',
      message: 'Health screening selections are invalid',
    });
  }

  for (const field of HEALTH_QUESTIONNAIRE_FIELDS.filter((item) => item.required && item.type !== 'checkbox')) {
    const value = answers[field.key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new BadRequestException({
        code: 'HEALTH_QUESTIONNAIRE_REQUIRED',
        message: `${field.label} is required`,
      });
    }
  }

  const riskFlag = Array.isArray(medicalFlags) && medicalFlags.length > 0;
  return { answers, riskFlag };
}
