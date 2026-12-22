import { resetAutomationRuns } from './automations';
import { resetChat } from './chat';
import { resetReading } from './documents';
import { useToasts } from './ui';

/** Forgets what belongs to the person who was signed in. The theme and the sidebar belong to the computer, so they stay. */
export function clearUserState() {
  resetChat();
  resetAutomationRuns();
  resetReading();
  useToasts.setState({ toasts: [] });
}
