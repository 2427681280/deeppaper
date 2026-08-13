/// <reference types="vite/client" />

import type { DeepPaperApi } from './types';

declare global {
  interface Window {
    deepPaper: DeepPaperApi;
  }
}

export {};
