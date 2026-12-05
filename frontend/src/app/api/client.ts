export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL || 'http://localhost:9000/api';

/** Backend standart javob formati */
export interface ApiPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage?: boolean;
  hasPrevPage?: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  pagination?: ApiPagination;
}

interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  requiresAuth?: boolean;
  skipAuthRefresh?: boolean;
  signal?: AbortSignal;
}

/**
 * Backend sessiyani aniq rad etdimi (401/403)?
 * Faqat shunda tokenlar o'chiriladi va foydalanuvchi chiqariladi.
 * Tarmoq xatosi / 5xx (backend qayta ishga tushmoqda, baza o'chgan) — vaqtinchalik, sessiya saqlanadi.
 */
export const isAuthRejection = (err: unknown): boolean => {
  const status = (err as any)?.status;
  return (err as any)?.authRejected === true || status === 401 || status === 403;
};

/** Faqat brauzerdagi tokenlarni tozalash (backend ga logout yuborilmaydi) */
export const clearStoredTokens = () => {
  localStorage.removeItem('access_token');
  localStorage.removeItem('refresh_token');
  localStorage.removeItem('clinic_auth');
};

// Refresh token jarayonini boshqarish uchun flag
let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (error: any) => void;
}> = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else if (token) {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

export class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private getAuthHeaders(): Record<string, string> {
    const token = localStorage.getItem('access_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  private getDefaultHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  /**
   * Token refresh - 401 bo'lganda automatic refresh
   */
  private async refreshAccessToken(): Promise<string> {
    const refreshToken = localStorage.getItem('refresh_token');

    if (!refreshToken) {
      const err = new Error('Refresh token mavjud emas');
      (err as any).authRejected = true;
      throw err;
    }

    // Tarmoq xatosi (backend o'chiq / qayta ishga tushmoqda) — fetch o'zi throw qiladi;
    // bu vaqtinchalik holat, tokenlar o'chirilmaydi
    const response = await fetch(`${this.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: this.getDefaultHeaders(),
      body: JSON.stringify({ refreshToken }),
    });

    if (!response.ok) {
      const err = await this.buildError(response);
      if (isAuthRejection(err)) {
        // Refresh token rad etildi (muddati tugagan / sessiya bekor qilingan) — haqiqiy chiqish
        (err as any).authRejected = true;
        clearStoredTokens();
      }
      throw err;
    }

    const data = await response.json();
    if (!data.success || !data.data) {
      // 200, lekin kutilmagan format — vaqtinchalik xato deb hisoblanadi
      throw new Error('Token refresh failed');
    }

    const { accessToken, refreshToken: newRefreshToken } = data.data;
    localStorage.setItem('access_token', accessToken);
    localStorage.setItem('refresh_token', newRefreshToken);

    // Stored auth ni yangilash
    const stored = localStorage.getItem('clinic_auth');
    if (stored) {
      try {
        const authData = JSON.parse(stored);
        authData.accessToken = accessToken;
        authData.refreshToken = newRefreshToken;
        localStorage.setItem('clinic_auth', JSON.stringify(authData));
      } catch (e) {
        console.error('Failed to update stored auth:', e);
      }
    }

    return accessToken;
  }

  /**
   * Xato javobdan Error obyektini yasash (status + data bilan)
   */
  private async buildError(response: Response): Promise<Error> {
    const errorData = await response.json().catch(() => null);
    const rawMessage = errorData?.message;
    const message = Array.isArray(rawMessage) ? rawMessage.join(', ') : rawMessage;
    const error = new Error(
      message || errorData?.error || errorData?.statusCode?.toString() || `HTTP error! status: ${response.status}`
    );
    (error as any).status = response.status;
    (error as any).data = errorData;
    return error;
  }

  /**
   * Javobni tekshirish: ok bo'lmasa xato, aks holda JSON
   */
  private async handleResponse<T>(response: Response): Promise<T> {
    if (!response.ok) {
      throw await this.buildError(response);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  /**
   * fetch + 401 bo'lsa token yangilab qayta yuborish
   */
  private async fetchWithRefresh(
    url: string,
    config: RequestInit,
    requestHeaders: Record<string, string>,
    allowRefresh: boolean,
  ): Promise<Response> {
    const response = await fetch(url, config);
    if (response.status !== 401 || !allowRefresh) return response;

    let newToken: string;
    if (isRefreshing) {
      // Agar allaqachon refresh jarayonida bo'lsa, navbatga qo'shish
      newToken = await new Promise<string>((resolve, reject) => {
        failedQueue.push({ resolve, reject });
      });
    } else {
      isRefreshing = true;
      try {
        newToken = await this.refreshAccessToken();
        processQueue(null, newToken);
      } catch (refreshError) {
        processQueue(refreshError, null);
        // Faqat sessiya rad etilganda login sahifasiga; vaqtinchalik xatoda foydalanuvchi joyida qoladi
        if (isAuthRejection(refreshError) && window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
        throw refreshError;
      } finally {
        isRefreshing = false;
      }
    }

    // Yangi token bilan qayta urinish
    requestHeaders.Authorization = `Bearer ${newToken}`;
    return fetch(url, { ...config, headers: requestHeaders });
  }

  async request<T>(endpoint: string, options: ApiRequestOptions = {}): Promise<T> {
    const {
      method = 'GET',
      body,
      headers = {},
      requiresAuth = false,
      skipAuthRefresh = false,
      signal,
    } = options;

    const url = `${this.baseUrl}${endpoint}`;
    const requestHeaders: Record<string, string> = {
      ...this.getDefaultHeaders(),
      ...headers,
      ...(requiresAuth ? this.getAuthHeaders() : {}),
    };

    const config: RequestInit = {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    };

    try {
      const response = await this.fetchWithRefresh(url, config, requestHeaders, requiresAuth && !skipAuthRefresh);
      return await this.handleResponse<T>(response);
    } catch (error: any) {
      if (error?.name === 'AbortError') throw error;
      console.error(`API request failed: ${method} ${endpoint}`, error);
      throw error;
    }
  }

  /**
   * Fayl yuklab olish (Excel va h.k.) - Blob + Content-Disposition dagi fayl nomi
   */
  async download(
    endpoint: string,
    method: 'GET' | 'POST' = 'GET',
    body?: unknown,
  ): Promise<{ blob: Blob; filename: string | null }> {
    const url = `${this.baseUrl}${endpoint}`;
    const requestHeaders: Record<string, string> = {
      Accept: '*/*',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...this.getAuthHeaders(),
    };
    const config: RequestInit = {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    };

    const response = await this.fetchWithRefresh(url, config, requestHeaders, true);
    if (!response.ok) {
      throw await this.buildError(response);
    }

    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    let filename: string | null = null;
    const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const plainMatch = disposition.match(/filename="?([^";]+)"?/i);
    if (utfMatch) filename = decodeURIComponent(utfMatch[1]);
    else if (plainMatch) filename = plainMatch[1];
    return { blob, filename };
  }

  get<T>(endpoint: string, requiresAuth: boolean = false, signal?: AbortSignal) {
    return this.request<T>(endpoint, { method: 'GET', requiresAuth, signal });
  }

  post<T>(endpoint: string, body?: unknown, requiresAuth: boolean = false) {
    return this.request<T>(endpoint, { method: 'POST', body, requiresAuth });
  }

  put<T>(endpoint: string, body?: unknown, requiresAuth: boolean = false) {
    return this.request<T>(endpoint, { method: 'PUT', body, requiresAuth });
  }

  patch<T>(endpoint: string, body?: unknown, requiresAuth: boolean = false) {
    return this.request<T>(endpoint, { method: 'PATCH', body, requiresAuth });
  }

  delete<T>(endpoint: string, requiresAuth: boolean = false) {
    return this.request<T>(endpoint, { method: 'DELETE', requiresAuth });
  }
}

export const api = new ApiClient(API_BASE_URL);

/**
 * Blob ni brauzerda fayl sifatida yuklab olish
 */
export function saveBlob(blob: Blob, filename: string) {
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
}
