import axios from 'axios';

const BACKEND_BASE_URL = process.env.BACKEND_API_URL || 'http://localhost:8000/api';

if (!process.env.BACKEND_TEMPORAL_CLIENT_TOKEN) {
  throw new Error('Missing BACKEND_TEMPORAL_CLIENT_TOKEN in env');
}

export const apiClient = axios.create({
  baseURL: BACKEND_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'X-Temporal-Token': process.env.BACKEND_TEMPORAL_CLIENT_TOKEN,
  },
});

apiClient.interceptors.response.use(
  (response) => response.data,
  (error) => {
    console.error('API call failed:', error.response?.data || error.message);
    return Promise.reject(error);
  }
);
