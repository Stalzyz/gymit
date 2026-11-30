import { messageOf, serverApi } from '../../../lib/api';
import AutomationBuilder from './automation-builder';

export const dynamic = 'force-dynamic';

export default async function AutomationPage() {
  const api = await serverApi();
  let workflows: Awaited<ReturnType<typeof api.automation.workflows>> = [];
  let error: string | null = null;

  try {
    workflows = await api.automation.workflows();
  } catch (cause) {
    error = messageOf(cause);
  }

  return <AutomationBuilder initialWorkflows={workflows} initialError={error} />;
}
