# apps/worker

BullMQ processor process for domain events, automation executions, scheduled messages,
webhook follow-up and reports. No public HTTP port; no user sessions. Planned in Phase 0/5.

Every job carries `organizationId`; the worker re-validates it against the referenced entity.
