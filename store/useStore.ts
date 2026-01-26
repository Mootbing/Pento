import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";

// Types for Skia path data
export interface PathPoint {
  x: number;
  y: number;
  pressure?: number;
}

export type ShapeType = "line" | "rectangle" | "circle";
export type EraserMode = "point" | "stroke";

export interface DrawingPath {
  id: string;
  points: PathPoint[];
  color: "black" | "white";
  tool: "pen" | "pencil" | "eraser" | "shape";
  strokeWidth: number;
  timestamp: number;
  shapeType?: ShapeType;
}

export interface OrbitNote {
  id: string;
  name: string;
  paths: DrawingPath[];
  createdAt: number;
  updatedAt: number;
  theme: "light" | "dark";
}

export type Tool = "pen" | "pencil" | "eraser" | "shape";
export type Theme = "light" | "dark";

interface OrbitsState {
  // Current tool state
  currentTool: Tool;
  setCurrentTool: (tool: Tool) => void;

  // Shape tool settings
  currentShapeType: ShapeType;
  setCurrentShapeType: (shape: ShapeType) => void;

  // Eraser settings
  eraserMode: EraserMode;
  setEraserMode: (mode: EraserMode) => void;

  // Theme
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;

  // Current note being edited
  currentNoteId: string | null;
  setCurrentNoteId: (id: string | null) => void;

  // Paths for current drawing session (in-memory for performance)
  currentPaths: DrawingPath[];
  addPath: (path: DrawingPath) => void;
  removePath: (pathId: string) => void;
  removePathsById: (pathIds: string[]) => void;
  clearCurrentPaths: () => void;
  setCurrentPaths: (paths: DrawingPath[]) => void;
  undoLastPath: () => void;

  // Last opened note for resuming
  lastOpenedNoteId: string | null;
  setLastOpenedNoteId: (id: string | null) => void;

  // Menu state
  isMenuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  menuPosition: { x: number; y: number };
  setMenuPosition: (pos: { x: number; y: number }) => void;

  // AI Companion mode
  companionMode: boolean;
  toggleCompanionMode: () => void;
  ghostPaths: DrawingPath[];
  setGhostPaths: (paths: DrawingPath[]) => void;
  acceptGhostPaths: () => void;
}

export const useStore = create<OrbitsState>()(
  persist(
    (set, get) => ({
      // Tool state
      currentTool: "pen",
      setCurrentTool: (tool) => set({ currentTool: tool }),

      // Shape settings
      currentShapeType: "line",
      setCurrentShapeType: (shape) => set({ currentShapeType: shape }),

      // Eraser settings
      eraserMode: "point",
      setEraserMode: (mode) => set({ eraserMode: mode }),

      // Theme
      theme: "light",
      toggleTheme: () =>
        set((state) => ({
          theme: state.theme === "light" ? "dark" : "light",
        })),
      setTheme: (theme) => set({ theme }),

      // Current note
      currentNoteId: null,
      setCurrentNoteId: (id) => set({ currentNoteId: id }),

      // Drawing paths (not persisted - handled by file system)
      currentPaths: [],
      addPath: (path) =>
        set((state) => ({
          currentPaths: [...state.currentPaths, path],
        })),
      removePath: (pathId) =>
        set((state) => ({
          currentPaths: state.currentPaths.filter((p) => p.id !== pathId),
        })),
      removePathsById: (pathIds) =>
        set((state) => ({
          currentPaths: state.currentPaths.filter((p) => !pathIds.includes(p.id)),
        })),
      clearCurrentPaths: () => set({ currentPaths: [] }),
      setCurrentPaths: (paths) => set({ currentPaths: paths }),
      undoLastPath: () =>
        set((state) => ({
          currentPaths: state.currentPaths.slice(0, -1),
        })),

      // Last opened note
      lastOpenedNoteId: null,
      setLastOpenedNoteId: (id) => set({ lastOpenedNoteId: id }),

      // Menu
      isMenuOpen: false,
      setMenuOpen: (open) => set({ isMenuOpen: open }),
      menuPosition: { x: 0, y: 0 },
      setMenuPosition: (pos) => set({ menuPosition: pos }),

      // AI Companion
      companionMode: false,
      toggleCompanionMode: () =>
        set((state) => ({ companionMode: !state.companionMode })),
      ghostPaths: [],
      setGhostPaths: (paths) => set({ ghostPaths: paths }),
      acceptGhostPaths: () =>
        set((state) => ({
          currentPaths: [...state.currentPaths, ...state.ghostPaths],
          ghostPaths: [],
        })),
    }),
    {
      name: "orbits-storage",
      storage: createJSONStorage(() => AsyncStorage),
      // Only persist these fields
      partialize: (state) => ({
        currentTool: state.currentTool,
        currentShapeType: state.currentShapeType,
        eraserMode: state.eraserMode,
        theme: state.theme,
        lastOpenedNoteId: state.lastOpenedNoteId,
        companionMode: state.companionMode,
      }),
    }
  )
);

// Selectors for optimized re-renders
export const useCurrentTool = () => useStore((state) => state.currentTool);
export const useTheme = () => useStore((state) => state.theme);
export const useCurrentPaths = () => useStore((state) => state.currentPaths);
export const useIsMenuOpen = () => useStore((state) => state.isMenuOpen);
export const useMenuPosition = () => useStore((state) => state.menuPosition);
export const useGhostPaths = () => useStore((state) => state.ghostPaths);
export const useCompanionMode = () => useStore((state) => state.companionMode);

// Ink color based on theme and tool
export const getInkColor = (theme: Theme, tool: Tool): "black" | "white" => {
  if (tool === "eraser") {
    // Eraser draws in background color
    return theme === "light" ? "white" : "black";
  }
  // Pen/pencil/shape draw in foreground color
  return theme === "light" ? "black" : "white";
};

// Invert path colors for theme switching
export const invertPathColors = (paths: DrawingPath[]): DrawingPath[] => {
  return paths.map((path) => ({
    ...path,
    color: path.color === "black" ? "white" : "black",
  }));
};
