import { AsyncLocalStorage } from 'async_hooks';

export interface RequestContextData {
  /** Route parametridagi `:id` (update paytida validatorlar joriy yozuvni chiqarib tashlashi uchun) */
  paramId?: number;
}

export const requestContext = new AsyncLocalStorage<RequestContextData>();
