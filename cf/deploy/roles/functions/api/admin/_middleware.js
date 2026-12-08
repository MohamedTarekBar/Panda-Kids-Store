import { auditedRequest } from '../_audit.js';
import { permGuard } from '../_permguard.js';
// permGuard first: a request that is refused costs one cached auth lookup and nothing else.
export const onRequest = [permGuard, auditedRequest];
