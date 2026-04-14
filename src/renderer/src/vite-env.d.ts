/// <reference types="vite/client" />

import type { FinanceChatApi } from "../../preload";

declare global {
  interface Window {
    financeChat?: FinanceChatApi;
  }
}
