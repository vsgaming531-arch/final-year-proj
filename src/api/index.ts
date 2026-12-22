import { createMockApi } from './mock/createMockApi';
import type { OrchestratorApi } from './OrchestratorApi';

// A refresh starts it again, so nothing is kept between visits.
const mock = createMockApi();

/** The one place that chooses the backend. Replace this with another OrchestratorApi to leave the mock behind. */
export const api: OrchestratorApi = mock.api;

/** Used by the /dev page only. */
export const mockControl = mock.control;
