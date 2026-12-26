import { holded } from './holded';
import type { Integration } from './types';

export const integrations: Integration[] = [holded];
export const integration = (id: string) => integrations.find((i) => i.id === id);
