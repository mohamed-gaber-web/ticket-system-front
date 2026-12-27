import axios, { type AxiosRequestHeaders } from 'axios';
import { createTokenRefresher, SessionEndedError, type RefreshedSession } from '@/lib/tokenRefresh';

// Dynamically get API URL based on environment
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';


// Create axios instance with base configuration
const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 60000, // Increased to 60 seconds for slow server responses (Railway cold starts)
  withCredentials: false, // Set to true if you need to send cookies
});

// Plain axios on purpose: going through `api` would re-enter the 401 handler.
const refreshAccessToken = createTokenRefresher({
  storage: localStorage,
  request: async (body) =>
    (await axios.post<RefreshedSession>(`${API_URL}/auth/refresh-token`, body, { timeout: 60000 })).data,
  // Web Locks need HTTPS or localhost; without them only this tab is covered.
  withLock: async (job) =>
    navigator.locks ? await navigator.locks.request('auth-token-refresh', job) : job(),
});

// Request interceptor - Add token to requests
api.interceptors.request.use(
  (config) => {
    // Ensure headers object exists
    if (!config.headers) {
      config.headers = {} as AxiosRequestHeaders;
    }

    const isFormData = config.data instanceof FormData;

    if (isFormData) {
      // Remove the default application/json header so axios can auto-set
      // multipart/form-data with the correct boundary for file uploads
      delete (config.headers as any)['Content-Type'];
    } else if (!config.headers['Content-Type']) {
      config.headers['Content-Type'] = 'application/json';
    }

    // Skip auth header for public auth endpoints (login, signup, reset)
    const publicAuthEndpoints = ['/auth/signin', '/auth/signup', '/auth/forgot-password', '/auth/reset-password'];
    const isPublicAuthRequest = publicAuthEndpoints.some((endpoint) => config.url?.includes(endpoint));

    // Add token if it exists and the request is not a public auth call
    const token = localStorage.getItem('token');
    if (token && !isPublicAuthRequest) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }

    if (import.meta.env.DEV) {
      console.log('API Request:', { method: config.method?.toUpperCase(), url: config.url });
    }

    return config;
  },
  (error) => {
    if (import.meta.env.DEV) console.error('Request interceptor error:', error);
    return Promise.reject(error);
  }
);

// Response interceptor - Handle 401 errors and refresh token
api.interceptors.response.use(
  (response) => {
    if (import.meta.env.DEV) {
      console.log('API Response:', { status: response.status, url: response.config.url });
    }
    return response;
  },
  async (error) => {
    // Skip logging expected "not found" responses — these are handled gracefully by the callers
    if (import.meta.env.DEV && error.response?.status !== 404) {
      console.error('API Error:', {
        status: error.response?.status,
        url: error.config?.url,
        message: error.response?.data?.message || error.message,
      });
    }

    const originalRequest = error.config;

    // Handle 401 errors (Unauthorized)
    // Skip 401 handling for public auth endpoints — let their errors propagate to the caller
    const publicAuthEndpoints = ['/auth/signin', '/auth/signup', '/auth/forgot-password', '/auth/reset-password'];
    const isPublicAuthRequest = publicAuthEndpoints.some((endpoint) => error.config?.url?.includes(endpoint));

    if (error.response?.status === 401 && !originalRequest._retry && !isPublicAuthRequest) {
      originalRequest._retry = true;

      const sent = String(originalRequest.headers?.['Authorization'] ?? '');
      try {
        const token = await refreshAccessToken(sent.replace(/^Bearer /, '') || null);

        // Retry with the renewed token
        if (!originalRequest.headers) {
          originalRequest.headers = {} as AxiosRequestHeaders;
        }
        originalRequest.headers['Authorization'] = `Bearer ${token}`;
        return api(originalRequest);
      } catch (err) {
        if (import.meta.env.DEV) console.error('Token refresh failed:', err);
        // Only a real refusal signs out; a network error keeps the session.
        if (err instanceof SessionEndedError) {
          localStorage.clear();
          window.location.href = '/login';
        }
        return Promise.reject(err instanceof SessionEndedError ? error : err);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
