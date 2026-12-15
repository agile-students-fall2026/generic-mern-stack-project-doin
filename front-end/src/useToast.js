import { createContext, useContext } from "react";

export const ToastContext = createContext(null);

// Usage:
// showToast(message)
// showToast(message, "success")
// showToast(message, "error")

export default function useToast() {
  return useContext(ToastContext);
}