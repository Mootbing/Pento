// Simple UUID v4 generator that works in React Native
// Uses Math.random() as fallback when crypto is not available

export const generateUUID = (): string => {
  // Use a simple implementation that doesn't require crypto
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};
